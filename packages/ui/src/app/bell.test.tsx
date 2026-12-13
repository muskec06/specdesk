// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { NotificationItem } from '../model/source.js';
import { inboxView } from '../model/inbox.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderInbox } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const note = (id: string, title: string, read = false): NotificationItem => ({
  id,
  object: 'purchase_order',
  record_id: 'po1',
  title,
  link: '/purchase_order/po1',
  created_at: '2026-01-02T10:00:00Z',
  read_at: read ? '2026-01-02T11:00:00Z' : null,
});

function setup(notes: NotificationItem[]) {
  const source = fakeSource({
    model,
    roles: ['approver'],
    signedIn: true,
    records: {
      purchase_order: [{ id: 'po1', record_name: 'PO-1', version: 1, status: 'pending_approval' }],
      supplier: [],
    },
  });
  source.notes = notes;
  render(<App source={source} initialPath="/" />);
  return source;
}

describe('notification bell', () => {
  it('shows the unread count, lists notifications and opens one (marking it read)', async () => {
    const source = setup([
      note('n1', 'PO-1 needs approval'),
      note('n2', 'PO-0 was approved', true),
    ]);
    const bell = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    await userEvent.click(bell);
    const panel = screen.getByRole('region', { name: 'Notifications' });
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['New: PO-1 needs approvalPurchase Order', 'PO-0 was approvedPurchase Order']);
    await userEvent.click(within(panel).getByRole('button', { name: /PO-1 needs approval/ }));
    expect(await screen.findByRole('heading', { name: 'PO-1' })).toBeTruthy();
    expect(source.writes).toEqual(['read n1']);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notifications, 0 unread' })).toBeTruthy(),
    );
  });

  it('marks all read and closes with Escape', async () => {
    const source = setup([note('n1', 'A'), note('n2', 'B')]);
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    expect(source.writes).toEqual(['read all']);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notifications, 0 unread' })).toBeTruthy(),
    );
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('says so when there is nothing, and renders the inbox as text', async () => {
    setup([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 0 unread' }));
    expect(screen.getByText('No notifications')).toBeTruthy();
    const vm = inboxView(model, [note('n1', 'PO-1 needs approval'), note('n2', 'Old', true)], 'en');
    expect(renderInbox(vm)).toBe(
      [
        '[inbox] 1 unread',
        '  * PO-1 needs approval · Purchase Order',
        '  - Old · Purchase Order',
        'actions: open, mark read, mark all read',
      ].join('\n'),
    );
  });
});
