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

it('takes a condition beside the states of a draft (D-336)', () => {
  const r = load('[submit]', '{ states: [open], where: "name=x&state[in]=sent,ok" }');
  expect(said(r)).toEqual([]);
  expect(r.model!.views![0]).toMatchObject({
    draft: ['open'],
    draft_where: 'name=x&state[in]=sent,ok',
  });
  expect(said(load('[submit]', '{ where: name=x }', false))).toEqual([]);
  expect([
    ...said(load('[submit]', '{}')),
    ...said(load('[submit]', '{ states: [opened], where: "nam=x&name[like]=a*" }')),
    ...said(load('[submit]', '{ where: name=x, state: [open] }')),
    ...said(load('[submit]', 'open')),
  ]).toMatchInlineSnapshot(`
    [
      "views/bill.yaml:3 VW022 draft says neither states nor where | undefined",
      "views/bill.yaml:3 VW022 'opened' is not a state of bill | did you mean 'open'?",
      "views/bill.yaml:3 VW004 unknown filter field 'nam' | did you mean 'name'?",
      "views/bill.yaml:3 VW022 like does not work here | compare whole values: status=open, code[in]=a,b",
      "views/bill.yaml:3 SD010 unknown key 'state' | did you mean 'states'?",
      "views/bill.yaml:3 SD012 invalid value for 'draft' | a list of states, or a map: {states: [..], where: total[gt]=300}",
    ]
  `);
});

it('asks no field that somebody who may print the record cannot read', () => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: bills\ncurrency: EUR\nroles: [boss, clerk, guest]\n' },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
fields:
  name: { type: text }
  cost: { type: money, read: [boss] }
permissions: { boss: all, clerk: [read] }
`,
    },
    {
      path: 'views/bill.yaml',
      text: `object: bill\nviews:\n  paper: { type: print, draft: { where: 'cost[gt]=300' } }\n`,
    },
  ]);
  expect(said(r)).toEqual([
    "views/bill.yaml:3 VW022 clerk may print this and cannot read 'cost' | add clerk to its read roles, or ask another field",
  ]);
});
