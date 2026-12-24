// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  isFileRef,
  modelFor,
  zonedIso,
  type Field,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { DataError } from './errors.js';
import { LIST_LIMIT, type ListQuery } from './query.js';
import type { Ctx, Doc, RecordService } from './records.js';

export const EXPORT_FORMATS = ['csv', 'json'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportOptions {
  format: ExportFormat;
  /** Field names to write, in order; default every exportable field. */
  columns?: string[];
  /** CSV header row: field labels in `lang` (default) or field names. */
  headers?: 'labels' | 'names';
  /** Label language (falls back to English). */
  lang?: string;
  /** Rows per database read (default and max: the list limit). */
  batch?: number;
}

/** Fields that can be exported: not child tables, not hidden. */
export function exportFields(def: ObjectDef): Field[] {
  return def.fields.filter((f) => f.type !== 'table' && !f.hidden);
}

/** CSV cell: quoted when needed; text that a spreadsheet would run as a formula gets a `'`. */
function csvCell(v: string, text: boolean): string {
  const safe = text && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const TEXT_TYPES = new Set(['text', 'longtext', 'link', 'attachment', 'select', 'multiselect']);

/**
 * Writes all rows of a list query (D-105) as CSV or JSON, page by page, so a large export never
 * sits in memory. Permissions and row rules are those of `records.list`. CSV is for people: link
 * titles, select values, numbers and dates as stored (ISO), times on the app's clock
 * with their offset, file names; JSON keeps the stored
 * values (link ids, file objects) with `id` and `record_name`.
 */
export async function* exportRows(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  object: string,
  query: Omit<ListQuery, 'limit' | 'offset'>,
  opts: ExportOptions,
): AsyncGenerator<string> {
  const def = modelFor(model, ctx.roles).objects.find((o) => o.name === object);
  if (!def) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
  const all = exportFields(def);
  const fields = opts.columns
    ? opts.columns.map((c) => {
        const f = all.find((x) => x.name === c);
        if (!f)
          throw new DataError(`${object}.${c}`, 'DA002', `'${c}' cannot be exported`, {
            hint: `fields: ${all.map((x) => x.name).join(', ')}`,
          });
        return f;
      })
    : all;
  const batch = Math.min(Math.max(1, opts.batch ?? LIST_LIMIT.max), LIST_LIMIT.max);
  const lang = opts.lang ?? 'en';
  const csv = opts.format === 'csv';

  if (csv) {
    const head = [
      'record_name',
      ...fields.map((f) =>
        opts.headers === 'names' ? f.name : (f.label[lang] ?? f.label['en'] ?? f.name),
      ),
    ];
    yield '\ufeff' + head.map((h) => csvCell(h, true)).join(',') + '\r\n';
  } else yield '[';

  let first = true;
  for (let offset = 0; ; offset += batch) {
    const { rows } = await records.list(ctx, object, { ...query, limit: batch, offset });
    if (!rows.length) break;
    if (csv) {
      const titles = await linkTitles(records, model, ctx, fields, rows);
      let out = '';
      for (const r of rows) {
        const cells = [csvCell(r.record_name, true)];
        for (const f of fields)
          cells.push(csvCell(csvText(f, r[f.name], titles, def.timezone), TEXT_TYPES.has(f.type)));
        out += cells.join(',') + '\r\n';
      }
      yield out;
    } else {
      let out = '';
      for (const r of rows) {
        const o: Record<string, unknown> = { id: r.id, record_name: r.record_name };
        for (const f of fields) o[f.name] = r[f.name] ?? null;
        out += (first ? '\n' : ',\n') + JSON.stringify(o);
        first = false;
      }
      yield out;
    }
    if (rows.length < batch) break;
  }
  if (!csv) yield first ? ']\n' : '\n]\n';
}

function csvText(
  f: Field,
  v: unknown,
  titles: Map<string, string>,
  zone: string | undefined,
): string {
  if (v === null || v === undefined) return '';
  if (f.type === 'datetime') return zonedIso(new Date(v as string), zone);
  if (f.type === 'link') return titles.get(`${f.to}:${String(v)}`) ?? String(v);
  if (f.type === 'attachment')
    return (Array.isArray(v) ? v : [v])
      .filter(isFileRef)
      .map((r) => r.name)
      .join('; ');
  if (f.type === 'multiselect' && Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Titles of the records the link fields of `rows` point at (those the caller can read). */
async function linkTitles(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  fields: Field[],
  rows: Doc[],
): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const byTarget = new Map<string, Set<string>>();
  for (const f of fields)
    if (f.type === 'link' && f.to)
      for (const r of rows)
        if (typeof r[f.name] === 'string') {
          const ids = byTarget.get(f.to) ?? new Set<string>();
          ids.add(r[f.name] as string);
          byTarget.set(f.to, ids);
        }
  for (const [to, ids] of byTarget) {
    const target = model.objects.find((o) => o.name === to);
    let found: Doc[];
    try {
      found = (
        await records.list(ctx, to, {
          where: [{ field: 'id', op: 'in', value: [...ids] }],
          limit: LIST_LIMIT.max,
        })
      ).rows;
    } catch {
      continue; // no read permission on the target: ids stay
    }
    for (const d of found) {
      const tv = target?.title_field ? d[target.title_field] : undefined;
      titles.set(
        `${to}:${d.id}`,
        tv === undefined || tv === null || tv === '' ? d.record_name : String(tv),
      );
    }
  }
  return titles;
}
