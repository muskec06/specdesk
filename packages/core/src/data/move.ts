// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The rows of an old database into an app that was made from its tables (faz-31/02, D-303). The
 * id of a record is computed from the key of its row, so links need no list of old and new keys
 * and a second run finds what the first one wrote. Every row goes through the record service.
 */
import { createHash } from 'node:crypto';
import {
  fromWallClock,
  placesOf,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import type { Db, Row } from '../db/types.js';
import { ident, join, sql, unsafeRaw, type Sql } from '../db/sql.js';
import { toPhysical } from '../schema/index.js';
import type { SourceColumn, SourceTable } from './catalogue.js';
import { FALSE, TRUE } from './cells.js';
import { DataError } from './errors.js';
import { objectsOf, type SourceObject } from './from-tables.js';
import { rowIssues } from './import.js';
import { finishImport, startImport } from './imports.js';
import { ADMIN_ROLE } from '../platform/service.js';
import { broughtAlong } from './validate.js';
import type { Ctx, RecordService } from './records.js';

/** Rows read at a time. */
const BATCH = 500;
/** Problems of one object before it stops. */
export const MOVE_MAX_ISSUES = 20;

export interface MoveOptions {
  schema?: string;
  /** What tells two old databases apart (default the name of the database). */
  source?: string;
  /** `customers` → object, `customers.kind` → field; empty: leave it out. */
  names?: Readonly<Record<string, string>>;
  dryRun?: boolean;
  now?: () => number;
}

export interface MovedObject {
  table: string;
  object: string;
  rows: number;
  inserted: number;
  /** Rows a run before has brought; also when the record is deleted since. */
  there: number;
  /** Rows of its tables. */
  parts: Record<string, number>;
  issues: { row: string; column: string; code: string; message: string }[];
  /** Why it was not tried. */
  waits?: string;
  ms: number;
}

export interface MoveResult {
  ok: boolean;
  dryRun: boolean;
  objects: MovedObject[];
  /** Tables and columns nothing takes, and why. */
  left: { what: string; why: string }[];
}

interface Part {
  /** The column of the old table and the field that takes it. */
  column: SourceColumn;
  field: Field;
  /** For a link: the table it points to and the column there. */
  to?: { table: SourceTable; column: string };
}

interface Plan {
  table: SourceTable;
  def: ObjectDef;
  parts: Part[];
  children: { table: SourceTable; field: Field; parts: Part[]; own: string; parent: string }[];
}

class Rollback extends Error {}

/** The id of the record a row becomes: the same for the same row, whenever it is asked. */
export function movedId(tenant: string, source: string, table: string, key: string): string {
  const h = createHash('sha256')
    .update(JSON.stringify([tenant, source, table, key]))
    .digest('hex');
  // Version 8 of RFC 9562: made in a way of our own.
  const variant = ((parseInt(h[16]!, 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** What names a row: its primary key, else a unique column that is always there. */
function keyOf(t: SourceTable): string[] | undefined {
  if (t.primary) return t.primary.columns;
  return t.uniques.find((u) => u.columns.every((c) => t.columns.find((x) => x.name === c)?.notNull))
    ?.columns;
}

/** The key of a row as one text. Without a key all of its values, and which of the same it is. */
function keySql(t: SourceTable, alias: string): Sql {
  const a = ident(alias);
  const cols = keyOf(t);
  if (!cols)
    return sql`pg_catalog.md5(${a}::text) || '#' || row_number() OVER (PARTITION BY ${a}::text)::text`;
  if (cols.length === 1) return sql`${a}.${ident(cols[0]!)}::text`;
  return sql`pg_catalog.json_build_array(${join(cols.map((c) => sql`${a}.${ident(c)}::text`))})::text`;
}

/** A value as text without a doubt about it. */
function valueSql(p: Part, schema: string): Sql {
  const col = sql`t.${ident(p.column.name)}`;
  if (p.to) {
    const { table, column } = p.to;
    const key = keyOf(table);
    if (key?.length === 1 && key[0] === column) return sql`${col}::text`;
    return sql`(SELECT ${keySql(table, 'x')} FROM ${ident(schema, table.name)} x
      WHERE x.${ident(column)} = ${col})`;
  }
  if (/\[\]$/.test(p.column.type)) return sql`pg_catalog.to_json(${col})::text`;
  if (p.column.type === 'money') return sql`${col}::numeric::text`;
  // 0.1 + 0.2 is no amount: such a number is rounded to the places of its field.
  const places = p.field.type === 'int' ? 0 : placesOf(p.field);
  if (/^(real|double precision)$/.test(p.column.type) && places !== undefined)
    return sql`pg_catalog.round(${col}::numeric, ${unsafeRaw(String(places))})::text`;
  return sql`${col}::text`;
}

/** The text of a value as the record service takes it; undefined: the row has none. */
function valueOf(p: Part, text: string | null, zone: string | undefined): unknown {
  if (text === null) return undefined;
  const f = p.field;
  const bad = (what: string) => new DataError(f.name, 'IM003', `'${text}' is not ${what}`);
  switch (f.type) {
    case 'bool': {
      const b = text.trim().toLowerCase();
      return b === ''
        ? undefined
        : TRUE.has(b)
          ? true
          : FALSE.has(b)
            ? false
            : bad('true or false');
    }
    case 'int': {
      const n = /^\s*(-?\d+)(?:\.0+)?\s*$/.exec(text)?.[1];
      if (n === undefined) return bad('a whole number');
      return Number.isSafeInteger(Number(n)) ? Number(n) : bad('a number that can be kept exactly');
    }
    case 'decimal':
    case 'money':
      return /^\s*-?\d+(\.\d+)?\s*$/.test(text) ? text.trim() : bad('a number');
    case 'select': {
      if (text.trim() === '') return undefined;
      const at = (x: string) => x.trim().toLowerCase();
      const options = f.options ?? [];
      return (
        (
          options.find((o) => o.value === text) ??
          options.find((o) => at(o.value) === at(text)) ??
          options.find((o) => Object.values(o.label).some((l) => at(l) === at(text)))
        )?.value ?? bad(`an option (${options.map((o) => o.value).join(', ')})`)
      );
    }
    case 'multiselect':
      return (JSON.parse(text) as (string | null)[]).filter((x) => x !== null);
    case 'date': {
      const m = /^(\d{4}-\d\d-\d\d)(?:[ T]00:00:00(?:\+00)?)?$/.exec(text);
      return m ? m[1] : bad('a day');
    }
    case 'datetime': {
      const m = /^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d:\d\d(?:\.\d+)?))?(\+00)?$/.exec(text);
      if (!m) return bad('a time');
      const at = new Date(`${m[1]!}T${m[2] ?? '00:00:00'}Z`);
      // Without a zone it is the time on the app's clock, as in an import.
      return (m[3] ? at : fromWallClock(at, zone)).toISOString();
    }
    default:
      return text === '' ? undefined : text;
  }
}

/** Which table goes to which object, and which column to which field. */
function planOf(
  all: SourceTable[],
  model: SpecModel,
  names: Readonly<Record<string, string>>,
  admin: boolean,
): { plans: Plan[]; left: MoveResult['left'] } {
  const left: MoveResult['left'] = [];
  const objects = new Map(model.objects.map((o) => [o.name, o]));
  const tableOf = new Map(all.map((t) => [t.name, t]));
  const named = (at: string, proposed: string) =>
    Object.hasOwn(names, at) ? names[at]! : proposed;
  // Links are called after what they point to: only tables the app took count.
  const proposed = objectsOf(all);
  const first = proposed.objects;
  left.push(...proposed.left);
  const has = (o: SourceObject) => objects.has(named(o.table, o.name));
  const kept = new Set(
    first.filter(has).flatMap((o) => [o.table, ...o.fields.flatMap((f) => f.rows?.table ?? [])]),
  );
  for (const o of first)
    if (!has(o)) {
      const to = named(o.table, o.name);
      left.push({ what: o.table, why: to ? `no object '${to}'` : 'left out as asked' });
    }
  const found = objectsOf(all.filter((t) => kept.has(t.name))).objects.filter(has);
  const objectOfTable = new Map(found.map((o) => [o.table, named(o.table, o.name)]));

  const partsOf = (o: SourceObject, fields: readonly Field[]): Part[] => {
    const t = tableOf.get(o.table)!;
    const parts: Part[] = [];
    const taken = new Set<string>();
    const nothing = (column: string, why: string) =>
      left.push({ what: `${o.table}.${column}`, why });
    for (const f of o.fields) {
      if (f.rows) continue;
      const to = named(`${o.table}.${f.column}`, f.name);
      if (!to) {
        nothing(f.column, 'left out as asked');
        continue;
      }
      const field = fields.find((x) => x.name === to) ?? fields.find((x) => x.renamed_from === to);
      if (!field) {
        nothing(f.column, `no field '${to}'`);
        continue;
      }
      if (taken.has(field.name)) {
        nothing(f.column, `'${field.name}' has a column already`);
        continue;
      }
      const state = objects.get(objectOfTable.get(o.table) ?? '')?.workflow?.field === field.name;
      if (
        field.computed !== undefined ||
        (field.readonly && !state && !(admin && broughtAlong(field)))
      ) {
        nothing(f.column, `'${field.name}' is ${field.readonly ? 'readonly' : 'computed'}`);
        continue;
      }
      if (field.type === 'table' || field.type === 'attachment') {
        nothing(f.column, `'${field.name}' is a ${field.type} field`);
        continue;
      }
      const part: Part = { column: t.columns.find((c) => c.name === f.column)!, field };
      if (field.type === 'link') {
        const key = t.foreign.find((k) => k.columns.length === 1 && k.columns[0] === f.column);
        const target = key && tableOf.get(key.table);
        if (!target || objectOfTable.get(target.name) !== field.to) {
          nothing(f.column, `'${field.name}' links to ${field.to!}, which has no rows here`);
          continue;
        }
        part.to = { table: target, column: key.to[0]! };
      }
      taken.add(field.name);
      parts.push(part);
    }
    // What the proposal leaves out itself is known; a rule is no column.
    // One the app computes under the same name is there.
    const here = (column: string) =>
      fields.some((f) => f.computed !== undefined && f.name === column.toLowerCase());
    for (const l of o.left)
      if (t.columns.some((c) => c.name === l.what) && !here(l.what)) nothing(l.what, l.why);
    return parts;
  };

  const plans = found.map((o): Plan => {
    const def = objects.get(objectOfTable.get(o.table)!)!;
    const children: Plan['children'] = [];
    for (const f of o.fields) {
      if (!f.rows) continue;
      const to = named(f.column, f.name);
      const field = def.fields.find((x) => x.name === to && x.type === 'table');
      if (!field) {
        left.push({
          what: f.column,
          why: to ? `no table '${to}' in ${def.name}` : 'left out as asked',
        });
        continue;
      }
      const table = tableOf.get(f.column)!;
      const key = table.foreign.find((k) => k.columns.join() === f.rows!.parent)!;
      children.push({
        table,
        field,
        parts: partsOf(f.rows, field.fields ?? []),
        own: f.rows.parent!,
        parent: key.to[0]!,
      });
    }
    return { table: tableOf.get(o.table)!, def, parts: partsOf(o, def.fields), children };
  });
  return { plans, left };
}

/** The tables in the order of their links; those that link in a circle together. */
function inOrder(plans: Plan[]): Plan[][] {
  const of = new Map(plans.map((p) => [p.table.name, p]));
  const next = (p: Plan) =>
    [...p.parts, ...p.children.flatMap((c) => c.parts)].flatMap((x) =>
      x.to && of.has(x.to.table.name) ? [of.get(x.to.table.name)!] : [],
    );
  // Tarjan's way to find circles: a group is complete once nothing in it reaches further back.
  const index = new Map<Plan, number>();
  const low = new Map<Plan, number>();
  const open: Plan[] = [];
  const out: Plan[][] = [];
  const visit = (p: Plan) => {
    index.set(p, index.size);
    low.set(p, index.get(p)!);
    open.push(p);
    for (const q of next(p)) {
      if (!index.has(q)) {
        visit(q);
        low.set(p, Math.min(low.get(p)!, low.get(q)!));
      } else if (open.includes(q)) low.set(p, Math.min(low.get(p)!, index.get(q)!));
    }
    if (low.get(p) === index.get(p)) out.push(open.splice(open.indexOf(p)));
  };
  for (const p of plans) if (!index.has(p)) visit(p);
  return out;
}

/** A link, or the rows of a table with one, to a row that comes later: set at the end. */
interface Late {
  plan: Plan;
  row: string;
  id: string;
  field: string;
  column: string;
  value: unknown;
  writes: Ctx;
}

/**
 * Moves the rows of `tables`, read over `from`, into the app. Each object goes in whole or not at
 * all, those that link in a circle together; what links to an object with problems is not tried.
 */
export async function moveRows(
  from: Db,
  tables: SourceTable[],
  db: Db,
  model: SpecModel,
  service: (tx: Db) => RecordService,
  ctx: Ctx,
  opts: MoveOptions = {},
): Promise<MoveResult> {
  const schema = opts.schema ?? 'public';
  const clock = opts.now ?? (() => performance.now());
  const { plans, left } = planOf(
    tables,
    model,
    opts.names ?? {},
    !ctx.roles || ctx.roles.includes(ADMIN_ROLE),
  );
  const [here] = await from.query<Row & { name: string }>(
    sql`SELECT current_database()::text AS name`,
  );
  const source = `${opts.source ?? here!.name}/${schema}`;
  const physical = toPhysical(model);
  const tableName = (object: string) =>
    physical.tables.find((t) => t.object === object && !t.parent)!.name;
  const idOf = (table: string, key: string) => movedId(ctx.tenantId, source, table, key);
  const objects = new Map<Plan, MovedObject>(
    plans.map((p) => [
      p,
      {
        table: p.table.name,
        object: p.def.name,
        rows: 0,
        inserted: 0,
        there: 0,
        parts: Object.fromEntries(p.children.map((c) => [c.field.name, 0])),
        issues: [],
        ms: 0,
      },
    ]),
  );

  /** Values of the columns `c0…` of a row; a link becomes the id of its record. */
  const read = (
    parts: Part[],
    row: Row,
    zone: string | undefined,
    bad: (p: Part, e: DataError) => void,
  ) => {
    const values: Record<string, unknown> = {};
    parts.forEach((p, i) => {
      const text = row[`c${i}`] as string | null;
      const v = p.to
        ? text === null
          ? undefined
          : idOf(p.to.table.name, text)
        : valueOf(p, text, zone);
      if (v instanceof DataError) bad(p, v);
      else if (v !== undefined) values[p.field.name] = v;
    });
    return values;
  };
  const columns = (parts: Part[]) =>
    parts.map((p, i) => sql`, ${valueSql(p, schema)} AS ${ident(`c${i}`)}`);

  /** The rows of the tables of a batch, by the row they belong to. */
  const partsFor = async (p: Plan, rows: Row[]) =>
    Promise.all(
      p.children.map(async (c, n) => {
        const type = c.table.columns.find((x) => x.name === c.own)!.type;
        const owners = rows.map((r) => r[`p${n}`]);
        const order = keyOf(c.table)?.map((k) => sql`t.${ident(k)}`) ?? [sql`t.ctid`];
        const found = await from.query<Row & { own: string }>(
          sql`SELECT t.${ident(c.own)}::text AS own${join(columns(c.parts), '')}
            FROM ${ident(schema, c.table.name)} t
            WHERE t.${ident(c.own)} = ANY(${owners}::text[]::${unsafeRaw(type)}[])
            ORDER BY ${join(order)}`,
        );
        const by = new Map<string, Row[]>();
        for (const r of found) {
          const list = by.get(r.own);
          if (list) list.push(r);
          else by.set(r.own, [r]);
        }
        return by;
      }),
    );

  /** Ids of a batch that are taken: by a record, a deleted one, or one that was purged. */
  const taken = async (tx: Db, p: Plan, ids: string[]) => {
    const rows = await tx.query<Row & { id: string }>(sql`
      SELECT id FROM ${ident(physical.schema, tableName(p.def.name))} WHERE id = ANY(${ids}::uuid[])
      UNION SELECT record_id FROM sd_core.audit WHERE tenant_id = ${ctx.tenantId}
        AND app = ${model.app.name} AND object = ${p.def.name} AND record_id = ANY(${ids}::uuid[])`);
    return new Set(rows.map((r) => r.id));
  };

  /**
   * The database learns how many rows there are now: it still takes the tables for empty, and
   * would read them whole for every link.
   */
  const measure = async (tx: Db, p: Plan) => {
    for (const t of physical.tables.filter((x) => x.object === p.def.name))
      await tx.query(sql`ANALYZE ${ident(physical.schema, t.name)}`);
    await tx.query(sql`ANALYZE sd_core.audit`);
  };

  const group = async (outer: Db, plansHere: Plan[]) => {
    const circle = new Set(plansHere.map((p) => p.table.name));
    const done = new Set<string>();
    const late: Late[] = [];
    await outer.transaction(async (tx) => {
      const svc = service(tx);
      for (const p of plansHere) {
        const r = objects.get(p)!;
        const start = clock();
        let measured = 0;
        const add = (row: string, column: string, code: string, message: string) => {
          if (r.issues.length < MOVE_MAX_ISSUES) r.issues.push({ row, column, code, message });
        };
        const entry = opts.dryRun
          ? undefined
          : await startImport(tx, ctx, model.app.name, p.def.name, `${source}/${p.table.name}`);
        const writes: Ctx = entry ? { ...ctx, import: entry } : ctx;
        const state = p.def.workflow?.field;
        // Whether a link of this group may point to a row that is not there yet.
        const waits = p.parts.filter((x) => x.to && circle.has(x.to.table.name));
        const waitsBelow = p.children.map((c) =>
          c.parts.filter((x) => x.to && circle.has(x.to.table.name)),
        );
        const remember = circle.size > 1 || waits.length > 0 || waitsBelow.some((x) => x.length);
        const order = keyOf(p.table)?.map((k) => sql`t.${ident(k)}`) ?? [sql`t.ctid`];
        const cursor = ident('sd_move');
        const query = sql`DECLARE ${cursor} NO SCROLL CURSOR FOR
          SELECT ${keySql(p.table, 't')} AS k${join(
            p.children.map((c, n) => sql`, t.${ident(c.parent)}::text AS ${ident(`p${n}`)}`),
            '',
          )}${join(columns(p.parts), '')}
          FROM ${ident(schema, p.table.name)} t ORDER BY ${join(order)}`;
        await from.query(query);
        try {
          while (r.issues.length < MOVE_MAX_ISSUES) {
            const rows = await from.query<Row & { k: string }>(
              sql`FETCH ${unsafeRaw(String(BATCH))} FROM ${cursor}`,
            );
            if (!rows.length) break;
            r.rows += rows.length;
            if (r.inserted > measured * 4) {
              await measure(tx, p);
              measured = r.inserted;
            }
            const ids = rows.map((x) => idOf(p.table.name, x.k));
            const known = await taken(tx, p, ids);
            const below = await partsFor(p, rows);
            for (const [i, row] of rows.entries()) {
              if (r.issues.length >= MOVE_MAX_ISSUES) break;
              const id = ids[i]!;
              if (remember) done.add(id);
              if (known.has(id)) {
                r.there++;
                continue;
              }
              const before = r.issues.length;
              // What the message of a missing record names: the old key, not the new id.
              const keys = new Map<string, string>();
              const note = (parts: Part[], x: Row) =>
                parts.forEach((q, n) => {
                  const k = x[`c${n}`] as string | null;
                  if (q.to && k !== null)
                    keys.set(idOf(q.to.table.name, k), `${q.to.table.name} ${k}`);
                });
              note(p.parts, row);
              const values = read(p.parts, row, p.def.timezone, (q, e) =>
                add(row.k, q.column.name, e.code, e.detail),
              );
              // A row is there for others once it is written; itself included.
              const absent = (to: unknown) =>
                to !== undefined && (to === id || !done.has(to as string));
              const put = (f: Field, column: string) => {
                if (f.required)
                  add(row.k, column, 'IM004', 'required, but it links to a later row');
                else
                  late.push({
                    plan: p,
                    row: row.k,
                    id,
                    field: f.name,
                    column,
                    value: values[f.name],
                    writes,
                  });
                Reflect.deleteProperty(values, f.name);
              };
              for (const q of waits) if (absent(values[q.field.name])) put(q.field, q.column.name);
              p.children.forEach((c, n) => {
                const list = below[n]!.get(row[`p${n}`] as string) ?? [];
                r.parts[c.field.name]! += list.length;
                if (!list.length) return;
                const kids = list.map((x) => {
                  note(c.parts, x);
                  return read(c.parts, x, p.def.timezone, (q, e) =>
                    add(row.k, `${c.table.name}.${q.column.name}`, e.code, e.detail),
                  );
                });
                values[c.field.name] = kids;
                if (waitsBelow[n]!.some((q) => kids.some((x) => absent(x[q.field.name]))))
                  put(c.field, c.table.name);
              });
              if (r.issues.length > before) continue;
              const inState =
                state === undefined ? undefined : (values[state] as string | undefined);
              if (state !== undefined) Reflect.deleteProperty(values, state);
              try {
                // The insert has a savepoint of its own.
                await svc.insert(writes, p.def.name, values, {
                  moved: {
                    id,
                    readonly: true,
                    ...(inState === undefined ? {} : { state: inState }),
                  },
                });
                r.inserted++;
              } catch (e) {
                for (const x of rowIssues(e, p.def.name)) {
                  const text = x.message.replace(/^\S+ (\S{36}) not found$/, (m, u: string) =>
                    keys.has(u) ? `no record for ${keys.get(u)!}` : m,
                  );
                  add(row.k, columnOf(p, x.target), x.code, text);
                }
              }
            }
          }
        } finally {
          // After an error the transaction is over, and the cursor with it.
          await from.query(sql`CLOSE ${cursor}`).catch(() => undefined);
        }
        if (r.inserted > measured) await measure(tx, p);
        if (entry) await finishImport(tx, entry, { inserted: r.inserted, updated: 0 });
        r.ms = clock() - start;
      }
      const wrong = () => plansHere.some((p) => objects.get(p)!.issues.length);
      if (!wrong())
        for (const l of late) {
          try {
            await svc.update(l.writes, l.plan.def.name, l.id, { [l.field]: l.value } as never, {
              latest: true,
              unlock: true,
            });
          } catch (e) {
            const { issues } = objects.get(l.plan)!;
            for (const x of rowIssues(e, l.plan.def.name))
              if (issues.length < MOVE_MAX_ISSUES)
                issues.push({ row: l.row, column: l.column, code: x.code, message: x.message });
          }
        }
      if (wrong()) throw new Rollback();
    });
  };

  const all = async (outer: Db) => {
    const failed = new Set<string>();
    for (const g of inOrder(plans)) {
      const own = new Set(g.map((p) => p.table.name));
      const waits = g
        .flatMap((p) => [...p.parts, ...p.children.flatMap((c) => c.parts)])
        .find((x) => x.to && !own.has(x.to.table.name) && failed.has(x.to.table.name))?.to;
      if (waits) for (const p of g) objects.get(p)!.waits = waits.table.name;
      else
        try {
          await group(outer, g);
          continue;
        } catch (e) {
          if (!(e instanceof Rollback)) throw e;
          for (const p of g) objects.get(p)!.inserted = 0;
        }
      for (const t of own) failed.add(t);
    }
    if (opts.dryRun) throw new Rollback();
  };
  if (opts.dryRun)
    await db.transaction(all).catch((e: unknown) => {
      if (!(e instanceof Rollback)) throw e;
    });
  else await all(db);

  const list = inOrder(plans).flatMap((g) => g.map((p) => objects.get(p)!));
  return {
    ok: list.every((o) => !o.issues.length && o.waits === undefined),
    dryRun: opts.dryRun ?? false,
    objects: list,
    left,
  };
}

/** `items[2].qty` → `order_items.qty`, `email` → its column. */
function columnOf(p: Plan, target: string): string {
  const m = /^(\w+)\[(\d+)\](?:\.(\w+))?$/.exec(target);
  if (!m) return p.parts.find((x) => x.field.name === target)?.column.name ?? target;
  const c = p.children.find((x) => x.field.name === m[1]);
  if (!c) return target;
  const column = c.parts.find((x) => x.field.name === m[3])?.column.name ?? m[3];
  return `${c.table.name}[${Number(m[2]) + 1}]${column ? `.${column}` : ''}`;
}

/** `table:key column CODE message` for every problem, then one line for each object. */
export function formatMove(r: MoveResult): string {
  const lines: string[] = [];
  for (const o of r.objects) {
    for (const i of o.issues) lines.push(`${o.table}:${i.row} ${i.column} ${i.code} ${i.message}`);
    const parts = Object.entries(o.parts).map(([f, n]) => (n ? `, ${n} ${f}` : ''));
    lines.push(
      o.waits
        ? `${o.object}: not tried, ${o.waits} has problems`
        : o.issues.length
          ? `${o.object}: ${o.issues.length}${o.issues.length >= MOVE_MAX_ISSUES ? '+' : ''} problem(s), nothing written`
          : `${o.object}: ${o.rows} row(s)${parts.join('')}; ${o.inserted} ${r.dryRun ? 'to insert' : 'inserted'}${o.there ? `, ${o.there} there already` : ''} (${(o.ms / 1000).toFixed(1)} s)`,
    );
  }
  for (const l of r.left) lines.push(`not taken: ${l.what}: ${l.why}`);
  if (r.dryRun) lines.push('dry run; nothing written');
  return lines.join('\n');
}
