// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The expression language (D-063) of computed fields, conditions and `set` values:
 * tokenizer → parser (AST) → static checker → evaluator. Browser-safe, never `eval`.
 * Numbers are exact decimals (scaled BigInt); dates are ISO text.
 */
import { dayStart, localDate, shiftDate, shiftMonths } from './zone.js';

// ---- AST ----

export type BinOp = '+' | '-' | '*' | '/' | '=' | '!=' | '<' | '<=' | '>' | '>=' | 'and' | 'or';

export type Expr =
  | { k: 'num'; v: string; pos: number }
  | { k: 'str'; v: string; pos: number }
  | { k: 'bool'; v: boolean; pos: number }
  | { k: 'null'; pos: number }
  | {
      k: 'ref';
      name: string;
      table?: string;
      pos: number;
      /** set by checkExpr */ t?: ExprType;
      /** of the record a line is in; set by checkExpr */ up?: true;
    }
  | { k: 'neg' | 'not'; e: Expr; pos: number }
  | { k: 'bin'; op: BinOp; l: Expr; r: Expr; pos: number }
  | { k: 'call'; fn: string; args: Expr[]; pos: number };

/** A syntax or check problem at a 1-based column of the expression text. */
export class ExprError extends Error {
  constructor(
    readonly code: 'EX001' | 'EX002' | 'EX003' | 'EX004' | 'EX006',
    readonly col: number,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
  }
}

// ---- tokenizer ----

type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'end'; v: string; pos: number };

const OPS = ['<=', '>=', '!=', '==', '+', '-', '*', '/', '=', '<', '>', '(', ')', ',', '.'];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(c)) {
      const m = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i))!;
      out.push({ t: 'num', v: m[0], pos: start });
      i += m[0].length;
    } else if (/[a-z_$]/i.test(c)) {
      const m = /^\$?[a-z_][a-z0-9_]*/i.exec(src.slice(i));
      if (!m) throw new ExprError('EX001', start + 1, `unexpected '${c}'`, 'variables: $user');
      out.push({ t: 'id', v: m[0], pos: start });
      i += m[0].length;
    } else if (c === "'" || c === '"') {
      const end = src.indexOf(c, i + 1);
      if (end < 0) throw new ExprError('EX001', start + 1, 'unclosed string', `close it with ${c}`);
      out.push({ t: 'str', v: src.slice(i + 1, end), pos: start });
      i = end + 1;
    } else {
      const op = OPS.find((o) => src.startsWith(o, i));
      if (!op) throw new ExprError('EX001', start + 1, `unexpected '${c}'`);
      if (op === '==')
        throw new ExprError('EX001', start + 1, "'==' is not an operator", "write '=' to compare");
      out.push({ t: 'op', v: op, pos: start });
      i += op.length;
    }
  }
  out.push({ t: 'end', v: '', pos: src.length });
  return out;
}

// ---- parser (precedence: or < and < not < comparison < + - < * / < unary -) ----

/** YAML ends an unquoted text in `{ ... }` at its first comma. */
export const CUT_FORMULA = "in { ... } a formula with a comma goes in quotes: 'add_months(day, 1)'";

