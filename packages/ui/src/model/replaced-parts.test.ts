// SPDX-License-Identifier: AGPL-3.0-or-later
/** Lists leave out the parts of a record a corrected one replaced (faz-46/01). */
import { loadSpec } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { listQuery } from './views.js';

const text = (amend: string) => [
  { path: 'app.yaml', text: 'app: tours\n' },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  state: { type: select, options: [open, sent], default: open, readonly: true }
workflow: { field: state, ${amend} transitions: { send: { from: open, to: sent } } }
permissions: { desk: all }
`,
  },
  {
    path: 'objects/guest.yaml',
    text: 'object: guest\nfields:\n  booking: { type: link, to: booking, belongs: true }\n  name: text\n',
  },
];

it('unless the list is that of one record', () => {
  const r = loadSpec(text('amend: { from: [sent] },'));
  expect(r.diagnostics).toEqual([]);
  const ask = (q: string) => listQuery(r.model!, 'guest', q);
  expect(ask('name=Ann')).toMatch(/name=Ann.*&_current=true$/);
  expect(ask('booking=1')).not.toContain('_current');
  expect(ask('_as=cards')).toMatch(/^(?!.*_as).*_current=true$/);
  // The replaced record itself stays in its list, marked.
  expect(listQuery(r.model!, 'booking', '')).not.toContain('_current');
  expect(listQuery(loadSpec(text('')).model!, 'guest', '')).not.toContain('_current');
});
