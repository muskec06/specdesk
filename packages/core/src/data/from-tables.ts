// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Objects proposed from the tables of a database (faz-31/01, D-302): fields with their types,
 * links from foreign keys, options from enums and checks, rows of a record from tables that only
 * exist below another one. Rules only; what has no match is named with the reason.
 */
import {
  BUILTIN_OBJECTS,
  LIST_PARAMS,
  RESERVED_FIELD_NAMES,
  RESERVED_OBJECT_PREFIX,
  type FieldType,
} from '@specdesk/spec';
import type { SourceColumn, SourceForeignKey, SourceTable } from './catalogue.js';
import { CODE, MONEY, TITLE, fieldName, says } from './propose.js';

export interface SourceField {
  name: string;
  /** Its column; for rows of the record, their table. */
  column: string;
  /** As in the spec, `type` first. */
  def: { type: FieldType } & Record<string, unknown>;
  /** The fields of the rows, for `type: table`. */
  rows?: SourceObject;
}

export interface SourceObject {
  name: string;
  table: string;
  description?: string;
  title_field?: string;
  /** Fields unique together (D-306). */
  unique?: string[][];
  fields: SourceField[];
  /** What was not taken over: a column or a rule, and why. */
  left: { what: string; why: string }[];
  /** For rows of a record: the column that names the record. */
  parent?: string;
}

/** Columns the platform fills by itself on every record; when it was made stays worth knowing. */
const OWN = new Set([
  ...['updated_at', 'created_by', 'updated_by', 'deleted_at'],
  ...['updatedat', 'createdby', 'updatedby', 'deletedat'],
]);
const LONG = /(^|_)(notes?|description|comments?|remarks?|body|content|message|aciklama|notlar?)$/;
/** Tables whose rows are part of something: order_items, invoice_lines. */
const PART =
  /(^|_)(lines?|items?|details?|rows?|entries|entry|positions?|kalem(ler)?i?|satir(lar)?i?)$/;
const TEXT_MAX = 1000;
const SAFE_DIGITS = 15;

/** `customers` and `customer`, `categories` and `category` are one name. */
const stem = (s: string) =>
  s
    .replace(/ies$/, 'y')
    .replace(/(ss|sh|ch|x)es$/, '$1')
    .replace(/([^s])s$/, '$1');

