// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addTransitionOps,
  amendOps,
  finalOps,
  finalStates,
  initialOps,
  newWorkflowOps,
  permissionOps,
  permissionRows,
  removeTransitionOps,
  renderAccess,
  transitionOps,
  workflowDiagram,
  workflowOf,
} from '../model/access-editor.js';
import {
  keepOf,
  noticeText,
  objectHead,
  remindersOf,
  withNoticeText,
  withTitle,
  type PatchOp,
} from '../model/object-editor.js';
import { emailsOf, followEmails } from '../model/email-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const prYaml = readFileSync(resolve(APP, 'objects/purchase_request.yaml'), 'utf8');
const itemYaml = readFileSync(resolve(APP, 'objects/item.yaml'), 'utf8');
const ROLES = ['requester', 'buyer', 'approver'];
let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});
beforeEach(() => {
  localStorage.clear();
});

describe('permission model', () => {
  const rows = permissionRows(prYaml, ROLES);
  const row = (r: string) => rows.find((x) => x.role === r)!;

  it('reads list, map and all forms', () => {
    expect(row('requester')).toMatchObject({
      ops: ['read', 'create', 'update'],
      only: 'own',
      all: false,
    });
    expect(row('buyer')).toMatchObject({ ops: ['read', 'update'], only: '' });
    expect(permissionRows(itemYaml, ROLES)[1]).toMatchObject({ role: 'buyer', all: true });
    expect(row('buyer').line).toBeGreaterThan(30);
    expect(permissionRows('object: x\n', ['a'])).toEqual([
      { role: 'a', ops: [], only: '', where: '', all: false, line: 0, problems: [] },
    ]);
  });

  it('writes the shortest form', () => {
    expect(permissionOps(row('buyer'), ['update', 'read', 'delete'], '')).toEqual([
      { at: 'permissions.buyer', set: ['read', 'update', 'delete'] },
    ]);
    expect(permissionOps(row('buyer'), ['read', 'create', 'update', 'delete'], '')).toEqual([
      { at: 'permissions.buyer', set: 'all' },
    ]);
    expect(permissionOps(row('requester'), ['read'], 'own')).toEqual([
      { at: 'permissions.requester', set: { ops: ['read'], only: 'own' } },
    ]);
    const [r] = permissionRows('permissions:\n  a: { ops: [read], where: status=open }\n', ['a']);
    expect(r).toMatchObject({ where: 'status=open' });
    expect(permissionOps(r!, ['read', 'update'], '')).toEqual([
      { at: 'permissions.a', set: { ops: ['read', 'update'], where: 'status=open' } },
    ]);
    expect(permissionOps(r!, ['read'], '', ' ')).toEqual([{ at: 'permissions.a', set: ['read'] }]);
    expect(permissionOps(row('approver'), [], '')).toEqual([
      { at: 'permissions.approver', remove: true },
    ]);
    expect(permissionOps(row('buyer'), ['read', 'update'], '')).toEqual([]);
  });
});

