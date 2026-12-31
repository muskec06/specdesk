// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { objectHint } from './object-hint.js';

it('leads from the old name of an object to the one of today', () => {
  const { model } = loadSpec([
    { path: 'app.yaml', text: 'app: vet\n' },
    {
      path: 'objects/patient.yaml',
      text: 'object: patient\nrenamed_from: animal\nfields: { name: text }\n',
    },
  ]);
  expect(objectHint(model!, 'animal')).toBe("it is 'patient' now");
  expect(objectHint(model!, 'cat')).toBe('objects: patient');
});
