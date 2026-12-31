// SPDX-License-Identifier: AGPL-3.0-or-later
/** Filters that know the record and the user (faz-17/04a), on the helpdesk's own spec. */
import { resolve } from 'node:path';
import { loadSpecDir, modelFor, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { fakeUser } from '../testing/fake-parts.js';
import { formView } from '../model/form-view.js';
import { App } from './app.js';

let model: SpecModel;
beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/helpdesk'))).model!;
});
beforeEach(() => localStorage.clear());

const doc = (id: string, v: Record<string, unknown>): DocLike => ({
  id,
  record_name: id.toUpperCase(),
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  ...v,
});
const ticket = (id: string, v: Record<string, unknown>) =>
  doc(id, { subject: `Subject ${id}`, status: 'open', customer: 'acme', ...v });

function setup(path: string, roles = ['agent', 'lead']) {
  const source = fakeSource({
    // As the server sends it: fields the roles cannot read are gone (faz-17/04b2).
    model: modelFor(model, roles),
    roles,
    signedIn: true,
    records: {
      customer: [doc('acme', { name: 'Acme' }), doc('bolt', { name: 'Bolt' })],
      contact: [
        doc('ann', { name: 'Ann', customer: 'acme' }),
        doc('bob', { name: 'Bob', customer: 'bolt' }),
      ],
      ticket: [
        ticket('t1', { contact: 'ann', assigned_to: fakeUser.id, due_at: '2020-01-01T00:00:00Z' }),
        ticket('t2', { assigned_to: 'someone', due_at: '2999-01-01T00:00:00Z' }),
        ticket('t3', { customer: 'bolt' }),
      ],
    },
  });
  render(<App source={source} initialPath={path} />);
  return source;
}

describe('filters that know the record and the user', () => {
  it('offers contacts of the chosen customer and empties the contact when it changes', async () => {
    const source = setup('/ticket/t1');
    const contact = await screen.findByRole('combobox', { name: 'Contact' });
    const customer = screen.getByRole('combobox', { name: 'Customer' });
    await userEvent.click(contact);
    expect(await screen.findByRole('option', { name: /Ann/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Bob/ })).toBeNull();
    expect(source.calls.some((c) => c.startsWith('contact?customer=acme&'))).toBe(true);
    await userEvent.keyboard('{Escape}');

    await userEvent.click(customer);
    await userEvent.click(await screen.findByRole('option', { name: /Bolt/ }));
    await userEvent.click(contact);
    expect(await screen.findByRole('option', { name: /Bob/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Ann/ })).toBeNull();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(source.writes).toHaveLength(1));
    expect(source.writes[0]).toContain('"customer":"bolt"');
    expect(source.writes[0]).toContain('"contact":null');
  });

  it("lists the customer's other tickets", async () => {
    setup('/ticket/t1');
    const siblings = await screen.findByRole('region', { name: 'Ticket' });
    expect(within(siblings).getByText('Subject t2')).toBeTruthy();
    expect(within(siblings).queryByText('Subject t1')).toBeNull();
    expect(within(siblings).queryByText('Subject t3')).toBeNull();
  });

  it('a requester neither sees notes nor sets the priority (faz-17/04b2)', async () => {
    const source = setup('/ticket/new', ['requester']);
    await userEvent.type(await screen.findByRole('textbox', { name: /Subject/ }), 'Help');
    expect(screen.queryByRole('combobox', { name: /Priority/ })).toBeNull();
    expect(screen.queryByText('Internal notes')).toBeNull();
    await userEvent.click(screen.getByRole('combobox', { name: /Customer/ }));
    await userEvent.click(await screen.findByRole('option', { name: /Acme/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(source.writes).toHaveLength(1));
    expect(source.writes[0]).toContain('"subject":"Help"');
    expect(source.writes[0]).not.toMatch(/priority|assigned_to|due_at|internal_notes/);
  });

  it('a form is read-only where the row rule does not let the user update (faz-17/04b1)', () => {
    const def = model.objects.find((o) => o.name === 'ticket')!;
    const permissions = { agent: { ops: ['read', 'update'] as const, where: 'assigned_to=$user' } };
    const limited = { ...model, objects: [{ ...def, permissions }] } as unknown as SpecModel;
    const userId = '0190a5d6-4e3f-7c2b-9a1d-1234567890ab';
    const o = { lang: 'en' as const, roles: ['agent'], userId };
    const saves = (assigned_to: string) =>
      formView(limited, 'ticket', ticket('t1', { assigned_to }), o).canSave;
    expect([saves(userId), saves('other')]).toEqual([true, false]);
    // A rule over a link: the server decides, the screen does not lock what may be allowed (D-278).
    const over = {
      ...limited,
      objects: [
        {
          ...def,
          permissions: { agent: { ops: ['read', 'update'], where: 'customer.owner=$user' } },
          linked: { 'customer.owner': { type: 'link', to: 'user', app: 'x', links: ['customer'] } },
        },
      ],
    } as unknown as SpecModel;
    expect(formView(over, 'ticket', ticket('t1', {}), o).canSave).toBe(true);
  });

  it('shows my tickets and the overdue ones', async () => {
    setup('/ticket/views/mine');
    expect(await screen.findByText('Subject t1')).toBeTruthy();
    expect(screen.queryByText('Subject t2')).toBeNull();
  });

  it('shows dynamic values in words on the filter chips', async () => {
    setup('/ticket?due_at[lt]=$now');
    expect(await screen.findByText('Subject t1')).toBeTruthy();
    expect(screen.queryByText('Subject t2')).toBeNull();
    expect(screen.getByText(/Due At before now/i)).toBeTruthy();
  });

  it('says which part of a date a chart led to', async () => {
    setup('/ticket?created_at[weekday]=1,5&created_at[hour]=09');
    expect(await screen.findByText(/Created on a Monday, Friday/i)).toBeTruthy();
    expect(screen.getByText(/Created in the hour of 09:00/i)).toBeTruthy();
  });
});
