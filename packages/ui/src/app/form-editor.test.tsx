// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpec, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  askable,
  fieldsOps,
  formLabelOps,
  formRole,
  formRows,
  formTextOps,
  newFormSteps,
  offerShowOps,
  offerWhereOps,
  removeFormOps,
  requiredOps,
  setOps,
  showable,
} from '../model/form-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/helpdesk');
const read = (f: string) => readFileSync(resolve(APP, f), 'utf8');
let model: SpecModel;
beforeAll(async () => {
  await import('./studio.js');
  model = (await loadSpecDir(APP)).model!;
});

describe('public forms in the studio, model (faz-21/04d)', () => {
  const one = `app: x
forms:
  ask:
    object: ticket
    role: site
    label: Ask us
    intro: { en: Hello, tr: Merhaba }
    fields: [subject, email]
    required: [email]
    labels: { email: Your email }
    set: { channel: web, urgent: true }
  other: { object: ticket, role: site, fields: [subject] }
label: X
`;
  const form = formRows(one, 'en', [
    { file: 'app.yaml', line: 8, code: 'FM002', message: 'm', hint: '' },
    { file: 'app.yaml', line: 13, code: 'X', message: 'm', hint: '' },
  ])[0]!;
  const field = (name: string, type: string) =>
    ({ name, type, label: name }) as unknown as SpecModel['objects'][0]['fields'][0];

  it('reads the forms with the messages in their lines', () => {
    expect(formRows('app: x\n')).toEqual([]);
    expect(form).toMatchObject({
      name: 'ask',
      object: 'ticket',
      role: 'site',
      fields: ['subject', 'email'],
      required: ['email'],
      set: { channel: 'web', urgent: true },
    });
    expect(form.problems.map((p) => p.line)).toEqual([8]);
  });

  it('writes only what changed', () => {
    expect(formTextOps(form, 'label', 'Ask us', 'en')).toEqual([]);
    expect(formTextOps(form, 'thanks', 'Bye', 'en')).toEqual([
      { at: 'forms.ask.thanks', set: 'Bye' },
    ]);
    expect(formTextOps(form, 'label', '', 'en')).toEqual([{ at: 'forms.ask.label', remove: true }]);
    // One language of two goes, the other stays.
    expect(formTextOps(form, 'intro', '', 'en')).toEqual([
      { at: 'forms.ask.intro.en', remove: true },
    ]);
    expect(formLabelOps(form, 'email', '', 'en')).toEqual([
      { at: 'forms.ask.labels', remove: true },
    ]);
    expect(formLabelOps(form, 'subject', 'Konu', 'tr')).toEqual([
      { at: 'forms.ask.labels.subject', set: { tr: 'Konu' } },
    ]);
    expect(requiredOps(form, ['email', 'subject'])).toEqual([
      { at: 'forms.ask.required', set: ['subject', 'email'] },
    ]);
    expect(removeFormOps([form], 'ask')).toEqual([{ at: 'forms', remove: true }]);
  });

  it('takes what belongs to a removed field away with it', () => {
    expect(fieldsOps(form, [])).toMatch(/at least one/);
    expect(fieldsOps(form, ['subject'])).toEqual([
      { at: 'forms.ask.fields', set: ['subject'] },
      { at: 'forms.ask.required', remove: true },
      { at: 'forms.ask.labels', remove: true },
    ]);
  });

  it('shows what stands behind a link, but no secret of it (faz-29/03a)', () => {
    const f = (name: string, type: string, more: object = {}) => ({
      name,
      type,
      label: { en: name.toUpperCase() },
      ...more,
    });
    const session = {
      name: 'session',
      fields: [
        f('day', 'date'),
        f('course', 'link', { to: 'course' }),
        f('boss', 'link', { to: 'course', read: ['office'] }),
      ],
    };
    const course = {
      name: 'course',
      fields: [
        f('name', 'text'),
        f('phone', 'text', { personal: true }),
        f('home', 'link', { to: 'course' }),
        f('file', 'attachment'),
      ],
    };
    const objects = [session, course] as unknown as SpecModel['objects'];
    expect(showable(objects[0]!, objects, 'en')).toEqual([
      { name: 'day' },
      { name: 'course.name', text: 'COURSE › NAME' },
    ]);
  });

  it('offers a list with a link, and closes it with the link', () => {
    expect(fieldsOps(form, ['subject', 'email', 'session'], { session: 'title' })).toEqual([
      { at: 'forms.ask.fields', set: ['subject', 'email', 'session'] },
      { at: 'forms.ask.offer.session', set: { show: ['title'] } },
    ]);
    const [f] = formRows(
      'forms:\n  a:\n    object: b\n    fields: [t, s]\n    offer: { s: { where: status=open, show: [title, day] } }\n',
    );
    expect(f!.offer).toEqual({ s: { where: 'status=open', show: ['title', 'day'] } });
    expect(fieldsOps(f!, ['t'])).toContainEqual({ at: 'forms.a.offer', remove: true });
    expect(offerWhereOps(f!, 's', 'status=open')).toEqual([]);
    expect(offerWhereOps(f!, 's', '')).toEqual([{ at: 'forms.a.offer.s.where', remove: true }]);
    expect(offerShowOps(f!, 's', ['title'])).toEqual([
      { at: 'forms.a.offer.s.show', set: ['title'] },
    ]);
    expect(offerShowOps(f!, 's', [])).toMatch(/at least one/);
  });

  it('asks before a new form opens a list to everybody', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/s.yaml',
        text: 'object: s\ntitle_field: t\nfields: { n: int, t: text }\npermissions: { a: all }\n',
      },
      {
        path: 'objects/p.yaml',
        text: 'object: p\nfields: { n: { type: text, personal: true } }\npermissions: { a: all }\n',
      },
      {
        path: 'objects/b.yaml',
        text: 'object: b\nfields:\n  s: { type: link, to: s, required: true }\n  p: { type: link, to: p }\n  u: { type: link, to: user }\npermissions: { a: all }\n',
      },
    ]);
    const { objects } = r.model!;
    const def = objects.find((o) => o.name === 'b')!;
    const can = askable(def, 'website', objects);
    // Nothing of p may be shown, and people never are.
    expect([can.fields.map((f) => f.name), can.refused.map((x) => x.name)]).toEqual([
      ['s'],
      ['p', 'u'],
    ]);
    const make = (agreed: boolean) =>
      newFormSteps(
        { name: 'f', title: '', role: 'website', def, objects, agreed },
        'app: x\n',
        'en',
      );
    expect(make(false)).toEqual({ opens: [{ name: 's', object: 's', show: 't' }] });
    expect((make(true) as { ops: unknown[] }[]).at(-1)!.ops).toEqual([
      {
        at: 'forms.f',
        set: { object: 'b', role: 'website', fields: ['s'], offer: { s: { show: ['t'] } } },
      },
    ]);
  });

  it('writes fixed values with the type of their field', () => {
    expect(setOps(form, field('n', 'int'), '3')).toEqual([{ at: 'forms.ask.set.n', set: 3 }]);
    expect(setOps(form, field('n', 'int'), 'x')).toEqual([{ at: 'forms.ask.set.n', set: 'x' }]);
    expect(setOps(form, field('zip', 'text'), '007')).toEqual([
      { at: 'forms.ask.set.zip', set: '007' },
    ]);
    expect(setOps(form, field('urgent', 'bool'), 'true')).toEqual([]);
    expect(setOps(form, field('tags', 'multiselect'), 'a, b')).toEqual([
      { at: 'forms.ask.set.tags', set: ['a', 'b'] },
    ]);
    expect(setOps(form, field('urgent', 'bool'), '')).toEqual([
      { at: 'forms.ask.set.urgent', remove: true },
    ]);
  });

  const spec = (fields: string, more = '', app = 'app: x\nroles: [staff]\n') => {
    const r = loadSpec([
      { path: 'app.yaml', text: app },
      {
        path: 'objects/t.yaml',
        text: `object: t\n${more}fields:\n${fields}permissions:\n  staff: all\n`,
      },
    ]);
    expect(r.diagnostics.filter((d) => !d.code.startsWith('IN'))).toEqual([]);
    return { def: r.model!.objects[0]!, app };
  };

  it('makes the role, its right and the form, or says what is in the way', () => {
    const ok = spec('  a: text\n  b: { type: text, required: true }\n');
    expect(formRole(['staff'], [ok.def])).toBe('website');
    expect(formRole(['staff', 'website'], [ok.def])).toBe('website_2');
    const make = (x: typeof ok, title = 'Order now') =>
      newFormSteps({ name: 'order_now', title, role: 'website', def: x.def }, x.app, 'en');
    expect(make(ok)).toEqual([
      { path: 'app.yaml', ops: [{ at: 'roles', set: ['staff', 'website'] }] },
      { path: 'objects/t.yaml', ops: [{ at: 'permissions.website', set: ['create'] }] },
      {
        path: 'app.yaml',
        ops: [
          {
            at: 'forms.order_now',
            set: { object: 't', role: 'website', label: 'Order now', fields: ['b'] },
          },
        ],
      },
    ]);
    // Without `roles` in app.yaml the permissions name the roles.
    expect(make(spec('  a: text\n', '', 'app: x\n'))).toHaveLength(2);
    expect(make(spec('  a: text\n  boss: { type: link, to: t, required: true }\n'))).toEqual({
      needs: [{ name: 'boss', why: 'link' }],
    });
    expect(make(spec('  a: { type: text, required: true }\n', "naming: 'T-{a}'\n"))).toEqual({
      naming: 'T-{a}',
    });
  });

  it('knows why the ticket form cannot ask some fields', () => {
    const ticket = model.objects.find((o) => o.name === 'ticket')!;
    expect(formRole(model.app.roles, model.objects)).toBe('website');
    const { fields, refused } = askable(ticket, 'website');
    expect(fields.map((f) => f.name)).toContain('from_email');
    expect(refused).toContainEqual({ name: 'customer', why: 'link' });
    expect(refused).toContainEqual({ name: 'status', why: 'untyped' });
  });
});