/** The texts of `x IN ('a', 'b')` as PostgreSQL writes it; undefined for any other rule. */
export function listOf(check: string, column: string): string[] | undefined {
  const values: string[] = [];
  const rest = check
    .replace(/'((?:[^']|'')*)'/g, (_, v: string) => {
      values.push(v.replace(/''/g, "'"));
      return ' $ ';
    })
    .replace(/::(character varying|"?[a-z_][a-z0-9_ ]*"?)(\(\d+\))?(\[\])?/gi, ' ');
  const bare = nameless(rest, column)
    .replace(/#\s+IS NULL/g, ' ')
    .replace(/\b(CHECK|ANY|ARRAY|OR)\b/g, ' ')
    .replace(/[()[\],\s]/g, '');
  // What is left is `column = $$$`, once or for every value.
  return values.length && /^(#=\$+)+$/.test(bare) ? [...new Set(values)] : undefined;
}

/** The column of a check becomes `#`; in the check of a domain it is called VALUE. */
function nameless(text: string, column: string): string {
  const plain = /^[a-z_][a-z0-9_$]*$/.test(column) ? column.replace(/\$/g, '\\$') : undefined;
  let out = text.split(`"${column.replace(/"/g, '""')}"`).join('#');
  if (plain) out = out.replace(new RegExp(`(?<![\\w$"])${plain}(?![\\w$"])`, 'g'), '#');
  return out.replace(/\bVALUE\b/g, '#');
}

/** The limits of `x > 0 AND x <= 5`; undefined for any other rule. */
export function limitsOf(check: string, column: string): Record<string, number> | undefined {
  const text = nameless(
    check.replace(/^CHECK /, '').replace(/::(double precision|[a-z]+)(\(\d+(,\d+)?\))?/g, ''),
    column,
  ).replace(/[()'\s]/g, '');
  const out: Record<string, number> = {};
  for (const part of text.split('AND')) {
    const m = /^#(>=|<=|>|<)(-?\d+(?:\.\d+)?)$/.exec(part);
    const key = m && { '>=': 'min', '<=': 'max', '>': 'gt', '<': 'lt' }[m[1]!];
    if (!m || !key || key in out) return undefined;
    out[key] = Number(m[2]);
  }
  return out;
}

/** The type of a column, or why it has none. */
function typeOf(c: SourceColumn, name: string): SourceField['def'] | string {
  const [, base = '', args = '', rest = '', array = ''] =
    /^([^([]+?)(?:\(([^)]*)\))?( with(?:out)? time zone)?(\[\])?$/.exec(c.type) ?? [];
  if (c.labels) {
    if (c.labels.some((l) => !l || l.includes(',') || l.trim() !== l))
      return array ? 'one of its words is empty or has a comma' : { type: 'text' };
    return { type: array ? 'multiselect' : 'select', options: c.labels };
  }
  if (array) return 'lists of values have no match';
  switch (base) {
    case 'text':
    case 'character varying':
    case 'character':
    case 'citext':
    case 'name':
    case 'uuid': {
      const max = Number(args) || undefined;
      if ((max ?? 0) >= TEXT_MAX || (base === 'text' && LONG.test(name)))
        return { type: 'longtext' };
      return { type: 'text', ...(max ? { max_length: max } : {}) };
    }
    case 'smallint':
    case 'integer':
    case 'bigint':
      return { type: 'int' };
    case 'numeric': {
      const [p, s = 0] = args.split(',').filter(Boolean).map(Number);
      if (p === undefined) return { type: 'decimal', precision: 38, scale: 6 };
      if (s < 0 || s > p) return `${c.type} has no match`;
      if (says(name, MONEY) && s > 0 && s <= 4 && p - s <= 14) return { type: 'money' };
      return s === 0 && p <= SAFE_DIGITS
        ? { type: 'int' }
        : { type: 'decimal', precision: p, scale: s };
    }
    case 'money':
      return { type: 'money' };
    case 'real':
    case 'double precision':
      return { type: 'decimal', precision: 38, scale: 6 };
    case 'boolean':
      return { type: 'bool' };
    case 'date':
      return { type: 'date' };
    case 'timestamp':
      return { type: 'datetime' };
    default:
      return `${base}${rest} has no match`;
  }
}

/** The default of a field; undefined for a formula of the database. */
function defaultOf(c: SourceColumn, def: SourceField['def']): unknown {
  const text = c.default;
  if (text === undefined || /^NULL\b/i.test(text)) return undefined;
  if (def.type === 'date' || def.type === 'datetime')
    return /^\(*(now\(\)|CURRENT_DATE|CURRENT_TIMESTAMP|LOCALTIMESTAMP)\)*(::[a-z ]+)?$/i.test(text)
      ? def.type === 'date'
        ? 'today'
        : 'now'
      : undefined;
  const word = /^'((?:[^']|'')*)'::[^']*$/.exec(text)?.[1]?.replace(/''/g, "'");
  const value = word ?? /^\(?(-?[\d.]+)\)?(::[a-z ]+)?$/.exec(text)?.[1] ?? text;
  switch (def.type) {
    case 'int':
      return /^-?\d{1,15}$/.test(value) ? Number(value) : undefined;
    case 'decimal':
    case 'money':
      return /^-?\d{1,15}(\.\d+)?$/.test(value) ? Number(value) : undefined;
    case 'bool':
      return value === 'true' ? true : value === 'false' ? false : undefined;
    case 'select':
      return (def['options'] as string[]).includes(word ?? '') ? word : undefined;
    case 'text':
    case 'longtext':
      return word || undefined;
    default:
      return undefined;
  }
}

const reserved = new Set<string>([...RESERVED_FIELD_NAMES, ...LIST_PARAMS]);

/** The name of a table as an object. */
function objectName(table: string, taken: ReadonlySet<string>): string {
  let base = fieldName(table) ?? 'table';
  // `idx` or `limit` is no field, but a fine object.
  if (reserved.has(base.replace(/_text$/, ''))) base = base.replace(/_text$/, '');
  if (
    base.startsWith(RESERVED_OBJECT_PREFIX) ||
    (BUILTIN_OBJECTS as readonly string[]).includes(base)
  )
    base = `${base}_list`;
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  return name;
}

/** The record a table is a part of: its key begins with the record, or its name says so. */
function parentOf(t: SourceTable, tables: SourceTable[]): SourceForeignKey | undefined {
  const singles = t.foreign.filter((f) => f.columns.length === 1);
  const inKey = (f: SourceForeignKey) => t.primary?.columns.includes(f.columns[0]!) ?? false;
  const others = tables.filter((x) => x !== t);
  // Something points to its rows: they are records of their own.
  if (tables.some((x) => x.foreign.some((f) => f.table === t.name))) return undefined;
  const found = singles.filter((f) => {
    const to = others.find((x) => x.name === f.table);
    const column = t.columns.find((c) => c.name === f.columns[0]);
    if (!to || !column?.notNull || t.uniques.some((u) => u.columns.join() === column.name))
      return false;
    if (inKey(f) && t.primary!.columns.length > 1) {
      // A key of two links is a table between two objects.
      const rest = t.primary!.columns.filter((c) => c !== column.name);
      if (!rest.some((c) => singles.some((x) => x.columns[0] === c))) return true;
    }
    const own = fieldName(t.name) ?? '';
    return PART.test(own) && (f.cascade || own.startsWith(stem(fieldName(to.name) ?? '-')));
  });
  return found.length === 1 ? found[0] : undefined;
}

