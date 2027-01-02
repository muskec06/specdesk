// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  currencyOf,
  isFileRef,
  markOf,
  modelFor,
  nearOrFar,
  tooFar,
  wallClock,
  zonedIso,
  type Field,
  type ObjectDef,
  type SpecModel,
  isPercent,
  percentPlaces,
  toPercent,
} from '@specdesk/spec';
import { SHEET_ROWS_MAX, xlsxFile, type SheetCell, type SheetColumn } from '../xlsx/write.js';
import { placesOfCurrency } from './cells.js';
import { DataError } from './errors.js';
import { readFar } from './far.js';
import { LIST_LIMIT, type ListQuery } from './query.js';
import type { Ctx, Doc, RecordService } from './records.js';

export const EXPORT_FORMATS = ['csv', 'json', 'xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportOptions {
  /** `xlsx` is written by `exportXlsx`. */
  format?: Exclude<ExportFormat, 'xlsx'>;
  /** Field names to write, in order; default every exportable field. */
  columns?: string[];
  /** CSV header row: field labels in `lang` (default) or field names. */
  headers?: 'labels' | 'names';
  /** Label language (falls back to English). */
  lang?: string;
  /**
   * A table field whose rows go out too: a row of the file for each of them, with the values of its
   * record in front, and one for a record without any. JSON has them as a list in the record.
   */
  lines?: string;
  /** List view whose marks and totals an Excel file shows (D-299, D-305). */
  view?: string;
  /** Rows per database read (default and max: the list limit). */
  batch?: number;
}

/** What stands before the sums under an exported list; an import leaves that row out. */
export const TOTAL_LABELS: Record<string, string> = { en: 'Total', tr: 'Toplam' };

/** Fields that can be exported: not child tables, not hidden. */
export function exportFields(def: ObjectDef): Field[] {
  return def.fields.filter((f) => f.type !== 'table' && !f.hidden);
}

