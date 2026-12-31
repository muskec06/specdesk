// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { activityModels } from '../model/activity.js';
import { loadDashboard } from '../model/dashboard.js';
import type { AuditEntry, DocLike, LiveChange, TimelineEvent } from '../model/source.js';
import { loadFormView } from '../model/form-view.js';
import { fakeSource, withoutViews } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { renderDashboard, renderForm } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
let full: SpecModel;

beforeAll(async () => {
  full = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
  model = withoutViews(full);
});
beforeEach(() => localStorage.clear());

const o = { lang: 'en' as const, timeZone: 'UTC' };
const rita = { id: fakeUser.id, email: fakeUser.email, name: fakeUser.full_name };
const ev = (over: Partial<TimelineEvent>): TimelineEvent => ({
  id: 'e1',
  at: '2027-01-15T09:00:00Z',
  kind: 'update',
  record_id: 'po1',
  user: rita,
  ...over,
});
const supplier: DocLike = { id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' };
const order: DocLike = {
  id: 'po1',
  record_name: 'PO-1',
  version: 3,
  created_by: fakeUser.id,
  supplier: 's1',
  order_date: '2027-01-15',
  status: 'draft',
  lines: [],
};
const audit = (n: number): AuditEntry[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `a${String(i).padStart(2, '0')}`,
    at: `2027-01-${String(i + 1).padStart(2, '0')}T09:00:00Z`,
    user_id: fakeUser.id,
    action: i === 0 ? 'insert' : 'update',
    changes: i === 0 ? {} : { notes: [`v${i - 1}`, `v${i}`] },
  }));

describe('activity timeline in the UI (faz-15/03b)', () => {
  it('describes events with labels, formatted values and link titles', async () => {
    const src = fakeSource({
      model,
      roles: ['buyer'],
      records: { supplier: [supplier], purchase_order: [order] },
    });
    const items = await activityModels(
      src,
      model,
      'purchase_order',
      [
        ev({ changes: { supplier: [null, 's1'], lines: [0, 2] } }),
        ev({
          id: 'e2',
          kind: 'transition',
          transition: 'send',
          changes: { status: ['draft', 'sent'] },
        }),
        ev({ id: 'e3', kind: 'assigned', assignee: rita, due_date: '2027-01-20' }),
        ev({ id: 'e4', kind: 'comment', user: null, body: 'Hi' }),
        ev({ id: 'e5', kind: 'create', changes: { supplier: [null, 's1'] } }),
      ],
      o,
    );
    expect(items.map((a) => [a.who, a.what, a.changes])).toEqual([
      ['Rita Requester', 'changed', ['Supplier: — → Acme', 'Items: 0 rows → 2 rows']],
      ['Rita Requester', 'ran Send to supplier', ['Status: Draft → Sent to supplier']],
      ['Rita Requester', 'assigned Rita Requester (due Jan 20, 2027)', []],
      ['System', 'commented', []],
      ['Rita Requester', 'created the record', []],
    ]);
    expect(items[3]).toMatchObject({ body: 'Hi', href: '/purchase_order/po1' });
  });

  it('shows the latest events on the form, comments included, and pages to older ones', async () => {
    const src = fakeSource({
      model,
      roles: ['buyer'],
      signedIn: true,
      records: { supplier: [supplier], purchase_order: [order] },
    });
    src.audit = audit(12);
    src.commentStore['purchase_order/po1'] = [
      {
        id: 'c1',
        author: rita,
        body: 'Ready?',
        mentions: [],
        created_at: '2027-02-01T09:00:00Z',
        edited_at: null,
        mine: true,
      },
    ];
    const vm = (await loadFormView(src, model, 'purchase_order', 'po1', o))!;
    expect(vm.activity).toHaveLength(10);
    expect(vm.activityMore).toBe(true);
    const text = renderForm(vm!);
    expect(text).toContain('activity (10, older: yes):');
    expect(text).toContain('  Feb 1, 2027, 9:00 AM · Rita Requester commented\n    "Ready?"');

    render(<App source={src} initialPath="/purchase_order/po1" />);
    const panel = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(panel).findByText('Ready?')).toBeTruthy();
    const rows = () =>
      within(panel)
        .getAllByRole('listitem')
        .filter((li) => li.parentElement?.tagName === 'OL');
    await waitFor(() => expect(rows()).toHaveLength(10));
    await userEvent.click(within(panel).getByRole('button', { name: 'Show older' }));
    await waitFor(() => expect(rows()).toHaveLength(13));
    expect(within(panel).queryByRole('button', { name: 'Show older' })).toBeNull();
    expect(rows().at(-1)!.textContent).toMatch(/created the record/);
  });

  it('lists recent activity of an object in a page block, linked to records', async () => {
    const src = fakeSource({
      model: full,
      roles: ['requester'],
      signedIn: true,
      records: {
        purchase_request: [
          { id: 'pr1', record_name: 'PR-1', version: 1, subject: 'Desk', created_by: 'u1' },
        ],
      },
    });
    src.audit = audit(1);
    const page = full.pages!.find((p) => p.name === 'activity')!;
    const vm = await loadDashboard(src, full, page, { ...o, roles: ['requester'] });
    expect(renderDashboard(vm)).toContain(
      '## Latest request activity\n  Jan 1, 2027, 9:00 AM · Rita Requester created the record · Desk',
    );
    render(<App source={src} initialPath="/p/activity" />);
    const block = await screen.findByRole('region', { name: 'Latest request activity' });
    const link = await within(block).findByRole('link', { name: 'Desk' });
    expect(link.getAttribute('href')).toBe('/purchase_request/pr1');
  });
});

