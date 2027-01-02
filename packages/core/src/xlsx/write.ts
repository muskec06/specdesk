// SPDX-License-Identifier: AGPL-3.0-or-later
/** Writes sheets as an Excel file (D-261): typed cells, a title row, widths. No formulas. */
import { MARK_SIGNS, MARK_TONES, type MarkTone } from '@specdesk/spec';
import { zipFile } from './zip.js';

/** What a column holds; numbers with a fixed count of decimals when `scale` is given. */
export interface SheetColumn {
  label: string;
  /** `percent`: 12.5 is shown as 12.5%; `rate`: 0.125 is. */
  type: 'text' | 'number' | 'date' | 'datetime' | 'bool' | 'percent' | 'rate';
  scale?: number;
  /** Some values have a mark (D-298). */
  marks?: true;
  /** A bar in the cells; columns with the same number share its length. */
  bar?: number;
}

/** A number that means something: its cell is colored, with a sign before the number. */
export interface MarkedValue {
  value: SheetValue;
  tone: MarkTone;
}
export type SheetCell = SheetValue | MarkedValue;
const marked = (v: SheetCell): v is MarkedValue => typeof v === 'object' && v !== null;
const plain = (v: SheetCell): SheetValue => (marked(v) ? v.value : v);

/**
 * A value of its column's type: a number or the text of one, a date as YYYY-MM-DD, a time as the
 * app's clock shows it (YYYY-MM-DDTHH:MM:SS); null is an empty cell. Text in a column of another
 * type is written as text.
 */
export type SheetValue = string | number | boolean | null;

export interface Sheet {
  name: string;
  columns: SheetColumn[];
  rows: Iterable<SheetCell[]> | AsyncIterable<SheetCell[]>;
  /** A last row in bold, e.g. the totals of a report. */
  total?: SheetValue[];
  /** Lines of text above the title row (a report's name); an import expects none. */
  above?: string[];
}

/** Rows and characters of a cell in Excel. */
export const SHEET_ROWS_MAX = 1_048_576;
export const SHEET_TEXT_MAX = 32_767;

const DAY = 86_400_000;
/** Day 0 of Excel's calendar for every day from March 1900 on. */
const EPOCH = Date.UTC(1899, 11, 30);
const FIRST = Date.UTC(1900, 2, 1);

const xml = (s: string): string =>
  s
    // Characters XML cannot hold.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    // Half of a pair of characters.
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd')
    // Excel reads _x0041_ in a text as the character of that number.
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // A plain carriage return would be read back as a line break.
    .replace(/\r/g, '&#13;');

/** `0` → A, `26` → AA. */
export function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** The number a cell can hold exactly, or undefined: Excel keeps 15 digits. */
function exact(v: string): string | undefined {
  if (!/^-?\d+(\.\d+)?$/.test(v)) return undefined;
  const plain = v.includes('.') ? v.replace(/\.?0+$/, '') : v;
  const digits = plain.replace(/[-.]/g, '').replace(/^0+|0+$/g, '');
  return digits.length <= 15 ? plain : undefined;
}

/** Days since Excel's day 0, or undefined for what is no such day. */
function serial(v: string): number | undefined {
  const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : `${v}Z`);
  // Its calendar begins in 1900 and has a day in February that never was.
  if (Number.isNaN(t) || t < FIRST) return undefined;
  return (t - EPOCH) / DAY;
}

const textCell = (at: string, style: string, v: string): string => {
  const cut = v.length > SHEET_TEXT_MAX ? `${v.slice(0, SHEET_TEXT_MAX - 1)}…` : v;
  return `<c r="${at}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(cut)}</t></is></c>`;
};

