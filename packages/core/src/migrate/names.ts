// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A new name keeps everything (faz-41/01, D-387). A migration renames the tables and columns of the
 * app; the tables of the platform hold the names of objects and fields as well, as text. What stands
 * there follows here, in the same transaction: history, comments, settings, saved lists, numbers.
 */
import { humanize, LIST_PARAMS, type Field, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { renameAudit } from '../data/audit-chain.js';
import { fitQuery } from '../data/fit-query.js';
import { ruleText } from '../data/keeping.js';
import { ident, sql, unsafeRaw } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { EMAILS_AUDIT, emailRuleKey } from '../notify/emails.js';
import { appSchema, type PhysicalSchema } from '../schema/physical.js';
import { readSnapshot } from './store.js';
import { match } from './diff.js';

/** An object of today: what it was called, and its fields that were called something else. */
export interface Renamed {
  was: string;
  now: string;
  /** Old name to new one. */
  fields: Record<string, string>;
  /** The same for the fields of its tables, by the table as it is called now. */
  rows: Record<string, Record<string, string>>;
}

const any = (r: Renamed) =>
  r.was !== r.now || Object.keys(r.fields).length > 0 || Object.keys(r.rows).length > 0;

const changed = (pairs: [{ name: string }, { name: string }][]): Record<string, string> =>
  Object.fromEntries(pairs.filter(([o, n]) => o.name !== n.name).map(([o, n]) => [o.name, n.name]));

/** What the migration from `old` to `next` renames, as the plan does it. */
export function renamedIn(old: PhysicalSchema | undefined, next: PhysicalSchema): Renamed[] {
  if (!old) return [];
  const { pairs } = match(old.tables, next.tables);
  return pairs
    .filter(([, n]) => !n.parent)
    .map(([o, n]) => {
      const fields = changed(match(o.columns, n.columns).pairs);
      const rows: Renamed['rows'] = {};
      for (const [a, b] of pairs) {
        if (b.parent?.table !== n.name || !a.parent) continue;
        if (a.parent.field !== b.parent.field) fields[a.parent.field] = b.parent.field;
        const inside = changed(match(a.columns, b.columns).pairs);
        if (Object.keys(inside).length) rows[b.parent.field] = inside;
      }
      return { was: o.name, now: n.name, fields, rows };
    })
    .filter(any);
}

/**
 * What the spec still calls renamed and an earlier version of specdesk renamed already: it left
 * the rows of the platform under the old name. Done once, `sd_core.renames` tells.
 */
export async function renamedBefore(
  tx: Db,
  old: PhysicalSchema | undefined,
  model: SpecModel,
): Promise<Renamed[]> {
  if (!old) return [];
  const known = new Set(
    (
      await tx.query<{ object: string; field: string; was: string }>(
        sql`SELECT object, field, was FROM sd_core.renames WHERE app = ${model.app.name}`,
      )
    ).map((r) => `${r.object}/${r.field}/${r.was}`),
  );
  const out: Renamed[] = [];
  for (const o of model.objects) {
    const table = old.tables.find((t) => t.name === o.name);
    if (!table) continue;
    const was =
      o.renamed_from !== undefined &&
      !model.objects.some((x) => x.name === o.renamed_from) &&
      !old.tables.some((t) => t.name === o.renamed_from) &&
      !known.has(`${o.name}//${o.renamed_from}`)
        ? o.renamed_from
        : o.name;
    const fields: Record<string, string> = {};
    // One with the old name is there again: what stands under it is its own.
    const taken = (f: string) =>
      table.columns.some((c) => c.name === f) ||
      old.tables.some((t) => t.name === `${o.name}__${f}`);
    for (const f of o.fields) {
      const there =
        f.type === 'table'
          ? old.tables.some((t) => t.name === `${o.name}__${f.name}`)
          : table.columns.some((c) => c.name === f.name);
      if (
        f.renamed_from !== undefined &&
        there &&
        !taken(f.renamed_from) &&
        !o.fields.some((x) => x.name === f.renamed_from) &&
        !known.has(`${o.name}/${f.name}/${f.renamed_from}`)
      )
        fields[f.renamed_from] = f.name;
    }
    const r = { was, now: o.name, fields, rows: {} };
    if (any(r)) out.push(r);
  }
  return out;
}

/**
 * Notes what the spec calls renamed as done, whether it was done now, long ago, or never here (a new
 * database). A later object or field with an old name then keeps its own history.
 */
export async function keepRenames(tx: Db, model: SpecModel): Promise<void> {
  const said = model.objects.flatMap((o) => [
    ...(o.renamed_from ? [{ object: o.name, field: '', was: o.renamed_from }] : []),
    ...o.fields.flatMap((f) =>
      f.renamed_from ? [{ object: o.name, field: f.name, was: f.renamed_from }] : [],
    ),
  ]);
  if (said.length)
    await tx.query(sql`INSERT INTO sd_core.renames (app, object, field, was)
      SELECT ${model.app.name}, r.object, r.field, r.was
      FROM jsonb_to_recordset(${JSON.stringify(said)}::jsonb) AS r(object text, field text, was text)
      ON CONFLICT (app, object, field, was) DO NOTHING`);
}

/**
 * Tables with the name of an object in `object`; `key` is what stands there once for each object.
 * A row an object that has gone left under the new name makes room.
 */
const TABLES: Record<string, readonly string[]> = {
  saved_filters: ['tenant_id', 'user_id', 'lower(name)'],
  notifications: [],
  comments: [],
  assignments: [],
  proposals: [],
  list_defaults: ['tenant_id', 'user_id'],
  report_mails: ['tenant_id', 'user_id', 'view', 'query'],
  repeats: ['tenant_id', 'record_id'],
  approvals: ['tenant_id', 'record_id', 'transition', 'user_id'],
  calendar_feeds: [],
  imports: [],
  reminders: ['tenant_id', 'record_id', 'name'],
  sendings: [],
  keeping: ['tenant_id'],
  email_rules: ['tenant_id', 'name'],
  watches: ['tenant_id', 'view', 'measure', 'key', '(closed_at IS NULL)'],
  signal_silence: ['tenant_id', 'record_id'],
  old_names: ['field', 'name'],
  renames: ['field', 'was'],
};

/** Those that say what there is of an object, not what it was called. */
export const NAMED_TABLES = Object.keys(TABLES).filter((t) => t !== 'old_names' && t !== 'renames');

/** Every column of the platform that holds the name of an object or a field; a test asks it. */
export const NAMED_COLUMNS: ReadonlySet<string> = new Set([
  ...[...Object.keys(TABLES), 'audit', 'audit_heads'].map((t) => `sd_core.${t}.object`),
  'sd_core.audit.changes',
  'sd_core.proposals.values',
  'sd_core.saved_filters.query',
  'sd_core.saved_filters.columns',
  'sd_core.report_mails.query',
  'sd_core.calendar_feeds.query',
  'sd_core.notifications.link',
  'sd_core.notifications.words',
  'sd_core.repeats.skip',
  'sd_core.keeping.rule',
  'sd_core.email_rules.rule',
  'sd_core.watches.measure',
  'sd_core.history_checks.found',
  'sd_core.tokens.objects',
  'sd_core.old_names.field',
  'sd_core.renames.field',
  'sd_core.renames.was',
  'sd_meta.series.key',
]);

function merged(all: readonly Renamed[]): Renamed[] {
  // One object may be renamed long ago and have a field renamed now.
  return [...new Set(all.map((r) => r.now))].map((now): Renamed => {
    const of = all.filter((r) => r.now === now);
    return {
      was: of.find((r) => r.was !== now)?.was ?? now,
      now,
      fields: Object.assign({}, ...of.map((r) => r.fields)) as Renamed['fields'],
      rows: Object.assign({}, ...of.map((r) => r.rows)) as Renamed['rows'],
    };
  });
}

/** Moves what the platform keeps under the old names; the records themselves have moved. */
export async function moveNames(tx: Db, model: SpecModel, all: readonly Renamed[]): Promise<void> {
  if (!all.length) return;
  const list = merged(all);
  const app = model.app.name;
  const T = (name: string) => ident('sd_core', name);
  for (const r of list) {
    await renameAudit(tx, app, r);
    if (r.was !== r.now) {
      for (const [t, key] of Object.entries(TABLES)) {
        if (key.length)
          await tx.query(sql`DELETE FROM ${T(t)} n USING ${T(t)} o
            WHERE n.app = ${app} AND n.object = ${r.now} AND o.app = ${app} AND o.object = ${r.was}
              AND ${unsafeRaw(
                key
                  .map((k) =>
                    k === 'lower(name)'
                      ? 'lower(n.name) = lower(o.name)'
                      : k === '(closed_at IS NULL)'
                        ? 'n.closed_at IS NULL AND o.closed_at IS NULL'
                        : `n.${k} = o.${k}`,
                  )
                  .join(' AND '),
              )}`);
        await tx.query(
          sql`UPDATE ${T(t)} SET object = ${r.now} WHERE app = ${app} AND object = ${r.was}`,
        );
      }
      await tx.query(sql`UPDATE sd_core.notifications
        SET link = ${`/${r.now}`} || substr(link, ${r.was.length + 2}::int)
        WHERE app = ${app} AND (link = ${`/${r.was}`} OR starts_with(link, ${`/${r.was}/`}))`);
      await moveShared(tx, app, r);
      // Who turned a rule on, by the object it is for.
      const same = (object: string) => ({ was: object, now: object });
      await renameAudit(tx, app, { ...same('_keeping'), fields: { [r.was]: r.now } });
      const emails = model.objects.find((o) => o.name === r.now)?.emails ?? [];
      await renameAudit(tx, app, {
        ...same(EMAILS_AUDIT),
        fields: Object.fromEntries(emails.map((e) => [`${r.was}.${e.name}`, `${r.now}.${e.name}`])),
      });
    }
    // Options of the rows of a table are noted under `<table>.<field>`.
    for (const { field } of await tx.query<{ field: string }>(sql`SELECT DISTINCT field
      FROM sd_core.old_names WHERE app = ${app} AND object = ${r.now}
        AND strpos(field, '.') > 0`)) {
      const [t, f] = field.split('.') as [string, string];
      const table = own(r.fields, t) ?? t;
      const now = `${table}.${own(r.rows[table] ?? {}, f) ?? f}`;
      if (now === field) continue;
      const mine = sql`app = ${app} AND object = ${r.now}`;
      await tx.query(sql`DELETE FROM sd_core.old_names n WHERE ${mine} AND field = ${now}
        AND EXISTS (SELECT 1 FROM sd_core.old_names o WHERE o.app = n.app AND o.object = n.object
          AND o.field = ${field} AND o.name = n.name)`);
      await tx.query(sql`UPDATE sd_core.old_names SET field = ${now}
        WHERE ${mine} AND field = ${field}`);
    }
    for (const [was, now] of Object.entries(r.fields)) {
      for (const [t, key] of [
        ['old_names', 'name'],
        ['renames', 'was'],
      ] as const) {
        await tx.query(sql`DELETE FROM ${T(t)} n USING ${T(t)} o WHERE n.app = ${app}
          AND n.object = ${r.now} AND n.field = ${now} AND o.app = ${app} AND o.object = ${r.now}
          AND o.field = ${was} AND n.${unsafeRaw(key)} = o.${unsafeRaw(key)}`);
        await tx.query(sql`UPDATE ${T(t)} SET field = ${now}
          WHERE app = ${app} AND object = ${r.now} AND field = ${was}`);
      }
      await tx.query(sql`UPDATE sd_core.repeats SET skip = array_replace(skip, ${was}, ${now})
        WHERE app = ${app} AND object = ${r.now} AND ${was} = ANY(skip)`);
    }
    const said = [
      ...(r.was === r.now ? [] : [{ field: '', was: r.was, now: r.now }]),
      ...Object.entries(r.fields).map(([was, now]) => ({ field: now, was, now })),
    ];
    for (const s of said) {
      await tx.query(sql`INSERT INTO sd_core.renames AS n (app, object, field, was)
        VALUES (${app}, ${r.now}, ${s.field}, ${s.was})
        ON CONFLICT (app, object, field, was) DO UPDATE SET at = excluded.at`);
      // It has a name back that it had before.
      await tx.query(sql`DELETE FROM sd_core.renames
        WHERE app = ${app} AND object = ${r.now} AND field = ${s.field} AND was = ${s.now}`);
    }
  }
  await moveInside(tx, model, list);
  await moveRules(tx, model, list);
}

/** What has the name of an object without the one of its app. */
async function moveShared(tx: Db, app: string, r: Renamed): Promise<void> {
  const [other] = await tx.query(sql`SELECT 1 FROM sd_meta.schema_snapshot s,
      jsonb_array_elements(s.snapshot -> 'tables') t
    WHERE s.schema_name <> ${appSchema(app)} AND t ->> 'name' IN (${r.was}, ${r.now}) LIMIT 1`);
  // The numbers go on: from the start again they would be those of other records.
  const from = r.was.length + 1;
  const old = sql`starts_with(key, ${`${r.was}:`})`;
  await tx.query(sql`INSERT INTO sd_meta.series AS n (tenant_id, key, value)
    SELECT tenant_id, ${r.now} || substr(key, ${from}::int), value FROM sd_meta.series WHERE ${old}
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = greatest(n.value, excluded.value)`);
  // Another app of this database has an object with that name: its numbers and the limits of keys
  // are its own as well. A key never may more than before.
  if (other) return;
  await tx.query(sql`DELETE FROM sd_meta.series WHERE ${old}`);
  for (const t of await tx.query<{ id: string; objects: Record<string, string[]> }>(sql`
    SELECT id, objects FROM sd_core.tokens WHERE objects::text LIKE ${`%"${r.was}"%`}`)) {
    const next = Object.fromEntries(
      Object.entries(t.objects).map(([k, names]) => [
        k,
        [...new Set(names.map((n) => (n === r.was ? r.now : n)))],
      ]),
    );
    await tx.query(
      sql`UPDATE sd_core.tokens SET objects = ${JSON.stringify(next)}::jsonb WHERE id = ${t.id}`,
    );
  }
}

/** Paths and queries with the names of now; `object` is the one of now. */
function renamer(model: SpecModel, list: readonly Renamed[]) {
  const byNow = new Map(list.map((r) => [r.now, r]));
  const objects = new Map(model.objects.map((o) => [o.name, o]));
  const path = (object: string, text: string): string => {
    let at: ObjectDef | undefined = objects.get(object);
    return text
      .split('.')
      .map((part) => {
        const name = own(byNow.get(at?.name ?? '')?.fields, part) ?? part;
        const f: Field | undefined = at?.fields.find((x) => x.name === name);
        at = f?.type === 'link' ? objects.get(f.to ?? '') : undefined;
        return name;
      })
      .join('.');
  };
  const query = (object: string, text: string): string => {
    const out = new URLSearchParams();
    const params = new Set<string>([...LIST_PARAMS, ...NAMING_PARAMS]);
    for (const [key, value] of new URLSearchParams(text)) {
      const m = /^([a-z][a-z0-9_.]*)(\[[a-z]*\])?$/.exec(key);
      const isField = objects.get(object)?.fields.some((f) => f.name === path(object, key));
      if (m && (isField || !params.has(key))) out.append(path(object, m[1]!) + (m[2] ?? ''), value);
      else if (NAMING_PARAMS.has(key))
        out.append(
          key,
          value.replace(/[a-z][a-z0-9_.]*/g, (name, i: number) =>
            value[i - 1] === ':' ? name : path(object, name),
          ),
        );
      else out.append(key, value);
    }
    return out.toString();
  };
  return { path, query };
}

/** Names inside of lists, addresses and texts, also behind a link: `customer.name`. */
async function moveInside(tx: Db, model: SpecModel, list: readonly Renamed[]): Promise<void> {
  const app = model.app.name;
  const { path, query } = renamer(model, list);
  const olds = list.flatMap((r) => Object.keys(r.fields));
  if (olds.length) {
    for (const t of ['saved_filters', 'report_mails', 'calendar_feeds'])
      for (const r of await tx.query<{ id: string; object: string; query: string }>(
        sql`SELECT id, object, query FROM ${ident('sd_core', t)} WHERE app = ${app} AND query <> ''`,
      )) {
        const next = query(r.object, r.query);
        if (next !== query0(r.query))
          await tx.query(sql`UPDATE ${ident('sd_core', t)} SET query = ${next} WHERE id = ${r.id}`);
      }
    for (const r of await tx.query<{ id: string; object: string; columns: { field: string }[] }>(
      sql`SELECT id, object, columns FROM sd_core.saved_filters
        WHERE app = ${app} AND jsonb_typeof(columns) = 'array'`,
    )) {
      const next = r.columns.map((c) => ({ ...c, field: path(r.object, c.field) }));
      if (next.some((c, i) => c.field !== r.columns[i]!.field))
        await tx.query(sql`UPDATE sd_core.saved_filters SET columns = ${JSON.stringify(next)}::jsonb
          WHERE id = ${r.id}`);
    }
    // Titles of notices are made of the fields they name.
    const holds = sql`(${olds}::text[])`;
    for (const r of await tx.query<{ id: string; object: string; words: Words }>(sql`
      SELECT id, object, words FROM sd_core.notifications WHERE app = ${app} AND words IS NOT NULL
        AND EXISTS (SELECT 1 FROM unnest(${holds}) o WHERE position(o in words::text) > 0)`)) {
      const keys = <V>(of: Record<string, V>) =>
        Object.fromEntries(Object.entries(of).map(([k, v]) => [path(r.object, k), v]));
      const w = r.words;
      const next: Words = {
        ...w,
        text: Object.fromEntries(
          Object.entries(w.text).map(([lang, text]) => [
            lang,
            text.replace(
              /\{([a-z][a-z0-9_.]*)\}/g,
              (_m, name: string) => `{${path(r.object, name)}}`,
            ),
          ]),
        ),
        ...(w.values ? { values: keys(w.values) } : {}),
        ...(w.linked ? { linked: keys(w.linked) } : {}),
      };
      await tx.query(sql`UPDATE sd_core.notifications SET words = ${JSON.stringify(next)}::jsonb
        WHERE id = ${r.id}`);
    }
    for (const r of await tx.query<{ id: string; object: string; measure: string }>(
      sql`SELECT id, object, measure FROM sd_core.watches WHERE app = ${app}`,
    )) {
      const next = r.measure.replace(
        /:([a-z][a-z0-9_.]*)/,
        (_m, name: string) => `:${path(r.object, name)}`,
      );
      if (next !== r.measure)
        await tx.query(sql`UPDATE sd_core.watches SET measure = ${next} WHERE id = ${r.id}`);
    }
  }
  for (const r of list) {
    if (!Object.keys(r.fields).length && !Object.keys(r.rows).length) continue;
    for (const p of await tx.query<{ id: string; values: Record<string, unknown> }>(sql`
      SELECT id, "values" FROM sd_core.proposals WHERE app = ${app} AND object = ${r.now}
        AND operation NOT IN ('comment', 'send') AND "values" <> '{}'::jsonb`)) {
      const next = Object.fromEntries(
        Object.entries(p.values).map(([k, v]) => {
          const name = own(r.fields, k) ?? k;
          const inside = own(r.rows, name);
          return [name, inside && Array.isArray(v) ? v.map((x) => renameKeys(x, inside)) : v];
        }),
      );
      await tx.query(sql`UPDATE sd_core.proposals SET "values" = ${JSON.stringify(next)}::jsonb
        WHERE id = ${p.id}`);
    }
  }
  const moved = new Map(list.filter((r) => r.was !== r.now).map((r) => [r.was, r.now]));
  if (moved.size)
    for (const c of await tx.query<{ tenant_id: string; found: { object: string }[] }>(sql`
      SELECT tenant_id, found FROM sd_core.history_checks WHERE app = ${app} AND misfits > 0`))
      await tx.query(
        sql`UPDATE sd_core.history_checks SET found = ${JSON.stringify(
          c.found.map((f) => ({ ...f, object: moved.get(f.object) ?? f.object })),
        )}::jsonb WHERE tenant_id = ${c.tenant_id} AND app = ${app}`,
      );
}

type Words = {
  text: Record<string, string>;
  values?: Record<string, unknown>;
  linked?: Record<string, string>;
};

/** Parameters of lists and reports whose value names fields. */
const NAMING_PARAMS = new Set([
  ...['sort', '_group', '_totals', '_stack', '_across', '_reached', '_points'],
  ...['group', 'sum', 'avg', 'min', 'max'],
]);
const query0 = (text: string) => new URLSearchParams(text).toString();
const own = <T>(of: Record<string, T> | undefined, name: string): T | undefined =>
  of && Object.hasOwn(of, name) ? of[name] : undefined;
const renameKeys = (row: unknown, names: Record<string, string>): unknown =>
  row && typeof row === 'object'
    ? Object.fromEntries(Object.entries(row).map(([k, v]) => [own(names, k) ?? k, v]))
    : row;

/** A text of today with the names of before, in the two ways a label may have followed its name. */
function asBefore(list: readonly Renamed[]): ((text: string) => string)[] {
  const back = new Map<string, string>();
  for (const r of list) {
    if (r.was !== r.now) back.set(r.now, r.was);
    for (const [was, now] of Object.entries(r.fields)) back.set(now, was);
  }
  if (!back.size) return [];
  const names = [...back.keys()].sort((a, b) => b.length - a.length).join('|');
  const swap = (text: string) =>
    text.replace(new RegExp(`(?<![a-z0-9_])(?:${names})(?![a-z0-9_])`, 'g'), (n) => back.get(n)!);
  const labels = (text: string) =>
    [...back].reduce((t, [n, o]) => t.replaceAll(`"${humanize(n)}"`, `"${humanize(o)}"`), text);
  return [swap, (text: string) => labels(swap(text))];
}

/**
 * An admin turned on a rule as it read then (keeping times, emails), and a rule that changes stops.
 * One that is the same but for the names stays on: with the old names in place of the new ones it
 * is, letter for letter, what was turned on.
 */
async function moveRules(tx: Db, model: SpecModel, list: readonly Renamed[]): Promise<void> {
  const app = model.app.name;
  const before = asBefore(list);
  if (!before.length) return;
  for (const def of model.objects) {
    if (def.keep) {
      const rule = ruleText(def.keep);
      await tx.query(sql`UPDATE sd_core.keeping SET rule = ${rule} WHERE app = ${app}
        AND object = ${def.name} AND rule = ANY(${before.map((f) => f(rule))}::text[])`);
    }
    for (const e of def.emails ?? []) {
      const olds = before.map((f) => emailRuleKey(model, def.name, e, f));
      await tx.query(sql`UPDATE sd_core.email_rules SET rule = ${emailRuleKey(model, def.name, e)}
        WHERE app = ${app} AND object = ${def.name} AND name = ${e.name}
          AND rule = ANY(${olds}::text[])`);
    }
  }
}

/** A rule an admin turned on that this spec stops: it reads another way now, or has gone. */
export interface StoppedRule {
  kind: 'email' | 'keeping';
  object: string;
  /** Of an email. */
  name?: string;
  /** Organisations it was on in. */
  tenants: number;
  gone: boolean;
}

/** The rules that are off with `model`; asked before its migration or after it. */
export async function stoppedRules(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
  tenantId?: string,
): Promise<StoppedRule[]> {
  const old = await readSnapshot(db, next.schema);
  const [there] = await db.query<{ ok: boolean }>(
    sql`SELECT to_regclass('sd_core.email_rules') IS NOT NULL
      AND to_regclass('sd_core.renames') IS NOT NULL AS ok`,
  );
  if (!there!.ok) return [];
  const list = merged([...(await renamedBefore(db, old, model)), ...renamedIn(old, next)]);
  const before = asBefore(list);
  const now = (object: string) =>
    model.objects.find((o) => o.name === (list.find((r) => r.was === object)?.now ?? object));
  const own = tenantId ? sql` AND tenant_id = ${tenantId}` : sql``;
  const rows = await db.query<{
    kind: StoppedRule['kind'];
    object: string;
    name: string | null;
    rule: string;
    n: number;
  }>(sql`
    SELECT 'email' AS kind, object, name, rule, count(*)::int AS n FROM sd_core.email_rules
      WHERE app = ${model.app.name}${own} GROUP BY object, name, rule
    UNION ALL
    SELECT 'keeping', object, NULL, rule, count(*)::int FROM sd_core.keeping
      WHERE app = ${model.app.name}${own} GROUP BY object, rule
    ORDER BY 1, 2, 3, 4`);
  const out = new Map<string, StoppedRule>();
  for (const r of rows) {
    const def = now(r.object);
    const object = def?.name ?? r.object;
    let fits: string[] | undefined;
    if (r.kind === 'email') {
      const e = def?.emails?.find((x) => x.name === r.name);
      if (e) fits = [undefined, ...before].map((f) => emailRuleKey(model, object, e, f));
    } else if (def?.keep) {
      const rule = ruleText(def.keep);
      fits = [rule, ...before.map((f) => f(rule))];
    }
    if (fits?.includes(r.rule)) continue;
    const key = `${r.kind}/${object}/${r.name ?? ''}`;
    const name = r.name === null ? {} : { name: r.name };
    const one = out.get(key) ?? { kind: r.kind, object, ...name, tenants: 0, gone: !fits };
    one.tenants += r.n;
    out.set(key, one);
  }
  return [...out.values()];
}

/** What people saved that names a field or an option the spec does not have any more (D-394). */
export interface StrandedSaved {
  object: string;
  /** `state=open`; `size[gt]` of a field that has gone: what people looked for stays theirs. */
  condition: string;
  lists: number;
  mails: number;
  calendars: number;
}

/** Asked before the migration to `model` or after it. */
export async function strandedSaved(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
  tenantId?: string,
): Promise<StrandedSaved[]> {
  const old = await readSnapshot(db, next.schema);
  const [there] = await db.query<{ ok: boolean }>(
    sql`SELECT to_regclass('sd_core.calendar_feeds') IS NOT NULL
      AND to_regclass('sd_core.renames') IS NOT NULL AS ok`,
  );
  if (!there!.ok) return [];
  const list = merged([...(await renamedBefore(db, old, model)), ...renamedIn(old, next)]);
  const { query } = renamer(model, list);
  const own = tenantId ? sql` AND tenant_id = ${tenantId}` : sql``;
  const out = new Map<string, StrandedSaved>();
  for (const [table, kind] of [
    ['saved_filters', 'lists'],
    ['report_mails', 'mails'],
    ['calendar_feeds', 'calendars'],
  ] as const)
    for (const r of await db.query<{ object: string; query: string }>(sql`SELECT object, query
      FROM ${ident('sd_core', table)} WHERE app = ${model.app.name} AND query <> ''${own}`)) {
      const has = model.objects.some((o) => o.name === r.object);
      const object = has ? r.object : (list.find((x) => x.was === r.object)?.now ?? r.object);
      const def = model.objects.find((o) => o.name === object);
      const mail = kind === 'mails';
      for (const lost of fitQuery(model, object, query(object, r.query), {}, mail).gone) {
        const by = lost.split('=', 1)[0]!;
        const known = def?.fields.some((f) => f.name === by.split(/[.[]/, 1)[0]);
        const condition = known ? lost : by;
        const key = `${object}?${condition}`;
        const one = out.get(key) ?? { object, condition, lists: 0, mails: 0, calendars: 0 };
        one[kind]++;
        out.set(key, one);
      }
    }
  return [...out.values()].sort((a, b) =>
    `${a.object}?${a.condition}`.localeCompare(`${b.object}?${b.condition}`),
  );
}