export function parseExpr(src: string): Expr {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p]!;
  const next = () => toks[p++]!;
  const isOp = (v: string) => peek().t === 'op' && peek().v === v;
  const isWord = (v: string) => peek().t === 'id' && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v))
      fail(
        `expected '${v}'`,
        v === ')' && peek().t === 'end' ? `close it; ${CUT_FORMULA}` : undefined,
      );
    next();
  };
  function fail(msg: string, hint?: string): never {
    const t = peek();
    throw new ExprError(
      'EX001',
      t.pos + 1,
      t.t === 'end' ? `${msg} at the end` : `${msg}, got '${t.v}'`,
      hint,
    );
  }

  function or(): Expr {
    let l = and();
    while (isWord('or')) {
      const pos = next().pos;
      l = { k: 'bin', op: 'or', l, r: and(), pos };
    }
    return l;
  }
  function and(): Expr {
    let l = not();
    while (isWord('and')) {
      const pos = next().pos;
      l = { k: 'bin', op: 'and', l, r: not(), pos };
    }
    return l;
  }
  function not(): Expr {
    if (isWord('not')) {
      const pos = next().pos;
      return { k: 'not', e: not(), pos };
    }
    return cmp();
  }
  function cmp(): Expr {
    const l = add();
    const t = peek();
    if (t.t === 'op' && ['=', '!=', '<', '<=', '>', '>='].includes(t.v)) {
      next();
      return { k: 'bin', op: t.v as BinOp, l, r: add(), pos: t.pos };
    }
    return l;
  }
  function add(): Expr {
    let l = mul();
    while (isOp('+') || isOp('-')) {
      const t = next();
      l = { k: 'bin', op: t.v as BinOp, l, r: mul(), pos: t.pos };
    }
    return l;
  }
  function mul(): Expr {
    let l = unary();
    while (isOp('*') || isOp('/')) {
      const t = next();
      l = { k: 'bin', op: t.v as BinOp, l, r: unary(), pos: t.pos };
    }
    return l;
  }
  function unary(): Expr {
    if (isOp('-')) {
      const pos = next().pos;
      return { k: 'neg', e: unary(), pos };
    }
    return primary();
  }
  function primary(): Expr {
    const t = peek();
    if (t.t === 'num') return (next(), { k: 'num', v: t.v, pos: t.pos });
    if (t.t === 'str') return (next(), { k: 'str', v: t.v, pos: t.pos });
    if (isOp('(')) {
      next();
      const e = or();
      expect(')');
      return e;
    }
    if (t.t !== 'id') fail('expected a value');
    next();
    if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true', pos: t.pos };
    if (t.v === 'null') return { k: 'null', pos: t.pos };
    if (isOp('(')) {
      next();
      const args: Expr[] = [];
      if (!isOp(')')) {
        args.push(or());
        while (isOp(',')) {
          next();
          args.push(or());
        }
      }
      expect(')');
      return { k: 'call', fn: t.v, args, pos: t.pos };
    }
    if (isOp('.')) {
      next();
      const f = peek();
      if (f.t !== 'id') fail('expected a field name after .');
      next();
      return { k: 'ref', table: t.v, name: f.v, pos: t.pos };
    }
    return { k: 'ref', name: t.v, pos: t.pos };
  }

  const e = or();
  if (peek().t !== 'end') fail('unexpected text');
  return e;
}

// ---- checker ----

export type ExprType = 'number' | 'string' | 'bool' | 'date' | 'datetime' | 'null' | 'any';

/** What an expression can see: its fields (and child tables with their fields). */
export interface ExprScope {
  fields: Map<string, ExprType | 'table'>;
  tables: Map<string, Map<string, ExprType>>;
  /** For a line: the record it is in, read as `<object>.<field>`; only fields that are not worked out. */
  record?: { name: string; fields: Map<string, ExprType>; worked: ReadonlySet<string> };
}

/** Expression type of a spec field type; undefined = cannot be used in expressions. */
export function exprTypeOf(fieldType: string): ExprType | 'table' | undefined {
  switch (fieldType) {
    case 'int':
    case 'decimal':
    case 'money':
      return 'number';
    case 'text':
    case 'longtext':
    case 'select':
    case 'link':
      return 'string';
    case 'bool':
      return 'bool';
    case 'date':
    case 'datetime':
      return fieldType;
    case 'table':
      return 'table';
    default:
      return undefined;
  }
}

/** The expression of `default: = <expression>` (D-382). */
export function workedText(f: { def: unknown }): string | undefined {
  const { type, default: d } = f.def as { type?: string; default?: unknown };
  return typeof d === 'string' && d.startsWith('=') && exprTypeOf(type ?? '')
    ? d.slice(1).trim()
    : undefined;
}

const AGGREGATES = new Set(['sum', 'min', 'max', 'avg', 'count']);
/** Numbers of a day: 1 is Monday. */
const DAY_PARTS = new Set(['weekday', 'month', 'year']);
const FUNCTIONS = [
  ...AGGREGATES,
  'round',
  'ceil',
  'floor',
  'coalesce',
  'if',
  'today',
  'now',
  'hours_between',
  'add_minutes',
  'add_months',
  ...DAY_PARTS,
];

const fits = (a: ExprType, b: ExprType) =>
  a === b || a === 'null' || b === 'null' || a === 'any' || b === 'any';

