// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Bulk seeding for performance checks (faz-9/07, D-128): many records of one object written
 * straight into its tables in chunks. Linked records (suppliers, items...) come first as a
 * small pool through the record service, so links and validation stay realistic. The bulk
 * rows skip hooks, audit and naming series: they are for measuring, not for real use.
 */
import { defaultValue, type Field, type ObjectDef, type SpecModel } from '@specdesk/spec';
import type { Db } from '../db/index.js';
import { tableRef, toPhysical } from '../schema/physical.js';
import { computeRows, computeTop } from './compute.js';
import type { Ctx, RecordService } from './records.js';
import { SAMPLE_NOW, filled, makeFiller, sampleData } from './sample.js';
import { uuidv7 } from './uuid.js';

export interface SeedOptions {
  /** Records of `object` to add. */
  count: number;
  /** Records per other object in the link pool (default 20). */
  pool?: number;
  /** Dates spread over this many days before `now` (default 730). */
  days?: number;
  seed?: number;
  now?: Date;
  /** Records per INSERT (default 1000). */
  chunk?: number;
  /** Called after each chunk with the records written so far. */
  progress?: (done: number) => void;
}

export interface SeedResult {
  object: string;
  rows: number;
  /** Child table rows by table field. */
  children: Record<string, number>;
  pool: Record<string, number>;
  ms: number;
}

const DAY = 86_400_000;
const quoted = (schema: string, table: string) =>
  `"${schema.replaceAll('"', '""')}"."${table.replaceAll('"', '""')}"`;

export async function seedBulk(
  db: Db,
  svc: RecordService,
  model: SpecModel,
  ctx: Ctx,
  object: string,
  opts: SeedOptions,
): Promise<SeedResult> {
  const started = Date.now();
  const def = model.objects.find((o) => o.name === object);
  if (!def) throw new Error(`object '${object}' is not in the spec`);
  const now = opts.now ?? SAMPLE_NOW;
  const days = opts.days ?? 730;
  const chunk = opts.chunk ?? 1000;

  const made = await sampleData(svc, model, ctx, {
    perObject: opts.pool ?? 20,
    now,
    reuse: true,
  });
  const pool = Object.fromEntries([...made].map(([k, v]) => [k, v.length]));
  const { fill } = makeFiller(ctx, made, { seed: (opts.seed ?? 1) + 7, now });

  // Numbers go on after the records already there, so unique values never repeat.
  const before = (await svc.list(ctx, object, { limit: 1 })).total;
  const named = before - (pool[object] ?? 0);

  const physical = toPhysical(model);
  const main = physical.tables.find((t) => t.object === object && !t.parent)!;
  const childTables = new Map(
    physical.tables
      .filter((t) => t.parent?.table === main.name)
      .map((t) => [t.parent!.field, t.name] as const),
  );
  const tables = def.fields.filter((f) => f.type === 'table').map((f) => f.name);
  const children: Record<string, number> = Object.fromEntries(tables.map((t) => [t, 0]));
  // Record names like the series (PO-...) but marked B(ulk), so they never clash with it.
  const lead = def.naming?.split('{')[0]?.replace(/[^A-Za-z0-9]+$/, '');
  const prefix = lead || object.toUpperCase().slice(0, 12);

  const taken = new Set<string>();
  for (const d of made.get(object) ?? []) filled(def, () => d, now, taken);
  let done = 0;
  while (done < opts.count) {
    const n = Math.min(chunk, opts.count - done);
    const parents: Record<string, unknown>[] = [];
    const rows = new Map<string, Record<string, unknown>[]>(tables.map((t) => [t, []]));
    for (let k = 0; k < n; k++) {
      const i = done + k;
      // Spread over the period, newest last, so date filters and sorts see real ranges.
      const at = new Date(now.getTime() - Math.floor(((opts.count - i) / opts.count) * days) * DAY);
      const make = () => {
        const doc = fill(def.fields, before + i, object);
        withDefaults(def.fields, doc, at, def.timezone);
        shiftDates(def, doc, at, now);
        return doc;
      };
      const doc = filled(def, make, at, taken, true);
      for (const t of tables)
        computeRows(def, t, (doc[t] as Record<string, unknown>[]) ?? [], at, doc);
      Object.assign(doc, computeTop(def, doc, at));
      const id = uuidv7(at.getTime() + (i % 1000));
      for (const t of tables) {
        const list = (doc[t] as Record<string, unknown>[] | undefined) ?? [];
        list.forEach((r, idx) =>
          rows
            .get(t)!
            .push({ ...r, id: uuidv7(at.getTime()), tenant_id: ctx.tenantId, parent_id: id, idx }),
        );
        children[t]! += list.length;
      }
      const stamp = at.toISOString();
      parents.push({
        ...Object.fromEntries(Object.entries(doc).filter(([k]) => !tables.includes(k))),
        id,
        tenant_id: ctx.tenantId,
        record_name: `${prefix}-B${String(named + i + 1).padStart(7, '0')}`,
        created_at: stamp,
        updated_at: stamp,
        created_by: ctx.userId,
        updated_by: ctx.userId,
        version: 1,
      });
    }
    await db.transaction(async (tx) => {
      await insertJson(tx, physical.schema, main.name, parents);
      for (const t of tables)
        await insertJson(tx, physical.schema, childTables.get(t)!, rows.get(t)!);
    });
    done += n;
    opts.progress?.(done);
  }
  // Fresh statistics: without them the planner guesses a few hundred rows and picks
  // sorts that spill to disk (a 100k-row report ran 2-3x slower before ANALYZE).
  for (const t of [main.name, ...tables.map((t) => childTables.get(t)!)])
    await db.exec(`ANALYZE ${tableRef(physical.schema, t)}`);
  return { object, rows: done, children, pool, ms: Date.now() - started };
}

