// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SourceError } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  await Promise.all([import('./send.js'), import('./form.js')]);
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});
beforeEach(() => {
  localStorage.clear();
});

function open(o: { status?: string; roles?: string[]; mail?: boolean } = {}) {
  const source = fakeSource({
    model,
    roles: o.roles ?? ['buyer'],
    signedIn: true,
    ...(o.mail === false ? {} : { reportMails: [] }),
    records: {
      supplier: [
        {
          id: 's1',
          record_name: 'SUP-1',
          version: 1,
          supplier_name: 'Bolt',
          email: 'sales@bolt.test',
        },
      ],
      purchase_order: [
        {
          id: 'p1',
          record_name: 'PO-1',
          version: 3,
          status: o.status ?? 'draft',
          supplier: 's1',
          delivery_date: '2027-02-09',
          grand_total: '10.00',
          lines: [],
        },
      ],
    },
  });
  const send = vi.fn(() => Promise.resolve());
  source.sendRecord = send;
  render(<App source={source} initialPath="/purchase_order/p1" />);
  return send;
}
const dialog = async () => within(await screen.findByRole('dialog', { name: 'Send PO-1' }));
const field = (d: Awaited<ReturnType<typeof dialog>>, name: RegExp | string) =>
  d.findByLabelText<HTMLInputElement>(name);

describe('sending a record (faz-25/05)', () => {
  it('fills the message from the spec and sends what the person made of it', async () => {
    const send = open();
    await userEvent.click(await screen.findByRole('button', { name: 'Send' }));
    const d = await dialog();
    expect((await field(d, /^To/)).value).toBe('sales@bolt.test');
    expect((await field(d, 'Subject')).value).toBe('Purchase order PO-1');
    expect((await field(d, 'Message')).value).toContain(
      'Dear Bolt,\n\nplease find our order PO-1 of €10.00 attached.\nWe expect the delivery by Feb 9, 2027.',
    );
    await userEvent.type(await field(d, /^To/), '; boss@bolt.test');
    await userEvent.clear(await field(d, 'Message'));
    await userEvent.type(await field(d, 'Message'), 'Hi');
    send.mockRejectedValueOnce(
      new SourceError(422, [{ target: 'to', code: 'PL042', message: 'not an email address' }]),
    );
    await userEvent.click(d.getByRole('button', { name: 'Send' }));
    expect((await d.findByRole('alert')).textContent).toContain('Give a valid email address.');
    await userEvent.click(d.getByRole('button', { name: 'Send' }));
    expect((await d.findByRole('status')).textContent).toBe(
      'Sent to sales@bolt.test, boss@bolt.test.',
    );
    expect(send).toHaveBeenLastCalledWith('purchase_order', 'p1', {
      view: 'order_print',
      to: ['sales@bolt.test', 'boss@bolt.test'],
      subject: 'Purchase order PO-1',
      text: 'Hi',
      lang: 'en',
      version: 3,
    });
  });

  it('opens after the transition that names it', async () => {
    open({ status: 'approved' });
    await userEvent.click(await screen.findByRole('button', { name: 'Send to supplier' }));
    expect((await field(await dialog(), 'Subject')).value).toBe('Purchase order PO-1');
  });

  it('is offered only with a mail server and to who may change the record', async () => {
    open({ mail: false });
    await screen.findByRole('heading', { name: /PO-1/ });
    await waitFor(() => expect(screen.getByRole('link', { name: 'Print' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  });
});