/** Checks an expression; returns its type or throws ExprError at the first problem. */
export function checkExpr(e: Expr, scope: ExprScope, inTable?: string): ExprType {
  const col = e.pos + 1;
  const want = (x: Expr, t: ExprType, what: string) => {
    const got = checkExpr(x, scope, inTable);
    if (!fits(got, t)) throw new ExprError('EX004', x.pos + 1, `${what} needs ${t}, got ${got}`);
    return got;
  };
  switch (e.k) {
    case 'num':
      return 'number';
    case 'str':
      return 'string';
    case 'bool':
      return 'bool';
    case 'null':
      return 'null';
    case 'ref': {
      if (e.table !== undefined && e.table === scope.record?.name) {
        const { fields, worked, name } = scope.record;
        const ft = fields.get(e.name);
        if (!ft)
          throw worked.has(e.name)
            ? new ExprError(
                'EX003',
                col,
                `'${name}.${e.name}' is worked out itself; a line reads what is typed or fetched`,
                `write what '${e.name}' is worked out from`,
              )
            : new ExprError(
                'EX002',
                col,
                `'${e.name}' is not a field of ${name}`,
                hintOf(e.name, [...fields.keys()]),
              );
        e.up = true;
        e.t = ft;
        return ft;
      }
      if (e.table !== undefined) {
        const t = scope.tables.get(e.table);
        if (!t)
          throw new ExprError(
            'EX002',
            col,
            `'${e.table}' is not a table field`,
            hintOf(e.table, [...scope.tables.keys()]),
          );
        if (inTable !== e.table)
          throw new ExprError(
            'EX003',
            col,
            `'${e.table}.${e.name}' must be inside sum/min/max/avg of ${e.table}`,
          );
        const ft = t.get(e.name);
        if (!ft)
          throw new ExprError(
            'EX002',
            col,
            `'${e.name}' is not a field of ${e.table}`,
            hintOf(e.name, [...t.keys()]),
          );
        e.t = ft;
        return ft;
      }
      const ft = scope.fields.get(e.name);
      if (!ft)
        throw new ExprError(
          'EX002',
          col,
          `unknown field '${e.name}'`,
          (scope.record?.fields.has(e.name)
            ? `of the record it is ${scope.record.name}.${e.name}`
            : undefined) ??
            hintOf(e.name, [...scope.fields.keys()], false) ??
            `a text needs quotes: '${e.name}'; fields: ${[...scope.fields.keys()]
              .filter((n) => !/^(id|record_name|(cre|upd)ated_(at|by))$/.test(n))
              .slice(0, 12)
              .join(', ')}`,
        );
      if (ft === 'table')
        throw new ExprError(
          'EX003',
          col,
          `table '${e.name}' needs an aggregate`,
          `e.g. count(${e.name}) or sum(${e.name}.<field>)`,
        );
      e.t = ft;
      return ft;
    }
    case 'neg':
      want(e.e, 'number', "'-'");
      return 'number';
    case 'not':
      want(e.e, 'bool', "'not'");
      return 'bool';
    case 'bin': {
      if (e.op === 'and' || e.op === 'or') {
        want(e.l, 'bool', `'${e.op}'`);
        want(e.r, 'bool', `'${e.op}'`);
        return 'bool';
      }
      if (['+', '-', '*', '/'].includes(e.op)) {
        // Each side is looked at once, or a long sum would take twice as long with every term.
        const l = checkExpr(e.l, scope, inTable);
        const r = checkExpr(e.r, scope, inTable);
        const days = checkDays(e, l, r);
        if (days) return days;
        for (const [x, got] of [
          [e.l, l],
          [e.r, r],
        ] as const)
          if (!fits(got, 'number'))
            throw new ExprError('EX004', x.pos + 1, `'${e.op}' needs number, got ${got}`);
        return 'number';
      }
      const l = checkExpr(e.l, scope, inTable);
      const r = checkExpr(e.r, scope, inTable);
      const dateLike = (t: ExprType) => isDate(t) || t === 'string';
      if (!fits(l, r) && !(dateLike(l) && dateLike(r)))
        throw new ExprError('EX004', col, `cannot compare ${l} with ${r}`);
      return 'bool';
    }
    case 'call':
      return checkCall(e, scope, inTable);
  }
}

