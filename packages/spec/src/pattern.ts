// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a text has to look like (faz-31/05, D-306): `pattern: '[A-Z]{2}-\d{4}'`. The usual signs
 * of a regular expression, for the whole text. It is matched here, one letter after the other and
 * with every way through it at once, so that no pattern can take long, whoever wrote it; what
 * would need to go back (`\1`, looking around) is refused.
 */

/** A text with a pattern has at most so many characters. */
export const PATTERN_TEXT_MAX = 2000;
/** Places of a pattern with its repeats written out: `[A-Z]{3}` has three. */
export const PATTERN_PLACES = 500;

type Part =
  | { k: 'char'; test: (c: string) => boolean }
  | { k: 'seq' | 'or'; of: Part[] }
  | { k: 'rep'; of: Part; min: number; max: number };

/** One state: a letter to read, or ways on without one. */
interface State {
  test?: (c: string) => boolean;
  next: number[];
}

export interface Pattern {
  source: string;
  states: State[];
  end: number;
  part: Part;
}

/** Why a pattern cannot be used, and where in it. */
export class PatternError extends Error {
  constructor(
    message: string,
    readonly col: number,
    readonly hint?: string,
  ) {
    super(message);
    this.name = 'PatternError';
  }
}

const one = (source: string): ((c: string) => boolean) => {
  const re = new RegExp(`^${source}$`, 'u');
  return (c) => re.test(c);
};

function parse(source: string): Part {
  const cs = [...source];
  let i = 0;
  let last = cs.length;
  // It is about the whole text anyway.
  if (cs[0] === '^') i++;
  if (cs[last - 1] === '$' && (last < 2 || !odd(cs, last - 1))) last--;

  const or = (depth: number): Part => {
    const of = [seq(depth)];
    while (i < last && cs[i] === '|') {
      i++;
      of.push(seq(depth));
    }
    return of.length === 1 ? of[0]! : { k: 'or', of };
  };
  const seq = (depth: number): Part => {
    const of: Part[] = [];
    while (i < last && cs[i] !== '|' && !(cs[i] === ')' && depth > 0)) of.push(repeated(depth));
    return of.length === 1 ? of[0]! : { k: 'seq', of };
  };
  const repeated = (depth: number): Part => {
    const of = atom(depth);
    const at = i;
    let min: number;
    let max: number;
    const c = i < last ? cs[i] : undefined;
    if (c === '*' || c === '+' || c === '?') {
      min = c === '+' ? 1 : 0;
      max = c === '?' ? 1 : Infinity;
      i++;
    } else if (c === '{') {
      const m = /^\{(\d{1,4})(?:(,)(\d{1,4})?)?\}/.exec(cs.slice(i, last).join(''));
      if (!m) throw new PatternError('a { that is no repeat', at + 1, 'write {3}, {2,4} or \\{');
      min = Number(m[1]);
      max = m[3] !== undefined ? Number(m[3]) : m[2] ? Infinity : min;
      if (max < min) throw new PatternError(`${m[0]} has its numbers the wrong way`, at + 1);
      i += m[0].length;
    } else return of;
    // As few or as many as possible is the same for a whole text.
    if (cs[i] === '?' && i < last) i++;
    if (i < last && /[*+?]/.test(cs[i]!)) throw new PatternError('repeats a repeat', i + 1);
    return { k: 'rep', of, min, max };
  };
  const atom = (depth: number): Part => {
    const at = i;
    const c = cs[i++]!;
    if (c === '(') {
      if (depth >= 20) throw new PatternError('too many groups in each other', at + 1);
      if (cs[i] === '?') {
        if (cs[i + 1] !== ':')
          throw new PatternError(
            'looks around or names a group, which a pattern cannot',
            at + 1,
            'say it without (?: write what the text looks like from start to end',
          );
        i += 2;
      }
      const of = or(depth + 1);
      if (i >= last || cs[i] !== ')') throw new PatternError('a ( without its )', at + 1);
      i++;
      return of;
    }
    if (c === ')') throw new PatternError('a ) without its (', at + 1);
    if (/[*+?]/.test(c)) throw new PatternError(`nothing before ${c} to repeat`, at + 1);
    if (c === '^' || c === '$')
      throw new PatternError(`${c} inside`, at + 1, `for the sign itself write \\${c}`);
    if (c === '{' || c === '}' || c === ']')
      throw new PatternError(`a ${c} on its own`, at + 1, `for the sign itself write \\${c}`);
    if (c === '[') {
      if (cs[i] === '^') i++;
      while (i < last && cs[i] !== ']') i += cs[i] === '\\' ? 2 : 1;
      if (i >= last) throw new PatternError('a [ without its ]', at + 1);
      i++;
      return char(cs.slice(at, i).join(''), at);
    }
    if (c !== '\\') return char(c === '.' ? '.' : /[/]/.test(c) ? `\\${c}` : c, at);
    const e = i < last ? cs[i++] : undefined;
    if (e === undefined) throw new PatternError('ends with a \\', at + 1);
    if (/[1-9k]/.test(e))
      throw new PatternError('repeats what a group found, which a pattern cannot', at + 1);
    if (e === 'b' || e === 'B')
      throw new PatternError(`\\${e} looks around, which a pattern cannot`, at + 1);
    if ((e === 'p' || e === 'P') && cs[i] === '{') {
      while (i < last && cs[i] !== '}') i++;
      i++;
      return char(cs.slice(at, i).join(''), at);
    }
    if (/[dDwWsSt]/.test(e)) return char(`\\${e}`, at);
    if (/[\p{L}\p{N}]/u.test(e))
      throw new PatternError(`\\${e} is not known`, at + 1, `write ${e}, or \\d \\w \\s \\p{L}`);
    return { k: 'char', test: (x) => x === e };
  };
  const char = (text: string, at: number): Part => {
    try {
      return { k: 'char', test: one(text) };
    } catch {
      throw new PatternError(`'${text}' is not a set of letters`, at + 1);
    }
  };

  const all = or(0);
  if (i < last) throw new PatternError('a ) without its (', i + 1);
  return all;
}

