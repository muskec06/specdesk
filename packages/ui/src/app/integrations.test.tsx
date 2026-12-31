// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { integrationsView } from '../model/integrations.js';
import type { IntegrationItem } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderIntegrations } from '../text/render.js';
import { App } from './app.js';

let model: SpecModel;

beforeAll(async () => {
  // Its own chunk: load it here, not within a find's second.
  await import('./integrations.js');
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

const items = (): IntegrationItem[] => [
  {
    name: 'erp-sync',
    roles: ['buyer'],
    objects: { read: ['purchase_order'], write: ['supplier'] },
    rate_limit: 120,
    key_id: 'k0',
    expires_at: null,
    last_used_at: '2026-12-16T09:30:12Z',
    use_count: 42,
  },
  {
    name: 'shop',
    roles: ['requester'],
    objects: null,
    rate_limit: null,
    key_id: null,
    expires_at: null,
    last_used_at: null,
    use_count: 0,
  },
];

describe('integrations screen', () => {
  it('lists integrations, shows a new key once and revokes one', async () => {
    const source = fakeSource({ model, roles: ['admin'], signedIn: true, integrations: items() });
    render(<App source={source} initialPath="/" />);
    await userEvent.click(await screen.findByRole('link', { name: 'Integrations' }));
    const tbl = await screen.findByRole('table', { name: 'Integrations' });
    const rows = within(tbl).getAllByRole('row');
    expect(rows[1]!.textContent).toBe(
      'erp-syncBuyerread: Purchase Order · write: Supplier120/min2026-12-16 09:30 UTC42activeNew keyRevoke',
    );
    expect(rows[2]!.textContent).toBe('shopRequesterall of its rolesnonenever0revokedNew key');
    expect(screen.queryByText(/sdk_/)).toBeNull();

    await userEvent.click(within(rows[1]!).getByRole('button', { name: 'New key' }));
    expect((await screen.findByRole('status')).textContent).toBe(
      'New key for erp-sync. Copy it now; it is not shown again:sdk_fake1Copy',
    );

    await userEvent.click(within(rows[1]!).getByRole('button', { name: 'Revoke' }));
    const dialog = await screen.findByRole('dialog', { name: 'Revoke erp-sync?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(screen.getAllByRole('row')[1]!.textContent).toContain('revoked'));
    expect(screen.queryByText(/sdk_fake1/)).toBeNull();
  });

  it('is hidden from users without the admin role', async () => {
    const source = fakeSource({ model, roles: ['buyer'], signedIn: true });
    render(<App source={source} initialPath="/admin/integrations" />);
    await screen.findByRole('navigation', { name: 'Main navigation' });
    expect(screen.queryByRole('link', { name: 'Integrations' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Integrations' })).toBeNull();
  });

  it('dumps to text in both languages', () => {
    expect(renderIntegrations(integrationsView(items(), 'en', model))).toMatchInlineSnapshot(`
      "[integrations] Integrations · 2
      | Name     | Roles     | Objects                                | Rate limit | Last used            | Requests | Status  |
      | erp-sync | Buyer     | read: Purchase Order · write: Supplier | 120/min    | 2026-12-16 09:30 UTC |       42 | active  |
      | shop     | Requester | all of its roles                       | none       | never                |        0 | revoked |
      actions: new key, revoke"
    `);
    expect(renderIntegrations(integrationsView([], 'tr', model))).toMatchInlineSnapshot(`
      "[integrations] Entegrasyonlar · 0
      (Henüz entegrasyon yok. specdesk admin integration add ile ekleyin.)"
    `);
  });
});