/** `due + 14`, `due - 1` and `due - lent_on`: a date and days (faz-39/05); undefined when it is none. */
function checkDays(e: Extract<Expr, { k: 'bin' }>, l: ExprType, r: ExprType): ExprType | undefined {
  const time = l === 'datetime' ? e.l : r === 'datetime' ? e.r : undefined;
  if (time)
    throw new ExprError(
      'EX004',
      time.pos + 1,
      `'${e.op}' takes dates and numbers, got datetime`,
      'add_minutes(t, n) goes on from a time; hours_between(a, b) counts between two',
    );
  if (l !== 'date' && r !== 'date') return undefined;
  if (e.op === '-' && l === 'date' && r === 'date') return 'number';
  const other = l === 'date' ? r : l;
  if (!fits(other, 'number') || !(e.op === '+' || (e.op === '-' && l === 'date')))
    throw new ExprError(
      'EX004',
      e.pos + 1,
      `${l} ${e.op} ${r} is not a calculation`,
      'date + days, date - days, or date - date for the days between',
    );
  const days = l === 'date' ? e.r : e.l;
  if (days.k === 'num' && days.v.includes('.'))
    throw new ExprError('EX004', days.pos + 1, 'days are whole numbers');
  return 'date';
}

const isDate = (t: ExprType) => t === 'date' || t === 'datetime';

function checkCall(e: Extract<Expr, { k: 'call' }>, scope: ExprScope, inTable?: string): ExprType {
  const col = e.pos + 1;
  const arity = (n: number) => {
    if (e.args.length !== n)
      throw new ExprError(
        'EX006',
        col,
        `${e.fn}() takes ${n} argument${n === 1 ? '' : 's'}, got ${e.args.length}`,
      );
  };
  if (AGGREGATES.has(e.fn)) {
    arity(1);
    if (inTable) throw new ExprError('EX003', col, `${e.fn}() inside another aggregate`);
    const arg = e.args[0]!;
    if (e.fn === 'count') {
      if (arg.k !== 'ref' || arg.table !== undefined || scope.fields.get(arg.name) !== 'table')
        throw new ExprError(
          'EX003',
          arg.pos + 1,
          'count() takes a table field',
          `e.g. count(${[...scope.tables.keys()][0] ?? 'lines'})`,
        );
      return 'number';
    }
    const table = tableOf(arg);
    if (!table || table === scope.record?.name)
      throw new ExprError(
        'EX003',
        arg.pos + 1,
        `${e.fn}() needs <table>.<field> values`,
        `e.g. ${e.fn}(lines.amount)`,
      );
    const t = checkExpr(arg, scope, table);
    if (e.fn === 'sum' || e.fn === 'avg') {
      if (!fits(t, 'number'))
        throw new ExprError('EX004', arg.pos + 1, `${e.fn}() needs number, got ${t}`);
      return 'number';
    }
    return t;
  }
  if (DAY_PARTS.has(e.fn)) {
    arity(1);
    const t = checkExpr(e.args[0]!, scope, inTable);
    if (!isDate(t) && t !== 'null' && t !== 'any')
      throw new ExprError('EX004', e.args[0]!.pos + 1, `${e.fn}() needs a date, got ${t}`);
    return 'number';
  }
  switch (e.fn) {
    case 'round': {
      arity(2);
      checkExprArg(e.args[0]!, 'number', 'round()', scope, inTable);
      const n = e.args[1]!;
      if (n.k !== 'num' || n.v.includes('.'))
        throw new ExprError(
          'EX004',
          n.pos + 1,
          'round() places must be a whole number',
          'e.g. round(x, 2)',
        );
      return 'number';
    }
    case 'ceil':
    case 'floor':
      arity(1);
      checkExprArg(e.args[0]!, 'number', `${e.fn}()`, scope, inTable);
      return 'number';
    case 'add_minutes':
    case 'add_months': {
      arity(2);
      const t = checkExpr(e.args[0]!, scope, inTable);
      if (!isDate(t) && t !== 'null' && t !== 'any')
        throw new ExprError('EX004', e.args[0]!.pos + 1, `${e.fn}() needs a date, got ${t}`);
      checkExprArg(e.args[1]!, 'number', `${e.fn}()`, scope, inTable);
      return e.fn === 'add_minutes' ? 'datetime' : 'date';
    }
    case 'coalesce': {
      if (e.args.length < 2)
        throw new ExprError('EX006', col, 'coalesce() takes 2 or more arguments');
      let t: ExprType = 'null';
      for (const a of e.args) {
        const at = checkExpr(a, scope, inTable);
        if (!fits(t, at))
          throw new ExprError('EX004', a.pos + 1, `coalesce() mixes ${t} and ${at}`);
        if (at !== 'null') t = at;
      }
      return t;
    }
    case 'if': {
      arity(3);
      checkExprArg(e.args[0]!, 'bool', 'if() condition', scope, inTable);
      const a = checkExpr(e.args[1]!, scope, inTable);
      const b = checkExpr(e.args[2]!, scope, inTable);
      if (!fits(a, b))
        throw new ExprError('EX004', e.args[2]!.pos + 1, `if() branches differ: ${a} and ${b}`);
      return a === 'null' ? b : a;
    }
    case 'today':
      arity(0);
      return 'date';
    case 'now':
      arity(0);
      return 'datetime';
    case 'hours_between':
      arity(2);
      for (const a of e.args) {
        const t = checkExpr(a, scope, inTable);
        if (!isDate(t) && t !== 'null' && t !== 'any')
          throw new ExprError('EX004', a.pos + 1, `hours_between() needs dates, got ${t}`);
      }
      return 'number';
    default:
      throw new ExprError(
        'EX006',
        col,
        `unknown function '${e.fn}'`,
        hintOf(e.fn, FUNCTIONS, false),
      );
  }
}

