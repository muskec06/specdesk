// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * An object proposed from a sheet (faz-25/03a): fields with their type, options, links, required
 * and unique, from the headers and the cells. Rules only, no language model; people see and change
 * the proposal before anything is written. What it proposes, the import reads.
 */
import {
  BUILTIN_OBJECTS,
  LIST_PARAMS,
  RESERVED_FIELD_NAMES,
  RESERVED_OBJECT_PREFIX,
  type FieldType,
} from '@specdesk/spec';
import { FALSE, TRUE, commaNumbers, plain, readDay, realDay, slashOrder } from './cells.js';
import type { CsvRow } from './import.js';

export interface ProposedField {
  name: string;
  /** The header of its column. */
  label: string;
  type: FieldType;
  required?: true;
  unique?: true;
  format?: 'email' | 'url';
  to?: string;
  options?: { value: string; label: string }[];
  scale?: number;
}

export interface ProposedObject {
  name: string;
  label: string;
  title_field?: string;
  fields: ProposedField[];
  /** Columns left out, and why. */
  left: { header: string; why: string }[];
  rows: number;
  table: SheetTable;
}

/** One table: a name (of the file or sheet) and its rows, the header first. */
export interface SheetTable {
  name: string;
  rows: CsvRow[];
}

/** What the app has already: a column named like an object links to it. */
export interface KnownObject {
  name: string;
  labels: string[];
}

const OPTIONS_MAX = 12;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_TEXT = /^https?:\/\/\S+$/i;
const NUMBER = /^-?\d+(\.\d+)?$/;
/** Words of a header, without accents, that say what its column is. */
export const CODE = new Set(
  'id no nr code kod kodu sku number numara numarasi sicil vkn tckn barcode barkod iban plaka serial'.split(
    ' ',
  ),
);
export const TITLE = new Set(
  'name title ad adi isim ismi unvan unvani baslik konu subject'.split(' '),
);
/** Few of them so far, but more to come: a list of their own rather than options. */
const WHO = new Set(
  'customer client supplier vendor person employee company contact musteri tedarikci personel calisan firma sirket cari kisi'.split(
    ' ',
  ),
);
/** Columns that hold one of a few words. */
const CHOICE = new Set(
  'status state type kind category unit priority group durum tur turu tip tipi kategori birim birimi oncelik grup grubu'.split(
    ' ',
  ),
);
export const MONEY = new Set(
  'price amount total cost fee salary fiyat fiyati tutar tutari ucret ucreti toplam maliyet bedel maas'.split(
    ' ',
  ),
);