/**
 * One object for each table that is not a part of another. `known` are the names of objects the
 * app has: a table called like one is left out, and links go to that object.
 */
export function objectsOf(
  tables: SourceTable[],
  opts: { known?: readonly string[]; money?: boolean } = {},
): { objects: SourceObject[]; left: { what: string; why: string }[] } {
  const known = new Set(opts.known ?? []);
  const left: { what: string; why: string }[] = [];
  const taken = new Set(known);
  const names = new Map<string, string>();
  const parents = new Map(tables.map((t) => [t.name, parentOf(t, tables)]));
  // Rows have no rows of their own: such a table stays an object.
  for (const [name, f] of parents) if (f && parents.get(f.table)) parents.set(name, undefined);
  const usable = (t: SourceTable) =>
    t.columns.some(
      (c) => !surrogate(t, c) && !c.generated && typeof typeOf(c, c.name) !== 'string',
    );
  const own: SourceTable[] = [];
  for (const t of tables) {
    if (parents.get(t.name)) continue;
    const plain = objectName(t.name, new Set());
    if (known.has(plain)) {
      left.push({ what: t.name, why: `the app has an object '${plain}'` });
      names.set(t.name, plain);
    } else if (!usable(t)) left.push({ what: t.name, why: 'no column with a match' });
    else {
      const name = objectName(t.name, taken);
      taken.add(name);
      names.set(t.name, name);
      own.push(t);
    }
  }
  const objects = own.map((t) => {
    const o = objectOf(t, names.get(t.name)!, names, opts.money ?? true);
    for (const child of tables.filter((x) => parents.get(x.name)?.table === t.name)) {
      const column = parents.get(child.name)!.columns[0]!;
      const rows = objectOf(child, child.name, names, opts.money ?? true, column);
      if (!rows.fields.length) {
        left.push({ what: child.name, why: 'no column with a match' });
        continue;
      }
      // order_items of orders are its items.
      const full = fieldName(child.name) ?? 'rows';
      const short = full.replace(new RegExp(`^${stem(fieldName(t.name) ?? '')}s?_`), '');
      const free = new Set(o.fields.map((f) => f.name));
      const name = fieldName(free.has(short) || reserved.has(short) ? full : short, free)!;
      o.fields.push({ name, column: child.name, def: { type: 'table' }, rows: { ...rows, name } });
    }
    return o;
  });
  for (const t of tables) {
    const p = parents.get(t.name);
    if (p && !own.some((x) => x.name === p.table))
      left.push({ what: t.name, why: `its rows belong to '${p.table}', which is not taken over` });
  }
  return { objects, left };
}

