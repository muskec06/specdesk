// SPDX-License-Identifier: AGPL-3.0-or-later
/** Approval by several people (D-254) on the form and in its text form. */
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import type { ApprovalState, DocLike } from '../model/source.js';
import { loadFormView } from '../model/views.js';
import { fakeSource, fakeUser } from '../testing/fake-source.js';
import { renderForm } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => localStorage.clear());

const order: DocLike = {
  id: 'o1',
  record_name: 'PO-1',
  version: 4,
  supplier: null,
  order_date: '2026-01-05',
  status: 'pending_approval',
  lines: [],
  grand_total: '90000.00',
};

/** The server: the first approval of two is noted, the record stays. */
function waiting(given: ApprovalState['given'] = []) {
  const src = fakeSource({
    model,
    roles: ['approver'],
    signedIn: true,
    records: { purchase_order: [order], supplier: [], item: [] },
  });
  const state = (): ApprovalState => ({
    need: 2,
    have: given.length,
    missing: [],
    given,
    mine: given.some((g) => g.user.id === fakeUser.id),
  });
  src.transitions = () =>
    Promise.resolve([
      {
        name: 'approve',
        allowed: !state().mine,
        blockers: state().mine ? [{ code: 'DV027', message: 'waits' }] : [],
        approvals: state(),
      },
      { name: 'send_back', allowed: true, blockers: [] },
    ]);
  src.transition = (object, id, name) => {
    src.writes.push(`${name} ${object} ${id}`);
    given = [
      ...given,
      { user: { id: fakeUser.id, email: 'me@x.test', name: 'Me' }, at: '2026-01-06T09:00:00Z' },
    ];
    return Promise.resolve({ ...order, _approvals: state() });
  };
  return src;
}

it('notes an approval, says who is waited for and offers it no more', async () => {
  const src = waiting();
  render(<App source={src} initialPath="/purchase_order/o1" />);
  const steps = within(await screen.findByRole('region', { name: 'Approvals' }));
  expect(steps.getByText('0 of 2 approvals')).toBeTruthy();
  // Nothing is written yet, so nothing is asked.
  await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(await steps.findByText(/1 of 2 approvals · Me/)).toBeTruthy();
  expect(src.writes).toEqual(['approve purchase_order o1']);
  const approve = screen.getByRole('button', { name: 'Approve' });
  await waitFor(() => expect(approve).toHaveProperty('disabled', true));
  expect(approve.getAttribute('aria-description')).toContain('You approved it');
});

it('is in the text form', async () => {
  const src = waiting([
    { user: { id: 'u9', email: 'ada@x.test', name: null }, at: '2026-01-06T09:00:00Z' },
  ]);
  const vm = await loadFormView(src, model, 'purchase_order', 'o1', {
    lang: 'en',
    roles: ['approver'],
  });
  expect(renderForm(vm!)).toMatch(/approvals approve: 1 of 2 approvals · ada@x\.test \(/);
  // The last one runs it, so the fields it writes are asked about.
  expect(vm!.transitions!.find((x) => x.name === 'approve')!.sets).not.toEqual([]);
});

it('runs for somebody the user stands in for, once more asked', async () => {
  const src = waiting([
    {
      user: { id: 'u9', email: 'ada@x.test', name: 'Ada' },
      for: { id: 'u7', email: 'zoe@x.test', name: 'Zoe' },
      at: '2026-01-06T09:00:00Z',
    },
  ]);
  const cem = { id: 'u8', email: 'cem@x.test', name: 'Cem' };
  const blockers = [{ code: 'PE001', message: 'needs role approver' }];
  const state = (await src.transitions!('purchase_order', 'o1'))[0]!.approvals!;
  src.transitions = () =>
    Promise.resolve([{ name: 'approve', allowed: false, blockers, approvals: state, for: [cem] }]);
  const ran: unknown[] = [];
  src.transition = (...args) => {
    ran.push(args);
    return Promise.resolve({ ...order, status: 'approved', version: 5 });
  };
  const vm = await loadFormView(src, model, 'purchase_order', 'o1', {
    lang: 'en',
    roles: ['approver'],
  });
  expect(renderForm(vm!)).toContain('Ada for Zoe');
  expect(renderForm(vm!)).toContain('approve (Approve for Cem) -> approved');
  render(<App source={src} initialPath="/purchase_order/o1" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Approve for Cem' }));
  await userEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: /Approve/ }),
  );
  await waitFor(() => expect(ran).toEqual([['purchase_order', 'o1', 'approve', 4, 'u8']]));
});
