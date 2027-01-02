// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  fromWallClock,
  isDay,
  didYouMean,
  modelFor,
  placesOf,
  type Field,
  type ObjectDef,
  type SpecModel,
  currencyOf,
  fromPercent,
  isPercent,
  toPercent,
  withoutSign,
} from '@specdesk/spec';
import type { Db } from '../db/index.js';
import { faultOf } from '../db/faults.js';
import { HookError, HookFailure, hookFailed } from '../hooks/types.js';
import { readXlsx } from '../xlsx/read.js';
import { SHEET_TEXT_MAX } from '../xlsx/write.js';
import {
  FALSE,
  TRUE,
  commaNumbers,
  placesOfCurrency,
  plain,
  readDay,
  slashOrder,
  type SlashOrder,
} from './cells.js';
import { DATA_CODES, DataError } from './errors.js';
import { sql } from '../db/sql.js';
import {
  csvText,
  linkTitles,
  RECORD_HEADING,
  REPLACED_COLUMN,
  TOTAL_LABELS,
  UNOPENED,
} from './export.js';
import { finishImport, startImport } from './imports.js';
import { LIST_LIMIT } from './query.js';
import type { Ctx, Doc, RecordService } from './records.js';
import { Same, changedSince, same } from './same.js';
import { isUuid, uuidv7 } from './uuid.js';
import { ADMIN_ROLE } from '../platform/service.js';
import { ValidationError, broughtAlong } from './validate.js';

/** One CSV record with the line it starts on (1 = header). */
export interface CsvRow {
  line: number;
  cells: string[];
  /** Columns whose cell is a number in an Excel file: its dot is the decimal point. */
  numbers?: Set<number>;
  /** Numbers that Excel shows in percent. */
  percents?: Set<number>;
}

/** What separates the cells: the most frequent of , ; and tab in the header row. */
function separator(text: string): string {
  const n = new Map([
    [',', 0],
    [';', 0],
    ['\t', 0],
  ]);
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && n.has(c)) n.set(c, n.get(c)! + 1);
  }
  return [...n].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

/** RFC 4180 CSV (double quotes, CRLF or LF; cells by comma, semicolon or tab); a BOM is dropped. */
export function parseCsv(text: string): CsvRow[] | DataError {
  const sep = separator(text);
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRow = () => {
    cells.push(cell);
    if (!(cells.length === 1 && cells[0] === '')) rows.push({ line: start, cells });
    cells = [];
    cell = '';
  };
  for (; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === '\n') line++;
        cell += c;
      }
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      cells.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
      line++;
      start = line;
    } else cell += c;
  }
  if (quoted) return new DataError(`line ${start}`, 'IM006', 'a quoted cell is not closed');
  if (cell !== '' || cells.length) endRow();
  return rows;
}

export interface ImportOptions {
  mode?: 'insert' | 'upsert';
  /** Upsert: the field that finds the record (`record_name` or a unique field). */
  key?: string;
  /** Check every row, write nothing. */
  dryRun?: boolean;
  /** File name in messages (default `import.csv`). */
  file?: string;
  /** Column header → field name, where the header does not say it; null leaves the column out. */
  columns?: Record<string, string | null>;
  /** Field → text of a cell → option of a select. */
  values?: Record<string, Record<string, string>>;
  /** The rows come from an Excel file: a quote before a text is part of it. */
  exact?: boolean;
  /**
   * New records come as they are (faz-44/02): in the state the file says and with the fields that
   * steps and hooks set. For admins; no step runs.
   */
  underWay?: boolean;
  /** Of an Excel file: the name of the sheet (default the first). */
  sheet?: string;
}

export interface ImportIssue {
  /** CSV line of the row (1 = header). */
  line: number;
  /** Field name, column header or `row`. */
  target: string;
  code: string;
  message: string;
}

export interface ImportResult {
  ok: boolean;
  dryRun: boolean;
  rows: number;
  inserted: number;
  updated: number;
  /** Records found by the key that are as the file says already; nothing was written for them. */
  unchanged: number;
  /** Column header → field name (undefined: not imported). */
  columns: {
    header: string;
    field?: string;
    skipped?: boolean;
    /** A state, or what steps fill in: `underWay` takes it; said to admins. */
    could?: boolean;
    /** Left out on purpose (`columns: { header: null }`). */
    left?: boolean;
    /** A field whose name or label is close to the header. */
    suggested?: string;
  }[];
  /** Skipped columns whose cells say something else than the records got (faz-46/03). */
  differs: ImportDifference[];
  /** Texts of select cells that are no option (50 at most), for `values`. */
  unmatched: { field: string; value: string }[];
  issues: ImportIssue[];
  /** The entry of the import, with which it can be taken back (faz-25/02b). */
  id?: string;
}