function checkExprArg(x: Expr, t: ExprType, what: string, scope: ExprScope, inTable?: string) {
  const got = checkExpr(x, scope, inTable);
  if (!fits(got, t)) throw new ExprError('EX004', x.pos + 1, `${what} needs ${t}, got ${got}`);
}

/** The one table an aggregate argument reads from (first `table.field` ref). */
function tableOf(e: Expr): string | undefined {
  if (e.k === 'ref') return e.table;
  if (e.k === 'neg' || e.k === 'not') return tableOf(e.e);
  if (e.k === 'bin') return tableOf(e.l) ?? tableOf(e.r);
  if (e.k === 'call')
    for (const a of e.args) {
      const t = tableOf(a);
      if (t) return t;
    }
  return undefined;
}

/** Fields an expression reads: `name` or `table.field`. */
export function exprRefs(e: Expr): string[] {
  switch (e.k) {
    case 'ref':
      return [e.table ? `${e.table}.${e.name}` : e.name];
    case 'neg':
    case 'not':
      return exprRefs(e.e);
    case 'bin':
      return [...exprRefs(e.l), ...exprRefs(e.r)];
    case 'call':
      return e.args.flatMap(exprRefs);
    default:
      return [];
  }
}

function hintOf(name: string, options: string[], list = true): string | undefined {
  const best = options
    .map((o) => ({ o, d: distance(name, o) }))
    .filter((x) => x.d <= Math.max(1, Math.floor(name.length / 3)))
    .sort((a, b) => a.d - b.d)[0];
  return best
    ? `did you mean '${best.o}'?`
    : list && options.length
      ? `known: ${options.slice(0, 8).join(', ')}`
      : undefined;
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length]!;
}

// ---- decimals ----

/** An exact decimal: `n / 10^s`. */
export interface Dec {
  n: bigint;
  s: number;
}

const DIV_SCALE = 18;

export function toDec(v: unknown): Dec | undefined {
  if (typeof v === 'bigint') return { n: v, s: 0 };
  if (typeof v === 'number') return Number.isFinite(v) ? toDec(String(v)) : undefined;
  if (typeof v !== 'string') return undefined;
  const m = /^(-)?([0-9]+)(?:\.([0-9]+))?$/.exec(v.trim());
  if (!m) return undefined;
  const frac = m[3] ?? '';
  const n = BigInt(m[2]! + frac);
  return { n: m[1] ? -n : n, s: frac.length };
}

const pow10 = (k: number) => 10n ** BigInt(k);
const align = (a: Dec, s: number) => a.n * pow10(s - a.s);

