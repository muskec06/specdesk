// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type ReportViewDef } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import type { AggregateQuery, AggregateRow } from './aggregate.js';
import type { Condition } from './query.js';
import { reportSpan, YEAR_ROWS, yearReader } from './report-year.js';

const { model } = loadSpec([
  { path: 'app.yaml', text: 'app: tr\nroles: [office]\n' },
  {
    path: 'objects/sale.yaml',
    text: 'object: sale\nfields:\n  on: date\n  shop: text\npermissions: { office: all }\n',
  },
  {
    path: 'views/sale.yaml',
    text: `object: sale
views:
  r: { type: report, group_by: [shop, 'on:month'], measures: [{ measure: count, before: year }] }
`,
  },
]);
const def = model!.objects[0]!;
const view = model!.views![0] as ReportViewDef;
const now = new Date('2028-02-29T12:00:00Z');
const span = (...where: Condition[]) => {
  const s = reportSpan(def, view, where, now);
  return Array.isArray(s) ? s : [s.span.from, s.span.until, s.span.to];
};

describe('the days of a report', () => {
  it('are those of the filter, else this year', () => {
    expect(span()).toEqual(['2028-01-01', '2028-03-01', '2029-01-01']);
    expect(span({ field: 'on', op: 'eq', value: '2028-02-28' })).toEqual([
      ...['2028-02-28', '2028-02-29', '2028-02-29'],
    ]);
    expect(
      span(
        { field: 'on', op: 'gt', value: '2027-05-09' },
        { field: 'on', op: 'lte', value: '2027-06-30' },
        { field: 'on', op: 'null', value: false },
      ),
    ).toEqual(['2027-05-10', '2027-07-01', '2027-07-01']);
    // With one end only, the other one is that of the year.
    expect(span({ field: 'on', op: 'lt', value: '2027-01-01' })[0]).toBe('2026-01-01');
    expect(span({ field: 'on', op: 'gte', value: '2030-04-01' })).toEqual([
      ...['2030-04-01', '2031-01-01', '2031-01-01'],
    ]);
    expect(span({ field: 'on', op: 'in', value: ['2027-01-01'] })).toMatchObject([
      { code: 'QL003' },
    ]);
  });

  it('refuse a day that has no year before or after (faz-30/07)', () => {
    for (const [op, value] of [
      ['gte', '9999-12-31'],
      ['eq', '9999-12-31'],
      ['lte', '9999-12-31'],
      ['lt', '0001-01-01'],
    ] as const)
      expect(span({ field: 'on', op, value }), `${op} ${value}`).toMatchObject([{ code: 'QL004' }]);
  });
});

it('leaves out a group whose rows were not all read', async () => {
  const s = reportSpan(def, view, [], now);
  if (Array.isArray(s)) throw new Error('no span');
  const names = Array.from({ length: YEAR_ROWS / 2 + 1 }, (_, i) => String(i).padStart(5, '0'));
  const aggregate = (q: AggregateQuery): Promise<AggregateRow[]> => {
    const year = String(q.where![0]!.value).slice(0, 4);
    const rows = names.flatMap((n) =>
      ['01', '02'].map((m) => ({ key: n, keys: [n, `${year}-${m}-01`], values: [2] })),
    );
    return Promise.resolve(rows.slice(0, q.limit));
  };
  const q: AggregateQuery = {
    groups: [{ field: 'shop' }, { field: 'on', by: 'month' }],
    measures: [{ fn: 'count' }],
  };
  const read = yearReader(def, view, q, s.span, s.rest, aggregate, (_, a, b) =>
    a! < b! ? -1 : a! > b! ? 1 : 0,
  );
  const { rows, cut } = await read([0, 1]);
  expect(cut).toBe(true);
  expect(rows).toHaveLength(YEAR_ROWS);
  expect(rows.at(-1)).toMatchObject({ keys: [names.at(-2), '2028-02-01'], values: [2, 2, 0] });
});
