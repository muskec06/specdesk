// SPDX-License-Identifier: AGPL-3.0-or-later
/** Screens of an app in Istanbul (faz-22/01b): at 22:30 UTC it is tomorrow there. */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { loadCalendarView, reschedule } from './calendar.js';
import { clockText, clockValue, zoneCity } from './clock.js';
import { loadDashboard } from './dashboard.js';
import type { DataSource, DocLike } from './source.js';
import { assignmentModels, formStart, formView, inZone } from './form-view.js';

const spec = (zone: string): SpecModel =>
  loadSpec([
    { path: 'app.yaml', text: `app: clinic\ntimezone: ${zone}\nroles: [boss]\n` },
    {
      path: 'objects/visit.yaml',
      text: `object: visit
title_field: name
fields:
  name: text
  day: { type: date, default: today }
  seen: { type: datetime, default: now }
  hours: { type: decimal, scale: 1, computed: "hours_between(day, seen)" }
permissions: { boss: all }
`,
    },
    {
      path: 'views/visit.yaml',
      text: 'object: visit\nviews: { plan: { type: calendar, date_field: seen } }\n',
    },
    {
      path: 'views/_app.yaml',
      text: `pages:
  home:
    type: dashboard
    blocks:
      - kpi: { object: visit, measure: count, date: seen, period: month, label: Visits }
      - timeline: { object: visit, date: seen, label: Latest }
`,
    },
  ]).model!;

const model = spec('Europe/Istanbul');
const NOW = new Date('2026-12-31T22:30:00Z');
const o = { lang: 'en' as const, now: NOW };
const doc = (name: string, seen: string) =>
  ({ id: name, record_name: name, version: 1, name, seen }) as unknown as DocLike;
const rows = [doc('Late', '2026-12-31T22:30:00.000Z'), doc('Early', '2026-12-31T20:30:00.000Z')];

function source(asked: string[] = []): DataSource {
  return {
    list: async (_o: string, q: string) => (asked.push(q), { rows, total: 2 }),
    aggregate: async (_o: string, q: string) => (
      asked.push(q),
      q.includes('group=') ? [{ key: '2027-01-01', values: [1] }] : [{ key: null, values: [1] }]
    ),
    update: async (_o: string, _id: string, patch: Record<string, unknown>) => patch as never,
  } as unknown as DataSource;
}

describe('an app with a time zone', () => {
  it('reads and writes times on its clock', () => {
    expect(clockText('2026-12-31T22:30:15Z', 'Europe/Istanbul')).toBe('2027-01-01T01:30');
    expect(clockValue('2027-01-01T01:30', 'Europe/Istanbul')).toBe('2026-12-31T22:30:00.000Z');
    expect(clockValue('2027-01-01T01:30', undefined)).toBe('2027-01-01T01:30:00.000Z');
    // What is typed on the way to a year stays as typed.
    for (const v of ['', '0002-01-01T01:30', '$now-4h'])
      expect(clockText(clockValue(v, 'Europe/Istanbul'), 'Europe/Istanbul')).toBe(
        v.startsWith('$') ? '' : v,
      );
    expect([zoneCity('America/New_York'), zoneCity(undefined)]).toEqual(['New York', 'UTC']);
  });

  it('starts a form with its day, hour and formulas', () => {
    const vm = formView(model, 'visit', undefined, o);
    const text = Object.fromEntries(vm.fields.map((f) => [f.name, f.text]));
    expect(text).toMatchObject({
      day: 'Jan 1, 2027',
      seen: 'Jan 1, 2027, 1:30 AM',
      hours: '1.5',
    });
    const def = model.objects[0]!;
    expect(formStart(def, 'seen=2027-01-02T09:00').prefill).toEqual({
      seen: '2027-01-02T06:00:00.000Z',
    });
  });

  it('puts records on its days in a calendar and keeps their hour when moved', async () => {
    const asked: string[] = [];
    const vm = await loadCalendarView(source(asked), model, 'visit', 'plan', '', o);
    expect([vm.label, vm.days.find((d) => d.today)?.date]).toEqual(['January 2027', '2027-01-01']);
    expect(asked[0]).toContain('seen[gte]=2026-12-27T21:00:00.000Z');
    const on = (date: string) =>
      vm.days.find((d) => d.date === date)!.events.map((e) => `${e.time} ${e.title}`);
    expect([on('2027-01-01'), on('2026-12-31')]).toEqual([['01:30 Late'], ['23:30 Early']]);

    // Berlin, over the change of March 29: 09:00 stays 09:00.
    const berlin = await loadCalendarView(source(), spec('Europe/Berlin'), 'visit', 'plan', '', o);
    const moved = await reschedule(
      source(),
      berlin,
      { id: 'x', version: 1, start: '2026-03-28', value: '2026-03-28T08:00:00.000Z' },
      '2026-03-30',
    );
    expect(moved['seen']).toBe('2026-03-30T07:00:00.000Z');
  });

  it('counts its months on a dashboard and groups a timeline by its days', async () => {
    const asked: string[] = [];
    const page = await loadDashboard(source(asked), model, model.pages![0]!, o);
    const [kpi, line] = page.blocks as unknown as [
      { trend: unknown[] },
      { days: { label: string }[] },
    ];
    expect(
      asked.some((q) =>
        q.includes('seen[gte]=2026-12-31T21:00:00.000Z&seen[lt]=2027-01-31T21:00:00.000Z'),
      ),
    ).toBe(true);
    expect(kpi.trend.at(-1)).toBe(1);
    expect(JSON.stringify(line)).toMatch(/Jan 1, 2027.*Late.*Dec 31, 2026.*Early/);
  });

  it('knows what is overdue there', () => {
    const items = [
      {
        id: 'a',
        user: { id: 'u', name: 'Ann', email: 'a@x.io' },
        due_date: '2026-12-31',
        done_at: null,
        mine: true,
      },
    ] as never;
    expect(assignmentModels(items, inZone(model, o))[0]!.overdue).toBe(true);
    expect(assignmentModels(items, o)[0]!.overdue).toBe(false);
  });
});
