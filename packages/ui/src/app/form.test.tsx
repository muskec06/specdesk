// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SourceError, type DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { withoutViews } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  model = withoutViews(
    (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing'))).model!,
  );
});

beforeEach(() => {
  localStorage.clear();
});

const bolt = (): DocLike => ({
  id: 'i1',
  record_name: 'i1',
  version: 1,
  created_by: fakeUser.id,
  item_code: 'B-10',
  item_name: 'Bolt M10',
  unit: 'pcs',
  last_price: '0.25',
  active: true,
});

function setup(path: string, roles = ['buyer']) {
  const source = fakeSource({
    model,
    roles,
    signedIn: true,
    records: { item: [bolt()], supplier: [] },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

describe('a finished record', () => {
  const order = (status: string): DocLike => ({
    id: 'p1',
    record_name: 'PO-1',
    version: 3,
    supplier: 's1',
    order_date: '2026-11-02',
    status,
    lines: [{ item: 'i1', qty: 2, price: '10.00', tax_rate: 20, amount: '20.00' }],
    grand_total: '24.00',
  });
  const open = async (status: string) => {
    const full = (await loadSpecDir(
      resolve(import.meta.dirname, '../../../../examples/purchasing'),
    ))!.model!;
    const supplier = { id: 's1', record_name: 's1', version: 1, supplier_name: 'Acme' };
    const source = fakeSource({
      model: full,
      roles: ['buyer'],
      signedIn: true,
      records: { purchase_order: [order(status)], supplier: [supplier], item: [bolt()] },
    });
    render(<App source={source} initialPath="/purchase_order/p1" />);
    await screen.findByRole('heading', { name: 'PO-1' });
    return source;
  };

  it('is shown to read, and opens for typing with Edit', async () => {
    const source = await open('cancelled');
    const update = vi.spyOn(source, 'update');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /Quantity/ })).toBeNull();
    // Ctrl+S has nothing to save here.
    await userEvent.keyboard('{Control>}s{/Control}');
    expect(update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
    expect(document.activeElement?.closest('#record-form')).toBeTruthy();
  });

  it('has fields to type in while the workflow runs, and its key values on top', async () => {
    await open('draft');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    const summary = document.querySelector('dl[aria-label="Summary"]')!;
    expect(summary.textContent).toBe('SupplierAcmeOrder dateNov 2, 2026Total€24.00');
  });
});

describe('create', () => {
  it('fills defaults, saves and opens the new record', async () => {
    const source = setup('/item/new');
    expect(await screen.findByRole('heading', { name: 'New Item' })).toBeTruthy();
    expect(field('Unit').value).toBe('pcs');
    expect(screen.getByRole('checkbox', { name: 'Active' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await userEvent.type(field('Code'), 'N-8');
    await userEvent.type(field('Name'), 'Nut M8');
    await userEvent.selectOptions(field('Unit'), 'kg');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Nut M8' })).toBeTruthy();
    expect(source.writes).toEqual([
      'insert item {"item_code":"N-8","item_name":"Nut M8","unit":"kg","active":true}',
    ]);
  });

  it('copies a record from its form, by button or key, and says what it left out', async () => {
    const source = setup('/item/i1');
    await userEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('heading', { name: 'New Item' })).toBeTruthy();
    expect(screen.getByText(/Not copied: Code/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Bolt M10' }).getAttribute('href')).toBe('/item/i1');
    expect(field('Code').value).toBe('');
    expect(field('Name').value).toBe('Bolt M10');
    await userEvent.type(field('Code'), 'B-11');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(source.writes[0]).toMatch(/^insert item .*"item_code":"B-11","item_name":"Bolt M10"/);
    // A `c` typed into a field is a letter.
    await userEvent.type(field('Name'), 'c');
    expect(screen.queryByRole('heading', { name: 'New Item' })).toBeNull();
  });

  it('offers no copy to a role that may not create', async () => {
    setup('/item/i1', ['requester']);
    await screen.findByRole('heading', { name: 'Bolt M10' });
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    await userEvent.keyboard('c');
    expect(screen.queryByRole('heading', { name: 'New Item' })).toBeNull();
  });

  it('shows date defaults and read-only defaults', async () => {
    setup('/purchase_request/new', ['requester']);
    await screen.findByRole('heading', { name: 'New Purchase Request' });
    expect(field('Request date').value).toBe(new Date().toISOString().slice(0, 10));
    expect(field('Status').textContent).toBe('Draft');
  });

  it('shows every API issue at its field or at the top', async () => {
    const source = setup('/item/new');
    await screen.findByRole('heading', { name: 'New Item' });
    source.insert = () =>
      Promise.reject(
        new SourceError(422, [
          { target: 'item.item_code', code: 'DV001', message: "'item_code' is required" },
          { target: 'item.item_name', code: 'DV003', message: 'longer than 140' },
          { target: 'item', code: 'IT001', message: 'B-10 already exists' },
        ]),
      );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Please fill this in.')).toBeTruthy();
    expect(field('Code').getAttribute('aria-invalid')).toBe('true');
    expect(field('Code').getAttribute('aria-describedby')).toBe('f-item_code-error');
    expect(screen.getByText('Too long: at most 140 characters.')).toBeTruthy();
    expect(within(screen.getByRole('alert')).getByText('B-10 already exists')).toBeTruthy();
  });
});

describe('edit', () => {
  it('saves changed fields with the version on Ctrl+S', async () => {
    const source = setup('/item/i1');
    await screen.findByRole('heading', { name: 'Bolt M10' });
    expect(field('Last price').textContent).toBe('€0.25');
    await userEvent.clear(field('Name'));
    await userEvent.type(field('Name'), 'Bolt M12');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    await userEvent.keyboard('{Control>}s{/Control}');
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(source.writes).toEqual(['update item i1 {"version":1,"item_name":"Bolt M12"}']);
    expect(screen.getByRole('heading', { name: 'Bolt M12' })).toBeTruthy();
    // The next save carries the new version.
    await userEvent.type(field('Code'), 'X');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(source.writes[1]).toBe('update item i1 {"version":2,"item_code":"B-10X"}'),
    );
  });

  it('offers reload on a version conflict', async () => {
    const source = setup('/item/i1');
    await screen.findByRole('heading', { name: 'Bolt M10' });
    source.records['item']![0] = { ...bolt(), item_name: 'Bolt M10 zinc', version: 2 };
    await userEvent.type(field('Code'), 'Z');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Someone else changed this record');
    await userEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    expect(await screen.findByRole('heading', { name: 'Bolt M10 zinc' })).toBeTruthy();
    expect(field('Code').value).toBe('B-10');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is read-only without update permission', async () => {
    setup('/item/i1', ['approver']);
    await screen.findByRole('heading', { name: 'Bolt M10' });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(field('Name').textContent).toBe('Bolt M10');
  });

  it('says when the record is not there', async () => {
    setup('/item/nope');
    expect(await screen.findByText('Record not found, or you may not see it.')).toBeTruthy();
  });
});

describe('delete and leave', () => {
  it('deletes after confirmation and returns to the list', async () => {
    const source = setup('/item/i1');
    await screen.findByRole('heading', { name: 'Bolt M10' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Bolt M10?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Nothing here yet')).toBeTruthy();
    expect(source.writes).toEqual(['remove item i1 1']);
  });

  it('asks before leaving with unsaved changes', async () => {
    setup('/item/i1');
    await screen.findByRole('heading', { name: 'Bolt M10' });
    await userEvent.type(field('Name'), '!');
    await userEvent.click(screen.getByRole('link', { name: 'Supplier' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(field('Name').value).toBe('Bolt M10!');
    await userEvent.click(screen.getByRole('link', { name: 'Supplier' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
    );
    expect(await screen.findByRole('heading', { name: 'Supplier' })).toBeTruthy();
  });

  it('shows the activity with field changes (faz-15/03b)', async () => {
    const source = setup('/item/i1');
    source.audit.push(
      { id: 'a1', at: '2027-01-15T09:00:00Z', user_id: 'u1', action: 'insert', changes: {} },
      {
        id: 'a2',
        at: '2027-01-16T10:30:00Z',
        user_id: 'u1',
        action: 'update',
        changes: { item_name: ['Bolt', 'Bolt M10'], unit: ['kg', 'pcs'] },
      },
    );
    await screen.findByRole('heading', { name: 'Bolt M10' });
    const panel = await screen.findByRole('region', { name: 'Activity' });
    expect(await within(panel).findByText('Name: Bolt → Bolt M10')).toBeTruthy();
    expect(within(panel).getByText('Unit: Kilogram → Pieces')).toBeTruthy();
    expect(within(panel).getAllByText('Rita Requester')).toHaveLength(2);
    // Newest first: the change, then the creation.
    expect(
      within(panel)
        .getAllByRole('listitem')
        .filter((li) => li.parentElement?.tagName === 'OL')
        .map((li) => li.querySelector('p')!.textContent),
    ).toEqual([
      expect.stringMatching(/^Rita Requester changed · /),
      expect.stringMatching(/^Rita Requester created the record · /),
    ]);
  });
});

describe('workflow', () => {
  const order = (over: Partial<DocLike> = {}): DocLike => ({
    id: 'po1',
    record_name: 'PO-1',
    version: 1,
    created_by: fakeUser.id,
    supplier: null,
    order_date: '2026-01-05',
    status: 'pending_approval',
    lines: [],
    grand_total: '12.00',
    ...over,
  });
  function wfSetup(roles: string[], doc: DocLike) {
    const source = fakeSource({
      model,
      roles,
      signedIn: true,
      records: { purchase_order: [doc], supplier: [], item: [bolt()] },
    });
    render(<App source={source} initialPath="/purchase_order/po1" />);
    return source;
  }

  it('shows the state badge and runs an allowed transition after confirming what it sets', async () => {
    const source = wfSetup(['approver'], order({ created_by: 'u-buyer' }));
    await screen.findByRole('heading', { name: 'PO-1' });
    expect(screen.getByText('Pending approval', { selector: 'span' })).toBeTruthy();
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve.className).toContain('bg-accent');
    await userEvent.click(approve);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('This also sets: Approved by, Approved at.')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(source.writes).toEqual(['transition purchase_order po1 approve 1']));
    expect(await screen.findByText('Approved', { selector: 'span' })).toBeTruthy();
  });

  it('has one main button: the next step, or Save once something changed', async () => {
    wfSetup(['buyer'], order({ status: 'draft' }));
    await screen.findByRole('heading', { name: 'PO-1' });
    const main = () =>
      within(document.querySelector('main header')!)
        .getAllByRole('button')
        .filter((b) => b.className.split(' ').includes('bg-accent'))
        .map((b) => b.textContent);
    expect(main()).toEqual(['Submit for approval']);
    await userEvent.type(field('Notes'), 'x');
    expect(main()).toEqual(['Save']);
  });

  it('disables blocked transitions with their reason', async () => {
    wfSetup(['approver'], order({ grand_total: '0.00', created_by: 'u-buyer' }));
    const approve = await screen.findByRole('button', { name: 'Approve' });
    expect((approve as HTMLButtonElement).disabled).toBe(true);
    expect(approve.parentElement!.title).toBe('Not possible yet. Look at: Total.');
  });

  it('leaves out transitions of other roles and runs plain ones at once', async () => {
    const source = wfSetup(['buyer'], order());
    await screen.findByRole('heading', { name: 'PO-1' });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(source.writes).toEqual(['transition purchase_order po1 cancel 1']));
  });

  it('shows transition errors at their fields', async () => {
    const source = wfSetup(['buyer'], order({ status: 'approved', delivery_date: '2026-01-01' }));
    await screen.findByRole('heading', { name: 'PO-1' });
    source.transition = () =>
      Promise.reject(
        new SourceError(422, [
          {
            target: 'purchase_order.delivery_date',
            code: 'PO001',
            message: 'delivery date 2026-01-01 is before the order date',
          },
        ]),
      );
    await userEvent.click(screen.getByRole('button', { name: 'Send to supplier' }));
    expect(await screen.findByText(/^delivery date 2026-01-01 is before/)).toBeTruthy();
  });
});