export interface ImportDifference {
  field: string;
  /** How many rows. */
  rows: number;
  /** The first of them: its line, the cell, and what the record has. */
  first: { line: number; file: string; record: string }[];
}
const DIFFERS_SHOWN = 3;

/** Issues kept before the import stops looking (the output stays short). */
export const IMPORT_MAX_ISSUES = 50;

/** `file:line target CODE message` lines plus a summary. */
export function formatImport(r: ImportResult, file = 'import.csv'): string {
  const lines = r.issues.map((i) => `${file}:${i.line} ${i.target} ${i.code} ${i.message}`);
  const first = r.issues[0];
  if (first && first.code in DATA_CODES)
    lines.push(`  hint: ${DATA_CODES[first.code as keyof typeof DATA_CODES].hint}`);
  const skipped = r.columns.filter((c) => c.skipped).map((c) => c.field);
  if (skipped.length && r.ok) lines.push(`skipped (not writable): ${skipped.join(', ')}`);
  if (r.ok)
    for (const d of r.differs) {
      for (const x of d.first)
        lines.push(
          `${file}:${x.line} ${d.field} not taken: the file says '${x.file}', the record ${x.record ? `has '${x.record}'` : 'has none'}`,
        );
      const more = d.rows - d.first.length;
      if (more > 0) lines.push(`  and ${more} more row(s) of ${d.field}`);
    }
  const n = r.issues.length;
  const same = r.unchanged ? `, ${r.unchanged} unchanged` : '';
  const none = r.unchanged > 0 && r.inserted + r.updated === 0;
  lines.push(
    !r.ok
      ? `${n}${n >= IMPORT_MAX_ISSUES ? '+' : ''} problem(s) in ${r.rows} row(s); nothing written`
      : none
        ? `${r.dryRun ? 'dry run ok' : 'ok'}: ${r.rows} row(s), nothing to change: the records are as the file says`
        : r.dryRun
          ? `dry run ok: ${r.rows} row(s), ${r.inserted} to insert, ${r.updated} to update${same}; nothing written`
          : `ok: ${r.rows} row(s), ${r.inserted} inserted, ${r.updated} updated${same}`,
  );
  return lines.join('\n');
}

class Rollback extends Error {}
/** The write of a row that left its record as it was, taken back. */
const norm = (s: string) => s.trim().toLowerCase();

/** A field people may mean by a header: the same without accents and signs, or nearly so. */
function closeField(def: ObjectDef, header: string, taken: Set<string>): string | undefined {
  const h = plain(header);
  if (!h) return undefined;
  const open = def.fields.filter(
    (f) => writable(f) && f.type !== 'table' && f.type !== 'attachment' && !taken.has(f.name),
  );
  // "Supplier name" for the field "Name" of a supplier.
  const names = (f: Field) =>
    [
      f.name,
      ...Object.entries(f.label).flatMap(([lang, l]) => [
        l,
        `${(def.label as Record<string, string | undefined>)[lang] ?? ''}${l}`,
      ]),
    ]
      .map(plain)
      .filter(Boolean);
  return (
    open.find((f) => names(f).includes(h)) ??
    open.find((f) => didYouMean(h, names(f))) ??
    open.find((f) => names(f).some((n) => n.length > 3 && (h.startsWith(n) || h.endsWith(n))))
  )?.name;
}

/** A column an export writes that no record takes: its id, and what took its place. */
const isPlatformColumn = (def: ObjectDef, name: string): boolean =>
  name === 'id' ||
  (!!def.workflow?.amend &&
    [REPLACED_COLUMN.name, ...Object.values(REPLACED_COLUMN.label)].some((x) => norm(x) === name));

