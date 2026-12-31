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