/** CSV cell: quoted when needed; text that a spreadsheet would run as a formula gets a `'`. */
export function csvCell(v: string, text: boolean): string {
  const safe = text && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const TEXT_TYPES = new Set([
  'text',
  'longtext',
  'link',
  'attachment',
  'select',
  'multiselect',
]);

/** The object as the caller's roles see it, and the fields to write. */
function chosen(
  model: SpecModel,
  ctx: Ctx,
  object: string,
  asked: string[] | undefined,
  table?: string,
): { def: ObjectDef; fields: Field[]; far: string[]; lines: Field[] } {
  const { objects } = modelFor(model, ctx.roles);
  const def = objects.find((o) => o.name === object);
  if (!def) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
  const all = def.workflow?.amend
    ? [...exportFields(def), { ...REPLACED_COLUMN, to: def.name }]
    : exportFields(def);
  const tables = def.fields.filter((f) => f.type === 'table' && !f.hidden);
  const of = tables.find((f) => f.name === table);
  if (table !== undefined && !of)
    throw new DataError(`${object}.${table}`, 'DA002', `'${table}' is no table of '${object}'`, {
      hint: `tables: ${tables.map((f) => f.name).join(', ') || 'none'}`,
    });
  // Under the name `items.qty`, as a report has it: `qty` may be a field of the record too.
  const every = (of?.fields ?? [])
    .filter((f) => !f.hidden)
    .map((f): Field => ({ ...f, name: `${table!}.${f.name}`, label: under(of!, f) }));
  const mine = (c: string) => of !== undefined && c.startsWith(`${table!}.`);
  const lines = asked?.some(mine)
    ? asked.filter(mine).map((c) => {
        const f = every.find((x) => x.name === c);
        if (!f)
          throw new DataError(`${object}.${c}`, 'DA002', `'${c}' cannot be exported`, {
            hint: `fields: ${every.map((x) => x.name).join(', ')}`,
          });
        return f;
      })
    : every;
  // The name of the record goes in front of every row anyway.
  const columns = asked?.filter((c) => !mine(c) && c !== 'record_name');
  const fields = columns
    ? columns.map((c) => {
        if (c === 'id' && !all.some((x) => x.name === c)) return ID_COLUMN;
        // What a list shows over links (`session.course.name`) goes out with it.
        const f = tooFar(c)
          ? undefined
          : c.includes('.')
            ? nearOrFar(objects, def, c)
            : all.find((x) => x.name === c);
        if (!f || f.hidden || (c.includes('.') && ['table', 'attachment'].includes(f.type)))
          throw new DataError(`${object}.${c}`, 'DA002', `'${c}' cannot be exported`, {
            hint: `fields: ${all.map((x) => x.name).join(', ')}`,
          });
        return f;
      })
    : all;
  return {
    def,
    fields,
    far: fields.flatMap((f) => (f.name.includes('.') ? [f.name] : [])),
    lines,
  };
}

/** The id of the record, for a program that reads the file; an import skips it. */
const ID_COLUMN: Field = {
  name: 'id',
  type: 'text',
  label: { en: 'ID', tr: 'ID' },
  required: false,
  readonly: true,
  hidden: false,
  unique: true,
  index: false,
};

/** What stands for a link whose record the reader may not open. */
export const UNOPENED = '—';

/** Which record took the place of a corrected one: without it both would count. An import skips it. */
export const REPLACED_COLUMN: Field = {
  ...ID_COLUMN,
  name: 'replaced_by',
  type: 'link',
  label: { en: 'Replaced by', tr: 'Yerine geçen kayıt' },
  unique: false,
};

/** `Lines: Quantity`, in each language that has both. */
const under = (table: Field, f: Field): Field['label'] =>
  Object.fromEntries(
    Object.keys({ ...table.label, ...f.label }).map((lang) => {
      const of = (x: Field) => x.label[lang] ?? x.label['en'] ?? x.name;
      return [lang, `${of(table)}: ${of(f)}`];
    }),
  );

/** Each record as often as it has rows in `table`, with one of them; one without rows once. */
async function unrolled(
  records: RecordService,
  ctx: Ctx,
  object: string,
  table: string | undefined,
  rows: Doc[],
): Promise<Doc[]> {
  if (table === undefined) return rows;
  const lines = await records.lines(
    ctx,
    object,
    table,
    rows.map((r) => r.id),
  );
  return rows.flatMap((r) =>
    (lines.get(r.id) ?? [{}]).map((line) => ({
      ...r,
      ...Object.fromEntries(Object.entries(line).map(([k, v]) => [`${table}.${k}`, v])),
    })),
  );
}

const heading = (f: Field, o: Pick<ExportOptions, 'headers' | 'lang'>): string =>
  o.headers === 'names' ? f.name : (f.label[o.lang ?? 'en'] ?? f.label['en'] ?? f.name);

/** Over the first column, the name of the record; an import knows it again. */
export const RECORD_HEADING: Record<string, string> = { en: 'Record', tr: 'Kayıt' };
const recordHeading = (fields: Field[], o: Pick<ExportOptions, 'headers' | 'lang'>): string => {
  const own = RECORD_HEADING[o.lang ?? 'en'] ?? RECORD_HEADING['en']!;
  // A field of that name would be taken for it.
  return o.headers === 'names' || fields.some((f) => Object.values(f.label).includes(own))
    ? 'record_name'
    : own;
};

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
  const { def, fields: own, far, lines } = chosen(model, ctx, object, opts.columns, opts.lines);
  const fields = [...own, ...lines];
  const most = Math.min(Math.max(1, opts.batch ?? LIST_LIMIT.max), LIST_LIMIT.max);
  let batch = most;
  const csv = opts.format !== 'json';

  // Goes out with the first rows, whose size says how much this export holds.
  let lead = '[';
  if (csv) {
    const head = [recordHeading(def.fields, opts), ...fields.map((f) => heading(f, opts))];
    lead = '\ufeff' + head.map((h) => csvCell(h, true)).join(',') + '\r\n';
  }

  let first = true;
  for (let offset = 0; ;) {
    const page = await records.list(ctx, object, { ...query, limit: batch, offset });
    if (!page.rows.length) break;
    const read = await readFar(records, model, ctx, def, page.rows, far);
    let size: number;
    if (csv) {
      const rows = await unrolled(records, ctx, object, opts.lines, read);
      const titles = await linkTitles(records, model, ctx, fields, rows);
      let out = '';
      for (const r of rows) {
        const cells = [csvCell(r.record_name, true)];
        for (const f of fields)
          cells.push(
            csvCell(
              csvText(
                f,
                r[f.name],
                titles,
                def.timezone,
                currencyOf(f, r, model.app.currency),
                opts.headers === 'names' ? String(r[f.name]) : undefined,
              ),
              TEXT_TYPES.has(f.type),
            ),
          );
        out += cells.join(',') + '\r\n';
      }
      size = out.length;
      yield lead + out;
      lead = '';
    } else {
      const under = opts.lines
        ? await records.lines(
            ctx,
            object,
            opts.lines,
            read.map((r) => r.id),
          )
        : undefined;
      let out = '';
      for (const r of read) {
        const o: Record<string, unknown> = { id: r.id, record_name: r.record_name };
        for (const f of own) o[f.name] = r[f.name] ?? null;
        if (under)
          o[opts.lines!] = (under.get(r.id) ?? []).map((x) =>
            Object.fromEntries(
              lines.map((f) => {
                const name = f.name.slice(opts.lines!.length + 1);
                return [name, x[name] ?? null];
              }),
            ),
          );
        out += (first ? '\n' : ',\n') + JSON.stringify(o);
        first = false;
      }
      size = out.length;
      yield lead + out;
      lead = '';
    }
    if (read.length < batch) break;
    offset += batch;
    // Long texts: fewer rows at a time, so that a part of the file stays small.
    batch = Math.min(most, Math.max(1, Math.floor((read.length * PART) / size)));
  }
  const end = csv ? '' : first ? ']\n' : '\n]\n';
  if (lead || end) yield lead + end;
}