describe('public forms on the studio screen (faz-21/04d)', () => {
  const show = (files: Record<string, string>, diagnose?: () => never[]) =>
    render(
      <App
        source={fakeSource({
          model,
          roles: ['agent'],
          signedIn: true,
          studio: { ok: true, summary: 'ok', diagnostics: [] },
          studioFiles: files,
          ...(diagnose ? { studioDiagnose: diagnose } : {}),
        })}
        initialPath="/studio/app/forms"
      />,
    );
  const save = async () => {
    const button = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    await userEvent.click(button);
    await screen.findByText('Saved.');
  };

  it('edits a form', async () => {
    const files = { 'app.yaml': read('app.yaml') };
    show(files);
    const link = await screen.findByRole('textbox', { name: 'Address for visitors' });
    expect((link as HTMLInputElement).value).toMatch(/\/f\/contact\?tenant=/);
    await userEvent.click(screen.getByRole('button', { name: 'from_name Remove' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'from_name Remove' })).toBeNull(),
    );
    const subject = await screen.findByRole('textbox', { name: 'subject Name on the form' });
    await waitFor(() => expect(subject.closest('fieldset')).toHaveProperty('disabled', false));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'subject Name on the form' }),
      'What?',
    );
    await userEvent.tab();
    await save();
    expect(formRows(files['app.yaml'])[0]).toMatchObject({
      fields: ['subject', 'description', 'from_email', 'attachments'],
      labels: { subject: { label: 'What?' }, from_email: { label: 'Your email' } },
    });
    expect(formRows(files['app.yaml'])[0]!.labels['from_name']).toBeUndefined();
  });

  it('makes a form with a role that may only create', async () => {
    const files = {
      'app.yaml': read('app.yaml').replace(/^forms:[\s\S]*$/m, ''),
      'objects/article.yaml': read('objects/article.yaml'),
    };
    show(files);
    const form = await screen.findByRole('form', { name: 'New form' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Form title' }), 'Join us');
    await userEvent.selectOptions(
      within(form).getByRole('combobox', { name: 'Makes a record of' }),
      'article',
    );
    await userEvent.click(within(form).getByRole('button', { name: 'Create form' }));
    const alert = await screen.findByRole('alert').catch(() => undefined);
    if (alert) throw new Error(alert.textContent ?? '');
    await waitFor(() => expect(formRows(files['app.yaml'])).toHaveLength(1));
    expect(formRows(files['app.yaml'])[0]).toMatchObject({ name: 'join_us', role: 'website' });
    expect(files['objects/article.yaml']).toMatch(/website:\s+(- |\[ ?)create/);
  });
});
