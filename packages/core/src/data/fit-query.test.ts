// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { fitQuery } from './fit-query.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: vet\nroles: [boss, desk]\n' },
  {
    path: 'objects/visit.yaml',
    text: `object: visit
search: [note]
fields:
  note: {type: text}
  day: {type: date}
  kind: {type: select, options: [check, shot]}
  tags: {type: multiselect, options: [new, old]}
  lines: {type: table, fields: {grams: {type: int}}}
  cost: {type: int, read: [boss]}
permissions: {boss: all, desk: all}
`,
  },
]).model!;
const fit = (query: string) => {
  const r = fitQuery(model, 'visit', query, { userId: 'u' });
  return [decodeURIComponent(r.query), ...r.gone];
};

it('leaves a query alone that fits, letter for letter', () => {
  const query = 'kind[in]=shot,check&day[gte]=%24today&q=a+b&sort=-day';
  expect(fitQuery(model, 'visit', query)).toEqual({ query, gone: [] });
  // What a role may not read has not gone: the server goes on to refuse it.
  expect(fit('cost=5')).toEqual(['cost=5']);
  expect(fit('')).toEqual(['']);
});

it('says which conditions went, and nothing of order', () => {
  expect(fit('room=3&kind=shot')).toEqual(['kind=shot', 'room=3']);
  expect(fit('kind=surgery')).toEqual(['', 'kind=surgery']);
  expect(fit('sort=-room,day')).toEqual(['sort=day']);
  expect(fit('sort=room&vet.name=Ada')).toEqual(['', 'vet.name=Ada']);
});

it('keeps the options of several that are left', () => {
  expect(fit('kind[in]=shot,surgery')).toEqual(['kind[in]=shot', 'kind[in]=surgery']);
  expect(fit('tags[has]=red')).toEqual(['', 'tags[has]=red']);
});

it('knows the rows of tables in a report', () => {
  const query = 'lines.grams[gt]=5&kind=shot';
  expect(fitQuery(model, 'visit', query, {}, true)).toEqual({ query, gone: [] });
  expect(fitQuery(model, 'visit', 'lines.size=5', {}, true).gone).toEqual(['lines.size=5']);
});

it('leaves out groups of a field that has gone', () => {
  expect(fit('_group=room&kind=shot')).toEqual(['kind=shot']);
  for (const q of ['_group=-day:month', '_group=kind', '_group=created_at:month'])
    expect(decodeURIComponent(fitQuery(model, 'visit', q).query)).toBe(q);
});

it('takes a very long list as one', () => {
  const many = Array.from({ length: 60_000 }, (_, i) => `v${i}`).join(',');
  expect(fitQuery(model, 'visit', `room[in]=${many}&kind=shot`).query).toBe('kind=shot');
});
