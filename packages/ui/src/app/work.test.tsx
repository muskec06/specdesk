// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWork } from '../model/work.js';
import { fakeSource, withoutViews } from '../testing/fake-source.js';
import { renderWork } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});
beforeEach(() => localStorage.clear());

const setup = async (filled = true) => {
  const src = fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: {
      supplier: [
        { id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' },
        { id: 's2', record_name: 'SUP-2', version: 1, supplier_name: 'Bolt' },
      ],
    },
    proposals: filled
      ? [
          {
            id: 'p1',
            object: 'supplier',
            record_id: 's1',
            operation: 'update',
            transition: null,
            base_version: 1,
            values: { tax_id: 'TX-9' },
            reason: 'Seen on invoices',
            proposed_by: { id: 'u-bot', email: 'bot@example.com', name: 'Bot' },
            status: 'open',
            decided_by: null,
            decided_at: null,
            note: null,
            result_id: null,
            created_at: '2027-01-15T09:00:00Z',
          },
        ]
      : [],
  });
  if (filled) {
    const me = (await src.me()).user.email;
    await src.assign!('supplier', 's2', { user: me });
    await src.assign!('supplier', 's1', { user: me, due_date: '2020-01-04' });
  }
  return src;
};

describe('my work (faz-17/03)', () => {
  it('renders as text, overdue first', async () => {
    const o = { lang: 'en' as const, timeZone: 'UTC' };
    expect(renderWork(await loadWork(await setup(), model, o))).toBe(
      [
        '[work] My work · assignments 2 (1 overdue) · proposals 1',
        '  Supplier · Acme · due Jan 4, 2020 · overdue',
        '  Supplier · Bolt',
        '  Supplier · Acme · Bot proposed changes · Jan 15, 2027, 9:00 AM',
        '    Tax ID: TX-9',
        '    Seen on invoices',
        'actions: mark done, approve, reject (note)',
      ].join('\n'),
    );
    expect(renderWork(await loadWork(await setup(false), model, { ...o, lang: 'tr' }))).toBe(
      '[work] İşlerim · assignments 0 · proposals 0\n  (Sizi bekleyen iş yok.)',
    );
  });

  it('counts in the menu; done and approve take an entry off the page', async () => {
    const src = await setup();
    const user = userEvent.setup();
    render(<App source={src} initialPath="/" />);
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' });
    await user.click(await within(nav).findByRole('link', { name: /My work\s*3/ }));
    await screen.findByRole('heading', { name: 'My work' });
    expect(await screen.findByText('1 overdue')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Mark done: Supplier · Acme' }));
    await within(nav).findByRole('link', { name: /My work\s*2/ });
    expect(screen.queryByText('1 overdue')).toBeNull();
    expect(src.writes).toContain('update assignment supplier s1 a2 {"done":true}');

    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await within(nav).findByRole('link', { name: /My work\s*1/ });
    await user.click(screen.getByRole('button', { name: 'Mark done: Supplier · Bolt' }));
    await waitFor(() => expect(screen.getByText('Nothing waits for you.')).toBeTruthy());
    expect(within(nav).getByRole('link', { name: 'My work' })).toBeTruthy();
  });
});