describe('live updates on screens (faz-15/04b)', () => {
  const change = (over: Partial<LiveChange> = {}): LiveChange => ({
    object: 'purchase_order',
    id: 'po1',
    kind: 'record',
    action: 'update',
    by: 'u2',
    ...over,
  });
  const members = [{ id: 'u2', email: 'ben@example.com', full_name: 'Ben Ortiz' }];

  it('refreshes a list when someone else changes a record', async () => {
    const src = fakeSource({
      model,
      roles: ['buyer'],
      live: true,
      signedIn: true,
      records: { supplier: [supplier], purchase_order: [order] },
    });
    render(<App source={src} initialPath="/purchase_order" />);
    expect(await screen.findByText('PO-1')).toBeTruthy();
    await waitFor(() => expect(src.liveSubs.size).toBe(1));
    src.records.purchase_order!.push({ ...order, id: 'po2', record_name: 'PO-2' });
    src.emitLive(change({ id: 'po2', action: 'insert' }));
    expect(await screen.findByText('PO-2')).toBeTruthy();
  });

  it('has one stream in an app with signals, for changes too (faz-33/03)', async () => {
    const src = fakeSource({
      model: {
        ...model,
        app: {
          ...model.app,
          signals: [
            {
              name: 'queue',
              type: 'int',
              label: { en: 'Queue' },
              read: ['buyer'],
              write: [],
              stale_after: 60_000,
              every: 1000,
            },
          ],
        },
      },
      roles: ['buyer'],
      live: true,
      signedIn: true,
      records: { supplier: [supplier], purchase_order: [order] },
    });
    render(<App source={src} initialPath="/purchase_order" />);
    expect(await screen.findByText('PO-1')).toBeTruthy();
    await waitFor(() => expect(src.liveSubs.size).toBe(1));
    src.records.purchase_order!.push({ ...order, id: 'po2', record_name: 'PO-2' });
    src.emitLive(change({ id: 'po2', action: 'insert' }));
    expect(await screen.findByText('PO-2')).toBeTruthy();
    expect(src.liveSubs.size).toBe(1);
  });

  it('reloads a clean form and warns on one with unsaved edits', async () => {
    const src = fakeSource({
      model,
      roles: ['buyer'],
      live: true,
      signedIn: true,
      members,
      records: { supplier: [supplier], purchase_order: [{ ...order, notes: 'old' }] },
    });
    render(<App source={src} initialPath="/purchase_order/po1" />);
    const notes = (await screen.findByLabelText('Notes')) as HTMLTextAreaElement;
    expect(notes.value).toBe('old');
    await waitFor(() => expect(src.liveSubs.size).toBe(1));
    src.records.purchase_order![0] = { ...order, version: 4, notes: 'theirs' };
    src.emitLive(change());
    expect(await screen.findByText('Updated by Ben Ortiz.')).toBeTruthy();
    await waitFor(() => expect(notes.value).toBe('theirs'));
    // a change of my own is not announced
    src.emitLive(change({ by: fakeUser.id, id: 'po1' }));
    await userEvent.clear(notes);
    await userEvent.type(notes, 'mine');
    src.records.purchase_order![0] = { ...order, version: 5, notes: 'again' };
    src.emitLive(change());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Ben Ortiz changed this record/);
    expect(notes.value).toBe('mine');
    await userEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(notes.value).toBe('again'));
    expect(screen.queryByRole('alert')).toBeNull();
    src.emitLive(change({ action: 'delete' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Ben Ortiz deleted this record/);
  });
});

describe('a history changed in the database itself (faz-32/08)', () => {
  it('says so above the activity, on screen and in the text form', async () => {
    const make = () => {
      const s = fakeSource({
        model,
        roles: ['buyer'],
        signedIn: true,
        records: { purchase_order: [order], supplier: [supplier] },
      });
      const page = s.timeline!.bind(s);
      s.timeline = async (...a) => ({
        ...(await page(...a)),
        tampered: { fault: 'gone', id: 'a02', at: '2027-01-15T09:00:00Z' },
      });
      return s;
    };
    const vm = await loadFormView(make(), model, 'purchase_order', 'po1', o);
    expect(renderForm(vm!)).toContain('! This history was changed in the database');
    render(<App source={make()} initialPath="/purchase_order/po1" />);
    const box = await screen.findByText(/This history was changed in the database/);
    expect(box.textContent).toContain('entries before Jan 15, 2027');
    expect(box.getAttribute('role')).toBe('alert');
  });
});