function cell(at: string, style: number, c: SheetColumn, v: SheetValue): string {
  if (v === null || v === '') return '';
  const s = style ? ` s="${style}"` : '';
  if (c.type === 'bool' && typeof v === 'boolean') return `<c r="${at}"${s} t="b"><v>${+v}</v></c>`;
  if (c.type === 'percent' && typeof v === 'number')
    return `<c r="${at}"${s}><v>${Number((v / 100).toPrecision(12))}</v></c>`;
  if (c.type === 'number' || c.type === 'rate') {
    const n = exact(String(v));
    if (n !== undefined) return `<c r="${at}"${s}><v>${n}</v></c>`;
  }
  if ((c.type === 'date' || c.type === 'datetime') && typeof v === 'string') {
    const d = serial(v);
    if (d !== undefined) return `<c r="${at}"${s}><v>${d}</v></c>`;
  }
  return textCell(at, '', String(v));
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const OFFICE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

/** Colors of a marked cell, readable on white: text and ground. */
const MARK_COLORS: Record<MarkTone, [string, string]> = {
  danger: ['FF9F1D1D', 'FFFBE4E4'],
  warning: ['FF7A4A00', 'FFFDF0D5'],
  success: ['FF14603A', 'FFE0F4E8'],
};

/**
 * Styles: 0 plain, 1 bold, then two for each column: its format, and that in bold; then one per
 * tone for each column.
 */
function styles(columns: readonly SheetColumn[]): string {
  const formats: string[] = [];
  const idOf = (c: SheetColumn, sign = ''): number => {
    // The two dates Excel shows in the order of the reader's country.
    if (c.type === 'date') return 14;
    if (c.type === 'datetime') return 22;
    const part = c.type === 'percent' || c.type === 'rate';
    if (c.type !== 'number' && !part) return 0;
    if (c.type === 'number' && c.scale === undefined && !sign) return 0;
    const zeros = c.scale ? `.${'0'.repeat(c.scale)}` : '';
    const f = `${sign && `"${sign} "`}${part ? `0${c.type === 'rate' && c.scale === undefined ? '.####' : zeros}%` : c.scale === undefined ? 'General' : `#,##0${zeros}`}`;
    if (!formats.includes(f)) formats.push(f);
    return 164 + formats.indexOf(f);
  };
  const xf = (format: number, font: number, fill = 0) =>
    `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"${format ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}/>`;
  const cells = [
    ...[xf(0, 0), xf(0, 1)],
    ...columns.flatMap((c) => [xf(idOf(c), 0), xf(idOf(c), 1)]),
    ...(columns.some((c) => c.marks)
      ? columns.flatMap((c) => MARK_TONES.map((x, i) => xf(idOf(c, MARK_SIGNS[x]), 2 + i, 2 + i)))
      : []),
  ];
  const font = (b: string, color = '') =>
    `<font>${b}<sz val="11"/>${color && `<color rgb="${color}"/>`}<name val="Calibri"/><family val="2"/></font>`;
  return `${HEAD}<styleSheet xmlns="${MAIN}">${
    formats.length
      ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(f)}"/>`).join('')}</numFmts>`
      : ''
  }<fonts count="5">${font('')}${font('<b/>')}${MARK_TONES.map((x) => font('<b/>', MARK_COLORS[x][0])).join('')}</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${MARK_TONES.map((x) => `<fill><patternFill patternType="solid"><fgColor rgb="${MARK_COLORS[x][1]}"/></patternFill></fill>`).join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${cells.length}">${cells.join('')}</cellXfs></styleSheet>`;
}

/** Characters a value takes on screen, about. */
function width(c: SheetColumn, v: SheetValue): number {
  if (v === null) return 0;
  if (c.type === 'date') return 11;
  if (c.type === 'datetime') return 17;
  const n = Math.max(
    ...String(v)
      .split('\n', 5)
      .map((l) => l.length),
  );
  return c.type === 'number' ? n + Math.floor(n / 4) + 1 : n;
}

/** Rows read before the first is written, to choose the widths. */
const LOOK = 200;

