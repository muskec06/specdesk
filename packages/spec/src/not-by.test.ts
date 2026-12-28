// SPDX-License-Identifier: AGPL-3.0-or-later
/** Checks of `not_by` on a transition and `draft` on a print view (D-318). */
import { expect, it } from 'vitest';
import { loadSpec } from './index.js';

const load = (notBy: string, draft: string, workflow = true) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: bills\n' },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
fields:
  name: { type: text }
  checker: { type: link, to: user }
  state: { type: select, options: [open, sent, ok], default: open, readonly: true }
permissions: { boss: all }
${
  workflow
    ? `workflow:
  field: state
  transitions:
    submit: { from: open, to: sent }
    approve: { from: sent, to: ok, not_by: ${notBy} }
`
    : ''
}`,
    },
    {
      path: 'views/bill.yaml',
      text: `object: bill\nviews:\n  paper: { type: print, draft: ${draft} }\n`,
    },
  ]);
const said = (r: ReturnType<typeof load>) =>
  r.diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message} | ${d.hint}`);

it('names people by record, field or step, and states of the workflow', () => {
  const r = load('[created_by, checker, submit]', '[open, sent]');
  expect(said(r)).toEqual([]);
  const [o] = r.model!.objects;
  expect(o!.workflow!.transitions[1]!.notBy).toEqual(['created_by', 'checker', 'submit']);
  expect(r.model!.views![0]).toMatchObject({ draft: ['open', 'sent'] });
});

it('says what names nobody', () => {
  expect(said(load('[name, submitt, approve]', '[opened]'))).toMatchInlineSnapshot(`
    [
      "objects/bill.yaml:11 WF013 'name' is not created_by, a link field to user or a transition | one of created_by, checker, submit",
      "objects/bill.yaml:11 WF013 'submitt' is not created_by, a link field to user or a transition | did you mean 'submit'?",
      "objects/bill.yaml:11 WF013 'approve' cannot name itself | one of created_by, checker, submit",
      "views/bill.yaml:3 VW022 'opened' is not a state of bill | did you mean 'open'?",
    ]
  `);
  expect(said(load('[submit]', '[open]', false))).toMatchInlineSnapshot(`
    [
      "views/bill.yaml:3 VW022 bill has no workflow | undefined",
    ]
  `);
});
