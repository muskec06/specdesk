// SPDX-License-Identifier: AGPL-3.0-or-later
/** `/f/<name>` for people without an account (faz-21/04b). */
import { loadSpec, type Field } from '@specdesk/spec';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHttpSource } from '../model/http-source.js';
import { SourceError, type PublicForm } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const model = loadSpec([
  {
    path: 'app.yaml',
    text: `app: desk
label: Desk
roles: [agent, site]
forms:
  contact:
    object: ticket
    role: site
    label: { en: Contact us, tr: Bize yazın }
    fields: [subject]
`,
  },
  {
    path: 'objects/ticket.yaml',
    text: `object: ticket
fields:
  subject: { type: text, required: true }
permissions:
  agent: all
  site: [create]
`,
  },
]).model!;

const field = (name: string, f: Partial<Field>) =>
  ({ name, label: { en: name }, required: false, ...f }) as Field;
const form: PublicForm = {
  name: 'contact',
  label: { en: 'Contact us', tr: 'Bize yazın' },
  intro: { en: 'Tell us what happened.' },
  thanks: { en: 'We will answer.', tr: 'Yanıtlayacağız.' },
  fields: [
    field('subject', { type: 'text', required: true, max_length: 10 }),
    field('email', { type: 'text', format: 'email', required: true }),
    field('kind', {
      type: 'select',
      default: 'help',
      options: [
        { value: 'help', label: { en: 'Help' } },
        { value: 'idea', label: { en: 'Idea' } },
      ],
    }),
    field('agree', { type: 'bool' }),
    field('shots', { type: 'attachment', multiple: true, accept: ['image/png'], max_size: 2048 }),
  ],
  trap: '_website',
  limits: { bytes: 4000, files: 2 },
};
const languages = vi.spyOn(globalThis.navigator, 'languages', 'get');
beforeEach(() => {
  localStorage.clear();
  languages.mockReturnValue(['en-US']);
});
afterEach(() => vi.unstubAllGlobals());

const png = (name: string, size = 3) => new File(['x'.repeat(size)], name, { type: 'image/png' });
function open(sent = vi.fn(), path = '/f/contact?tenant=t1', asked = form) {
  const source = fakeSource({ model, roles: ['agent'], form: asked, sent });
  const me = vi.spyOn(source, 'me');
  render(<App source={source} initialPath={path} />);
  return { sent, me, source };
}
const fill = async () => {
  await userEvent.type(await screen.findByLabelText('subject'), 'Broken');
  await userEvent.type(screen.getByLabelText('email'), 'a@b.example');
};
const send = () => userEvent.click(screen.getByRole('button', { name: 'Send' }));

it('sends what was typed, with files, without asking who it is', async () => {
  const { sent, me } = open();
  await fill();
  expect(screen.getByRole('heading', { name: 'Contact us' })).toBeTruthy();
  expect(document.title).toBe('Contact us');
  await userEvent.upload(screen.getByTestId('file-shots'), [png('a.png'), png('b.png')]);
  await userEvent.click(screen.getByRole('button', { name: 'Remove a.png' }));
  await send();
  expect((await screen.findByRole('status')).textContent).toBe('We will answer.');
  const [values, files, tenant] = sent.mock.calls[0]!;
  expect(values).toEqual({ subject: 'Broken', email: 'a@b.example', kind: 'help' });
  expect((files as Record<string, File[]>)['shots']!.map((f) => f.name)).toEqual(['b.png']);
  expect(tenant).toBe('t1');
  expect(me).not.toHaveBeenCalled();
  // Another one starts empty.
  await userEvent.click(screen.getByRole('button', { name: 'Send another one' }));
  expect(screen.getByLabelText<HTMLInputElement>('subject').value).toBe('');
  expect(screen.queryByText('b.png')).toBeNull();
});

it('asks for what is missing without using up a try', async () => {
  const { sent } = open();
  await userEvent.type(await screen.findByLabelText('subject'), 'Broken');
  await send();
  expect(screen.getByRole('alert').textContent).toBe('Please check the marked fields.');
  const email = screen.getByLabelText('email');
  expect(email.getAttribute('aria-describedby')).toBe('f-email-error');
  await waitFor(() => expect(document.activeElement).toBe(email));
  expect(sent).not.toHaveBeenCalled();
  // The notice goes with the last mark.
  await userEvent.type(email, 'a');
  expect(screen.queryByText('Please check the marked fields.')).toBeNull();
});

