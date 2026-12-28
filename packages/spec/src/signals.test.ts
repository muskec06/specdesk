// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { textEntries } from './i18n.js';
import { loadSpec, toCanonicalJson } from './load.js';
import { signalMisfit, signalTime } from './signals.js';

const MACHINE = {
  path: 'objects/machine.yaml',
  text: `object: machine
fields: { name: text }
permissions:
  chief: all
  fitter: [read]
  sensor: [read]
  site: [create]
`,
};
const load = (signals: string, more = '') =>
  loadSpec([
    {
      path: 'app.yaml',
      text: `app: plant\nroles: [chief, fitter, sensor, site]\n${more}signals:\n${signals}`,
    },
    MACHINE,
  ]);
/** `line code message | hint`, one signal `t` per case. */
const says = (body: string, more = '') =>
  load(`  t: ${body}\n`, more).diagnostics.map(
    (d) => `${d.line} ${d.code} ${d.message}${d.hint ? ` | ${d.hint}` : ''}`,
  );

describe('signals in the spec (D-322)', () => {
  it('fills in who reads, how often and how long it is fresh', () => {
    const { model, diagnostics } = load(`
  temperature: { type: decimal, unit: °C, of: machine, write: [sensor], every: 5s }
  state:
    type: select
    label: { en: State, tr: Durum }
    options: [running, { value: off, label: Stopped, tone: danger }]
    of: machine
    read: [chief]
    write: [sensor]
    stale_after: 5m
    sample: [running]
  hourly: { type: int, read: [chief], write: [sensor], every: 1h }
`);
    expect(diagnostics).toEqual([]);
    expect(model!.app.signals).toEqual([
      {
        name: 'temperature',
        type: 'decimal',
        label: { en: 'Temperature' },
        unit: '°C',
        of: 'machine',
        read: ['chief', 'fitter', 'sensor'],
        write: ['sensor'],
        every: 5000,
        stale_after: 60_000,
      },
      {
        name: 'state',
        type: 'select',
        label: { en: 'State', tr: 'Durum' },
        options: [
          { value: 'running', label: { en: 'Running' } },
          { value: 'off', label: { en: 'Stopped' }, tone: 'danger' },
        ],
        of: 'machine',
        read: ['chief'],
        write: ['sensor'],
        every: 1000,
        stale_after: 300_000,
        sample: ['running'],
      },
      // Not stale before the next one can come.
      expect.objectContaining({ name: 'hourly', every: 3_600_000, stale_after: 10_800_000 }),
    ]);
  });

  it('is not in the model of a role that may not read it', () => {
    const { model } = load(`
  temperature: { type: decimal, of: machine, read: [fitter], write: [sensor] }
  state: { type: bool, read: [chief, fitter], write: [sensor] }
`);
    const names = (roles: string[]) => modelFor(model!, roles).app.signals?.map((s) => s.name);
    expect(names(['fitter'])).toEqual(['temperature', 'state']);
    expect(names(['chief'])).toEqual(['state']);
    // Not even one it sends.
    expect(names(['sensor'])).toEqual([]);
    expect(toCanonicalJson(modelFor(model!, ['sensor']))).not.toContain('temperature');
    expect(names([])).toEqual([]);
  });

  it.each<[string, string[]]>([
    [
      '{ type: decimal, of: machin, write: [sensor] }',
      ["4 SG001 unknown object 'machin' | did you mean 'machine'?"],
    ],
    [
      '{ type: decimal, read: [cheif], write: [sensor] }',
      ["4 SG001 unknown role 'cheif' | did you mean 'chief'?"],
    ],
    ['{ type: decimal, of: machine }', ['4 SG003 no role may write t | write: [<role>]']],
    ['{ type: decimal, write: [sensor] }', ['4 SG003 no role may read t | read: [<role>, ...]']],
    [
      '{ type: decimal, of: machine, read: [], write: [sensor] }',
      ['4 SG003 no role may read t | read: [<role>, ...]'],
    ],
    [
      '{ type: decimal, of: machine, write: [site] }',
      [
        '4 SG003 role site may not read machine, so it cannot write t of one | add permissions site: [read] in objects/machine.yaml, or leave the role out',
      ],
    ],
    [
      '{ type: decimal, of: machine, write: [sensor], every: 100ms }',
      ["4 SG004 'every' must be from 250ms to 1h"],
    ],
    [
      '{ type: decimal, of: machine, write: [sensor], every: 5 }',
      ["4 SG004 'every' is not a time: 5"],
    ],
    [
      '{ type: decimal, of: machine, write: [sensor], every: 1m, stale_after: 30s }',
      ["4 SG004 'stale_after' must be longer than 'every', or each value is stale before the next"],
    ],
    [
      '{ type: decimal, of: machine, write: [sensor], stale_after: 30d }',
      ["4 SG004 'stale_after' must be at most 7d"],
    ],
    [
      '{ type: select, of: machine, write: [sensor], sample: [a] }',
      ['4 SG005 a select needs options | options: [<value>, ...]'],
    ],
    [
      '{ type: bool, of: machine, write: [sensor], unit: °C, options: [a], sample: [1] }',
      [
        '4 SG005 bool has no unit',
        '4 SG005 bool has no options',
        '4 SG005 sample 1 must be true or false',
      ],
    ],
    [
      '{ type: money, of: machine, write: [sensor] }',
      ["4 SD013 'money' not allowed in 'type'; expected int|decimal|bool|select|text"],
    ],
    [
      '{ type: int, of: machine, writes: [sensor] }',
      ["4 SD010 unknown key 'writes' | did you mean 'write'?"],
    ],
  ])('%s', (body, expected) => {
    expect(says(body)).toEqual(expected);
  });

  it('is not named like an object, nor open to a public form', () => {
    expect(
      load('  machine: { type: int, read: [chief], write: [sensor] }\n').diagnostics.map(
        (d) => `${d.code} ${d.message}`,
      ),
    ).toEqual(["SG002 'machine' is an object already"]);
    expect(
      says(
        '{ type: int, read: [site], write: [sensor] }',
        'forms: { report: { object: machine, role: site, fields: [name] } }\n',
      ).join(),
    ).toMatch(/FM004 role site of a public form may also read signal t/);
  });

  it('has its labels translated, whatever it is called', () => {
    const data = { signals: { label: { type: 'int', label: 'Queue' } } };
    expect(textEntries(data).map((e) => e.path.join('.'))).toEqual(['signals.label.label']);
  });

  it('knows its times and values', () => {
    expect(['250ms', '2s', '5m', '1h', '1d', '0s', '1.5s', '5'].map(signalTime)).toEqual([
      250,
      2000,
      300_000,
      3_600_000,
      86_400_000,
      undefined,
      undefined,
      undefined,
    ]);
    expect(signalMisfit({ type: 'decimal' }, NaN)).toBe('must be a number');
    expect(signalMisfit({ type: 'int' }, 1.5)).toBe('must be a whole number');
    expect(signalMisfit({ type: 'text' }, 'x'.repeat(201))).toMatch(/at most 200/);
    expect(signalMisfit({ type: 'select', options: [{ value: 'a' }] }, 'a')).toBeUndefined();
    expect(signalMisfit({ type: 'select', options: ['a'] }, 'b')).toBe('must be one of a');
  });
});