describe('workflow model', () => {
  const wf = workflowOf(prYaml, 'tr')!;
  const tr = (n: string) => wf.transitions.find((x) => x.name === n)!;

  it('reads states, transitions and final states', () => {
    expect(wf.field).toBe('status');
    expect(wf.states).toEqual(['draft', 'submitted', 'approved', 'rejected', 'ordered']);
    expect(tr('submit')).toMatchObject({
      from: ['draft'],
      to: 'submitted',
      roles: ['requester'],
      label: 'Gönder',
      labelMap: true,
      notify: [
        {
          to: 'approver',
          title: {
            en: '{record_name} {subject} needs approval',
            tr: '{record_name} {subject} onay bekliyor',
          },
        },
      ],
    });
    expect(finalStates(wf)).toEqual(['rejected', 'ordered']);
    expect(workflowOf(itemYaml)).toBeUndefined();
  });

  it('turns edits into ops', () => {
    expect(
      transitionOps(
        tr('reject'),
        { from: ['submitted', 'approved'], roles: ['approver', 'buyer'], label: 'Geri çevir' },
        'tr',
      ),
    ).toEqual([
      { at: 'workflow.transitions.reject.from', set: ['submitted', 'approved'] },
      { at: 'workflow.transitions.reject.roles', set: ['approver', 'buyer'] },
      { at: 'workflow.transitions.reject.label.tr', set: 'Geri çevir' },
    ]);
    expect(transitionOps(tr('order'), { roles: [], notify: [] })).toEqual([
      { at: 'workflow.transitions.order.roles', remove: true },
    ]);
    expect(
      transitionOps(tr('order'), { notify: [{ to: 'approver', title: '{subject} ordered' }] }),
    ).toEqual([
      {
        at: 'workflow.transitions.order.notify',
        set: [{ to: 'approver', title: '{subject} ordered' }],
      },
    ]);
    // Said in another language, the text of the first one stays (D-370).
    const both = withNoticeText('{subject} ordered', '{subject} ısmarlandı', 'tr');
    expect(both).toEqual({ en: '{subject} ordered', tr: '{subject} ısmarlandı' });
    expect([noticeText(both, 'en'), noticeText(both, 'tr')]).toEqual([
      '{subject} ordered',
      '{subject} ısmarlandı',
    ]);
    expect(transitionOps(tr('order'), { from: [] })).toMatch(/from state/);
    expect(addTransitionOps(wf, 'reopen', 'rejected', 'draft')).toEqual([
      { at: 'workflow.transitions.reopen', set: { from: 'rejected', to: 'draft' } },
    ]);
    expect(addTransitionOps(wf, 'submit', 'draft', 'submitted')).toBe("'submit' already exists");
    expect(addTransitionOps(wf, 'x', '', 'draft')).toMatch(/pick/);
    expect(removeTransitionOps(wf, 'order')).toEqual([
      { at: 'workflow.transitions.order', remove: true },
    ]);
    expect(removeTransitionOps({ ...wf, transitions: [tr('order')] }, 'order')).toMatch(
      /remove the workflow/,
    );
    expect(newWorkflowOps('stage', ['new', 'done'])).toEqual([
      {
        at: 'workflow',
        set: { field: 'stage', transitions: { to_done: { from: 'new', to: 'done' } } },
      },
      { at: 'fields.stage.default', set: 'new' },
      { at: 'fields.stage.readonly', set: true },
    ]);
    const chain = newWorkflowOps('stage', ['new', 'in work', 'done'], 'new') as PatchOp[];
    expect(chain).toHaveLength(2);
    expect(chain[0]!.set).toMatchObject({
      transitions: { to_in_work: { from: 'new', to: 'in work' }, to_done: { from: 'in work' } },
    });
    expect(newWorkflowOps('stage', ['new'])).toMatch(/two options/);
    // As somebody draws it, with a branch and a name.
    const drawn = newWorkflowOps(
      'stage',
      ['new', 'in work', 'done', 'dropped'],
      '',
      'new > start:in work > done | dropped, new > dropped',
    ) as PatchOp[];
    expect(drawn[0]!.set).toMatchObject({
      transitions: {
        start: { from: 'new', to: 'in work' },
        to_done: { from: 'in work', to: 'done' },
        to_dropped: { from: ['in work', 'new'], to: 'dropped' },
      },
    });
    expect(newWorkflowOps('stage', ['a', 'b'], '', 'a > c')).toBe("'c' is not an option of stage");
    expect(finalOps(wf, ['ordered'])).toEqual([{ at: 'workflow.final', set: ['ordered'] }]);
    expect(finalOps(wf, [])).toEqual([]);
    expect(amendOps(wf, {})).toEqual([{ at: 'workflow.amend', set: {} }]);
    const amending = { ...wf, amend: { from: [], roles: ['buyer'] } };
    expect(amendOps(amending, { from: ['ordered'] })).toEqual([
      { at: 'workflow.amend', set: { from: ['ordered'], roles: ['buyer'] } },
    ]);
    expect(amendOps(amending, undefined)).toEqual([{ at: 'workflow.amend', remove: true }]);
    expect(initialOps(wf, 'draft')).toEqual([{ at: 'workflow.initial', set: 'draft' }]);
  });

  it('lays out a diagram in columns from the initial state', () => {
    const g = workflowDiagram(wf, 'draft');
    expect(g.nodes.map((n) => `${n.state}@${n.x},${n.y}${n.final ? '!' : ''}`)).toEqual([
      'draft@0,0',
      'submitted@1,0',
      'approved@2,0',
      'rejected@2,1!',
      'ordered@3,0!',
    ]);
    expect(g.edges).toHaveLength(4);
    expect([g.width, g.height]).toEqual([4, 2]);
  });

  it('renders as text', () => {
    expect(renderAccess(permissionRows(prYaml, ROLES), wf).split('\n')).toEqual([
      'permissions:',
      '  requester: read, create, update (only own)',
      '  buyer: read, update',
      '  approver: read, update',
      'workflow on status (initial draft; final rejected, ordered):',
      '  drawn: draft > submit:submitted > approve:approved | reject:rejected, approved > order:ordered',
      '  submit: draft -> submitted [requester] notify approver require needed_by',
      '  approve: submitted -> approved [approver] notify $creator',
      '  reject: submitted -> rejected [approver] notify $creator',
      '  order: approved -> ordered [buyer]',
    ]);
    expect(renderAccess([], undefined)).toBe('permissions:\nworkflow: none');
  });
});