it('keeps what was typed when the server refuses, and says why in plain words', async () => {
  const refuse = (status: number, ...issues: [string, string, string][]) =>
    new SourceError(
      status,
      issues.map(([target, code, message]) => ({ target, code, message })),
    );
  const sent = vi.fn();
  open(sent);
  await fill();
  for (const [error, text] of [
    [refuse(422, ['email', 'DV007', 'x']), 'This does not look right.'],
    [refuse(422, ['subject', 'DV003', 'x']), 'Too long: at most 10 characters.'],
    [refuse(422, ['subject', 'HK1', 'Say more']), 'Say more'],
    [refuse(422, ['form', 'AP007', 'x']), /could not be accepted/],
    [refuse(429, ['form', 'AP008', 'x']), /Too many were sent/],
    [refuse(0, ['x', 'HTTP', 'x']), /It was not sent/],
  ] as const) {
    sent.mockImplementationOnce(() => {
      throw error;
    });
    await send();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('subject').value).toBe('Broken');
  }
  await send();
  expect(await screen.findByText('We will answer.')).toBeTruthy();
});

it('says a rule between fields in the language of the visitor', async () => {
  languages.mockReturnValue(['tr-TR']);
  const sent = vi.fn().mockImplementationOnce(() => {
    throw new SourceError(422, [{ target: 'email', code: 'DV029', message: 'Not both' }]);
  });
  open(sent, undefined, {
    ...form,
    languages: ['en', 'tr'],
    rules: [{ en: 'Not both', tr: 'İkisi birden olmaz' }],
  });
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Gönder' }));
  expect(await screen.findByText('İkisi birden olmaz')).toBeTruthy();
});

it('refuses files the server would refuse', async () => {
  open();
  const input = await screen.findByTestId('file-shots');
  await userEvent.upload(input, png('big.png', 3000));
  expect(await screen.findByText(/big.png is 2.9 KB; the limit is 2 KB/)).toBeTruthy();
  await userEvent.upload(input, [png('a.png'), png('b.png'), png('c.png')]);
  expect(await screen.findByText('At most 2 files.')).toBeTruthy();
  await userEvent.upload(input, [png('a.png', 2000), png('b.png', 2000)]);
  expect(await screen.findByText(/too large together/)).toBeTruthy();
  expect(screen.queryByRole('listitem')).toBeNull();
});

it('hides the trap from people and passes on what a program writes in it', async () => {
  const { sent } = open();
  await fill();
  const trap = document.querySelector<HTMLInputElement>('input[name=_website]')!;
  expect([trap.tabIndex, trap.autocomplete]).toEqual([-1, 'off']);
  expect(trap.closest('[aria-hidden=true]')).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Website' })).toBeNull();
  trap.value = 'http://spam.example';
  await send();
  await waitFor(() => expect(sent.mock.calls[0]![0]).toHaveProperty('_website'));
});