/** `10.0000` as `10.00`, or `10` in yen; an amount that has more digits keeps them all. */
function moneyText(v: unknown, currency: string | undefined): string {
  const text = String(v);
  const m = currency && /^(-?\d+)(?:\.(\d*?)0*)?$/.exec(text);
  if (!m) return text;
  const places = placesOfCurrency(currency);
  const digits = m[2] ?? '';
  if (digits.length > places) return text;
  return places ? `${m[1]!}.${digits.padEnd(places, '0')}` : m[1]!;
}

export function csvText(
  f: Field,
  v: unknown,
  titles: Map<string, string>,
  zone: string | undefined,
  /** Of the record; without it an amount goes out as it is stored. */
  currency?: string,
  /** For a link the reader cannot open: a dash as on the screen, its id in a file for programs. */
  unopened = f.to === 'user' ? String(v) : UNOPENED,
): string {
  if (v === null || v === undefined) return '';
  if (f.type === 'money') return moneyText(v, currency);
  if (f.type === 'datetime') return zonedIso(new Date(v as string), zone);
  if (f.type === 'link') return titles.get(`${f.to}:${String(v)}`) ?? unopened;
  if (f.type === 'attachment')
    return (Array.isArray(v) ? v : [v])
      .filter(isFileRef)
      .map((r) => r.name)
      .join('; ');
  if (f.type === 'multiselect' && Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/**
 * What `columns` say of each record, in words: choices by their label, links by their title,
 * times on the app's clock. Columns the caller may not read are left out.
 */
export async function rowTexts(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  object: string,
  columns: readonly string[],
  rows: readonly Doc[],
  lang: string,
  /** Names of users by id, for links to them. */
  people: ReadonlyMap<string, string> = new Map(),
): Promise<Map<string, string[]>> {
  const { objects } = modelFor(model, ctx.roles);
  const def = objects.find((o) => o.name === object)!;
  const fields = columns.flatMap((c) => nearOrFar(objects, def, c) ?? []);
  const full = await readFar(
    records,
    model,
    ctx,
    def,
    rows,
    columns.filter((c) => c.includes('.')),
  );
  const titles = await linkTitles(records, model, ctx, fields, full);
  for (const [id, name] of people) titles.set(`user:${id}`, name);
  const word = (f: Field, v: unknown): string => {
    const option = (x: unknown) => {
      const l = f.options?.find((o) => o.value === x)?.label;
      return l?.[lang] ?? l?.['en'] ?? String(x);
    };
    if (v === null || v === undefined) return '';
    if (f.type === 'select') return option(v);
    if (f.type === 'multiselect' && Array.isArray(v)) return v.map(option).join(', ');
    if (f.type === 'money') return Number(v).toFixed(f.scale ?? 2);
    if (isPercent(f)) return `${toPercent(String(v))}%`;
    if (f.type === 'datetime')
      return wallClock(new Date(v as string), def.timezone)
        .toISOString()
        .slice(0, 16)
        .replace('T', ' ');
    return csvText(f, v, titles, def.timezone);
  };
  return new Map(
    full.map((d) => [d.id, fields.map((f) => word(f, d[f.name])).filter((x) => x !== '')]),
  );
}

/** Titles of the records the link fields of `rows` point at (those the caller can read). */
export async function linkTitles(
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
    const found: Doc[] = [];
    try {
      // The rows of a table can name more than one list holds.
      for (let i = 0; i < ids.size; i += LIST_LIMIT.max)
        found.push(
          ...(
            await records.list(ctx, to, {
              where: [{ field: 'id', op: 'in', value: [...ids].slice(i, i + LIST_LIMIT.max) }],
              limit: LIST_LIMIT.max,
            })
          ).rows,
        );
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

/** The file type of a column for Excel, and its decimals. */
/** Characters of an export that are made at once, about. */
const PART = 2 * 1024 * 1024;

const sheetColumn = (f: Field, label: string): SheetColumn => ({
  label,
  type: isPercent(f)
    ? 'rate'
    : f.type === 'int' || f.type === 'decimal' || f.type === 'money'
      ? 'number'
      : f.type === 'date' || f.type === 'datetime' || f.type === 'bool'
        ? f.type
        : 'text',
  ...(f.type === 'money'
    ? { scale: f.scale ?? 2 }
    : f.type === 'decimal' && f.scale !== undefined
      ? { scale: isPercent(f) ? percentPlaces(f) : f.scale }
      : {}),
});

/**
 * All rows of a list query as an Excel file (D-261), with the rights and limits of `exportRows`:
 * numbers, dates and yes/no as such, times on the app's clock, choices by their label.
 */
export async function exportXlsx(
  records: RecordService,
  model: SpecModel,
  ctx: Ctx,
  object: string,
  query: Omit<ListQuery, 'limit' | 'offset'>,
  opts: Omit<ExportOptions, 'format'> = {},
): Promise<AsyncGenerator<Buffer>> {
  const { def, fields: own, far, lines } = chosen(model, ctx, object, opts.columns, opts.lines);
  const fields = [...own, ...lines];
  const batch = Math.min(Math.max(1, opts.batch ?? LIST_LIMIT.max), LIST_LIMIT.max);
  const view = modelFor(model, ctx.roles).views?.find(
    (v) => v.type === 'list' && v.object === object && v.name === opts.view,
  );
  // Not over rows that say the amounts of their record again.
  const totals = (view?.type === 'list' && !opts.lines ? (view.totals ?? []) : []).filter((n) =>
    fields.some((f) => f.name === n),
  );
  // Read before the file begins, so that a refusal is an answer and not half a file.
  const first = await records.list(ctx, object, {
    ...query,
    ...(totals.length ? { totals } : {}),
    limit: batch,
    offset: 0,
  });
  if (first.total >= SHEET_ROWS_MAX)
    throw new DataError(object, 'DA022', `${first.total} rows are more than Excel can hold`);
  const lang = opts.lang ?? 'en';
  const options = new Map(
    fields.map((f) => [
      f.name,
      new Map((f.options ?? []).map((o) => [o.value, o.label[lang] ?? o.label['en'] ?? o.value])),
    ]),
  );
  // An import reads the labels back, unless they hold the comma that parts them.
  const byLabel = (f: Field) => ![...options.get(f.name)!.values()].some((l) => l.includes(','));

  const marks = fields.map((f) => (view?.type === 'list' ? view.marks?.[f.name] : undefined));
  const rows = async function* (): AsyncGenerator<SheetCell[]> {
    let page = first.rows;
    let written = 0;
    for (let offset = batch; page.length; offset += batch) {
      const rows = await unrolled(
        records,
        ctx,
        object,
        opts.lines,
        await readFar(records, model, ctx, def, page, far),
      );
      const titles = await linkTitles(records, model, ctx, fields, rows);
      written += rows.length;
      if (written >= SHEET_ROWS_MAX)
        throw new DataError(
          object,
          'DA022',
          `${written} rows and more are more than Excel can hold`,
        );
      for (const r of rows)
        yield [
          r.record_name,
          ...fields.map((f, i): SheetCell => {
            const v = r[f.name];
            if (v === null || v === undefined) return null;
            if (f.type === 'bool') return v as boolean;
            if (f.type === 'datetime')
              return wallClock(new Date(v as string), def.timezone)
                .toISOString()
                .slice(0, 19);
            if (f.type === 'select') return options.get(f.name)!.get(v as string) ?? String(v);
            if (f.type === 'multiselect' && Array.isArray(v) && byLabel(f))
              return v.map((x) => options.get(f.name)!.get(x as string) ?? String(x)).join(', ');
            const value = csvText(
              f,
              v,
              titles,
              def.timezone,
              undefined,
              opts.headers === 'names' ? String(v) : undefined,
            );
            const tone = marks[i] && markOf(marks[i], Number(v));
            return tone ? { value, tone } : value;
          }),
        ];
      if (page.length < batch) break;
      page = (await records.list(ctx, object, { ...query, limit: batch, offset })).rows;
    }
  };
  return xlsxFile({
    name: def.label[lang] ?? def.label['en'] ?? def.name,
    columns: [
      { label: recordHeading(def.fields, opts), type: 'text' },
      ...fields.map((f, i) => ({
        ...sheetColumn(f, heading(f, opts)),
        ...(marks[i] ? { marks: true as const } : {}),
        ...(marks[i]?.bar ? { bar: i } : {}),
      })),
    ],
    rows: rows(),
    ...(totals.length && first.total
      ? {
          total: [
            [TOTAL_LABELS[lang] ?? TOTAL_LABELS['en']!, first.totals_problem?.message]
              .filter(Boolean)
              .join(': '),
            ...fields.map((f) => first.totals?.[f.name] ?? null),
          ],
        }
      : {}),
  });
}