describe('permission and workflow screen', () => {
  function setup(files: Record<string, string>, path: string) {
    const source = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      studio: { ok: true, summary: 'ok purchasing', diagnostics: [] },
      studioFiles: files,
    });
    render(<App source={source} initialPath={`/studio/object/${path}`} />);
  }
  const save = async () => {
    const fields = screen.getByRole('region', { name: 'Fields' });
    await waitFor(() =>
      expect(within(fields).getByRole('button', { name: 'Save' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    await userEvent.click(within(fields).getByRole('button', { name: 'Save' }));
    expect(await within(fields).findByText('Saved.')).toBeTruthy();
  };
  const ready = (region: HTMLElement, name: string) =>
    waitFor(() =>
      expect(within(region).getByRole('checkbox', { name })).toHaveProperty('disabled', false),
    );

  it('edits the permission matrix and a transition, and draws the diagram', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    const perms = await screen.findByRole('region', { name: 'Permissions' });
    await userEvent.click(within(perms).getByRole('checkbox', { name: 'buyer Delete' }));
    expect(await screen.findByText('1 unsaved change')).toBeTruthy();
    const wf = screen.getByRole('region', { name: 'Workflow' });
    expect(within(wf).getByRole('img', { name: 'State diagram' })).toBeTruthy();
    await ready(wf, 'order Roles approver');
    await userEvent.click(within(wf).getByRole('checkbox', { name: 'order Roles approver' }));
    expect(await screen.findByText('2 unsaved changes')).toBeTruthy();
    await userEvent.type(within(wf).getByRole('textbox', { name: 'Transition name' }), 'reopen');
    await userEvent.selectOptions(within(wf).getByRole('combobox', { name: 'From' }), 'rejected');
    await userEvent.selectOptions(within(wf).getByRole('combobox', { name: 'To' }), 'draft');
    await ready(wf, 'order Roles approver');
    await userEvent.click(within(wf).getByRole('button', { name: 'Add transition' }));
    expect(await within(wf).findByText('reopen', { selector: 'p' })).toBeTruthy();
    await save();
    const out = files['objects/purchase_request.yaml'];
    expect(permissionRows(out, ROLES)[1]!.ops).toEqual(['read', 'update', 'delete']);
    const after = workflowOf(out)!;
    expect(after.transitions.find((t) => t.name === 'order')!.roles).toEqual(['buyer', 'approver']);
    expect(after.transitions.at(-1)).toMatchObject({ name: 'reopen', from: ['rejected'] });
  });

  it('draws the workflow again by its line (faz-37/05)', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    const wf = await screen.findByRole('region', { name: 'Workflow' });
    const line = () => within(wf).getByRole('textbox', { name: /^Ways of status/ });
    const again = () => within(wf).getByRole('button', { name: 'Draw again' });
    expect(line()).toHaveProperty(
      'value',
      'draft > submit:submitted > approve:approved | reject:rejected, approved > order:ordered',
    );
    expect(again()).toHaveProperty('disabled', true);
    const type = async (text: string) => {
      await userEvent.clear(line());
      await userEvent.type(line(), text);
    };
    await type('draft > submitted > ');
    expect(within(wf).getByText(/is not a state or name:state/)).toBeTruthy();
    expect(again()).toHaveProperty('disabled', true);
    await type('draft > submit:submitted > approve:approved > check:checked > order:ordered');
    expect(
      within(wf).getByText(/^Added: state checked; step check: approved -> checked \(no roles/),
    ).toBeTruthy();
    expect(within(wf).getByText('Changed: step order: checked -> ordered')).toBeTruthy();
    expect(within(wf).getByText(/^Goes: step reject \(.*roles.*\); state rejected$/)).toBeTruthy();
    await userEvent.click(again());
    await waitFor(() => expect(again()).toHaveProperty('disabled', true));
    await save();
    const before = workflowOf(prYaml)!;
    const after = workflowOf(files['objects/purchase_request.yaml'])!;
    expect(after.states).toEqual(['draft', 'submitted', 'approved', 'checked', 'ordered']);
    expect(after.transitions.map((x) => x.name)).toEqual(['submit', 'approve', 'order', 'check']);
    for (const name of ['submit', 'approve', 'order']) {
      const of = (w: typeof after) => w.transitions.find((x) => x.name === name)!;
      const { roles, notify, require: need, if: when } = of(before);
      expect(of(after)).toMatchObject({ roles, notify, require: need, if: when });
    }
  });

  it('keeps a step from whoever ran another one (D-318)', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    await userEvent.click(await screen.findByRole('button', { name: 'approve Conditions' }));
    const add = () => screen.getByRole('combobox', { name: 'Add who may not…' });
    const offered = within(add())
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(offered).toContain('created_by');
    expect(offered).toContain('submit');
    expect(offered).not.toContain('approve');
    expect(offered).not.toContain('needed_by');
    for (const x of ['created_by', 'submit']) await userEvent.selectOptions(add(), x);
    await save();
    const after = workflowOf(files['objects/purchase_request.yaml'])!;
    expect(after.transitions.find((t) => t.name === 'approve')!.notBy).toEqual([
      'created_by',
      'submit',
    ]);
  });

  it('picks who hears about a transition (faz-20/05b)', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    const wf = await screen.findByRole('region', { name: 'Workflow' });
    await userEvent.selectOptions(
      within(wf).getByRole('combobox', { name: 'order Notify: Notify…' }),
      '$creator',
    );
    const words = await within(wf).findByRole('textbox', { name: 'order Notify 1 Text' });
    await waitFor(() => expect(words.closest('fieldset')).toHaveProperty('disabled', false));
    const again = () => within(wf).getByRole('textbox', { name: 'order Notify 1 Text' });
    await userEvent.clear(again());
    await userEvent.type(again(), 'Ordered: {{subject}');
    await userEvent.tab();
    await save();
    const order = workflowOf(files['objects/purchase_request.yaml'])!.transitions.find(
      (x) => x.name === 'order',
    )!;
    expect(order.notify).toEqual([{ to: '$creator', title: 'Ordered: {subject}' }]);
  });

  it('adds, changes and removes a reminder (D-252)', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    const part = await screen.findByRole('region', { name: 'Reminders' });
    const saved = () => remindersOf(files['objects/purchase_request.yaml']);
    const field = (role: string, name: string) => within(part).getByRole(role, { name });
    const free = () =>
      waitFor(() =>
        expect(field('button', 'Add reminder').closest('fieldset')).toHaveProperty(
          'disabled',
          false,
        ),
      );
    expect(within(part).getByText(/Nobody is told/)).toBeTruthy();
    await userEvent.click(field('button', 'Add reminder'));
    const name = within(await within(part).findByRole('group', { name: /_soon$/ })).getAllByRole(
      'spinbutton',
    )[0]!;
    const rule = name.getAttribute('aria-label')!.split(' ')[0]!;
    await free();
    await userEvent.selectOptions(field('combobox', `${rule} When`), 'after');
    await free();
    await userEvent.clear(field('spinbutton', `${rule} Days`));
    await userEvent.type(field('spinbutton', `${rule} Days`), '3');
    await userEvent.tab();
    await free();
    await save();
    const date = rule.replace(/_soon$/, '');
    expect(saved()).toEqual([
      {
        name: rule,
        date,
        when: 'after',
        days: 3,
        where: '',
        notify: [{ to: 'requester', title: `{record_name}: {${date}}` }],
      },
    ]);
    // The rule follows its field, and goes with it.
    const text = files['objects/purchase_request.yaml'];
    const head = objectHead(text);
    expect(withTitle(head, [{ at: `fields.${date}`, rename: 'day' }], saved())).toContainEqual({
      at: `reminders.${rule}.date`,
      set: 'day',
    });
    expect(withTitle(head, [{ at: `fields.${date}`, remove: true }], saved())).toContainEqual({
      at: 'reminders',
      remove: true,
    });
    await userEvent.click(field('button', `${rule} Remove`));
    await free();
    await save();
    expect(files['objects/purchase_request.yaml']).not.toContain('reminders');
  });

  it('sets up an email to people outside (faz-28/01b)', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    const part = await screen.findByRole('region', { name: 'Automatic emails to people outside' });
    const saved = () => emailsOf(files['objects/purchase_request.yaml']);
    const field = (role: string, name: string) => within(part).getByRole(role, { name });
    const free = () =>
      waitFor(() =>
        expect(field('button', 'Add email').closest('fieldset')).toHaveProperty('disabled', false),
      );
    const type = async (name: string, text: string) => {
      await userEvent.clear(field('textbox', name));
      await userEvent.type(field('textbox', name), text);
      await userEvent.tab();
      await free();
    };
    await userEvent.click(field('button', 'Add email'));
    await within(part).findByRole('group', { name: 'submit' });
    await free();
    await userEvent.selectOptions(field('combobox', 'submit Step'), 'order');
    await free();
    await type('submit Name', 'Order placed');
    await type('order_placed Subject', 'Ordered: {{subject}');
    // An emptied box goes back: an email needs its words.
    await type('order_placed Subject', ' ');
    expect(field('textbox', 'order_placed Subject')).toHaveProperty('value', 'Ordered: {subject}');
    await save();
    const [first] = saved();
    expect(first).toMatchObject({
      name: 'order_placed',
      when: 'on',
      on: 'order',
      subject: 'Ordered: {subject}',
      text: 'Hello,\nthis is about {record_name}.\n{company.name}',
    });
    expect(first!.to).toHaveLength(1);
    await userEvent.selectOptions(field('combobox', 'order_placed When'), 'before');
    await free();
    await userEvent.clear(field('spinbutton', 'order_placed Days'));
    await userEvent.type(field('spinbutton', 'order_placed Days'), '3');
    await userEvent.tab();
    await free();
    await save();
    expect(saved()[0]).toMatchObject({ when: 'before', days: 3, on: '' });
    expect(saved()[0]!.date).not.toBe('');
    await userEvent.click(field('button', 'order_placed Remove'));
    await free();
    await save();
    expect(files['objects/purchase_request.yaml']).not.toContain('emails');
  });

  it('emails follow the fields they name', () => {
    const email = (name: string, over: object) => ({
      name,
      when: 'before' as const,
      on: '',
      date: 'day',
      days: 1,
      where: 'day[gte]=2030-01-01&daybreak=1',
      to: ['mail', 'day.mail'],
      lang: 'day.tongue',
      subject: { en: '{day} {daybreak}', tr: '{day} günü' },
      text: 'On {day.name}',
      print: '',
      ...over,
    });
    const all = [email('a', {}), email('b', { when: 'create', date: '', to: ['mail'], lang: '' })];
    const rename = followEmails(all, [{ at: 'fields.day', rename: 'date' }]);
    expect(rename).toHaveLength(2);
    expect(rename[0]).toMatchObject({
      at: 'emails.a',
      set: {
        date: 'date',
        where: 'date[gte]=2030-01-01&daybreak=1',
        to: ['mail', 'date.mail'],
        lang: 'date.tongue',
        subject: { en: '{date} {daybreak}', tr: '{date} günü' },
        text: 'On {date.name}',
      },
    });
    // Without its date the first goes; without the address the last one takes the key along.
    expect(followEmails(all, [{ at: 'fields.day', remove: true }])).toEqual([
      { at: 'emails.a', remove: true },
    ]);
    expect(
      followEmails(all, [
        { at: 'fields.day', remove: true },
        { at: 'fields.mail', remove: true },
      ]),
    ).toEqual([
      { at: 'emails.a', remove: true },
      { at: 'emails', remove: true },
    ]);
    expect(followEmails(all, [{ at: 'fields.other', rename: 'x' }])).toEqual([]);
  });

  it('sets how long records are kept', async () => {
    const files = { 'objects/purchase_request.yaml': prYaml };
    setup(files, 'purchase_request');
    const part = await screen.findByRole('region', { name: 'Keeping time' });
    const saved = () => keepOf(files['objects/purchase_request.yaml']);
    const save = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true),
      );
    };
    await userEvent.click(within(part).getByRole('button', { name: 'Set a keeping time' }));
    const free = () =>
      waitFor(() =>
        expect(within(part).getByLabelText('Kept for').closest('fieldset')).toHaveProperty(
          'disabled',
          false,
        ),
      );
    await free();
    const count = within(part).getByLabelText('Kept for');
    await userEvent.clear(count);
    await userEvent.type(count, '1');
    await userEvent.tab();
    await free();
    await save();
    expect(saved()).toMatchObject({ count: 1, unit: 'years', then: 'delete', where: '' });
    expect(files['objects/purchase_request.yaml']).toContain('for: 1 year');
    const text = files['objects/purchase_request.yaml'];
    const after = saved()!.after;
    expect(
      withTitle(objectHead(text), [{ at: `fields.${after}`, remove: true }], [], saved()),
    ).toContainEqual({ at: 'keep', remove: true });
    await userEvent.click(within(part).getByRole('button', { name: 'Keeping time Remove' }));
    await within(part).findByRole('button', { name: 'Set a keeping time' });
    await save();
    expect(saved()).toBeUndefined();
  });

  it('starts a workflow on a select field', async () => {
    const files = { 'objects/item.yaml': itemYaml };
    setup(files, 'item');
    const wf = await screen.findByRole('region', { name: 'Workflow' });
    expect(within(wf).getByText('No workflow.')).toBeTruthy();
    await userEvent.click(within(wf).getByRole('button', { name: 'Add workflow on unit' }));
    expect(await within(wf).findByRole('img', { name: 'State diagram' })).toBeTruthy();
    await save();
    expect(workflowOf(files['objects/item.yaml'])).toMatchObject({ field: 'unit' });
  });
});