const words = (s: string): string[] =>
  s
    .replace(/([\p{Ll}])([\p{Lu}])/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .map(plain)
    .filter(Boolean);
export const says = (header: string, set: Set<string>) => words(header).some((w) => set.has(w));

/** `Müşteri No.` → `musteri_no`; undefined when nothing is left. */
export function fieldName(
  header: string,
  taken: ReadonlySet<string> = new Set(),
): string | undefined {
  let n = words(header)
    .join('_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 50);
  if (!n) return undefined;
  if (/^\d/.test(n)) n = `f_${n}`;
  if (([...RESERVED_FIELD_NAMES, ...LIST_PARAMS] as string[]).includes(n)) n = `${n}_text`;
  let out = n;
  for (let i = 2; taken.has(out); i++) out = `${n}_${i}`;
  return out;
}

/** Slug of an option; its text stays as the label. */
function optionsOf(texts: string[]): ProposedField['options'] | undefined {
  const seen = new Set<string>();
  const out: { value: string; label: string }[] = [];
  for (const label of texts) {
    const value = words(label)
      .join('_')
      .replace(/[^a-z0-9_]/g, '');
    if (!value || seen.has(value)) return undefined;
    seen.add(value);
    out.push({ value, label });
  }
  return out;
}

interface Column {
  header: string;
  cells: string[];
  /** Without the blanks. */
  filled: string[];
  distinct: Set<string>;
  /** Every cell is a number of an Excel file. */
  numbers: boolean;
}

const norm = (s: string) => s.trim().toLowerCase();

function columnsOf(rows: CsvRow[]): Column[] {
  const [head, ...data] = rows;
  return (head?.cells ?? []).map((header, i) => {
    const cells = data.map((r) => (r.cells[i] ?? '').trim());
    const filled = cells.filter(Boolean);
    return {
      header: header.trim(),
      cells,
      filled,
      distinct: new Set(filled.map(norm)),
      numbers: filled.length > 0 && data.every((r, j) => !cells[j] || (r.numbers?.has(i) ?? false)),
    };
  });
}

/** The type of a column, without links. */
function typeOf(c: Column): Pick<ProposedField, 'type' | 'format' | 'options' | 'scale'> {
  const all = c.filled;
  const every = (test: (v: string) => boolean) => all.length > 0 && all.every(test);
  if (!all.length) return { type: 'text' };

  // 0 and 1 are numbers unless words stand beside them; an x is a tick.
  if (
    !says(c.header, TITLE) &&
    every((v) => TRUE.has(norm(v)) || FALSE.has(norm(v))) &&
    !every((v) => /^[01]$/.test(v))
  )
    return { type: 'bool' };

  const order = slashOrder(all);
  const days = all.map((v) => readDay(v, order));
  if (days.every((d) => d !== undefined && realDay(d)))
    return { type: days.some((d) => d!.length > 10) ? 'datetime' : 'date' };

  if (!says(c.header, CODE)) {
    const money = says(c.header, MONEY);
    const comma = !c.numbers && commaNumbers(all);
    const texts = all.map((v) => {
      const n = v.replace(/\s/g, '');
      return comma ? n.replace(/\./g, '').replace(',', '.') : n;
    });
    // 0532 and long rows of digits are names for things, not counts.
    const count = (v: string) =>
      NUMBER.test(v) && !/^-?0\d/.test(v) && v.replace(/\D/g, '').length <= 15;
    // 1.250 may be 1250, unless 1.5 stands beside it: then it stays text, for people to decide.
    const points = texts.filter((v) => v.includes('.'));
    const unclear =
      !comma &&
      !c.numbers &&
      points.some((v) => /^-?\d{1,3}\.\d{3}$/.test(v)) &&
      (money || points.every((v) => /\.\d{3}$/.test(v)));
    const whole = texts.every((v) => /^-?\d{1,9}$/.test(v));
    if (texts.every(count) && !unclear && (whole || money || texts.some((v) => v.includes('.')))) {
      if (money) return { type: 'money' };
      if (whole) return { type: 'int' };
      const places = Math.max(...texts.map((v) => v.split('.')[1]?.length ?? 0));
      return { type: 'decimal', ...(places > 2 ? { scale: Math.min(places, 6) } : {}) };
    }
  }

  if (every((v) => EMAIL.test(v))) return { type: 'text', format: 'email' };
  if (every((v) => URL_TEXT.test(v))) return { type: 'text', format: 'url' };
  if (all.some((v) => v.includes('\n') || v.length > 140)) return { type: 'longtext' };

  // Few texts that come again and again are a choice.
  const kinds = [...new Map(all.map((v) => [norm(v), v])).values()];
  if (
    !says(c.header, CODE) &&
    !says(c.header, TITLE) &&
    !says(c.header, WHO) &&
    kinds.length >= 2 &&
    kinds.length <= OPTIONS_MAX &&
    // A short sheet says little about what may come; the header may say more.
    (says(c.header, CHOICE)
      ? kinds.length < all.length
      : all.length >= 12 && kinds.length * 4 <= all.length) &&
    kinds.every((v) => v.length <= 40 && !v.includes(',') && !NUMBER.test(v))
  ) {
    const options = optionsOf(kinds);
    if (options) return { type: 'select', options };
  }
  return { type: 'text' };
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Draft {
  table: SheetTable;
  object: ProposedObject;
  columns: Map<ProposedField, Column>;
}

function draft(table: SheetTable, taken: Set<string>): Draft {
  let name = fieldName(table.name) ?? 'sheet';
  if (
    name.startsWith(RESERVED_OBJECT_PREFIX) ||
    (BUILTIN_OBJECTS as readonly string[]).includes(name)
  )
    name = `${name}_list`;
  for (let i = 2, base = name; taken.has(name); i++) name = `${base}_${i}`;
  taken.add(name);
  const all = columnsOf(table.rows);
  const rows = Math.max(0, table.rows.length - 1);
  const object: ProposedObject = {
    name,
    label: upper(table.name.trim() || name),
    fields: [],
    left: [],
    rows,
    table,
  };
  const names = new Set<string>();
  const headers = new Set<string>();
  const columns = new Map<ProposedField, Column>();
  for (const c of all) {
    if (!c.header) {
      if (c.filled.length) object.left.push({ header: '', why: 'its header is empty' });
      continue;
    }
    const field = fieldName(c.header, names);
    if (norm(c.header) === 'record_name' || !field) {
      object.left.push({ header: c.header, why: 'the app numbers its records itself' });
      continue;
    }
    if (headers.has(norm(c.header))) {
      object.left.push({ header: c.header, why: 'another column has the same header' });
      continue;
    }
    headers.add(norm(c.header));
    names.add(field);
    const f: ProposedField = { name: field, label: c.header, ...typeOf(c) };
    const apart = rows >= 2 && c.distinct.size === rows;
    if (apart && f.type === 'text' && (f.format === 'email' || says(c.header, CODE)))
      f.unique = true;
    // A phone number that few rows happen to have all is not required for that.
    const loose = (f.type === 'text' || f.type === 'longtext') && !f.unique && rows < 20;
    if (
      rows >= 1 &&
      c.filled.length === rows &&
      f.type !== 'bool' &&
      (!loose || says(c.header, TITLE) || says(c.header, CODE))
    )
      f.required = true;
    object.fields.push(f);
    columns.set(f, c);
  }
  const texts = object.fields.filter((f) => f.type === 'text' && !f.format);
  const title =
    texts.find((f) => says(f.label, TITLE)) ?? texts.find((f) => !says(f.label, CODE)) ?? texts[0];
  if (title) object.title_field = title.name;
  return { table, object, columns };
}

/** Whether `from` reaches `to` over the links proposed so far. */
function reaches(drafts: Draft[], from: string, to: string, seen = new Set<string>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const d = drafts.find((x) => x.object.name === from);
  return !!d?.object.fields.some((f) => f.to !== undefined && reaches(drafts, f.to, to, seen));
}

const SCALAR = new Set<FieldType>(['text', 'select', 'int']);

/**
 * Proposes one object for each table. A column that repeats values which name the records of
 * another table becomes a link, as does one that is called like an object the app has. The
 * answer is in the order the rows can be imported: a linked object first.
 */
export function proposeObjects(tables: SheetTable[], known: KnownObject[] = []): ProposedObject[] {
  const taken = new Set(known.map((k) => k.name));
  const drafts = tables.map((t) => draft(t, taken));
  for (const d of drafts)
    for (const f of d.object.fields) {
      const c = d.columns.get(f)!;
      if (!SCALAR.has(f.type) || f.format || f.unique || !c.filled.length) continue;
      const link = (to: string) => {
        f.type = 'link';
        f.to = to;
        delete f.options;
        if (d.object.title_field === f.name) {
          const next = d.object.fields.find((x) => x.type === 'text' && x !== f && !x.format);
          if (next) d.object.title_field = next.name;
          else delete d.object.title_field;
        }
      };
      for (const o of drafts) {
        if (o === d || reaches(drafts, o.object.name, d.object.name)) continue;
        const key = o.object.fields.find((x) => {
          const k = o.columns.get(x)!;
          return (
            (x.type === 'text' || x.type === 'int') &&
            k.filled.length === o.object.rows &&
            k.distinct.size === k.filled.length &&
            (x.type === 'text' || says(x.label, CODE)) &&
            [...c.distinct].every((v) => k.distinct.has(v))
          );
        });
        // Numbers are alike by chance: they link only when the header names the other table.
        const called = words(f.label)
          .join('')
          .includes(plain(o.table.name).replace(/s$|l[ae]r$/, ''));
        if (!key || (f.type === 'int' && !called)) continue;
        // The import finds a record by its title or by a unique field.
        if (key.name !== o.object.title_field && key.type === 'text') key.unique = true;
        else if (key.type === 'int') key.unique = true;
        link(o.object.name);
        break;
      }
      if (f.to) continue;
      const own = known.find((k) => [k.name, ...k.labels].some((l) => plain(l) === plain(f.label)));
      if (own && f.type !== 'int') link(own.name);
    }
  const out: ProposedObject[] = [];
  const put = (o: ProposedObject) => {
    if (out.includes(o)) return;
    for (const f of o.fields) {
      const to = f.to && drafts.find((d) => d.object.name === f.to);
      if (to) put(to.object);
    }
    out.push(o);
  };
  for (const d of drafts) put(d.object);
  return out;
}