/** A key without a meaning of its own: every record has an id anyway. */
function surrogate(t: SourceTable, c: SourceColumn): boolean {
  if (t.primary?.columns.join() !== c.name) return false;
  if (t.foreign.some((f) => f.columns.join() === c.name)) return false;
  const made = c.identity || /nextval\(|uuid|random/i.test(c.default ?? '');
  const id =
    /^(id|.*_id|.*[a-z]Id)$/.test(c.name) && /^(smallint|integer|bigint|uuid)/.test(c.type);
  return made || id;
}

function objectOf(
  t: SourceTable,
  name: string,
  names: ReadonlyMap<string, string>,
  money: boolean,
  parent?: string,
): SourceObject {
  const o: SourceObject = {
    name,
    table: t.name,
    ...(t.comment ? { description: t.comment.trim() } : {}),
    fields: [],
    left: [],
    ...(parent === undefined ? {} : { parent }),
  };
  const taken = new Set<string>();
  const alone = (c: string) =>
    [t.primary, ...t.uniques].some((k) => k?.columns.length === 1 && k.columns[0] === c);
  // The names that keep their column's name come first, so `customer_id` does not take `customer`.
  const plain = new Set(t.columns.map((c) => fieldName(c.name)));
  const skipped = new Set<string>(parent === undefined ? [] : [parent]);
  for (const c of t.columns) {
    const skip = (why?: string) => {
      skipped.add(c.name);
      if (why) o.left.push({ what: c.name, why });
    };
    if (c.name === parent) continue;
    if (surrogate(t, c)) {
      // Said once in the summary: every record has an id.
      skip();
      continue;
    }
    if (OWN.has(c.name.toLowerCase())) {
      skip('the platform keeps it for every record');
      continue;
    }
    if (c.generated) {
      skip('the database computes it; write it as computed');
      continue;
    }
    const key = t.foreign.find((f) => f.columns.length === 1 && f.columns[0] === c.name);
    const to = key && names.get(key.table);
    const raw = fieldName(c.name, taken) ?? `column_${o.fields.length + 1}`;
    // `limit` and `version` have another meaning here: they say whose they are.
    const whose = `${stem(fieldName(t.name) ?? 'old')}_${c.name.toLowerCase()}`;
    let field = reserved.has(c.name.toLowerCase()) ? (fieldName(whose, taken) ?? raw) : raw;
    let def: SourceField['def'];
    if (to !== undefined) {
      const base = c.name.replace(/(?:_?id|_(code|no|key|nr))$/i, (_, end?: string) =>
        // `country_code` that names a country, not the `area_code` of one.
        !end || fieldName(c.name)?.slice(0, -end.length - 1) === stem(fieldName(key!.table) ?? '')
          ? ''
          : `_${end}`,
      );
      const short = fieldName(base);
      if (
        short &&
        !(plain.has(short) && short !== field) &&
        !taken.has(short) &&
        !reserved.has(base)
      )
        field = short;
      def = { type: 'link', to };
    } else {
      const found = typeOf(c, field);
      if (typeof found === 'string') {
        skip(found);
        continue;
      }
      if (key) o.left.push({ what: `link of ${c.name}`, why: `'${key.table}' is not taken over` });
      def = found;
    }
    if (def.type === 'money' && !money) def = { type: 'decimal', precision: 18, scale: 4 };
    for (const k of t.checks.filter((x) => x.columns.length === 1 && x.columns[0] === c.name)) {
      const list = def.type === 'text' ? listOf(k.text, c.name) : undefined;
      const words = list?.filter(Boolean);
      if (words?.length) {
        if (words.every((v) => !v.includes(',') && v.trim() === v))
          def = { type: 'select', options: words };
        else
          o.left.push({ what: k.text, why: 'an option cannot have a comma or a space at its end' });
        continue;
      }
      const number = ['int', 'decimal', 'money'].includes(def.type);
      const limits = number ? limitsOf(k.text, c.name) : undefined;
      if (limits && !Object.keys(limits).some((x) => x in def)) Object.assign(def, limits);
      else o.left.push({ what: k.text, why: 'write it as a rule under checks' });
    }
    const start = defaultOf(c, def);
    if (start !== undefined) def['default'] = start;
    else if (c.default !== undefined && !/^NULL\b|^''::/i.test(c.default))
      o.left.push({ what: `default of ${c.name}`, why: c.default });
    // A box that is not ticked is a value too.
    if (c.notNull && def.type !== 'bool') def['required'] = true;
    if (alone(c.name) && parent === undefined && !['multiselect', 'bool'].includes(def.type))
      def['unique'] = true;
    if (c.comment) def['description'] = c.comment.trim();
    taken.add(field);
    o.fields.push({ name: field, column: c.name, def });
  }
  for (const k of [t.primary, ...t.uniques])
    if (k && k.columns.length > 1 && !k.columns.some((c) => c === parent)) {
      const names = k.columns.map((c) => o.fields.find((f) => f.column === c));
      const fit = (f: SourceField | undefined) =>
        f && !['longtext', 'multiselect', 'attachment', 'table'].includes(f.def.type);
      if (parent === undefined && names.every(fit)) {
        // One of them alone says more already.
        if (!names.some((f) => f!.def['unique'])) (o.unique ??= []).push(names.map((f) => f!.name));
        continue;
      }
      o.left.push({ what: `unique (${k.columns.join(', ')})`, why: 'a key of several columns' });
    }
  // `(order_id, product_id)` of order lines would be a rule within one record, which there is none of.
  for (const k of t.uniques)
    if (k.columns.length > 1 && k.columns.some((c) => c === parent))
      o.left.push({ what: `unique (${k.columns.join(', ')})`, why: 'rows of a table can repeat' });
  for (const f of t.foreign)
    if (f.columns.length > 1)
      o.left.push({
        what: `link (${f.columns.join(', ')}) to ${f.table}`,
        why: 'a key of several columns',
      });
  for (const k of t.checks)
    if (k.columns.length !== 1)
      o.left.push({ what: k.text, why: 'write it as a rule under checks' });
  const texts = o.fields.filter((f) => f.def.type === 'text');
  const title =
    texts.find((f) => says(f.name, TITLE)) ??
    texts.find((f) => f.def['unique'] || !says(f.name, CODE)) ??
    texts[0];
  if (title) o.title_field = title.name;
  return o;
}