/** Rounds half away from zero to `s` places. */
export function roundDec(a: Dec, s: number): Dec {
  if (a.s <= s) return { n: align(a, s), s };
  const div = pow10(a.s - s);
  const q = a.n / div;
  const r = a.n % div;
  const up = (r < 0n ? -r : r) * 2n >= div;
  return { n: up ? q + (a.n < 0n ? -1n : 1n) : q, s };
}

/** The whole number not below (`up`) or not above it. */
function wholeDec(a: Dec, up: boolean): Dec {
  const div = pow10(a.s);
  const q = a.n / div;
  const rest = a.n % div;
  return { n: rest > 0n && up ? q + 1n : rest < 0n && !up ? q - 1n : q, s: 0 };
}

/** Decimal text with exactly `scale` places, or trimmed when no scale is given. */
export function decText(a: Dec, scale?: number): string {
  const r = scale === undefined ? a : roundDec(a, scale);
  const neg = r.n < 0n;
  let digits = (neg ? -r.n : r.n).toString().padStart(r.s + 1, '0');
  let out = r.s ? `${digits.slice(0, -r.s)}.${digits.slice(-r.s)}` : digits;
  if (scale === undefined && r.s) out = out.replace(/\.?0+$/, '');
  digits = out;
  return neg && /[1-9]/.test(digits) ? `-${digits}` : digits;
}

function arith(op: string, a: Dec, b: Dec): Dec | null {
  const s = Math.max(a.s, b.s);
  switch (op) {
    case '+':
      return { n: align(a, s) + align(b, s), s };
    case '-':
      return { n: align(a, s) - align(b, s), s };
    case '*':
      return { n: a.n * b.n, s: a.s + b.s };
    default: {
      if (b.n === 0n) return null;
      // (a / b) with DIV_SCALE extra places, rounded half away from zero.
      const num = a.n * pow10(b.s + DIV_SCALE + 1);
      const q = num / (b.n * pow10(a.s));
      return roundDec({ n: q, s: DIV_SCALE + 1 }, DIV_SCALE);
    }
  }
}

const cmpDec = (a: Dec, b: Dec) => {
  const s = Math.max(a.s, b.s);
  const x = align(a, s);
  const y = align(b, s);
  return x < y ? -1 : x > y ? 1 : 0;
};

// ---- evaluator ----

export type Value = Dec | string | boolean | null;

/** Values an expression reads at run time. */
export interface ExprEnv {
  get(name: string): unknown;
  rows(table: string): Record<string, unknown>[];
  now: Date;
  /** Time zone of `today()` and of a date's midnight; default UTC. */
  timezone?: string | undefined;
  /** The child row an aggregate is reading (`table.field` refs). */
  row?: Record<string, unknown>;
  /** The record of the line the expression is in (`<object>.<field>` refs). */
  record?: Record<string, unknown> | undefined;
}

const isDec = (v: unknown): v is Dec => typeof v === 'object' && v !== null && 'n' in v;

/** Evaluates an expression checkExpr has typed. Numbers come back as Dec; nulls propagate through arithmetic. */
export function evaluate(e: Expr, env: ExprEnv): Value {
  switch (e.k) {
    case 'num':
      return toDec(e.v)!;
    case 'str':
      return e.v;
    case 'bool':
      return e.v;
    case 'null':
      return null;
    case 'ref': {
      const v = fromRaw(
        e.up ? env.record?.[e.name] : e.table !== undefined ? env.row?.[e.name] : env.get(e.name),
      );
      return e.t === 'number' && typeof v === 'string' ? (toDec(v) ?? null) : v;
    }
    case 'neg': {
      const v = num(evaluate(e.e, env));
      return v ? { n: -v.n, s: v.s } : null;
    }
    case 'not':
      return !truthy(evaluate(e.e, env));
    case 'bin': {
      if (e.op === 'and') return truthy(evaluate(e.l, env)) && truthy(evaluate(e.r, env));
      if (e.op === 'or') return truthy(evaluate(e.l, env)) || truthy(evaluate(e.r, env));
      const l = evaluate(e.l, env);
      const r = evaluate(e.r, env);
      if (['+', '-', '*', '/'].includes(e.op)) {
        const days = dayMath(e.op, l, r);
        if (days !== undefined) return days;
        const a = num(l);
        const b = num(r);
        return a && b ? arith(e.op, a, b) : null;
      }
      return compare(e.op, l, r, env.timezone);
    }
    case 'call':
      return call(e, env);
  }
}