/** `from`, `all`: where its columns stand among those of the whole file, for the styles. */
async function* sheetXml(s: Sheet, from: number, all: number): AsyncGenerator<string> {
  const rows = (async function* () {
    yield* s.rows;
  })();
  const first: SheetCell[][] = [];
  let ended = false;
  while (first.length < LOOK && !ended) {
    const r = await rows.next();
    if (r.done) ended = true;
    else first.push(r.value);
  }
  const above = s.above ?? [];
  const top = above.length + 1;
  const last = columnName(Math.max(0, s.columns.length - 1));
  const widths = s.columns.map((c, i) =>
    Math.min(
      60,
      Math.max(
        8,
        c.label.length + 3,
        ...[...first, ...(s.total ? [s.total] : [])].map(
          (r) => width(c, plain(r[i] ?? null)) + (c.marks ? 5 : 2),
        ),
      ),
    ),
  );
  yield `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${top}" topLeftCell="A${top + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('')}</cols><sheetData>`;
  let n = 0;
  for (const text of above) {
    n++;
    yield `<row r="${n}">${textCell(`A${n}`, ' s="1"', text)}</row>`;
  }
  const line = (cells: string[]) => `<row r="${++n}">${cells.join('')}</row>`;
  yield line(s.columns.map((c, i) => textCell(`${columnName(i)}${n + 1}`, ' s="1"', c.label)));
  const names = s.columns.map((_, i) => columnName(i));
  const data = (r: SheetCell[], bold: number) =>
    line(
      s.columns.map((c, i) => {
        const v = r[i] ?? null;
        const style = marked(v)
          ? 2 + 2 * all + 3 * (from + i) + MARK_TONES.indexOf(v.tone)
          : 2 + 2 * (from + i) + bold;
        return cell(`${names[i]!}${n + 1}`, style, c, plain(v));
      }),
    );
  let out = '';
  for (const r of first) out += data(r, 0);
  yield out;
  out = '';
  if (!ended)
    for await (const r of rows) {
      out += data(r, 0);
      if (out.length > 65_536) {
        yield out;
        out = '';
      }
    }
  const end = n;
  if (s.total) out += data(s.total, 1);
  const bars = new Map<number, string[]>();
  s.columns.forEach((c, i) => {
    if (c.bar !== undefined && end > top)
      bars.set(c.bar, [...(bars.get(c.bar) ?? []), `${names[i]!}${top + 1}:${names[i]!}${end}`]);
  });
  const bar = [...bars.values()].map(
    (at, i) =>
      `<conditionalFormatting sqref="${at.join(' ')}"><cfRule type="dataBar" priority="${i + 1}"><dataBar><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF9CC5D3"/></dataBar></cfRule></conditionalFormatting>`,
  );
  yield `${out}</sheetData><autoFilter ref="A${top}:${last}${end}"/>${bar.join('')}</worksheet>`;
}

/** Excel's rules for the name of a sheet. */
const sheetName = (s: string) =>
  s
    .replace(/[[\]:*?/\\]/g, ' ')
    .replace(/^'+|'+$/g, '')
    .slice(0, 31)
    .trim() || 'Sheet1';

/** Names of sheets are told apart whatever their case. */
function sheetNames(sheets: readonly Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s) => {
    const name = sheetName(s.name);
    let one = name;
    for (let i = 2; used.has(one.toLowerCase()); i++) one = `${name.slice(0, 27)} ${i}`;
    used.add(one.toLowerCase());
    return one;
  });
}

/** The sheets as an .xlsx file, chunk by chunk. */
export function xlsxFile(...sheets: [Sheet, ...Sheet[]]): AsyncGenerator<Buffer> {
  const columns = sheets.flatMap((s) => s.columns);
  const at = sheets.map((_, i) => sheets.slice(0, i).reduce((n, s) => n + s.columns.length, 0));
  const file = (i: number) => `worksheets/sheet${i + 1}.xml`;
  const rels = (items: [string, string][]) =>
    `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${items
      .map(
        ([type, to], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${to}"/>`,
      )
      .join('')}</Relationships>`;
  return zipFile([
    {
      name: '[Content_Types].xml',
      data: `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${OFFICE}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/${file(i)}" ContentType="${OFFICE}.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${OFFICE}.styles+xml"/></Types>`,
    },
    { name: '_rels/.rels', data: rels([['officeDocument', 'xl/workbook.xml']]) },
    {
      name: 'xl/workbook.xml',
      data: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheetNames(sheets)
        .map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: rels([
        ...sheets.map((_, i): [string, string] => ['worksheet', file(i)]),
        ['styles', 'styles.xml'],
      ]),
    },
    { name: 'xl/styles.xml', data: styles(columns) },
    ...sheets.map((s, i) => ({ name: `xl/${file(i)}`, data: sheetXml(s, at[i]!, columns.length) })),
  ]);
}

/** The whole file at once, for a small sheet (a report by email). */
export async function xlsxBuffer(...sheets: [Sheet, ...Sheet[]]): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of xlsxFile(...sheets)) chunks.push(c);
  return Buffer.concat(chunks);
}
