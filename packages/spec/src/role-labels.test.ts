// SPDX-License-Identifier: AGPL-3.0-or-later
/** What people read for a role (D-376). */
import { expect, it } from 'vitest';
import { loadSpec, madeNames, textEntries } from './index.js';

const load = (app: string) =>
  loadSpec([
    { path: 'app.yaml', text: `app: x\n${app}` },
    {
      path: 'objects/a.yaml',
      text: 'object: a\nfields: { t: { type: text } }\npermissions: { front_desk: all }\n',
    },
  ]);

it('keeps a label for a role in every language', () => {
  const r = load(
    'roles: [front_desk]\nrole_labels: { front_desk: { en: Front, tr: Banko }, admin: Owner }\n',
  );
  expect(r.diagnostics).toEqual([]);
  expect(r.model!.app.roles).toEqual(['front_desk']);
  expect(r.model!.app.role_labels).toEqual({
    front_desk: { en: 'Front', tr: 'Banko' },
    admin: { en: 'Owner' },
  });
  expect(load('').model!.app.role_labels).toBeUndefined();
});

it('refuses a label of a role the app does not have', () => {
  const [d] = load('roles: [front_desk]\nrole_labels: { front_dsk: Front }\n').diagnostics;
  expect(d).toMatchObject({ code: 'SD036', line: 3, hint: "did you mean 'front_desk'?" });
});

it('counts among the texts to translate', () => {
  const app = { app: 'x', label: 'X', roles: ['a_b', 'c'], role_labels: { c: 'See' } };
  expect(textEntries(app).map((e) => e.path.join('.'))).toEqual(['label', 'role_labels.c']);
  expect(madeNames(app).map((e) => [e.path.join('.'), e.text['en']])).toEqual([
    ['role_labels.a_b', 'A B'],
  ]);
});