function fromRaw(v: unknown): Value {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number' || typeof v === 'bigint') return toDec(v) ?? null;
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'string' ? v : null;
}

const num = (v: Value): Dec | null =>
  isDec(v) ? v : typeof v === 'string' ? (toDec(v) ?? null) : null;
const truthy = (v: Value) => v === true;

/**
 * Whether a condition holds, or undefined when an empty value leaves it open (`ends >= starts`
 * without an end). `x = null` asks for the emptiness itself; a box nobody ticked is a no.
 */
export function holds(e: Expr, env: ExprEnv): boolean | undefined {
  if (e.k === 'not') {
    const v = holds(e.e, env);
    return v === undefined ? undefined : !v;
  }
  if (e.k === 'call' && e.fn === 'if') {
    const c = holds(e.args[0]!, env);
    return c === undefined ? undefined : holds(e.args[c ? 1 : 2]!, env);
  }
  if (e.k !== 'bin' || ['+', '-', '*', '/'].includes(e.op)) return truthy(evaluate(e, env));
  if (e.op === 'and' || e.op === 'or') {
    const both = [holds(e.l, env), holds(e.r, env)];
    const decides = e.op === 'or';
    if (both.includes(decides)) return decides;
    return both.includes(undefined) ? undefined : !decides;
  }
  if (e.l.k === 'null' || e.r.k === 'null') return truthy(evaluate(e, env));
  const side = (x: Expr) => {
    const v = evaluate(x, env);
    return v === null && x.k === 'ref' && x.t === 'bool' ? false : v;
  };
  const [l, r] = [side(e.l), side(e.r)];
  return l === null || r === null ? undefined : compare(e.op, l, r, env.timezone);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:/;
const isDay = (v: Value): v is string => typeof v === 'string' && DAY.test(v);
/** A date and a number of days, or the days between two dates; undefined when no date is there. */
function dayMath(op: string, l: Value, r: Value): Value | undefined {
  if (!isDay(l) && !isDay(r)) return undefined;
  if (isDay(l) && isDay(r))
    return op === '-'
      ? { n: BigInt(Math.round((Date.parse(l) - Date.parse(r)) / 86_400_000)), s: 0 }
      : null;
  const day = isDay(l) ? l : (r as string);
  const n = num(isDay(l) ? r : l);
  if (!n) return null;
  // Part of a day is none.
  const whole = Number(n.n / pow10(n.s)) * (op === '-' ? -1 : 1);
  const at = Date.parse(day) + whole * 86_400_000;
  // Years of four digits: what a date field takes.
  return at >= FIRST_DAY && at <= LAST_DAY ? shiftDate(day, whole) : null;
}
const FIRST_DAY = Date.parse('0001-01-01');
const LAST_DAY = Date.parse('9999-12-31');

/** Two texts to compare: a day and a time by the day in the app, two times by the moment. */
function alike(l: string, r: string, zone?: string): [string | number, string | number] {
  if (TIME.test(l) && TIME.test(r)) {
    const at = [Date.parse(l), Date.parse(r)] as [number, number];
    return at.some(Number.isNaN) ? [l, r] : at;
  }
  if (DAY.test(l) && TIME.test(r)) return [l, localDate(new Date(r), zone)];
  if (TIME.test(l) && DAY.test(r)) return [localDate(new Date(l), zone), r];
  return [l, r];
}

function compare(op: string, l: Value, r: Value, zone?: string): boolean {
  if (l === null || r === null) {
    const same = l === null && r === null;
    return op === '=' ? same : op === '!=' ? !same : false;
  }
  let c: number;
  if (isDec(l) || isDec(r)) {
    const a = num(l);
    const b = num(r);
    if (!a || !b) return op === '!=';
    c = cmpDec(a, b);
  } else {
    const [a, b] = typeof l === 'string' && typeof r === 'string' ? alike(l, r, zone) : [l, r];
    c = a < b ? -1 : a > b ? 1 : 0;
  }
  switch (op) {
    case '=':
      return c === 0;
    case '!=':
      return c !== 0;
    case '<':
      return c < 0;
    case '<=':
      return c <= 0;
    case '>':
      return c > 0;
    default:
      return c >= 0;
  }
}

/** The day of a value; a time counts as its day in the app. */
function dayOf(v: Value, env: ExprEnv): string | undefined {
  if (typeof v !== 'string' || DAY.test(v)) return typeof v === 'string' ? v : undefined;
  const at = new Date(v);
  return Number.isNaN(at.getTime()) ? undefined : localDate(at, env.timezone);
}

/** The moment of a value; a date counts from its midnight in the app. NaN when it is none. */
const timeOf = (v: Value, env: ExprEnv): number =>
  typeof v !== 'string' ? NaN : DAY.test(v) ? dayStart(v, env.timezone).getTime() : Date.parse(v);

function call(e: Extract<Expr, { k: 'call' }>, env: ExprEnv): Value {
  const [a, b, c] = e.args;
  if (AGGREGATES.has(e.fn)) {
    if (e.fn === 'count') return { n: BigInt(env.rows((a as { name: string }).name).length), s: 0 };
    const table = tableOf(a!)!;
    const values = env.rows(table).map((row) => evaluate(a!, { ...env, row }));
    const present = values.filter((v) => v !== null);
    if (e.fn === 'sum' || e.fn === 'avg') {
      let total: Dec = { n: 0n, s: 0 };
      for (const v of present) {
        const d = num(v);
        if (d) total = arith('+', total, d)!;
      }
      if (e.fn === 'sum') return total;
      return present.length ? arith('/', total, { n: BigInt(present.length), s: 0 }) : null;
    }
    let best: Value = null;
    for (const v of present) {
      if (best === null) best = v;
      else if (compare(e.fn === 'min' ? '<' : '>', v, best, env.timezone)) best = v;
    }
    return best;
  }
  if (DAY_PARTS.has(e.fn)) {
    const day = dayOf(evaluate(a!, env), env);
    if (day === undefined) return null;
    const n =
      e.fn === 'weekday'
        ? new Date(day).getUTCDay() || 7
        : Number(e.fn === 'month' ? day.slice(5, 7) : day.slice(0, 4));
    return { n: BigInt(n), s: 0 };
  }
  switch (e.fn) {
    case 'round': {
      const v = num(evaluate(a!, env));
      return v ? roundDec(v, Number((b as { v: string }).v)) : null;
    }
    case 'ceil':
    case 'floor': {
      const v = num(evaluate(a!, env));
      return v ? wholeDec(v, e.fn === 'ceil') : null;
    }
    case 'add_months': {
      const [day, n] = [dayOf(evaluate(a!, env), env), num(evaluate(b!, env))];
      if (day === undefined || !n) return null;
      const months = Number(wholeDec(n, n.n < 0n).n);
      const to = Number(day.slice(0, 4)) + months / 12;
      return to >= 2 && to < 9999 ? shiftMonths(day, months) : null;
    }
    case 'add_minutes': {
      const [at, n] = [timeOf(evaluate(a!, env), env), num(evaluate(b!, env))];
      const to = n ? at + Number(decText(n)) * 60_000 : NaN;
      return to >= FIRST_DAY && to <= LAST_DAY ? new Date(to).toISOString() : null;
    }
    case 'coalesce':
      for (const x of e.args) {
        const v = evaluate(x, env);
        if (v !== null) return v;
      }
      return null;
    case 'if':
      return truthy(evaluate(a!, env)) ? evaluate(b!, env) : evaluate(c!, env);
    case 'today':
      return localDate(env.now, env.timezone);
    case 'hours_between': {
      // From a to b, negative when b is earlier; a date counts from its midnight in the app (D-200, D-240).
      const [from, to] = [evaluate(a!, env), evaluate(b!, env)].map((v) => timeOf(v, env));
      if (Number.isNaN(from!) || Number.isNaN(to!)) return null;
      return arith('/', { n: BigInt(to! - from!), s: 0 }, { n: 3_600_000n, s: 0 });
    }
    default:
      return env.now.toISOString();
  }
}

/** Plain value for storage: decimals as text (rounded to `scale` when given). */
export function plainValue(v: Value, scale?: number): string | boolean | null {
  return isDec(v) ? decText(v, scale) : v;
}
