// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadProposals } from '../model/proposals.js';
import type { DocLike, ProposalItem } from '../model/source.js';
import { fakeSource, withoutViews } from '../testing/fake-source.js';
import { renderProposals } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./proposals.js');
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});
beforeEach(() => localStorage.clear());

const bot = { id: 'u-bot', email: 'bot@example.com', name: 'Triage Bot' };
const prop = (over: Partial<ProposalItem>): ProposalItem => ({
  id: 'p1',
  object: 'supplier',
  record_id: 's1',
  operation: 'update',
  transition: null,
  base_version: 1,
  values: {},
  reason: 'Seen on invoices',
  proposed_by: bot,
  status: 'open',
  decided_by: null,
  decided_at: null,
  note: null,
  result_id: null,
  created_at: '2027-01-15T09:00:00Z',
  ...over,
});
const acme: DocLike = { id: 's1', record_name: 'SUP-1', version: 1, supplier_name: 'Acme' };
const setup = () =>
  fakeSource({
    model,
    roles: ['buyer'],
    signedIn: true,
    records: { supplier: [{ ...acme }] },
    proposals: [
      prop({ id: 'p3', values: { body: 'Check the tax id' }, operation: 'comment' }),
      prop({
        id: 'p2',
        record_id: null,
        operation: 'insert',
        values: { supplier_name: 'Bolt Co', tax_id: null },
        reason: 'New vendor in mail',
      }),
      prop({ id: 'p1', values: { tax_id: 'TX-9' } }),
    ],
  });

describe('agent proposals in the UI (faz-15/05b)', () => {
  it('renders open and decided proposals as text', async () => {
    const src = setup();
    const o = { lang: 'en' as const, timeZone: 'UTC' };
    const text = renderProposals(await loadProposals(src, model, o));
    expect(text).toBe(
      [
        '[proposals] Agent proposals · open 3',
        '  Supplier · Acme · Triage Bot proposed a comment · Jan 15, 2027, 9:00 AM',
        '    "Check the tax id"',
        '    Seen on invoices',
        '  Supplier · New Supplier · Triage Bot proposed a new record · Jan 15, 2027, 9:00 AM',
        '    Name: Bolt Co',
        '    New vendor in mail',
        '  Supplier · Acme · Triage Bot proposed changes · Jan 15, 2027, 9:00 AM',
        '    Tax ID: TX-9',
        '    Seen on invoices',
        'actions: approve, reject (note)',
      ].join('\n'),
    );
    await src.rejectProposal!('p3', 'not needed');
    const decided = renderProposals(await loadProposals(src, model, o, true));
    expect(decided).toContain('Agent proposals · decided 1');
    expect(decided).toContain('proposed a comment · Jan 15, 2027, 9:00 AM · Rejected by');
    expect(decided).toContain('    not needed');
  });

  it('approves and rejects with buttons and keys; a stale one shows the hint', async () => {
    const src = setup();
    render(<App source={src} initialPath="/_proposals" />);
    const list = await screen.findByRole('list', { name: 'Agent proposals' });
    const cards = () => [...list.children] as HTMLElement[];
    await waitFor(() => expect(cards()).toHaveLength(3));
    const nav = screen.getByRole('link', { name: /Agent proposals/ });
    expect(nav.textContent).toContain('3');

    // J moves to the second card, A approves it (the new supplier)
    const first = cards()[0]!;
    first.focus();
    await userEvent.keyboard('ja');
    await screen.findByText('Approved.');
    expect(src.writes).toContain('approve p2');
    expect(src.records['supplier']!.map((r) => r['supplier_name'])).toContain('Bolt Co');
    await waitFor(() => expect(cards()).toHaveLength(2));

    // someone changed Acme meanwhile: the update is stale
    src.records['supplier']![0] = { ...acme, version: 2 };
    const upd = cards().find((li) => li.textContent?.includes('Tax ID: TX-9'))!;
    await userEvent.click(within(upd).getByRole('button', { name: 'Approve' }));
    const alert = await screen.findByText(/changed after this was proposed/);
    expect(alert.closest('[role="alert"]')?.textContent).toMatch(
      /Reject it and have it proposed again/,
    );

    // R on the focused card opens the note dialog
    upd.focus();
    await userEvent.keyboard('r');
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'stale');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByText('Rejected.');
    expect(src.writes).toContain('reject p1 stale');

    await userEvent.click(screen.getByRole('button', { name: 'Decided' }));
    expect(await screen.findByText(/Rejected by/)).toBeTruthy();
    expect(screen.getByText('stale')).toBeTruthy();
  });

  it('decides an open proposal on the record activity', async () => {
    const src = setup();
    render(<App source={src} initialPath="/supplier/s1" />);
    const panel = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(panel).findByText('Tax ID: TX-9')).toBeTruthy();
    expect(within(panel).getAllByText('Reason: Seen on invoices')).toHaveLength(2);
    const approve = await within(panel).findAllByRole('button', { name: 'Approve' });
    expect(approve).toHaveLength(2);
    await userEvent.click(approve[1]!);
    await waitFor(() => expect(src.writes).toContain('approve p1'));
    expect(src.records['supplier']![0]!['tax_id']).toBe('TX-9');
    expect(await within(panel).findByText('approved a proposal')).toBeTruthy();
  });

  it('approves and rejects several at once; each is still checked (faz-16/04a)', async () => {
    const src = setup();
    render(<App source={src} initialPath="/_proposals" />);
    const list = await screen.findByRole('list', { name: 'Agent proposals' });
    const cards = () => [...list.children] as HTMLElement[];
    await waitFor(() => expect(cards()).toHaveLength(3));
    // A stale update fails; the others go through.
    src.records['supplier']![0] = { ...acme, version: 2 };
    const boxes = screen.getAllByRole('checkbox', { name: /^Select Supplier/ });
    expect(boxes).toHaveLength(3);
    await userEvent.click(boxes[1]!);
    await userEvent.click(boxes[2]!);
    const bar = screen.getByRole('toolbar', { name: 'Selected proposals' });
    await userEvent.click(within(bar).getByRole('button', { name: 'Approve 2' }));
    await screen.findByText('1 decided, 1 failed');
    expect(src.writes).toEqual(expect.arrayContaining(['approve p2', 'approve p1']));
    expect(screen.getByText(/Supplier · Acme: .*changed after this was proposed/)).toBeTruthy();
    await waitFor(() => expect(cards()).toHaveLength(2));

    // X selects the focused card; reject asks for one note for all.
    cards()[0]!.focus();
    await userEvent.keyboard('x');
    cards()[1]!.focus();
    await userEvent.keyboard('x');
    await userEvent.click(screen.getByRole('button', { name: 'Reject 2' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'later');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByText('2 decided, 0 failed');
    expect(src.writes).toEqual(expect.arrayContaining(['reject p3 later', 'reject p1 later']));
  });
});
