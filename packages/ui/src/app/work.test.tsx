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

describe('stand-ins and approvals', () => {
  it('lists approvals, names a stand-in and ends it', async () => {
    const src = await setup(false);
    const zoe = { id: 'u7', email: 'zoe@x.test', name: 'Zoe' };
    const plain = src.work!.bind(src);
    src.work = async () => ({
      ...(await plain()),
      approvals: [
        {
          object: 'purchase_order',
          record_id: 'o1',
          title: 'PO-1',
          transition: 'approve',
          version: 1,
        },
        {
          object: 'purchase_order',
          record_id: 'o2',
          title: 'PO-2',
          transition: 'approve',
          version: 1,
          for: [zoe],
        },
      ],
    });
    let mine: { user: typeof zoe; from: string; to: string } | null = null;
    const answer = () =>
      Promise.resolve({ mine, for: [{ user: zoe, from: '2026-01-05', to: '2026-01-09' }] });
    src.standIn = answer;
    src.members = () => Promise.resolve([{ id: 'u7', email: 'zoe@x.test', full_name: 'Zoe' }]);
    src.setStandIn = (x) => {
      mine = { user: zoe, from: x.from, to: x.to };
      expect(x.user).toBe('u7');
      return answer();
    };
    src.endStandIn = () => {
      mine = null;
      return answer();
    };
    render(<App source={src} initialPath="/_work" />);
    const list = await screen.findByRole('region', { name: 'Waiting for your approval' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/purchase_order/o1', '/purchase_order/o2']);
    expect(within(list).getByText('Approve for Zoe')).toBeTruthy();
    expect(screen.getByText(/^You stand in for Zoe from/)).toBeTruthy();
    await screen.findByRole('option', { name: 'Zoe' });
    await userEvent.selectOptions(screen.getByLabelText('Stand-in'), 'u7');
    await userEvent.type(screen.getByLabelText('From'), '2026-02-01');
    await userEvent.type(screen.getByLabelText('To'), '2026-02-05');
    await userEvent.click(screen.getByRole('button', { name: 'Name stand-in' }));
    expect(await screen.findByText(/^Zoe stands in for you/)).toBeTruthy();
    const text = renderWork(await loadWork(src, model, { lang: 'en', roles: ['buyer'] }));
    expect(text).toMatch(/approval: .*PO-2 · \[Approve for Zoe\]/);
    expect(text).toContain('away: Zoe stands in for you');
    await userEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(await screen.findByLabelText('Stand-in')).toBeTruthy();
  });

  it('approves from the list by what the record says, and asks before a way out ends it', async () => {
    const order = (id: string, n: string, total: string) => ({
      id,
      record_name: n,
      version: 3,
      supplier: 's1',
      status: 'pending_approval',
      grand_total: total,
    });
    const src = fakeSource({
      model,
      roles: ['approver'],
      signedIn: true,
      records: {
        supplier: [{ id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' }],
        purchase_order: [order('o1', 'PO-1', '120.00'), order('o2', 'PO-2', '80.00')],
      },
    });
    const plain = src.work!.bind(src);
    src.work = async () => ({
      ...(await plain()),
      approvals: src.records['purchase_order']!.filter(
        (d) => d['status'] === 'pending_approval',
      ).map((d) => ({
        object: 'purchase_order',
        record_id: d.id,
        title: d.record_name,
        transition: 'approve',
        version: d.version,
        others: ['send_back', 'cancel'],
      })),
    });
    const text = renderWork(await loadWork(src, model, { lang: 'en', roles: ['approver'] }));
    expect(text).toContain('PO-1 · [Approve] [Send back] [Cancel]');
    expect(text).toMatch(/Supplier: Acme.*120\.00/);
    render(<App source={src} initialPath="/_work" />);
    const user = userEvent.setup();
    const button = (name: RegExp) => screen.findByRole('button', { name });
    await user.click(await button(/^Approve: .*PO-1$/));
    await waitFor(() => expect(screen.queryByText(/PO-1/)).toBeNull());
    expect(src.writes).toContain('transition purchase_order o1 approve 3');

    await user.click(await button(/^Cancel: .*PO-2$/));
    const asked = await screen.findByRole('dialog', { name: 'Cancel?' });
    expect(within(asked).getByText(/PO-2/)).toBeTruthy();
    expect(src.writes).not.toContain('transition purchase_order o2 cancel 3');
    await user.keyboard('{Escape}');
    await user.click(await button(/^Send back: .*PO-2$/));
    await waitFor(() => expect(screen.getByText('Nothing waits for you.')).toBeTruthy());
    expect(src.writes).toContain('transition purchase_order o2 send_back 3');
  });

  it('says it when the record changed since, and keeps it in the list', async () => {
    const src = await setup(false);
    const plain = src.work!.bind(src);
    src.records['purchase_order'] = [
      { id: 'o1', record_name: 'PO-1', version: 4, status: 'pending_approval' },
    ];
    src.work = async () => ({
      ...(await plain()),
      approvals: [
        {
          object: 'purchase_order',
          record_id: 'o1',
          title: 'PO-1',
          transition: 'approve',
          version: 3,
        },
      ],
    });
    render(<App source={src} initialPath="/_work" />);
    await userEvent.click(await screen.findByRole('button', { name: /^Approve: / }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(src.records['purchase_order'][0]!['status']).toBe('pending_approval');
    expect(screen.getByRole('button', { name: /^Approve: / })).toBeTruthy();
  });
});
