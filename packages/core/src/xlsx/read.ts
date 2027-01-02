// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reads one sheet of an Excel file as rows of text (D-261). The file comes from anywhere, so
 * only plain cells are taken: a formula, a macro or a link to another file is refused, and what
 * the file unpacks to is limited.
 */
import { columnName } from './write.js';
import { ZipError, openZip } from './zip.js';

export interface SheetRow {
  /** Row number as Excel shows it. */
  line: number;
  /** Numbers with a dot, dates as YYYY-MM-DD, times as YYYY-MM-DDTHH:MM:SS, `true` and `false`. */
  cells: string[];
  /** Columns whose cell is a number (a date is not). */
  numbers: Set<number>;
  /** Those of them that Excel shows in percent: 0.05 as 5%. */
  percents?: Set<number>;
}

export interface SheetProblem {
  line: number;
  /** The cell (`C7`), or `file`. */
  at: string;
  message: string;
}

export interface ReadOptions {
  /** Bytes the parts read may unpack to (default 100 MB). */
  budget?: number;
  /** Rows (default 100 000) and columns (500) at most. */
  rows?: number;
  columns?: number;
  /** Name of the sheet to read (default: the first). */
  sheet?: string;
}

const DAY = 86_400_000;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Text of XML: the five named entities and numbers; there are no others without a DOCTYPE. */
const plain = (s: string): string =>
  s.includes('&')
    ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
        if (name) return NAMED[name as string] ?? (all as string);
        const n = hex ? parseInt(hex as string, 16) : Number(dec);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      })
    : s;

/** A text of a cell: Excel writes characters XML cannot hold as `_x000D_`. */
const cellText = (s: string): string =>
  plain(s).replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) =>
    String.fromCharCode(parseInt(h as string, 16)),
  );

interface Tag {
  name: string;
  attrs: string;
  /** `<a/>` opens and closes at once. */
  open: boolean;
  close: boolean;
  /** Text since the tag before. */
  text: string;
}

/** The tags of an XML part in order, without their prefix; comments are left out. */
function* tags(xml: string): Generator<Tag> {
  let at = 0;
  let text = '';
  while (at < xml.length) {
    const lt = xml.indexOf('<', at);
    if (lt < 0) return;
    text += xml.slice(at, lt);
    if (xml.startsWith('<!--', lt) || xml.startsWith('<?', lt)) {
      const end = xml.indexOf(xml[lt + 1] === '?' ? '?>' : '-->', lt);
      if (end < 0) return;
      at = end + (xml[lt + 1] === '?' ? 2 : 3);
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt);
      if (end < 0) return;
      text += xml.slice(lt + 9, end).replace(/&/g, '&amp;');
      at = end + 3;
      continue;
    }
    if (xml[lt + 1] === '!') throw new ZipError('the file declares its own XML entities');
    // A `>` may stand inside a quoted attribute.
    let gt = lt + 1;
    for (let quote = ''; gt < xml.length; gt++) {
      const c = xml[gt]!;
      if (quote) quote = c === quote ? '' : quote;
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
    }
    const closing = xml[lt + 1] === '/';
    const alone = xml[gt - 1] === '/';
    const body = xml.slice(lt + (closing ? 2 : 1), alone ? gt - 1 : gt);
    const space = body.search(/\s/);
    const full = space < 0 ? body : body.slice(0, space);
    yield {
      name: full.slice(full.indexOf(':') + 1),
      attrs: space < 0 ? '' : body.slice(space),
      open: !closing,
      close: closing || alone,
      text,
    };
    text = '';
    at = gt + 1;
  }
}

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\s(?:\\w+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? plain(m[1] ?? m[2]!) : undefined;
}

/** The texts Excel keeps apart from the cells; without the readings of Japanese ones. */
function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  let now = '';
  let reading = false;
  for (const t of tags(xml)) {
    if (t.name === 'si') {
      if (t.open) now = '';
      if (t.close) out.push(cellText(now));
    } else if (t.name === 'rPh') reading = t.open && !t.close;
    else if (t.name === 't' && t.close && !t.open && !reading) now += t.text;
  }
  return out;
}

