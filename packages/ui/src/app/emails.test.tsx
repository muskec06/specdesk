// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { emailVersions, emailWhen } from '../model/email-rules.js';
import type { EmailRulesSource } from '../model/source-people.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const model: SpecModel = loadSpec([
  { path: 'app.yaml', text: 'app: a\nroles: [office]\n' },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
fields:
  who: text
  email: { type: text, label: Email }
  day: { type: date, label: Day }
  state: { type: select, options: [asked, confirmed], readonly: true }
permissions: { office: all }
workflow: { field: state, transitions: { confirm: { from: asked, to: confirmed } } }
emails:
  confirmed: { on: confirm, to: email, subject: 'It is on', text: 'Dear {who}' }
`,
  },
]).model!;

beforeAll(async () => {
  await import('./emails.js');
});
beforeEach(() => {
  localStorage.clear();
});

it('shows each language it can leave in (faz-38/05b)', () => {
  const rule = model.objects[0]!.emails![0]!;
  expect(emailVersions(model, rule).map((v) => v.lang)).toEqual(['']);
  const two = { en: 'A', tr: 'B' };
  expect(emailVersions(model, { ...rule, subject: two, text: { ...two, tr: 'C' } })).toEqual([
    { lang: 'en', subject: 'A', text: 'A' },
    { lang: 'tr', subject: 'B', text: 'C' },
  ]);
  // One text for all in one of them: nobody gets a mix.
  expect(emailVersions(model, { ...rule, subject: two })).toEqual([
    { lang: '', subject: 'A', text: 'Dear {who}' },
  ]);
});

it('shows what would leave and turns it on after asking (faz-28/01)', async () => {
  const rule = model.objects[0]!.emails![0]!;
  const row = {
    object: 'booking',
    rule,
    key: 'k1',
    on: false,
    changed: true,
    hidden: ['email'],
    sent: 2,
    failed: 0,
    waiting: 1,
  };
  const emails = {
    list: vi.fn<EmailRulesSource['list']>(async () => ({ mail: true, rules: [row] })),
    set: vi.fn<EmailRulesSource['set']>(async (_o, _n, on) => ({
      mail: true,
      rules: [{ ...row, on, changed: false }],
    })),
  };
  render(
    <App
      source={fakeSource({ model, roles: ['admin'], signedIn: true, people: [], emails })}
      initialPath="/booking"
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('link', { name: 'Automatic emails' }));
  const box = await screen.findByRole('region', { name: 'Booking: Confirmed' });
  expect(box.textContent).toContain('After “Confirm”');
  expect(box.textContent).toContain('To the address in: Email');
  expect(box.textContent).toContain('Dear {who}');
  expect(box.textContent).toContain('2 sent, 1 waiting, 0 not delivered');
  expect(box.textContent).toContain('it stopped');
  await user.click(within(box).getByRole('button', { name: 'Turn on' }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('not everybody here may see: Email.');
  expect(emails.set).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
  expect(emails.set).toHaveBeenCalledWith('booking', 'confirmed', true, 'k1');
  await user.click(await within(box).findByRole('button', { name: 'Turn off' }));
  expect(emails.set).toHaveBeenLastCalledWith('booking', 'confirmed', false, 'k1');

  const when = (r: object) =>
    emailWhen(model, { ...row, rule: { name: 'x', to: [], subject: '', text: '', ...r } }, 'en');
  expect(when({ on: 'create' })).toBe('When a new record is made');
  expect(when({ date: 'day', before: 1 })).toBe('1 day before “Day”');
  expect(when({ date: 'day', after: 3 })).toBe('3 days after “Day”');
  expect(when({ date: 'day', before: 0 })).toBe('On the day of “Day”');
});
