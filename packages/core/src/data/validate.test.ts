// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type ObjectDef } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { validateRecord } from './validate.js';

const r = loadSpec([
  { path: 'app.yaml', text: 'app: t\ncurrency: EUR\n' },
  {
    path: 'objects/thing.yaml',
    text: `object: thing
fields:
  name: { type: text, required: true, max_length: 5 }
  site: { type: text, format: url }
  phone: { type: text, format: phone }
  n: { type: int, min: 1, max: 10 }
  d: { type: decimal, precision: 5, scale: 2, gt: 0, lt: 100 }
  m: money
  ok: bool
  day: { type: date, default: today }
  at: datetime
  kind: { type: select, options: [a, b], default: a }
  other: { type: link, to: thing }
  calc: { type: money, computed: "m * 2" }
`,
  },
]);
const thing: ObjectDef = r.model!.objects[0]!;
const NOW = new Date('2026-12-12T10:00:00Z');

function issues(input: Record<string, unknown>, mode: 'insert' | 'update' = 'update'): string[] {
  return validateRecord(thing, input, mode, { now: NOW }).issues.map(
    (i) => `${i.code} ${i.message}`,
  );
}

describe('validateRecord', () => {
  it('applies defaults and requires required fields on insert', () => {
    const v = validateRecord(thing, {}, 'insert', { now: NOW });
    expect(v.values).toEqual({ day: '2026-12-12', kind: 'a' });
    expect(v.issues.map((i) => i.target)).toEqual(['thing.name']);
  });

  it('checks only given fields on update', () => {
    expect(issues({ n: 5 })).toEqual([]);
    expect(issues({ name: null })).toEqual(["DV001 'name' is required"]);
  });

  it.each([
    [{ name: 'toolong' }, "DV003 'name' has 7 characters, max 5"],
    [{ name: 5 }, "DV002 'name' must be text, got number"],
    [{ site: 'ftp://x' }, "DV007 'site' is not a valid url"],
    [{ phone: 'call me' }, "DV007 'phone' is not a valid phone"],
    [{ n: 0 }, "DV004 'n' is 0, min 1"],
    [{ n: 11 }, "DV005 'n' is 11, max 10"],
    [{ n: 1.5 }, "DV002 'n' must be a whole number, got number"],
    [{ d: '1234.5' }, "DV008 'd' allows 3 digits before the point"],
    [{ d: '1.234' }, "DV008 'd' allows 2 decimal places"],
    [{ d: '0' }, "DV021 'd' is 0, must be above 0"],
    [{ d: '100.00' }, "DV022 'd' is 100.00, must be below 100"],
    [{ m: 'ten' }, "DV002 'm' must be a number, got string"],
    [{ ok: 'yes' }, "DV002 'ok' must be true or false, got string"],
    [{ day: '2026-02-30' }, "DV012 'day' is not a valid date: '2026-02-30'"],
    [{ at: '2026-12-12 10:00' }, "DV012 'at' is not a valid datetime: '2026-12-12 10:00'"],
    [{ kind: 'c' }, "DV006 'c' is not an option of 'kind' (a|b)"],
    [{ other: 'x' }, "DV002 'other' must be a record id, got string"],
    [{ calc: 1 }, "DV009 'calc' is computed"],
  ])('%j → %s', (input, expected) => {
    expect(issues(input)).toEqual([expected]);
  });

  it('normalizes numbers and datetimes', () => {
    const v = validateRecord(
      thing,
      { d: 1.5, m: '0010.50', at: '2026-12-12T12:00:00+02:00', n: '7' },
      'update',
    );
    expect(v.values).toEqual({ d: '1.5', m: '0010.50', at: '2026-12-12T10:00:00.000Z', n: 7 });
    expect(v.issues).toEqual([]);
  });

  it('collects links for the tenant check', () => {
    const id = '01900000-0000-7000-8000-000000000001';
    expect(validateRecord(thing, { other: id }, 'update').links).toEqual([
      { target: 'thing.other', object: 'thing', id },
    ]);
  });
});