/** Whether a number format shows a date or a time. */
const datelike = (id: number, code: string | undefined): boolean =>
  code === undefined
    ? (id >= 14 && id <= 22) ||
      (id >= 27 && id <= 36) ||
      (id >= 45 && id <= 47) ||
      (id >= 50 && id <= 58)
    : /[dmyhs]/i.test(code.replace(/"[^"]*"|\\.|_.|\[[^\]]*\]/g, '').replace(/general/gi, ''));

/** For each cell style: does it show dates, or percent. */
function cellStyles(xml: string): ('date' | 'percent' | undefined)[] {
  const codes = new Map<number, string>();
  const out: ReturnType<typeof cellStyles> = [];
  let inCells = false;
  for (const t of tags(xml)) {
    if (t.name === 'numFmt' && t.open)
      codes.set(Number(attr(t.attrs, 'numFmtId')), attr(t.attrs, 'formatCode') ?? '');
    else if (t.name === 'cellXfs') inCells = t.open && !t.close;
    else if (t.name === 'xf' && t.open && inCells) {
      const id = Number(attr(t.attrs, 'numFmtId') ?? 0);
      const code = codes.get(id)?.replace(/"[^"]*"|\\./g, '');
      const percent = code === undefined ? id === 9 || id === 10 : code.includes('%');
      out.push(datelike(id, codes.get(id)) ? 'date' : percent ? 'percent' : undefined);
    }
  }
  return out;
}

/** A number as people see it: 15 digits, no exponent. */
function numberText(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  const s = String(Number(n.toPrecision(15)));
  if (!s.includes('e')) return s;
  return Math.abs(n) >= 1 ? BigInt(Math.round(n)).toString() : n.toFixed(20).replace(/\.?0+$/, '');
}

function dateText(raw: string, from1904: boolean): string {
  const n = Number(raw) + (from1904 ? 1462 : 0);
  if (!Number.isFinite(n) || n < 0 || n > 2_958_466) return raw;
  // Before March 1900 Excel counts a day that never was.
  const days = n < 60 ? n + 1 : n;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round((days * DAY) / 1000) * 1000);
  const iso = d.toISOString();
  return Number.isInteger(n) ? iso.slice(0, 10) : iso.slice(0, 19);
}