/** Spec defaults for fields the filler left out, as the record service would set them. */
function withDefaults(
  fields: Field[],
  row: Record<string, unknown>,
  at: Date,
  zone?: string,
): void {
  for (const f of fields) {
    if (f.type === 'table' && Array.isArray(row[f.name]))
      for (const r of row[f.name] as Record<string, unknown>[])
        withDefaults(f.fields ?? [], r, at, zone);
    else if (row[f.name] === undefined && f.default !== undefined)
      row[f.name] = defaultValue(f, at, zone);
  }
}

/** Moves the record's dates from around `now` to around `at`, keeping their offsets. */
function shiftDates(def: ObjectDef, doc: Record<string, unknown>, at: Date, now: Date): void {
  const delta = at.getTime() - now.getTime();
  const shift = (fields: ObjectDef['fields'], row: Record<string, unknown>) => {
    for (const f of fields) {
      const v = row[f.name];
      if (f.type === 'date' && typeof v === 'string')
        row[f.name] = new Date(Date.parse(v) + delta).toISOString().slice(0, 10);
      if (f.type === 'datetime' && typeof v === 'string')
        row[f.name] = new Date(Date.parse(v) + delta).toISOString();
      if (f.type === 'table' && Array.isArray(v))
        for (const r of v as Record<string, unknown>[]) shift(f.fields ?? [], r);
    }
  };
  shift(def.fields, doc);
}

async function insertJson(
  db: Db,
  schema: string,
  table: string,
  rows: Record<string, unknown>[],
): Promise<void> {
  if (!rows.length) return;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const list = cols.map((c) => `"${c.replaceAll('"', '""')}"`).join(', ');
  const t = quoted(schema, table);
  await db
    .query({
      text: `INSERT INTO ${t} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${t}, $1::json)`,
      values: [JSON.stringify(rows)],
    })
    .catch((e: unknown) => {
      // The driver error carries the whole chunk; keep the message only.
      throw new Error(`seeding ${schema}.${table}: ${(e as Error).message}`);
    });
}
