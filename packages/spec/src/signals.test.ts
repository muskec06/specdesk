// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { textEntries } from './i18n.js';
import { loadSpec } from './load.js';
import { toCanonicalJson } from './canonical.js';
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

  it('names who is told of a limit and of silence (D-340)', () => {
    const { model, diagnostics } = load(`
  heat:
    type: decimal
    of: machine
    write: [sensor]
    alerts:
      - { when: '> 80', back: 5, to: chief }
      - { when: '>80', for: 1h, to: [chief, fitter] }
      - { silent: 5m, to: chief }
`);
    expect(diagnostics).toEqual([]);
    expect(model!.app.signals![0]!.alerts).toEqual([
      { when: '> 80', for: 60_000, back: 5, to: ['chief'] },
      { when: '>80', for: 3_600_000, to: ['chief', 'fitter'] },
      { for: 300_000, to: ['chief'] },
    ]);
    expect(modelFor(model!, ['chief']).app.signals![0]).not.toHaveProperty('alerts');
  });

  it('takes a limit from a field of the record (D-344)', () => {
    const plant = (signal: string, fields = 'max: int, top: { type: decimal, read: [fitter] }') =>
      loadSpec([
        {
          path: 'app.yaml',
          text: `app: plant\nroles: [chief, fitter, sensor, site]\nsignals:\n  ${signal}\n`,
        },
        { path: MACHINE.path, text: MACHINE.text.replace('name: text', `name: text, ${fields}`) },
      ]);
    const heat = (alert: string, more = 'of: machine') =>
      plant(`heat: { type: decimal, decimals: 1, ${more}, write: [sensor], alerts: [${alert}] }`);
    const fine = heat(`{ when: '>max', back: 5, to: chief }`);
    expect([fine.diagnostics, fine.warnings]).toEqual([[], undefined]);
    expect(fine.model!.app.signals![0]).toMatchObject({ decimals: 1, alerts: [{ when: '>max' }] });
    const wrong = (r: ReturnType<typeof plant>) =>
      r.diagnostics.map((d) => `${d.code} ${d.message} | ${d.hint ?? ''}`);
    expect([
      ...wrong(heat(`{ when: '>maxi', to: chief }`)),
      ...wrong(heat(`{ when: '>name', to: chief }`)),
      ...wrong(heat(`{ when: '>top', to: chief }`)),
      ...wrong(heat(`{ when: '>max', to: chief }`, 'read: [chief]')),
      ...wrong(plant(`n: { type: int, decimals: 1, of: machine, write: [sensor] }`)),
    ]).toMatchInlineSnapshot(`
      [
        "SG006 'maxi' is not a number field of machine | did you mean 'max'?",
        "SG006 'name' is not a number field of machine | fields: max, top",
        "SG003 role chief is told of heat but may not read top | ",
        "SG006 heat is of no object, so 'max' is no limit | like '>80'",
        "SG005 int has no decimals | type: decimal has",
      ]
    `);
  });

  it('waits for a value of a choice or a yes/no (D-345)', () => {
    const of = (signal: string) =>
      loadSpec([
        {
          path: 'app.yaml',
          text: `app: plant\nroles: [chief, fitter, sensor, site]\nsignals:\n  s: { of: machine, write: [sensor], ${signal} }\n`,
        },
        MACHINE,
      ]);
    const mode = 'type: select, options: [running, stopped]';
    const fine = [
      `${mode}, alerts: [{ when: stopped, to: chief }]`,
      'type: bool, alerts: [{ when: false, for: 5m, to: chief }]',
    ].map(of);
    expect(fine.map((r) => r.diagnostics)).toEqual([[], []]);
    expect(fine.map((r) => r.model!.app.signals![0]!.alerts![0]!.when)).toEqual([
      'stopped',
      'false',
    ]);
    const wrong = [
      `${mode}, alerts: [{ when: stoped, to: chief }]`,
      `${mode}, alerts: [{ when: '>1', to: chief }]`,
      `${mode}, alerts: [{ when: stopped, back: 2, to: chief }]`,
      'type: bool, alerts: [{ when: stopped, to: chief }]',
      'type: text, alerts: [{ when: stopped, to: chief }]',
      'type: int, alerts: [{ when: true, to: chief }]',
    ].flatMap((s) => of(s).diagnostics.map((d) => `${d.code} ${d.message} | ${d.hint ?? ''}`));
    expect(wrong).toMatchInlineSnapshot(`
      [
        "SG006 'stoped' is not a value of s | did you mean 'stopped'?",
        "SG006 '>1' is not a value of s | one of running, stopped",
        "SG006 'back' is a distance; select has none | leave it out",
        "SG006 'stopped' is not a value of s | one of true, false",
        "SG006 a text has no limit | a number has; use silent, or type: select",
        "SG006 'true' is not a limit | like '>80', or '>max' of its record",
      ]
    `);
  });

  it('warns where back looks like a value and not a distance', () => {
    const over = (alert: string) =>
      (
        load(`  t: { type: decimal, of: machine, write: [sensor], alerts: [${alert}] }\n`)
          .warnings ?? []
      ).map((w) => `${w.code} ${w.message} | ${w.hint}`);
    expect(over(`{ when: '>8', back: 7, to: chief }`)).toEqual([
      "SG007 'back' is a distance: this alert is over at 1 | for over at 7 write back: 1",
    ]);
    expect(over(`{ when: '<2.5', back: 3, to: chief }`)[0]).toContain('over at 5.5');
    for (const fine of [`'>8', back: 1`, `'>0', back: 3`, `'>8'`])
      expect(over(`{ when: ${fine}, to: chief }`)).toEqual([]);
  });

  it('says what is wrong with an alert', () => {
    const alert = (a: string, type = 'decimal') =>
      says(`{ type: ${type}, of: machine, write: [sensor], read: [chief], alerts: [${a}] }`).map(
        (x) => x.replace(/^\d+ /, ''),
      );
    expect({
      both: alert(`{ when: '>1', silent: 5m, to: chief }`),
      none: alert('{ to: chief }'),
      limit: alert('{ when: 80, to: chief }').concat(alert(`{ when: hot, to: chief }`)),
      type: alert(`{ when: '>1', to: chief }`, 'bool'),
      silent: alert('{ silent: 5m, back: 2, to: chief }'),
      time: alert(`{ when: '>1', for: soon, to: chief }`).concat(
        alert('{ silent: 1s, to: chief }'),
        alert('{ silent: 30d, to: chief }'),
      ),
      twice: alert(`{ when: '>1', to: chief }, { when: '> 1', for: 60s, to: chief }`),
      who: alert('{ silent: 5m, to: cheif }').concat(alert('{ silent: 5m, to: [chief, fitter] }')),
    }).toMatchInlineSnapshot(`
      {
        "both": [
          "SG006 an alert needs one of 'when' and 'silent' | { when: '>80', for: 1m, to: chief } or { silent: 5m, to: chief }",
        ],
        "limit": [
          "SD012 invalid value for 'when'",
          "SG006 'hot' is not a limit | like '>80', or '>max' of its record",
        ],
        "none": [
          "SG006 an alert needs one of 'when' and 'silent' | { when: '>80', for: 1m, to: chief } or { silent: 5m, to: chief }",
        ],
        "silent": [
          "SG006 'back' goes with 'when' | silent says how long itself",
        ],
        "time": [
          "SG004 'for' is not a time: soon",
          "SG004 'silent' must be longer than 'every', or it is always silent",
          "SG004 'silent' of an alert must be from 1s to 7d",
        ],
        "twice": [
          "SG006 the same alert is there already | name everybody in one: to: [a, b]",
        ],
        "type": [
          "SG006 '>1' is not a value of t | one of true, false",
        ],
        "who": [
          "SG001 'cheif' is not a role or a user link field of machine | did you mean 'chief'?",
          "SG003 role fitter is told of t but may not read it",
        ],
      }
    `);
  });
});