it("speaks the visitor's language when the form does", async () => {
  languages.mockReturnValue(['de', 'tr-TR', 'en']);
  open();
  expect(await screen.findByRole('heading', { name: 'Bize yazın' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Gönder' })).toBeTruthy();
  expect(document.documentElement.lang).toBe('tr');
});

it('says when there is no such form', async () => {
  open(undefined, '/f/nope');
  expect(await screen.findByRole('heading', { name: 'This form is not here' })).toBeTruthy();
});

it('is found by staff in the command palette', async () => {
  const source = fakeSource({ model, roles: ['agent'], signedIn: true, form });
  render(<App source={source} initialPath="/" />);
  await screen.findByRole('navigation', { name: 'Main navigation' });
  await userEvent.keyboard('{Control>}k{/Control}');
  await userEvent.click(await screen.findByText('Public form: Contact us'));
  expect(await screen.findByRole('heading', { name: 'Contact us' })).toBeTruthy();
});

it('goes over the wire as JSON, or in parts with files', async () => {
  const calls: [string, RequestInit][] = [];
  const source = createHttpSource({
    fetch: (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response('{"data":{"sent":true}}', { status: 201 });
    }) as unknown as typeof fetch,
  });
  await source.sendForm!('contact', { a: 1 }, {}, 't 1');
  await source.sendForm!('contact', { a: 1 }, { shots: [png('a.png')] });
  expect(calls.map((c) => c[0])).toEqual([
    '/api/v1/_forms/contact?tenant=t%201',
    '/api/v1/_forms/contact',
  ]);
  expect(calls[0]![1].body).toBe('{"a":1}');
  const parts = calls[1]![1].body as FormData;
  expect([...parts.keys()]).toEqual(['_values', 'shots']);
  // Without a boundary of the browser the server could not read the parts.
  expect(calls[1]![1].headers).not.toHaveProperty('content-type');
});

it('speaks the clock of the app, not of the browser', async () => {
  const zoned: PublicForm = {
    ...form,
    timezone: 'Europe/Istanbul',
    fields: [field('at', { type: 'datetime', required: true })],
  };
  const sent = vi.fn();
  render(
    <App
      source={fakeSource({ model, roles: ['agent'], form: zoned, sent })}
      initialPath="/f/contact"
    />,
  );
  const input = await screen.findByLabelText(/^at/);
  screen.getByText('Istanbul');
  await userEvent.type(input, '2027-01-01T01:30');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(sent).toHaveBeenCalled());
  expect(JSON.stringify(sent.mock.calls[0])).toContain('2026-12-31T22:30:00.000Z');
});

const session = (n: number): PublicForm => ({
  ...form,
  timezone: 'Europe/Istanbul',
  currency: 'EUR',
  fields: [
    {
      ...field('session', { type: 'link', required: true }),
      show: [
        field('title', { type: 'text' }),
        field('starts', { type: 'datetime' }),
        field('left', { type: 'int' }),
        field('price', { type: 'money' }),
      ],
      choices: Array.from({ length: n }, (_, i) => ({
        id: `id${i}`,
        values: { title: `S${i}`, starts: '2027-01-05T06:00:00Z', left: 3, price: i ? null : '20' },
      })),
    },
    field('name', { type: 'text' }),
  ],
});

it('offers records to pick from, with what is shown of them in words', async () => {
  const { sent } = open(vi.fn(), undefined, session(2));
  const group = await screen.findByRole('radiogroup', { name: 'session' });
  expect(group.textContent).toBe(
    'S0Jan 5, 2027, 9:00 AM · left: 3 · €20.00S1Jan 5, 2027, 9:00 AM · left: 3',
  );
  await send();
  expect(await screen.findByText('Please fill this in.')).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(group));
  await userEvent.click(screen.getByRole('radio', { name: /^S1/ }));
  await send();
  expect(await screen.findByText('We will answer.')).toBeTruthy();
  expect(sent.mock.calls[0]![0]).toEqual({ session: 'id1' });
});

it('shows a long list as a select, and says when there is nothing', async () => {
  const { sent } = open(vi.fn(), undefined, session(9));
  const select = await screen.findByLabelText('session');
  expect(select.tagName).toBe('SELECT');
  await userEvent.selectOptions(select, 'S0 · Jan 5, 2027, 9:00 AM · left: 3 · €20.00');
  await send();
  expect(await screen.findByText('We will answer.')).toBeTruthy();
  expect(sent.mock.calls[0]![0]).toEqual({ session: 'id0' });
  document.body.innerHTML = '';
  open(vi.fn(), undefined, session(0));
  expect(await screen.findByText('There is nothing to choose from right now.')).toBeTruthy();
});

it('takes a pick off the list when somebody was faster, and keeps the rest', async () => {
  const sent = vi.fn();
  const { source } = open(sent, undefined, session(2));
  await userEvent.click(await screen.findByRole('radio', { name: /^S1/ }));
  await userEvent.type(screen.getByLabelText('name'), 'Ann');
  sent.mockImplementationOnce(() => {
    throw new SourceError(422, [{ target: 'session', code: 'DV013', message: 'x' }]);
  });
  source.form = () => Promise.resolve(session(1));
  await send();
  expect(await screen.findByText(/no longer available/)).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('radio', { name: /^S1/ })).toBeNull());
  expect(screen.getByLabelText<HTMLInputElement>('name').value).toBe('Ann');
  // The pick that is gone is not sent again.
  await send();
  expect(await screen.findByText('Please fill this in.')).toBeTruthy();
  expect(sent).toHaveBeenCalledTimes(1);
});
