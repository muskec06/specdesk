// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rules between the fields of a record (faz-29/01). */
import { describe, expect, it } from 'vitest';
import { brokenChecks } from './checks.js';
import { loadSpec } from './load.js';
import { modelFor } from './field-access.js';

const load = (checks: string, more = '') =>
  loadSpec([
    { path: 'app.yaml', text: `app: a\nroles: [r, guest]\ntimezone: Europe/Istanbul\n${more}` },
    {
      path: 'objects/s.yaml',
      text: `object: s
fields:
  starts_at: datetime
  ends_at: datetime
  day: date
  seats: int
  room: text
  state: { type: select, options: [open, closed] }
  ok: bool
  secret: { type: int, read: [r] }
  old: { type: int, hidden: true }
  lines: { type: table, fields: { qty: int } }
  total: { type: int, computed: sum(lines.qty) }
permissions: { r: all, guest: all }
checks:
${checks}`,
    },
  ]);
const NOW = new Date('2027-01-15T22:30:00Z'); // the 16th in Istanbul
const breaks = (must: string, doc: Record<string, unknown>, before?: Record<string, unknown>) => {
  const { model, diagnostics } = load(`  c: { must: "${must}", message: No }\n`);
  expect(diagnostics).toEqual([]);
  return brokenChecks(model!.objects[0]!, doc, before, NOW).length > 0;
};

describe('a rule between fields', () => {
  it('compares times by the moment and days by the day of the app', () => {
    const at = (starts_at: string, ends_at: string) =>
      breaks('ends_at >= starts_at', { starts_at, ends_at });
    expect(at('2027-01-15T08:00:00Z', '2027-01-15T07:59:00.000Z')).toBe(true);
    expect(at('2027-01-15T08:00:00Z', '2027-01-15T08:00:00.000Z')).toBe(false);
    expect(
      breaks('ends_at > starts_at', {
        starts_at: '2027-01-15T08:00Z',
        ends_at: '2027-01-15T08:00:00.000Z',
      }),
    ).toBe(true);
    // 22:30 in UTC is the next day there.
    expect(
      breaks('starts_at <= day', { starts_at: '2027-01-15T22:30:00Z', day: '2027-01-15' }),
    ).toBe(true);
    expect(
      breaks('starts_at <= day', { starts_at: '2027-01-15T20:30:00Z', day: '2027-01-15' }),
    ).toBe(false);
    expect(breaks('day >= today()', { day: '2027-01-15' })).toBe(true);
    expect(breaks('day >= today()', { day: '2027-01-16' })).toBe(false);
  });

  it('is not broken by an empty value, unless it asks for it', () => {
    expect(breaks('ends_at >= starts_at', { starts_at: '2027-01-15T08:00:00Z' })).toBe(false);
    expect(breaks('not (ends_at < starts_at)', { ends_at: null })).toBe(false);
    expect(breaks('seats > 0 and seats < 10', { seats: null })).toBe(false);
    expect(breaks('seats > 0 and room != null', { seats: null, room: null })).toBe(true);
    expect(breaks("state != 'open' or room != null", { state: 'open' })).toBe(true);
    expect(breaks("state != 'open' or room != null", { state: 'open', room: 'A' })).toBe(false);
    expect(breaks("if(state = 'open', seats > 0, true)", { state: 'open', seats: 0 })).toBe(true);
    expect(breaks("if(state = 'open', seats > 0, true)", { seats: 0 })).toBe(false);
    expect(breaks('ok', { ok: null })).toBe(true);
    expect(breaks('ok = true', { ok: null })).toBe(true);
  });

  it('reads the rows of a table, and is asked again only when a value it reads changed', () => {
    const doc = { lines: [{ qty: 2 }, { qty: 3 }], total: 5, seats: 4 };
    expect(breaks('sum(lines.qty) <= seats', doc)).toBe(true);
    expect(breaks('total <= seats', doc)).toBe(true);
    expect(breaks('total <= seats', { ...doc, room: 'B' }, doc)).toBe(false);
    expect(breaks('total <= seats', { ...doc, seats: 3 }, doc)).toBe(true);
  });

  it('says what cannot work', () => {
    const codes = (check: string) =>
      load(`  c: { ${check}, message: No }\n`).diagnostics.map((d) => `${d.code} ${d.message}`);
    expect(codes('must: ends_at')).toEqual([
      'EX004 gives datetime, but a rule needs yes or no (col 1)',
    ]);
    expect(codes('must: seats < sta')).toEqual(["EX002 unknown field 'sta' (col 9)"]);
    expect(codes('must: 1 < 2')).toEqual([
      "SD056 '1 < 2' reads no field: it is the same for every record",
    ]);
    expect(codes('must: seats > seats')).toEqual([
      "SD056 it can never hold: 'seats' is compared with itself",
    ]);
    expect(codes(`must: "ok and state = 'shut'"`)).toEqual([
      "SD056 it can never hold: 'shut' is not an option of state",
    ]);
    expect(codes(`must: "ok or state = 'shut'"`)).toEqual([]);
    expect(codes('must: old < seats')).toEqual([
      "SD056 the message would stand at 'old', which is hidden",
    ]);
    expect(codes('must: old < seats, field: seats')).toEqual([]);
    expect(codes('must: seats > 0, field: sets')).toEqual(["SD056 'sets' is not a field of s"]);
  });

  it('has its words in every language, and goes from those who may not see a value of it', () => {
    const { model, warnings } = load(
      '  a: { must: seats > 0, message: { en: Some, tr: Olsun } }\n  b: { must: seats > secret, message: { en: More } }\n',
      'languages: [en, tr]\n',
    );
    expect((warnings ?? []).map((w) => w.code)).toEqual(['IN002', 'IN001']);
    expect(model!.objects[0]!.checks).toEqual([
      { name: 'a', must: 'seats > 0', message: { en: 'Some', tr: 'Olsun' }, field: 'seats' },
      { name: 'b', must: 'seats > secret', message: { en: 'More' }, field: 'seats' },
    ]);
    const seen = modelFor(model!, ['guest']).objects[0]!;
    expect(seen.checks!.map((c) => c.name)).toEqual(['a']);
  });
});