/** `4.200`, `4,200`, `1.234.567`: a whole number in groups of three, which no zero begins. */
const GROUPED = /^-?[1-9]\d{0,2}([.,'])\d{3}(?:\1\d{3})*$/;
/** `1 234 567`, with any kind of space: nothing else can be meant. */
const SPACED = /^-?[1-9]\d{0,2}(?:\s\d{3})+$/;

/**
 * The sign between the groups of a column of whole numbers. `5,000` alone may be 5 with three
 * places; `4.200` or `1.234.567` in the column can be no whole number but one in groups.
 */
function groupSign(cells: readonly string[]): string | undefined {
  const signs = new Set<string>();
  let sure = false;
  for (const c of cells) {
    const sign = GROUPED.exec(c.trim())?.[1];
    if (!sign) continue;
    signs.add(sign);
    sure ||= sign === "'" || !/^-?\d+[.,]000$/.test(c.trim());
  }
  return sure && signs.size === 1 ? [...signs][0] : undefined;
}

/** What every step into a state asks for: a record that is there has it. */
function needsOf(def: ObjectDef, state: string | undefined): string[] {
  const into = (def.workflow?.transitions ?? []).filter((t) => t.to === state);
  if (state === undefined || state === def.workflow?.initial || !into.length) return [];
  return (into[0]!.require ?? []).filter((n) => into.every((t) => t.require?.includes(n)));
}

const writable = (f: Field) => f.computed === undefined && !f.readonly;

/** `E-mail` for `email`: the one field that differs in signs and accents only. */
function sameWord(def: ObjectDef, header: string): Field | undefined {
  const h = plain(header);
  const all = h
    ? def.fields.filter((f) => [f.name, ...Object.values(f.label)].some((n) => plain(n) === h))
    : [];
  return all.length === 1 ? all[0] : undefined;
}

/** Header cell → field: the field name, else a label in any language (case ignored). */
function columnField(def: ObjectDef, header: string): Field | 'record_name' | undefined {
  const h = norm(header);
  if (h === 'record_name') return 'record_name';
  return (
    def.fields.find((f) => f.name === h) ??
    def.fields.find((f) => Object.values(f.label).some((l) => norm(l) === h)) ??
    (Object.values(RECORD_HEADING).some((l) => norm(l) === h) ? 'record_name' : undefined) ??
    sameWord(def, header)
  );
}

/**
 * Imports CSV rows into an object (D-106): every row goes through the record service (validation,
 * hooks, permissions) inside one transaction, each row in a savepoint so all problems are found;
 * any problem, or a dry run, rolls the whole import back.
 */
export async function importRows(
  db: Db,
  model: SpecModel,
  service: (tx: Db) => RecordService,
  ctx: Ctx,
  object: string,
  table: CsvRow[],
  opts: ImportOptions = {},
): Promise<ImportResult> {
  // As the caller sees it: hidden columns are unknown, those they cannot set are skipped (D-196).
  const def = modelFor(model, ctx.roles).objects.find((o) => o.name === object);
  if (!def) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
  const mode = opts.mode ?? (opts.key ? 'upsert' : 'insert');
  const admin = !ctx.roles || ctx.roles.includes(ADMIN_ROLE);
  if (opts.underWay && !admin)
    throw new DataError(object, 'PE001', 'records in the state they are in come from an admin');
  if (opts.underWay && mode === 'upsert')
    throw new DataError(
      object,
      'IM007',
      'records in the state they are in are new ones: no key; those there move by their steps',
    );
  // `def` has what the caller may not write as readonly too.
  const own = model.objects.find((o) => o.name === object)!;
  const state = own.workflow?.field;
  const along = (f: Field) => {
    const x = own.fields.find((y) => y.name === f.name)!;
    return x.name === state || broughtAlong(x);
  };
  const [head, ...data] = table;
  const result: ImportResult = {
    ok: false,
    dryRun: opts.dryRun ?? false,
    rows: data.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    columns: [],
    differs: [],
    unmatched: [],
    issues: [],
  };
  const issue = (line: number, target: string, code: string, message: string) => {
    if (result.issues.length < IMPORT_MAX_ISSUES)
      result.issues.push({ line, target, code, message });
  };
  if (!head) {
    issue(1, 'row', 'IM006', 'the file is empty');
    return result;
  }

  // Columns.
  const chosen = new Map(Object.entries(opts.columns ?? {}).map(([h, f]) => [norm(h), f]));
  const fieldOf = (h: string) => {
    const to = chosen.get(norm(h));
    if (to === undefined) return columnField(def, h);
    return to === 'record_name' ? to : def.fields.find((f) => f.name === to);
  };
  const taken = new Set(
    head.cells.map(fieldOf).flatMap((f) => (f ? [f === 'record_name' ? f : f.name] : [])),
  );
  // Of the skipped ones those a cell can be held against; counts see other records, files none.
  const counts = def.fields.some((f) => f.rollup);
  const held: (Field | undefined)[] = [];
  const cols: (Field | 'record_name' | undefined)[] = head.cells.map((h, i) => {
    // An empty column between or after the others, as sheets often have.
    if (!h.trim() && data.every((r) => !r.cells[i]?.trim())) return undefined;
    if (chosen.get(norm(h)) === null) {
      result.columns.push({ header: h, left: true });
      return undefined;
    }
    const f = fieldOf(h);
    // An export with the ids: a record keeps its own.
    if (!f && isPlatformColumn(def, norm(h)) && !chosen.has(norm(h))) {
      result.columns.push({ header: h, skipped: true });
      return undefined;
    }
    const suggested = f ? undefined : closeField(def, h, taken);
    if (suggested) taken.add(suggested);
    if (!f) {
      const name = chosen.get(norm(h)) ?? h;
      const more = suggested ? `; is it '${suggested}'?` : '';
      issue(1, h || '(empty)', 'IM001', `no field '${name}' in ${object}${more}`);
    } else if (f !== 'record_name' && f.type === 'table')
      issue(1, f.name, 'IM002', `'${f.name}' is a table field`);
    // Columns the export writes but nobody writes back (readonly, computed, files): skipped.
    const skip =
      f !== undefined &&
      f !== 'record_name' &&
      (f.computed !== undefined ||
        f.type === 'attachment' ||
        (f.readonly && !(opts.underWay && along(f))));
    result.columns.push({
      header: h,
      ...(f ? { field: f === 'record_name' ? f : f.name } : {}),
      ...(skip ? { skipped: true } : {}),
      ...(admin && !opts.underWay && typeof f === 'object' && along(f) ? { could: true } : {}),
      ...(suggested ? { suggested } : {}),
    });
    if (skip && f.type !== 'attachment' && !f.rollup && !(f.computed !== undefined && counts))
      held[i] = f;
    return skip ? undefined : f;
  });
  for (const [h, to] of Object.entries(opts.columns ?? {}))
    if (to === null && !head.cells.some((c) => norm(c) === norm(h)))
      issue(1, h, 'IM001', `the file has no column '${h}' to leave out`);
  const seen = new Set<string>();
  cols.forEach((f, i) => {
    const n = f === 'record_name' ? f : f?.name;
    if (n && seen.has(n)) issue(1, n, 'IM006', `column '${head.cells[i]}' repeats '${n}'`);
    if (n) seen.add(n);
  });
  let keyCol = -1;
  if (mode === 'upsert') {
    const kf = opts.key === 'record_name' ? undefined : def.fields.find((f) => f.name === opts.key);
    if (!opts.key || (opts.key !== 'record_name' && !kf?.unique))
      issue(
        1,
        opts.key ?? 'key',
        'IM007',
        `'${opts.key ?? ''}' is not record_name or a unique field`,
      );
    keyCol = cols.findIndex((f) => (f === 'record_name' ? f : f?.name) === opts.key);
    if (keyCol < 0 && opts.key) issue(1, opts.key, 'IM007', `the file has no '${opts.key}' column`);
  }
  if (result.issues.length) return result;

  // How the numbers and days of a column are written, for those that are only compared too.
  const shapes = cols.map((f, c) => f ?? held[c]);
  const commas = shapes.map(
    (f, c) =>
      f !== undefined &&
      f !== 'record_name' &&
      (f.type === 'money' || f.type === 'decimal') &&
      commaNumbers(
        data.map((r) => {
          const text = r.numbers?.has(c) ? '' : (r.cells[c] ?? '');
          return isPercent(f) ? (withoutSign(text) ?? text) : text;
        }),
      ),
  );
  // A file the export wrote has a dot before decimals only.
  const ours = [...Object.values(RECORD_HEADING), 'record_name'].includes(
    head.cells[0]?.trim() ?? '',
  );
  const dots = cols.map(
    (_, c) =>
      ours ||
      data.some((r) =>
        /^\s*-?(\d*\.(\d{1,2}|\d{4,})|0\.\d+|\d{4,}\.\d+)\s*$/.test(r.cells[c] ?? ''),
      ),
  );
  const groups = shapes.map((f, c) =>
    f !== undefined && f !== 'record_name' && f.type === 'int'
      ? groupSign(data.map((r) => (r.numbers?.has(c) ? '' : (r.cells[c] ?? ''))))
      : undefined,
  );
  const orders = shapes.map((f, c) =>
    f !== undefined && f !== 'record_name' && (f.type === 'date' || f.type === 'datetime')
      ? slashOrder(data.map((r) => r.cells[c] ?? ''))
      : undefined,
  );
  const choices = new Map(
    Object.entries(opts.values ?? {}).map(([f, m]) => [
      f,
      new Map(Object.entries(m).map(([from, to]) => [norm(from), to])),
    ]),
  );
  // The sums under a list of our own export are no record: a label and numbers, nothing else.
  const heads = head.cells.map(fieldOf);
  const nameAt = heads.indexOf('record_name');
  const foot = data.at(-1)?.cells;
  const isLabel = (c: string) =>
    Object.values(TOTAL_LABELS).some((l) => c === l || c.startsWith(`${l}: `));
  if (
    foot &&
    nameAt >= 0 &&
    foot.every((c, i) => {
      const f = heads[i];
      if (i === nameAt) return isLabel(c);
      return !c.trim() || (typeof f === 'object' && /^(int|decimal|money)$/.test(f.type));
    })
  ) {
    data.pop();
    result.rows = data.length;
  }
  /** What the amount of a row is in: its own column says it, else the app. */
  const moneyOf = (row: CsvRow, f: Field): string | undefined => {
    const at = f.currency_field
      ? heads.findIndex((h) => typeof h === 'object' && h.name === f.currency_field)
      : -1;
    const own = row.cells[at]?.trim().toUpperCase();
    return own && /^[A-Z]{3}$/.test(own) ? own : model.app.currency;
  };
  const missing = new Set<string>();
  const unmatched = (field: string, value: string) => {
    const k = JSON.stringify([field, norm(value)]);
    if (missing.has(k) || missing.size >= IMPORT_MAX_ISSUES) return;
    missing.add(k);
    result.unmatched.push({ field, value });
  };

  try {
    await db.transaction(async (tx) => {
      const svc = service(tx);
      const id = result.dryRun
        ? undefined
        : await startImport(tx, ctx, model.app.name, object, opts.file ?? 'import.csv');
      const writes: Ctx = id ? { ...ctx, import: id } : ctx;
      const links = new Map<string, Map<string, string[]>>();
      for (const row of data) {
        if (result.issues.length >= IMPORT_MAX_ISSUES) break;
        if (row.cells.length !== head.cells.length) {
          issue(
            row.line,
            'row',
            'IM006',
            `${row.cells.length} cell(s), the header has ${head.cells.length}`,
          );
          continue;
        }
        const read = (f: Field, c: number, no: typeof unmatched) =>
          convert(svc, ctx, model, f, row.cells[c]!, links, {
            comma: commas[c]! && !row.numbers?.has(c),
            dots: dots[c]!,
            group: groups[c],
            number: row.numbers?.has(c) ?? false,
            fraction: ours || (row.percents?.has(c) ?? false),
            order: orders[c],
            exact: opts.exact ?? false,
            zone: def.timezone,
            options: choices.get(f.name),
            unmatched: no,
            currency: moneyOf(row, f),
          });
        /** What the file says in skipped columns, held against the record as it is now. */
        const compare = async (doc: Doc) => {
          for (const [c, f] of held.entries()) {
            const text = row.cells[c]!.trim();
            if (!f || !text || unsaid(f, text)) continue;
            const said = await read(f, c, () => undefined);
            if (!(said instanceof DataError) && sameValue(f, said, doc[f.name])) continue;
            await differs(f, text, doc);
          }
        };
        /** Counts a cell that is not what the record has; the first ones are shown. */
        const differs = async (f: Field, text: string, doc: Doc) => {
          const titles = await linkTitles(svc, model, ctx, [f], [doc]);
          const has = csvText(
            f,
            doc[f.name],
            titles,
            def.timezone,
            currencyOf(f, doc, model.app.currency),
          );
          // Two records of one name, or a person by their email: what people read is the same.
          if (f.type === 'link' && norm(has) === norm(text)) return;
          if (f.to === 'user' && text.includes('@') && doc[f.name]) {
            const [u] = await tx.query(
              sql`SELECT 1 FROM sd_core.users WHERE id = ${String(doc[f.name])} AND lower(email) = lower(${text})`,
            );
            if (u) return;
          }
          let d = result.differs.find((x) => x.field === f.name);
          if (!d) result.differs.push((d = { field: f.name, rows: 0, first: [] }));
          if (++d.rows <= DIFFERS_SHOWN) d.first.push({ line: row.line, file: text, record: has });
        };
        /** A new record, and the links of the file it does without as nobody could tell them. */
        const added = async (doc: Doc) => {
          await compare(doc);
          for (const [c, f] of cols.entries())
            if (typeof f === 'object' && unsaid(f, row.cells[c]!) && !doc[f.name])
              await differs(f, UNOPENED, doc);
        };
        const values: Record<string, unknown> = {};
        let bad = false;
        for (let c = 0; c < cols.length; c++) {
          const f = cols[c];
          const raw = row.cells[c]!;
          if (!f || f === 'record_name' || raw.trim() === '' || unsaid(f, raw)) continue;
          const v = await read(f, c, unmatched);
          if (v instanceof DataError) {
            issue(row.line, f.name, v.code, v.detail);
            bad = true;
          } else values[f.name] = v;
        }
        if (bad) continue;
        try {
          await tx.transaction(async () => {
            if (mode === 'upsert') {
              const kv = row.cells[keyCol]!.trim();
              if (!kv) throw new DataError(opts.key!, 'IM007', 'no key value');
              const kn = opts.key!;
              const found = (
                await svc.list(ctx, object, {
                  filter: { [kn]: kn === 'record_name' ? kv : ((values[kn] as string) ?? kv) },
                  ...(def.workflow?.amend && kn !== 'record_name'
                    ? { where: [{ field: 'replaced_by', op: 'null' as const, value: true }] }
                    : {}),
                  limit: 2,
                })
              ).rows;
              if (found[0]) {
                const patch = Object.fromEntries(Object.entries(values).filter(([k]) => k !== kn));
                const mark = uuidv7();
                const now = await svc.update(writes, object, found[0].id, {
                  ...patch,
                  version: found[0].version,
                });
                await compare(now);
                // A hook may have changed what the caller does not see: the history says it.
                if (
                  same(found[0], now) &&
                  !(await changedSince(tx, ctx, model.app.name, object, now.id, mark))
                )
                  throw new Same();
                result.updated++;
                return;
              }
            }
            if (opts.underWay) {
              const at = state === undefined ? undefined : (values[state] as string | undefined);
              if (at !== undefined) Reflect.deleteProperty(values, state!);
              const empty = needsOf(own, at).filter((n) => (values[n] ?? '') === '');
              if (empty.length)
                throw new ValidationError(
                  empty.map((n) => ({
                    target: `${object}.${n}`,
                    code: 'DV017',
                    message: `'${n}' is required in state '${at!}'`,
                  })),
                );
              await added(
                await svc.insert(writes, object, values, {
                  moved: { readonly: true, ...(at === undefined ? {} : { state: at }) },
                }),
              );
            } else await added(await svc.insert(writes, object, values));
            result.inserted++;
          });
        } catch (e) {
          if (e instanceof Same) {
            result.unchanged++;
            continue;
          }
          for (const x of rowIssues(e, object)) issue(row.line, x.target, x.code, x.message);
        }
      }
      result.ok = result.issues.length === 0;
      if (!result.ok) result.inserted = result.updated = result.unchanged = 0;
      if (!result.ok || !id) throw new Rollback();
      // Nothing to take back: no entry in the list of imports.
      if (result.unchanged && !result.inserted && !result.updated) throw new Rollback();
      await finishImport(tx, id, result);
      result.id = id;
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return result;
}

/**
 * Imports a file as it was sent: an Excel file (its first sheet, D-261) or CSV text. What an Excel
 * file holds that is not a plain value is listed like any other problem, and nothing is written.
 */
export async function importFile(
  db: Db,
  model: SpecModel,
  service: (tx: Db) => RecordService,
  ctx: Ctx,
  object: string,
  file: string | Buffer,
  opts: ImportOptions = {},
): Promise<ImportResult> {
  if (typeof file === 'string' || file.subarray(0, 2).toString('latin1') !== 'PK') {
    const table = parseCsv(file.toString('utf8'));
    if (table instanceof DataError) throw table;
    return importRows(db, model, service, ctx, object, table, opts);
  }
  // Who may not import learns nothing about the file.
  const def = modelFor(model, ctx.roles).objects.find((o) => o.name === object);
  if (!def) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
  const { rows, problems } = readXlsx(file, opts.sheet === undefined ? {} : { sheet: opts.sheet });
  if (!problems.length)
    return importRows(db, model, service, ctx, object, rows, { ...opts, exact: true });
  return {
    ok: false,
    dryRun: opts.dryRun ?? false,
    rows: Math.max(0, rows.length - 1),
    inserted: 0,
    updated: 0,
    unchanged: 0,
    columns: [],
    differs: [],
    unmatched: [],
    issues: problems.map((p) => ({
      line: p.line,
      target: p.at,
      code: 'IM008',
      message: p.message,
    })),
  };
}

/** A link the writer of the file could not open (as an export has it): it says nothing. */
const unsaid = (f: Field, text: string): boolean => f.type === 'link' && text.trim() === UNOPENED;

/** Whether a cell says what the record has: `12.5` is `12.5000`, a time is a moment. */
function sameValue(f: Field, said: unknown, has: unknown): boolean {
  if (has === null || has === undefined || has === '') return said === '' || said === null;
  if (f.type === 'int' || f.type === 'decimal' || f.type === 'money')
    return Number(said) === Number(has);
  if (f.type === 'datetime') return Date.parse(String(said)) === Date.parse(String(has));
  if (Array.isArray(has) && Array.isArray(said))
    return has.length === said.length && has.every((x) => said.includes(x));
  return String(said) === String(has);
}

/** Problems of one row's write, at field names. */
export function rowIssues(
  e: unknown,
  object: string,
): { target: string; code: string; message: string }[] {
  const at = (t: string) => t.replace(new RegExp(`^${object}\\.`), '');
  if (e instanceof ValidationError)
    return e.issues.map((i) => ({ target: at(i.target), code: i.code, message: i.message }));
  if (e instanceof DataError || e instanceof HookFailure)
    return [{ target: at(e.target), code: e.code, message: e.detail }];
  // A lost database or a full disk that a hook met is no problem of the row.
  if (e instanceof HookError && !faultOf(e))
    return [{ target: 'row', code: 'AP501', message: hookFailed(e) }];
  throw e;
}

/** A cell as the value the record service takes, or the problem. */
async function convert(
  svc: RecordService,
  ctx: Ctx,
  model: SpecModel,
  f: Field,
  raw: string,
  links: Map<string, Map<string, string[]>>,
  how: {
    /** 1.234,56 */
    comma: boolean;
    /** A number of the column has a dot that can only stand before decimals (`2.5`). */
    dots: boolean;
    /** How a column of whole numbers writes its groups, when it shows that it does. */
    group: string | undefined;
    /** The cell is a number, not the text of one. */
    number: boolean;
    /** A rate that can only be a fraction: Excel shows it in percent, or the export wrote it. */
    fraction: boolean;
    /** How the column writes days with slashes. */
    order: SlashOrder | undefined;
    /** From an Excel file. */
    exact: boolean;
    zone: string | undefined;
    options: Map<string, string> | undefined;
    unmatched: (field: string, value: string) => void;
    /** Of an amount. */
    currency: string | undefined;
  },
): Promise<unknown> {
  // Export guards text that starts like a formula with a quote: take it off again.
  const v = !how.exact && /^'[=+\-@]/.test(raw) ? raw.slice(1) : raw;
  if (how.exact && v.length === SHEET_TEXT_MAX && v.endsWith('…'))
    return new DataError(f.name, 'IM003', 'the text was cut when the file was written');
  const bad = (what: string) => new DataError(f.name, 'IM003', `'${v}' is not ${what}`);
  switch (f.type) {
    case 'bool': {
      const b = norm(v);
      return TRUE.has(b) ? true : FALSE.has(b) ? false : bad('true or false');
    }
    case 'int': {
      const s = SPACED.test(v.trim()) ? v.replace(/\s/g, '') : v.trim();
      const grouped = !how.number && GROUPED.exec(s);
      if (grouped && how.group !== grouped[1]) {
        const other = Number(s.replace(',', '.'));
        return new DataError(
          f.name,
          'IM003',
          `'${v}' may be ${s.replace(/[^\d-]/g, '')}${Number.isNaN(other) ? ', but others in the column are written in another way' : ` or ${other}`}`,
        );
      }
      const digits = grouped ? s.replace(/[^\d-]/g, '') : s;
      return /^-?\d+$/.test(digits)
        ? Number(digits)
        : bad(/\d/.test(v) ? 'a whole number' : 'a number');
    }
    case 'decimal':
    case 'money': {
      const percent = isPercent(f) ? withoutSign(v) : undefined;
      const s = (percent ?? v).trim().replace(/\s/g, '');
      const n = how.comma ? s.replace(/\./g, '').replace(',', '.') : s;
      // 1.250 is 1250 for many people: with fewer places than that, nobody writes 1.25 so.
      const places =
        f.type === 'money' && how.currency
          ? placesOfCurrency(how.currency)
          : f.type === 'decimal' && f.scale === undefined && !how.dots
            ? 0 // Nobody said how many places it has, and no other number here shows a dot for them.
            : (placesOf(f) ?? 0);
      if (!how.comma && !how.number && places < 3 && /^-?\d{1,3}\.\d{3}$/.test(n))
        return new DataError(
          f.name,
          'IM003',
          `'${v}' may be ${n.replace('.', '')} or ${Number(n)}`,
        );
      // 20 in a column of rates is 20% for most people, and 2000% for the one who wrote 0.2 above.
      if (isPercent(f) && percent === undefined && !how.fraction && Math.abs(Number(n)) >= 1)
        return new DataError(f.name, 'IM003', `'${v}' may be ${n}% or ${toPercent(n)}%`);
      return /^-?\d+(\.\d+)?$/.test(n)
        ? percent === undefined
          ? n
          : fromPercent(n)
        : bad(/\d/.test(v) ? 'a number with a dot for decimals' : 'a number');
    }
    case 'select':
    case 'multiselect': {
      const one = (x: string): string | DataError => {
        const to = how.options?.get(norm(x));
        const opt =
          f.options?.find((o) => o.value === (to ?? x.trim())) ??
          f.options?.find((o) => norm(o.value) === norm(x)) ??
          f.options?.find((o) => Object.values(o.label).some((l) => norm(l) === norm(x)));
        if (opt) return opt.value;
        how.unmatched(f.name, x.trim());
        const all = (f.options ?? []).map((o) => o.value).join(', ');
        return new DataError(f.name, 'IM003', `'${x.trim()}' is not an option (${all})`);
      };
      if (f.type === 'select') return one(v);
      const all = v
        .split(/[,;\n]/)
        .filter((x) => x.trim())
        .map(one);
      return all.find((x) => x instanceof DataError) ?? all;
    }
    case 'date':
      // 04/12/2026 may be two days: the column decides, or it stays a problem of its line.
      return readDay(v, how.order) ?? v;
    case 'datetime': {
      // Without an offset it is the time on the app's clock.
      const day = readDay(v, how.order) ?? v.trim();
      const wall = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?))?$/.exec(day);
      const at = wall && new Date(`${wall[1]!}T${wall[2] ?? '00:00'}Z`);
      return at && isDay(day) && !Number.isNaN(at.getTime())
        ? fromWallClock(at, how.zone).toISOString()
        : v;
    }
    case 'link':
      return resolveLink(svc, ctx, model, f, v.trim(), links);
    default:
      return v;
  }
}

/** A link cell (id, record_name, title or unique value) → the target id; read once per target. */
async function resolveLink(
  svc: RecordService,
  ctx: Ctx,
  model: SpecModel,
  f: Field,
  v: string,
  links: Map<string, Map<string, string[]>>,
): Promise<unknown> {
  const to = f.to!;
  if (isUuid(v)) return v;
  // Users by email: the record service resolves it.
  if (to === 'user') return v;
  let byTitle = links.get(to);
  if (!byTitle) {
    byTitle = new Map();
    const target = model.objects.find((o) => o.name === to);
    for (let offset = 0; ; offset += LIST_LIMIT.max) {
      // Of records the caller may not read they know no name: none is found.
      const rows = await svc.list(ctx, to, { limit: LIST_LIMIT.max, offset }).then(
        (r) => r.rows,
        (e: unknown) => {
          if (e instanceof DataError && e.code === 'PE001') return [];
          throw e;
        },
      );
      for (const d of rows as Doc[]) {
        const keys = new Set([norm(d.record_name)]);
        // Title and unique fields (faz-10/03) name a record too.
        for (const f of target?.fields ?? []) {
          if (!f.unique && f.name !== target?.title_field) continue;
          const tv = d[f.name];
          if (tv !== undefined && tv !== null && tv !== '') keys.add(norm(String(tv)));
        }
        for (const k of keys) byTitle.set(k, [...(byTitle.get(k) ?? []), d.id]);
      }
      if (rows.length < LIST_LIMIT.max) break;
    }
    links.set(to, byTitle);
  }
  const ids = byTitle.get(norm(v)) ?? [];
  if (ids.length === 1) return ids[0];
  return ids.length
    ? new DataError(f.name, 'IM005', `${ids.length} ${to} records are called '${v}'`)
    : new DataError(f.name, 'IM004', `no ${to} '${v}'`);
}
