// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records that belong to the one of a form (`belongs`), typed in rows on its page and saved with it
 * (faz-47/02b). To the form they are a table field named `_<object>`, which no spec can name so.
 */
import {
  access,
  allows,
  can,
  currentParts,
  isLocked,
  isReplaced,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import type { ApiIssue, DataSource, DocLike } from './source.js';
import { defaultColumns, findView, objectDef, type ViewOptions } from './views.js';

/** More rows than these stay a list with pages of their own. */
export const PART_ROWS = 100;

type Row = Record<string, unknown>;

/** The object of a table field that stands for records; undefined for a real one. */
export const partOf = (field: string): string | undefined =>
  field.startsWith('_') ? field.slice(1) : undefined;

const typeable = (f: Field) => !f.readonly && f.computed === undefined && !f.rollup && !f.hidden;
/** What no cell can take. */
const TOO_BIG = new Set<Field['type']>(['table', 'attachment']);

/** The link of a part to the object of the form. */
const linkOf = (def: ObjectDef, object: string) =>
  def.fields.find((f) => f.belongs && f.to === object);

function partField(
  def: ObjectDef,
  object: string,
  columns: readonly string[] | undefined,
): Field | undefined {
  const link = linkOf(def, object);
  // Amounts of the rows would stand in the currency of the record above.
  if (!link || def.currency) return undefined;
  const mine = def.fields.filter((f) => f !== link && f.type !== 'table');
  const needed = def.fields.filter(
    (f) =>
      f !== link && f.required && typeable(f) && f.default === undefined && f.worked === undefined,
  );
  if (needed.some((f) => TOO_BIG.has(f.type))) return undefined;
  const names = new Set([...(columns ?? defaultColumns(def)), ...needed.map((f) => f.name)]);
  const shown = [...names].flatMap((n) => mine.find((f) => f.name === n && !f.hidden) ?? []);
  if (!shown.some((f) => typeable(f) && !TOO_BIG.has(f.type))) return undefined;
  return {
    name: `_${def.name}`,
    type: 'table',
    label: def.label,
    required: false,
    readonly: false,
    hidden: false,
    unique: false,
    fields: [
      ...shown,
      // What the formulas of a row read, and what a new one starts with.
      ...mine.filter((f) => !shown.includes(f)).map((f) => ({ ...f, hidden: true })),
    ],
  } as Field;
}

const made = new WeakMap<SpecModel, Map<string, SpecModel>>();

/** The model with the parts that the form of `object` can be typed with as its table fields. */
export function withParts(
  model: SpecModel,
  object: string,
  roles: readonly string[] | undefined,
): SpecModel {
  const view = findView(model, object, 'form');
  const related = (view?.type === 'form' ? view.related : undefined) ?? [];
  const key = JSON.stringify([object, roles]);
  const known = made.get(model)?.get(key);
  if (known) return known;
  const fields = related.flatMap((r) => {
    const def = model.objects.find((o) => o.name === r.object);
    if (!def || r.match !== undefined || linkOf(def, object)?.name !== r.link_field) return [];
    const may = (op: 'read' | 'create' | 'update') => can(def, roles, op);
    if (!may('read') || !(may('create') || may('update'))) return [];
    return partField(def, object, r.columns) ?? [];
  });
  const out = fields.length
    ? {
        ...model,
        objects: model.objects.map((o) =>
          o.name === object ? { ...o, fields: [...o.fields, ...fields] } : o,
        ),
      }
    : model;
  if (!made.has(model)) made.set(model, new Map());
  made.get(model)!.set(key, out);
  return out;
}

/** The rows of each part of a record; a part is left out when there are too many or no answer. */
export async function loadParts(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
): Promise<Record<string, Row[]>> {
  const view = findView(model, object, 'form');
  const parts = objectDef(model, object).fields.filter((f) => partOf(f.name) !== undefined);
  const out: Record<string, Row[]> = {};
  await Promise.all(
    parts.map(async (f) => {
      const def = objectDef(model, partOf(f.name)!);
      const link = linkOf(def, object)!.name;
      const sort =
        (view?.type === 'form' && view.related?.find((r) => r.object === def.name)?.sort) ||
        'created_at';
      const q = `${currentParts(def, `${link}=${encodeURIComponent(id)}`)}&sort=${sort}&limit=${PART_ROWS}`;
      const page = await source.list(def.name, q).catch(() => undefined);
      if (page && page.total <= page.rows.length) out[f.name] = page.rows;
    }),
  );
  return out;
}

/** What may be done with a row: a new one is free, a stored one as its own rights and state say. */
export function rowRights(
  def: ObjectDef,
  row: Row,
  o: ViewOptions,
): { fixed?: true; stays?: true } {
  if (row['version'] === undefined) return {};
  const may = (op: 'update' | 'delete') =>
    !isLocked(def, row) &&
    !isReplaced(row) &&
    allows(def, access(def, o.roles, op), row, {
      userId: o.userId,
      now: o.now,
      assumeLinked: true,
    });
  return { ...(may('update') ? {} : { fixed: true }), ...(may('delete') ? {} : { stays: true }) };
}

export interface PartChanges {
  /** What is sent for the part. */
  rows: Row[];
  /** The row on the screen that each of them is; undefined for one that was taken away. */
  at: (number | undefined)[];
}

/**
 * What was done to the rows of a part: `shown` as they stand on the screen, with what is worked
 * out; `typed` only what was typed; `was` as they are stored. A new row nobody typed in is no row.
 */
export function partChanges(
  field: Field,
  shown: readonly Row[],
  typed: readonly Row[],
  was: readonly Row[],
  fresh: Row,
  toApi: (type: Field['type'], v: unknown) => unknown,
): PartChanges {
  const cols = (field.fields ?? []).filter((c) => typeable(c) && !TOO_BIG.has(c.type));
  const out: PartChanges = { rows: [], at: [] };
  const put = (row: Row, at: number | undefined) => {
    out.rows.push(row);
    out.at.push(at);
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  typed.forEach((r, i) => {
    const old = r['version'] === undefined ? undefined : was.find((w) => w['id'] === r['id']);
    const row: Row = { id: r['id'] };
    if (!old) {
      const touched = cols.some(
        (c) => !same(toApi(c.type, r[c.name]), toApi(c.type, fresh[c.name])),
      );
      const last = i === typed.length - 1;
      const lacks = cols.some((c) => c.required && same(toApi(c.type, r[c.name]), null));
      if (!touched && (last || lacks)) return;
      for (const c of cols) {
        const v = toApi(c.type, r[c.name]);
        if (v !== null) row[c.name] = v;
      }
      put(row, i);
      return;
    }
    let changed = false;
    for (const c of cols) {
      // A value worked out again that says the same was not changed by anybody.
      if (same(r[c.name], old[c.name]) || same(shown[i]?.[c.name], old[c.name])) continue;
      row[c.name] = toApi(c.type, r[c.name]);
      changed = true;
    }
    if (changed) put({ ...row, version: old['version'] }, i);
  });
  for (const w of was)
    if (!typed.some((r) => r['id'] === w['id']))
      put({ id: w['id'], version: w['version'], _delete: true }, undefined);
  return out;
}

/** What the server says of `line[1].text`, at the row it stands in: `job._line[3].text`. */
export function partIssues(
  object: string,
  issues: readonly ApiIssue[],
  sent: Readonly<Record<string, PartChanges>>,
): ApiIssue[] {
  return issues.map((i) => {
    const m = /^(\w+)\[(\d+)\](.*)$/.exec(i.target);
    const at = m && sent[m[1]!]?.at[Number(m[2])];
    return m && sent[m[1]!]
      ? { ...i, target: `${object}._${m[1]}${at === undefined ? '' : `[${at}]${m[3]}`}` }
      : i;
  });
}

/** The stored parts of a record next to an answer that has none. */
export const keepParts = (doc: DocLike, before: DocLike | undefined): DocLike => ({
  ...Object.fromEntries(
    Object.entries(before ?? {}).filter(([k, v]) => partOf(k) !== undefined && Array.isArray(v)),
  ),
  ...doc,
});
