// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';
import { fromPercent, toPercent, withoutSign } from './percent.js';

it('moves the point of a number exactly, and leaves what is no number', () => {
  for (const [fraction, percent] of [
    ['0.05', '5'],
    ['0.1255', '12.55'],
    ['1', '100'],
    ['0', '0'],
    ['-0.0005', '-0.05'],
    ['12.34567890123456789012', '1234.567890123456789012'],
  ] as const) {
    expect(toPercent(fraction)).toBe(percent);
    expect(fromPercent(percent)).toBe(fraction);
  }
  expect(toPercent('0.050000')).toBe('5');
  expect(toPercent('.5')).toBe('50');
  expect(fromPercent('5.')).toBe('0.05');
  expect(fromPercent('-0')).toBe('0');
  for (const x of ['', '-', '.', 'about 5', '1e3', '5,5', '{other}']) {
    expect(toPercent(x)).toBe(x);
    expect(fromPercent(x)).toBe(x);
  }
  expect(['5%', '%5', '% 5', ' 5 % ', '5', '%', '5%%'].map(withoutSign)).toEqual([
    '5',
    '5',
    '5',
    '5',
    undefined,
    undefined,
    undefined,
  ]);
});

const load = (field: string) => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
    {
      path: 'objects/deal.yaml',
      text: `object: deal\nfields:\n  cut: { ${field} }\n  lines: { type: table, fields: { n: int, off: { ${field} } } }\npermissions: { r: all }\n`,
    },
  ]);
  const said = (l: typeof r.warnings) => (l ?? []).map((d) => `${d.line} ${d.code} ${d.message}`);
  return { errors: said(r.diagnostics), warnings: said(r.warnings) };
};

it('is for decimals, and says when limits or places are not those of a fraction', () => {
  expect(load('type: decimal, format: percent, scale: 4, min: 0, max: 1')).toEqual({
    errors: [],
    warnings: [],
  });
  for (const type of ['int', 'money', 'text'])
    expect(load(`type: ${type}, format: percent`).errors.length).toBeGreaterThan(0);
  expect(load('type: decimal, format: email').errors.length).toBeGreaterThan(0);
  expect(load('type: decimal, format: percent, scale: 1, max: 100').warnings).toEqual([
    '3 SD064 scale 1 cannot hold 5%, which is 0.05',
    '3 SD064 max 100 is 10000%',
    '4 SD064 scale 1 cannot hold 5%, which is 0.05',
    '4 SD064 max 100 is 10000%',
  ]);
});