/** Whether an odd number of \ stands before `at`: the sign there is meant as such. */
function odd(cs: string[], at: number): boolean {
  let n = 0;
  while (cs[at - 1 - n] === '\\') n++;
  return n % 2 === 1;
}

const known = new Map<string, Pattern>();

/** Throws a PatternError for one that cannot be used. */
export function parsePattern(source: string): Pattern {
  const had = known.get(source);
  if (had) return had;
  const part = parse(source);
  const states: State[] = [];
  let steps = 0;
  const add = (s: State): number => states.push(s) - 1;
  /** The state that starts `p` and goes on to `to`. */
  const build = (p: Part, to: number): number => {
    // Counted here, not by state: a repeat of nothing makes none.
    if (++steps > PATTERN_PLACES * 3)
      throw new PatternError(
        `has more than ${PATTERN_PLACES} places with its repeats written out`,
        1,
        'repeat less; max_length limits how long the text is',
      );
    switch (p.k) {
      case 'char':
        return add({ test: p.test, next: [to] });
      case 'seq':
        return p.of.reduceRight((next, x) => build(x, next), to);
      case 'or':
        return add({ next: p.of.map((x) => build(x, to)) });
      case 'rep': {
        let at = to;
        if (p.max === Infinity) {
          const loop = add({ next: [to] });
          states[loop]!.next.unshift(build(p.of, loop));
          at = loop;
        } else
          for (let n = p.min; n < p.max; n++) {
            const skip = add({ next: [to] });
            states[skip]!.next.unshift(build(p.of, at));
            at = skip;
          }
        for (let n = 0; n < p.min; n++) at = build(p.of, at);
        return at;
      }
    }
  };
  const end = add({ next: [] });
  states.push({ next: [build(part, end)] });
  const out = { source, states, end, part };
  if (known.size > 500) known.clear();
  known.set(source, out);
  return out;
}

/** `yes`, `more` when what is typed so far can still become one, or `no`. */
export function fits(source: string, text: string): 'yes' | 'more' | 'no' {
  const { states, end } = parsePattern(source);
  const chars = [...text];
  if (chars.length > PATTERN_TEXT_MAX) return 'no';
  let now = new Set<number>();
  const go = (into: Set<number>, from: number) => {
    const todo = [from];
    while (todo.length) {
      const s = todo.pop()!;
      if (into.has(s)) continue;
      into.add(s);
      if (!states[s]!.test) todo.push(...states[s]!.next);
    }
  };
  go(now, states.length - 1);
  for (const c of chars) {
    const next = new Set<number>();
    for (const s of now) if (states[s]!.test?.(c)) go(next, states[s]!.next[0]!);
    if (!next.size) return 'no';
    now = next;
  }
  return now.has(end) ? 'yes' : 'more';
}

const SETS = ['ABCDEFGHJKLMNPRSTUVYZ0123456789', 'abcdefghjkmnprstuvyz', '-/. _,:;#+()'];

/** A text that fits, for sample data and hints; undefined when none was found. */
export function patternSample(source: string, rand: () => number): string | undefined {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const make = (p: Part): string => {
    switch (p.k) {
      case 'char': {
        for (const set of SETS) {
          const some = [...set].filter(p.test);
          if (some.length) return pick(some);
        }
        for (let c = 33; c < 0x2000; c++)
          if (p.test(String.fromCodePoint(c))) return String.fromCodePoint(c);
        return '?';
      }
      case 'seq':
        return p.of.map(make).join('');
      case 'or':
        return make(pick(p.of));
      case 'rep': {
        const more = Math.min(p.max - p.min, 3);
        const n = p.min + Math.floor(rand() * (more + 1));
        return Array.from({ length: n }, () => make(p.of)).join('');
      }
    }
  };
  for (let tries = 0; tries < 20; tries++) {
    const text = make(parsePattern(source).part);
    if (text && fits(source, text) === 'yes') return text;
  }
  return undefined;
}
