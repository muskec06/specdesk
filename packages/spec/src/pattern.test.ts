// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { fits, parsePattern, patternSample } from './pattern.js';
import { loadSpec } from './load.js';

describe('patterns (faz-31/05)', () => {
  it('fits the whole text, and knows what can still become one', () => {
    const p = '[A-Z]{2}-\\d{4}';
    expect(['AB-1234', 'AB-12', '', 'ab-1234', 'AB-12345', 'AB1'].map((x) => fits(p, x))).toEqual([
      'yes',
      'more',
      'more',
      'no',
      'no',
      'no',
    ]);
  });

  /** The same as the browser's own, for everything both know. */
  it('means what a regular expression means', () => {
    const patterns = [
      'a*',
      '(ab|a)(bc)?',
      '(a|b)*abb',
      'a{2,3}b?',
      'a{2,}',
      '(?:a+b)+',
      '^a.c$',
      'a??b+?',
      '[^a]b',
      '(a?){3}b',
      '|a',
      '(a*)*b',
      '[\\w-]+',
      '\\p{Lu}b',
      'a\\.b|a\\$',
      'a{0}b',
    ];
    const texts = [''];
    for (const n of [0, 1, 2, 3, 4])
      for (const t of texts.filter((x) => x.length === n)) texts.push(t + 'a', t + 'b', t + 'c');
    texts.push('a.b', 'a$', 'Ab', 'a-b', 'a\nc');
    for (const p of patterns) {
      const re = new RegExp(`^(?:${p.replace(/^\^|(?<!\\)\$$/g, '')})$`, 'u');
      for (const x of texts) expect([p, x, fits(p, x) === 'yes']).toEqual([p, x, re.test(x)]);
    }
  });

  it('takes no longer for one that stops a regular expression', () => {
    const from = performance.now();
    for (const p of ['(a+)+b', '(a|a)*b', '(a|aa)+$', '(.*)*x', '(\\w+\\s?)*!'])
      expect(fits(p, 'a'.repeat(2000))).not.toBe('no');
    expect(fits('.*.*.*.*.*!', 'a'.repeat(2000))).toBe('more');
    expect(performance.now() - from).toBeLessThan(2000);
    expect(fits('a*', 'a'.repeat(2001))).toBe('no');
  });

  it.each([
    ['(?=a)b', /looks around/],
    ['(a)\\1', /what a group found/],
    ['\\bword', /looks around/],
    ['(ab', /without its \)/],
    ['ab)', /without its \(/],
    ['[a', /without its \]/],
    ['[z-a]', /not a set/],
    ['a{3,1}', /wrong way/],
    ['a{x}', /no repeat/],
    ['*a', /nothing before/],
    ['a**', /repeats a repeat/],
    ['a^b', /inside/],
    ['a\\', /ends with/],
    ['\\q', /not known/],
    ['((a{50}){50}){50}', /places/],
    ['((((){9999}){9999}){9999}){9999}', /places/],
    ['('.repeat(30) + 'a' + ')'.repeat(30), /too many groups/],
  ])('refuses %s', (p, why) => {
    expect(() => parsePattern(p)).toThrow(why);
  });

  it('makes a text that fits', () => {
    let n = 0;
    const rand = () => (n = (n * 7 + 0.37) % 1);
    for (const p of ['[A-Z]{2}-\\d{4}', '\\d{2} [A-Z]{1,3} \\d{2,4}', '(İ|ş)+', 'https?://.+'])
      expect(fits(p, patternSample(p, rand)!)).toBe('yes');
  });
});

const app = (fields: string, more = '') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: t\nroles: [a]\n' },
    {
      path: 'objects/booking.yaml',
      text: `object: booking\nfields:\n${fields}\n${more}permissions:\n  a: all\n`,
    },
  ]);
const said = (r: ReturnType<typeof app>) =>
  r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

describe('the checks', () => {
  it('reads both into the model', () => {
    const r = app(
      "  room: text\n  day: date\n  code: { type: text, pattern: '[A-Z]\\d', pattern_message: { en: Like A1, tr: A1 gibi } }",
      'unique: [[room, day]]\n',
    );
    expect(said(r)).toEqual([]);
    const o = r.model!.objects[0]!;
    expect(o.unique).toEqual([['room', 'day']]);
    expect(o.fields[2]).toMatchObject({
      pattern: '[A-Z]\\d',
      pattern_message: { en: 'Like A1', tr: 'A1 gibi' },
    });
  });

  it('names a wrong one by its line', () => {
    expect(
      said(
        app(
          [
            "  a: { type: text, pattern: '(a', pattern_message: x }",
            "  b: { type: text, pattern: 'a+' }",
            '  c: { type: text, pattern_message: x }',
            "  d: { type: text, pattern: 'a+', pattern_message: x, default: b, sample: [a, c] }",
            '  e: { type: text, unique: true }',
            '  f: { type: longtext }',
          ].join('\n'),
          'unique:\n  - [a, x]\n  - [a]\n  - [b, e]\n  - [f, a, a]\n  - [c, d]\n  - [d, c]\n',
        ),
      ),
    ).toEqual([
      '3 SD060 a ( without its ) (col 1)',
      '4 SD060 a pattern needs words for the person who types something else',
      '5 SD060 pattern_message goes with a pattern',
      "6 SD060 default 'b' does not fit the pattern a+",
      "6 SD060 sample 'c' does not fit the pattern a+",
      "10 SD059 'x' is not a field of booking",
      '11 SD059 one field alone',
      "12 SD059 'e' is unique by itself",
      "13 SD059 'f' is a longtext",
      "13 SD059 'a' is here twice",
      '15 SD059 d, c is already listed',
    ]);
  });
});