/** `C7` → 2. */
function columnOf(ref: string): number {
  let n = 0;
  for (const c of /^[A-Z]{1,3}/.exec(ref)?.[0] ?? '') n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

/** The rows of a sheet that hold something, or why the file is not taken. */
export function readXlsx(
  file: Buffer,
  opts: ReadOptions = {},
): { rows: SheetRow[]; problems: SheetProblem[]; sheets: string[] } {
  const maxRows = opts.rows ?? 100_000;
  const maxColumns = opts.columns ?? 500;
  const problems: SheetProblem[] = [];
  /** The names of all sheets, in the order Excel shows them. */
  const sheets: string[] = [];
  try {
    const zip = openZip(file, opts.budget ?? 100 * 1024 * 1024);
    const has = (re: RegExp) => zip.names.some((n) => re.test(n));
    if (has(/vbaProject|macrosheets/i))
      throw new ZipError('the file has macros: save it as an ordinary .xlsx file');
    if (has(/^xl\/externalLinks\//i))
      throw new ZipError('the file is linked to other files: break the links and save it');

    const book = zip.read('xl/workbook.xml');
    if (book === undefined) throw new ZipError('this is not an Excel file (.xlsx)');
    let wanted: string | undefined;
    let from1904 = false;
    for (const t of tags(book)) {
      if (!t.open) continue;
      if (t.name === 'workbookPr') from1904 = /^(1|true)$/.test(attr(t.attrs, 'date1904') ?? '');
      if (t.name !== 'sheet') continue;
      const name = attr(t.attrs, 'name') ?? '';
      sheets.push(name);
      if (opts.sheet === undefined || opts.sheet === name) wanted ??= attr(t.attrs, 'id');
    }
    if (opts.sheet !== undefined && wanted === undefined)
      throw new ZipError(`no sheet '${opts.sheet}' (${sheets.join(', ')})`);
    let path: string | undefined;
    for (const t of tags(zip.read('xl/_rels/workbook.xml.rels') ?? ''))
      if (t.name === 'Relationship' && t.open && attr(t.attrs, 'Id') === wanted)
        path = attr(t.attrs, 'Target');
    const sheet =
      path === undefined
        ? undefined
        : zip.read(path.startsWith('/') ? path.slice(1) : `xl/${path.replace(/^\.\//, '')}`);
    if (sheet === undefined) throw new ZipError('the file has no sheet');
    const styles = cellStyles(zip.read('xl/styles.xml') ?? '');
    let shared: string[] | undefined;
    const sharedText = (i: number) =>
      (shared ??= sharedStrings(zip.read('xl/sharedStrings.xml') ?? ''))[i] ?? '';

    const rows: SheetRow[] = [];
    let line = 0;
    let cells: string[] = [];
    let numbers = new Set<number>();
    let percents = new Set<number>();
    let col = -1;
    let type = 'n';
    let style = 0;
    let value = '';
    const problem = (message: string) => {
      if (problems.length < 50) problems.push({ line, at: `${columnName(col)}${line}`, message });
    };
    for (const t of tags(sheet)) {
      if (t.name === 'row') {
        if (t.open) {
          line = Number(attr(t.attrs, 'r') ?? line + 1);
          cells = [];
          numbers = new Set();
          percents = new Set();
          col = -1;
        }
        if (t.close && cells.some((c) => c.trim() !== '')) {
          if (rows.length >= maxRows) throw new ZipError(`more than ${maxRows} rows`);
          rows.push({
            line,
            cells: Array.from(cells, (c: string | undefined) => c ?? ''),
            numbers,
            ...(percents.size ? { percents } : {}),
          });
        }
      } else if (t.name === 'c') {
        if (t.open) {
          const r = attr(t.attrs, 'r');
          col = r ? columnOf(r) : col + 1;
          type = attr(t.attrs, 't') ?? 'n';
          style = Number(attr(t.attrs, 's') ?? 0);
          value = '';
        }
        if (t.close && value !== '') {
          if (col < 0 || col >= maxColumns) throw new ZipError(`more than ${maxColumns} columns`);
          if (type === 'n' && styles[style] !== 'date') numbers.add(col);
          if (type === 'n' && styles[style] === 'percent') percents.add(col);
          if (type === 'e') problem(`holds the error ${plain(value)}`);
          cells[col] =
            type === 's'
              ? sharedText(Number(value))
              : type === 'b'
                ? value.trim() === '1'
                  ? 'true'
                  : 'false'
                : type === 'n'
                  ? styles[style] === 'date'
                    ? dateText(value, from1904)
                    : numberText(value)
                  : type === 'd'
                    ? value.slice(0, value.endsWith('T00:00:00') ? 10 : 19)
                    : cellText(value);
        }
      } else if (t.name === 'f') {
        // Once for the cell, whether or not it has text.
        if (t.open) problem('holds a formula: paste its values instead');
      } else if (t.name === 'v' || t.name === 't') {
        if (t.close && !t.open) value += t.text;
      } else if (t.name === 'sheetData' && t.close) break;
    }
    // Every row as wide as the first; what stands beyond it is kept for the message.
    const wide = trimmed(rows[0]?.cells ?? []);
    for (const r of rows) {
      const own = trimmed(r.cells);
      r.cells = [...own, ...Array<string>(Math.max(0, wide.length - own.length)).fill('')];
    }
    return { rows, problems, sheets };
  } catch (e) {
    if (e instanceof ZipError)
      return { rows: [], problems: [{ line: 1, at: 'file', message: e.message }], sheets };
    throw e;
  }
}

const trimmed = (cells: string[]): string[] => {
  let n = cells.length;
  while (n > 0 && cells[n - 1]!.trim() === '') n--;
  return cells.slice(0, n);
};
