// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records that come back (faz-23/03): the dialog of a record and the list of what repeats. */
import { resolve } from 'node:path';
import { loadSpecDir, localDate, moveDate, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { firstDays, loadRepeats } from '../model/repeats.js';
import { SourceError, type RepeatItem } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderRepeats } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => localStorage.clear());

const item = (more: Partial<RepeatItem> = {}): RepeatItem => ({
  id: 'r1',
  object: 'purchase_request',
  record_id: 'p1',
  title: 'Copy paper',
  every: 'month',
  step: 2,
  starts_on: '2027-01-31',
  next_on: '2027-01-31',
  ends_on: '2027-12-31',
  skip: ['reason'],
  by: { id: 'u2', name: 'Ann' },
  last_id: null,
  problem: null,
  ...more,
});
const source = (roles = ['requester'], repeats: RepeatItem[] = []) =>
  fakeSource({
    model,
    roles,
    signedIn: true,
    repeats,
    records: {
      purchase_request: [
        {
          id: 'p1',
          record_name: 'PR-1',
          version: 1,
          subject: 'Copy paper',
          status: 'draft',
          lines: [],
          created_by: fakeUser.id,
        },
      ],
    },
  });

it('makes a record come back, changes how and stops it', async () => {
  const src = source();
  render(<App source={src} initialPath="/purchase_request/p1" />);
  const open = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Repeat' }));
    return within(await screen.findByRole('dialog', { name: 'Repeat' }, { timeout: 5000 }));
  };
  let d = await open();
  // A month from today unless the person says otherwise.
  const next = moveDate(localDate(new Date(), model.app.timezone), 1);
  expect((d.getByLabelText('Next one on') as HTMLInputElement).value).toBe(next);
  await userEvent.selectOptions(d.getByLabelText('How often'), 'week');
  await userEvent.click(d.getByRole('checkbox', { name: 'Reason' }));
  // What every record needs cannot be left empty.
  expect(d.queryByRole('checkbox', { name: 'Subject' })).toBeNull();
  await userEvent.click(d.getByRole('button', { name: 'Repeat' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(src.writes).toEqual([
    `repeat purchase_request p1 ${JSON.stringify({ every: 'week', step: 1, next_on: next, ends_on: null, skip: ['reason'] })}`,
  ]);

  d = await open();
  await waitFor(() =>
    expect((d.getByLabelText('How often') as HTMLSelectElement).value).toBe('week'),
  );
  expect(d.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  src.failures.set(
    'p1',
    new SourceError(422, [
      { target: 'repeat', code: 'PL037', message: 'the next one on 2020-01-01 is not after today' },
    ]),
  );
  await userEvent.click(d.getByRole('checkbox', { name: 'Reason' }));
  await userEvent.click(d.getByRole('button', { name: 'Save' }));
  expect(await d.findByText(/That day is over/)).toBeTruthy();
  await userEvent.click(d.getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(src.writes.at(-1)).toBe('no repeat purchase_request p1');
});

it('is offered only where the spec and the role allow it', async () => {
  // An approver may not create requests.
  render(<App source={source(['approver'])} initialPath="/purchase_request/p1" />);
  await screen.findByRole('heading', { name: /PR-1|Copy paper/ });
  expect(screen.queryByRole('button', { name: 'Repeat' })).toBeNull();
});

it('lists what repeats, with what went wrong, and stops it there', async () => {
  const why = "purchase_request.reason DV001 'reason' is required";
  const src = source(['requester'], [item({ problem: why, last_id: 'p9' })]);
  render(<App source={src} initialPath="/purchase_request" />);
  await userEvent.click(await screen.findByRole('link', { name: 'Repeating' }));
  await screen.findByRole('heading', { name: 'Repeating: Purchase Request' }, { timeout: 5000 });
  expect(
    await screen.findByText('Every 2 months · next on Jan 31, 2027 · until Dec 31, 2027'),
  ).toBeTruthy();
  expect(screen.getByText('Not made: Reason: Please fill this in.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'last one made' }).getAttribute('href')).toBe(
    '/purchase_request/p9',
  );
  const vm = await loadRepeats(src, model, 'purchase_request', { lang: 'tr', roles: ['approver'] });
  expect(renderRepeats(vm)).toBe(
    [
      '[repeats] Tekrarlayanlar: Satınalma Talebi · 1',
      'Bu günlerin başında, ayarlayan kişinin yetkisiyle bir kopya oluşturulur.',
      '  Copy paper',
      '    2 ayda bir · sıradaki 31 Oca 2027 · bitiş 31 Ara 2027',
      '    Ayarlayan: Ann · boş bırakılan: Gerekçe',
      '    ! Oluşturulamadı: Gerekçe: Lütfen doldurun.',
    ].join('\n'),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Stop Copy paper' }));
  expect(await screen.findByText(/^Nothing repeats/)).toBeTruthy();
});

it('shows the next days as they will be', () => {
  // Saved on the 31st, now waiting for the short month: March has its 31st again.
  const saved = item({ step: 1, next_on: '2027-02-28', ends_on: null });
  expect(firstDays(saved, saved)).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
  expect(firstDays({ ...saved, next_on: '2027-02-27' }, saved)[1]).toBe('2027-03-27');
  expect(firstDays({ ...saved, ends_on: '2027-03-30' }, saved)).toEqual(['2027-02-28']);
  expect(firstDays({ ...saved, step: 0 })).toEqual([]);
});
