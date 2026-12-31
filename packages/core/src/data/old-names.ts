// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What steps and options were called (faz-38/05b, D-371). A migration notes the labels of the spec;
 * the history says one that has gone since by its last label, not by its name in the files.
 */
import { humanize, type I18nText, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

/** Labels of what an entry of the history names and the spec does not have any more. */
export interface OldNames {
  transition?: I18nText;
  /** Field (`<table>.<field>` of a row) → value → label. */
  options?: Record<string, Record<string, I18nText>>;
}

/** Fields with options, those of tables as `<table>.<field>`. */
const choicesOf = (def: ObjectDef) =>
  def.fields.flatMap((f) => [
    ...(f.options ? [{ path: f.name, table: undefined, name: f.name, options: f.options }] : []),
    ...(f.fields ?? []).flatMap((c) =>
      c.options
        ? [{ path: `${f.name}.${c.name}`, table: f.name, name: c.name, options: c.options }]
        : [],
    ),
  ]);

/** The rows a change or a proposal tells of, both sides of a changed one. */
const rowsIn = (e: Entry, table: string): Record<string, unknown>[] =>
  [own(e.changes, table)?.[2], own(e.values, table)]
    .flat()
    .flatMap((l) => (l && typeof l === 'object' ? [l as Record<string, unknown>] : []))
    .flatMap((l) => ('was' in l || 'is' in l ? [l['was'], l['is']] : [l]))
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);

/** Notes the labels of this spec; those of what is not in it stay as they are. */
export async function keepNames(db: Db, model: SpecModel): Promise<void> {
  const rows = model.objects.flatMap((o) => [
    ...(o.workflow?.transitions ?? []).map((t) => ({
      object: o.name,
      field: '',
      name: t.name,
      label: t.label,
    })),
    ...choicesOf(o).flatMap(({ path, options }) =>
      options.map((x) => ({ object: o.name, field: path, name: x.value, label: x.label })),
    ),
  ]);
  const insert = (some: typeof rows) => sql`
    INSERT INTO sd_core.old_names AS n (app, object, field, name, label)
    SELECT ${model.app.name}, r.object, r.field, r.name, r.label
    FROM jsonb_to_recordset(${JSON.stringify(some)}::jsonb)
      AS r(object text, field text, name text, label jsonb)
    ON CONFLICT (app, object, field, name)`;
  // One the platform made of the name says less than the last a person wrote.
  const byHand = (r: (typeof rows)[number]) =>
    Object.values(r.label).some((l) => l !== humanize(r.name));
  const [said, made] = [rows.filter(byHand), rows.filter((r) => !byHand(r))];
  if (said.length)
    await db.query(sql`${insert(said)} DO UPDATE SET label = excluded.label
      WHERE n.label <> excluded.label`);
  if (made.length) await db.query(sql`${insert(made)} DO NOTHING`);
}

/** A field may be named like something every object has, such as `constructor`. */
const own = <T>(of: Record<string, T> | undefined, name: string): T | undefined =>
  of && Object.hasOwn(of, name) ? of[name] : undefined;
const bare = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

interface Entry {
  transition?: string;
  changes?: Record<string, readonly unknown[]>;
  /** Values of a proposal. */
  values?: Record<string, unknown>;
}

/** For each entry the labels of what has gone; undefined where the spec knows everything. */
export async function oldNames(
  db: Db,
  app: string,
  def: ObjectDef,
  entries: readonly Entry[],
): Promise<(OldNames | undefined)[]> {
  const steps = new Set(def.workflow?.transitions.map((t) => t.name));
  const choices = choicesOf(def);
  const gone = entries.map((e) => {
    const options = choices.flatMap((f) => {
      const known = new Set(f.options.map((x) => x.value));
      const values =
        f.table === undefined
          ? [...(own(e.changes, f.name) ?? []), own(e.values, f.name)]
          : rowsIn(e, f.table).map((r) => own(r, f.name));
      return values
        .flat()
        .filter((v): v is string => typeof v === 'string' && v !== '' && !known.has(v))
        .map((name) => ({ field: f.path, name }));
    });
    const step = e.transition !== undefined && !steps.has(e.transition) ? e.transition : undefined;
    return [...(step === undefined ? [] : [{ field: '', name: step }]), ...options];
  });
  if (!gone.some((g) => g.length)) return entries.map(() => undefined);
  const rows = await db.query<{ field: string; name: string; label: I18nText }>(sql`
    SELECT field, name, label FROM sd_core.old_names
    WHERE app = ${app} AND object = ${def.name}
      AND name = ANY(${[...new Set(gone.flat().map((g) => g.name))]}::text[])`);
  return gone.map((list) => {
    const out: OldNames = {};
    for (const g of list) {
      const label = rows.find((r) => r.field === g.field && r.name === g.name)?.label;
      if (!label) continue;
      if (g.field === '') out.transition = label;
      else ((out.options ??= bare())[g.field] ??= bare())[g.name] = label;
    }
    return Object.keys(out).length ? out : undefined;
  });
}
