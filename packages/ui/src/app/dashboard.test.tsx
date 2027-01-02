// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { loadSpecDir, type PageDef, type SpecModel } from '@specdesk/spec';
import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addPeriods, periodStart } from '../model/dashboard.js';
import { loadDashboard } from '../model/dashboard.js';
import { periodLabel } from '../model/format.js';
import type { DocLike } from '../model/source.js';
import { fakeSource } from '../testing/fake-source.js';
import { renderDashboard } from '../text/render.js';
import { App } from './app.js';
import {
  clearComponentViews,
  registerComponentView,
  type ComponentViewProps,
} from './component-view.js';
import {
  clearComponents,
  registerComponent,
  type ComponentContext,
  type ComponentData,
  type ComponentModule,
} from '../model/components.js';

let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(resolve(import.meta.dirname, '../../../../examples/purchasing')))
    .model!;
});

beforeEach(() => {
  localStorage.clear();
});

// Dates around "now" so the KPI period comparison has data in both months.
const now = new Date();
const day = (monthsBack: number) =>
  addPeriods(periodStart(now, 'month'), 'month', -monthsBack).toISOString().slice(0, 10);
const orders: DocLike[] = [
  {
    id: 'p1',
    record_name: 'PO-1',
    version: 1,
    status: 'draft',
    order_date: day(0),
    grand_total: '100.00',
  },
  {
    id: 'p2',
    record_name: 'PO-2',
    version: 1,
    status: 'sent',
    order_date: day(0),
    grand_total: '50.00',
  },
  {
    id: 'p3',
    record_name: 'PO-3',
    version: 1,
    status: 'draft',
    order_date: day(0),
    grand_total: '25.00',
  },
  {
    id: 'p4',
    record_name: 'PO-4',
    version: 1,
    status: 'sent',
    order_date: day(1),
    grand_total: '10.00',
  },
  {
    id: 'p5',
    record_name: 'PO-5',
    version: 1,
    status: 'cancelled',
    order_date: day(1),
    grand_total: '999.00',
  },
];
const requests: DocLike[] = [
  { id: 'r1', record_name: 'PR-1', version: 1, subject: 'Gloves', status: 'submitted' },
  { id: 'r2', record_name: 'PR-2', version: 1, subject: 'Desk', status: 'draft' },
];

function source(roles: string[]) {
  return fakeSource({
    model,
    roles,
    signedIn: true,
    records: { purchase_order: orders, purchase_request: requests, supplier: [] },
  });
}

describe('dashboard', () => {
  it('shows KPIs with the previous period, charts and a mini list', async () => {
    render(<App source={source(['buyer'])} initialPath="/p/overview" />);
    await screen.findByRole('heading', { name: 'Overview', level: 1 });
    const kpi = await screen.findByRole('link', { name: /^Orders in the period/ });
    expect(kpi.textContent).toBe('Orders in the period3▲ +50% previous month: 2');
    expect(screen.getByRole('link', { name: /^Order value/ }).textContent).toBe(
      'Order value€185.00',
    );
    const status = screen.getByRole('region', { name: 'Orders by status' });
    expect(within(status).getByRole('img').getAttribute('aria-label')).toBe(
      'Orders by status: Draft 2, Sent to supplier 2, Cancelled 1',
    );
    const waiting = screen.getByRole('region', { name: 'Requests to approve' });
    expect(within(waiting).getByRole('link', { name: 'PR-1' })).toBeTruthy();
    expect(within(waiting).queryByText('Desk')).toBeNull();
    expect(screen.getByRole('link', { name: 'New order' }).getAttribute('href')).toBe(
      '/purchase_order/new',
    );
  });

  it('colors a change only where the app says which way is good, and shows the periods before', async () => {
    const load = (better?: 'up' | 'down', count = 1) =>
      loadDashboard(
        source(['buyer']),
        model,
        {
          name: 'x',
          type: 'dashboard',
          label: { en: 'X' },
          columns: 4,
          blocks: Array.from({ length: count }, () => ({
            kind: 'kpi' as const,
            object: 'purchase_order',
            measure: 'count' as const,
            date: 'order_date',
            period: 'month' as const,
            span: 1,
            spanMd: 1,
            grow: true as const,
            ...(better ? { better } : {}),
          })),
        },
        { lang: 'en', roles: ['buyer'] },
      );
    const text = async (better?: 'up' | 'down') => renderDashboard(await load(better));
    expect(await text()).toContain('previous 2, +50%)\ntrend: 0 0 0 0 0 0 2 3');
    expect(await text('up')).toContain('+50%, better)');
    expect(await text('down')).toContain('+50%, worse)');
    // Numbers without a span share a row they would leave part of empty; three of four do not fit.
    expect((await load(undefined, 2)).blocks.map((b) => b.span)).toEqual([2, 2]);
    expect((await load(undefined, 3)).blocks.map((b) => b.span)).toEqual([1, 1, 1]);
  });

  it('sorts a list block by its own sort, a select by its options (faz-20/01)', async () => {
    const page: PageDef = {
      name: 'home',
      type: 'dashboard',
      label: { en: 'Home' },
      columns: 4,
      blocks: [
        {
          kind: 'list',
          object: 'purchase_order',
          sort: '-status,record_name',
          limit: 5,
          span: 2,
          spanMd: 2,
        },
      ],
    };
    const source = fakeSource({
      model,
      roles: ['buyer'],
      records: { purchase_order: orders },
    });
    const m = await loadDashboard(source, model, page, { lang: 'en', roles: ['buyer'], now });
    const [b] = m.blocks;
    if (b?.kind !== 'list') throw new Error(b?.kind);
    // Options: draft, sent, …, cancelled.
    expect(b.list.rows.map((r) => r.cells[0]!.text)).toEqual([
      'PO-5',
      'PO-2',
      'PO-4',
      'PO-1',
      'PO-3',
    ]);
    expect(b.href).toBe('/purchase_order?replaced_by[null]=true&sort=-status,record_name');
  });

  it('leaves out blocks of objects the user may not read', async () => {
    const src = source(['buyer']);
    src.records['purchase_request'] = requests;
    const vm = await loadDashboard(
      src,
      {
        ...model,
        objects: model.objects.map((o) =>
          o.name === 'purchase_request' ? { ...o, permissions: {} } : o,
        ),
      },
      model.pages!.find((p) => p.name === 'overview')!,
      {
        lang: 'en',
        roles: ['buyer'],
      },
    );
    expect(vm.blocks.map((b) => ('label' in b ? b.label : b.kind))).toEqual([
      'Orders in the period',
      'Order value',
      'Trends',
      'tabs',
    ]);
    const tabs = vm.blocks[3]!;
    expect(tabs.kind === 'tabs' && tabs.tabs.map((t) => t.label)).toEqual([
      'Open orders',
      'Suppliers',
    ]);
    expect(vm.actions.map((a) => a.label)).toEqual([
      'New order',
      'Order schedule',
      'Activity',
      'Catalog',
    ]);
    const text = renderDashboard(vm);
    expect(text.split('\n')[0]).toBe('[page overview] Overview');
    expect(text).toContain('# Active suppliers: 0');
  });

  it('lays blocks out on the page grid, stacks them on phones and switches tabs', async () => {
    const { container } = render(<App source={source(['buyer'])} initialPath="/p/overview" />);
    await screen.findByRole('link', { name: /^Orders in the period/ });
    expect(screen.getByText('Orders, requests and suppliers at a glance')).toBeTruthy();
    const grid = container.querySelector('[data-columns="3"]')!;
    // One column on phones, two on tablets, three on wide screens.
    expect(grid.className).toContain('grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3');
    const cells = [...grid.children].map((c) => c.className);
    expect(cells.slice(0, 3)).toEqual(
      Array(3).fill('col-span-1 min-w-0 *:h-full md:col-span-1 lg:col-span-1'),
    );
    expect(cells[3]).toBe('col-span-1 min-w-0 *:h-full md:col-span-2 lg:col-span-3');
    const trends = screen.getByRole('region', { name: 'Trends' });
    expect(within(trends).getByText('Purchase orders by status and by month')).toBeTruthy();

    const tabs = screen
      .getAllByRole('tab')
      .map((t) => [t.textContent, t.getAttribute('aria-selected')]);
    expect(tabs).toEqual([
      ['Waiting for approval', 'true'],
      ['Open orders', 'false'],
      ['Suppliers', 'false'],
    ]);
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('link', { name: 'PR-1' })).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'Suppliers' }));
    expect(
      within(screen.getByRole('tabpanel')).getByRole('link', { name: /^Active suppliers/ }),
    ).toBeTruthy();
    screen.getByRole('tab', { name: 'Suppliers' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(
      screen.getByRole('tab', { name: 'Waiting for approval' }).getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('shows progress, compare and timeline blocks (faz-12/03a)', async () => {
    render(<App source={source(['buyer'])} initialPath="/p/activity" />);
    await screen.findByRole('heading', { name: 'Activity', level: 1 });
    const bar = await screen.findByRole('progressbar', { name: 'Orders past draft' });
    // Not draft: PO-2, PO-4, PO-5 (3); goal: not cancelled (4).
    expect(bar.getAttribute('aria-valuenow')).toBe('75');
    expect(screen.getByRole('link', { name: /^Orders past draft/ }).textContent).toContain(
      '3of 4 (75%)',
    );
    const byStatus = screen.getByRole('region', { name: 'Orders by status' });
    const rows = within(byStatus)
      .getAllByRole('row')
      .map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent));
    expect(rows.slice(1)).toEqual([
      ['Draft', '2', '0', '▲'],
      ['Sent to supplier', '1', '1', '0%'],
      ['Cancelled', '0', '1', '▼ -100%'],
    ]);
    const recent = screen.getByRole('region', { name: 'Recent orders' });
    expect(
      within(recent)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Open the list', 'PO-1', 'PO-2', 'PO-3', 'PO-4', 'PO-5']);
  });

  it('shows asset and record pictures (faz-12/03b)', async () => {
    const file = (id: string, name: string) => ({ id, name, size: 10, type: 'image/png' });
    const items: DocLike[] = [
      {
        id: 'i1',
        record_name: 'ITM-1',
        version: 1,
        item_name: 'Bolt',
        active: true,
        updated_at: '2027-01-03',
        image: file('f1', 'bolt.png'),
      },
      {
        id: 'i2',
        record_name: 'ITM-2',
        version: 1,
        item_name: 'Nut',
        active: true,
        updated_at: '2027-01-02',
        image: null,
      },
      {
        id: 'i3',
        record_name: 'ITM-3',
        version: 1,
        item_name: 'Washer',
        active: true,
        updated_at: '2027-01-01',
        image: file('f3', 'washer.png'),
      },
    ];
    const src = source(['buyer']);
    src.records['item'] = items;
    render(<App source={src} initialPath="/p/catalog" />);
    await screen.findByRole('heading', { name: 'Catalog', level: 1 });
    const hero = await screen.findByRole('img', { name: 'Our central warehouse' });
    expect(hero.getAttribute('src')).toBe('/_app-assets/catalog/warehouse.svg');
    const groups = screen.getByRole('region', { name: 'Item groups' });
    expect(
      within(groups)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/item?unit=pcs', '/item?unit[in]=kg,m,l', '/item?unit=h']);
    const photos = screen.getByRole('region', { name: 'Item photos' });
    // Records without a file are skipped; each picture links to its record.
    expect(
      within(photos)
        .getAllByRole('img')
        .map((i) => i.getAttribute('alt')),
    ).toEqual(['Bolt', 'Washer']);
    expect(within(photos).getByRole('link', { name: 'Bolt' }).getAttribute('href')).toBe(
      '/item/i1',
    );
    const latest = screen.getByRole('region', { name: 'Latest item photo' });
    expect(within(latest).getByRole('img').getAttribute('src')).toContain('i1');
    const vm = await loadDashboard(
      src,
      model,
      model.pages!.find((p) => p.name === 'catalog')!,
      {
        lang: 'en',
        roles: ['buyer'],
      },
    );
    expect(renderDashboard(vm)).toContain('  - Bolt [bolt.png]\n  - Washer [washer.png]');
  });

  it('shows a record with its changes and a quick-entry form (faz-12/03c)', async () => {
    const src = source(['buyer']);
    src.audit = [
      { id: 'a1', at: '2027-01-01T10:00:00Z', user_id: 'u1', action: 'insert', changes: {} },
      {
        id: 'a2',
        at: '2027-01-02T10:00:00Z',
        user_id: 'u1',
        action: 'update',
        changes: { grand_total: ['900.00', '999.00'] },
      },
    ];
    const user = userEvent.setup();
    render(<App source={src} initialPath="/p/activity" />);
    await screen.findByRole('heading', { name: 'Activity', level: 1 });
    const largest = await screen.findByRole('region', { name: 'Largest order' });
    // The largest total wins (sort: -grand_total).
    expect(within(largest).getByRole('link', { name: 'PO-5' }).getAttribute('href')).toBe(
      '/purchase_order/p5',
    );
    expect(within(largest).getByText('Cancelled')).toBeTruthy();
    const changes = within(largest).getByRole('region', { name: 'History' });
    expect(
      within(changes)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringMatching(/changed — Total: €900\.00 → €999\.00$/),
      expect.stringMatching(/created$/),
    ]);
    const quick = screen.getByRole('region', { name: 'Quick supplier' });
    expect(within(quick).getByLabelText('Payment terms (days)')).toHaveProperty('value', '30');
    await user.type(within(quick).getByLabelText('Name'), 'Zeta Tools');
    await user.click(within(quick).getByRole('button', { name: 'Save' }));
    expect(await within(quick).findByRole('status')).toHaveProperty(
      'textContent',
      'Saved: Zeta Tools',
    );
    expect(src.writes).toContain(
      'insert supplier {"supplier_name":"Zeta Tools","payment_terms_days":30}',
    );
    expect(within(quick).getByLabelText('Name')).toHaveProperty('value', '');
  });

  it("picks the signed-in user's newest record and hides forms it cannot use", async () => {
    const src = source(['requester']);
    src.records['purchase_request'] = [
      { ...requests[0]!, created_by: 'u2', updated_at: '2027-01-03' },
      { ...requests[1]!, created_by: 'u1', updated_at: '2027-01-02' },
    ];
    const page = {
      ...model.pages!.find((p) => p.name === 'activity')!,
      blocks: [
        {
          kind: 'record',
          span: 2,
          spanMd: 2,
          object: 'purchase_request',
          mine: true,
          fields: ['subject'],
        },
        { kind: 'record', span: 1, spanMd: 1, object: 'supplier', form: true },
      ],
    } as PageDef;
    const vm = await loadDashboard(src, model, page, {
      lang: 'en',
      roles: ['requester'],
      userId: 'u1',
    });
    expect(vm.blocks).toHaveLength(1);
    expect(renderDashboard(vm)).toContain('record: Desk\n  Subject: Desk');
  });

  it('renders an app component block with its view and text (faz-12/04a)', async () => {
    // A path in a variable: the type check of this package stays out of the example's files.
    const dir = '../../../../examples/purchasing/components/order_steps';
    const mod = (await import(`${dir}.ts`)) as ComponentModule;
    const view = ((await import(`${dir}.tsx`)) as { default: ComponentType<ComponentViewProps> })
      .default;
    const page = model.pages!.find((p) => p.name === 'activity')!;
    // Without the module the block says so; without the view it shows the text form.
    clearComponents();
    let vm = await loadDashboard(source(['buyer']), model, page, { lang: 'en', roles: ['buyer'] });
    expect(renderDashboard(vm)).toContain('(component order_steps is not loaded)');
    registerComponent('order_steps', mod);
    vm = await loadDashboard(source(['buyer']), model, page, { lang: 'en', roles: ['buyer'] });
    expect(renderDashboard(vm)).toContain(
      '## Order pipeline\nDraft 2 → Pending approval 0 → Approved 0 → Sent to supplier 2 → Received 0',
    );
    // A role that may not read orders does not get the block, like built-in ones.
    const hidden = {
      ...model,
      objects: model.objects.map((o) =>
        o.name === 'purchase_order' ? { ...o, permissions: {} } : o,
      ),
    };
    vm = await loadDashboard(source(['buyer']), hidden, page, { lang: 'en', roles: ['buyer'] });
    expect(vm.blocks.some((b) => b.kind === 'component')).toBe(false);

    registerComponentView('order_steps', view);
    render(<App source={source(['buyer'])} initialPath="/p/activity" />);
    const block = await screen.findByRole('region', { name: 'Order pipeline' });
    expect(
      within(block)
        .getAllByRole('link')
        .map((a) => `${a.textContent} ${a.getAttribute('href')}`),
    ).toEqual([
      'Draft2 /purchase_order?status=draft',
      'Pending approval0 /purchase_order?status=pending_approval',
      'Approved0 /purchase_order?status=approved',
      'Sent to supplier2 /purchase_order?status=sent',
      'Received0 /purchase_order?status=received',
    ]);
    clearComponents();
    clearComponentViews();
  });

  it('gives a component the rows of other objects, as far as the user may read them', async () => {
    const page = model.pages!.find((p) => p.name === 'activity')!;
    const requests = { object: 'purchase_request', query: 'limit=3' };
    const mod = (also: object) => ({
      props: {},
      data: () => ({ object: 'purchase_order', query: 'limit=1', also: also as never }),
      text: (_p: unknown, d: ComponentData, ctx: ComponentContext) =>
        `${d.total} orders, ${d.also['requests']!.total} requests; ${ctx.of('purchase_request').format('status', 'draft')}`,
    });
    const draw = async (m: typeof model) =>
      renderDashboard(
        await loadDashboard(source(['buyer']), m, page, { lang: 'en', roles: ['buyer'] }),
      );
    registerComponent('order_steps', mod({ requests }));
    expect(await draw(model)).toMatch(/5 orders, [1-9]\d* requests; Draft/);
    const objects = model.objects.map((o) =>
      o.name === 'purchase_request' ? { ...o, permissions: {} } : o,
    );
    expect(await draw({ ...model, objects })).toContain('5 orders, 0 requests; ');
    registerComponent('order_steps', mod({ requests: [requests] }));
    await expect(draw(model)).rejects.toThrow('also: { stays: { object, query? } }');
    clearComponents();
  });

  it('labels date groups by unit', () => {
    expect(periodLabel('2027-03-01', 'month', 'en')).toBe('Mar 2027');
    expect(periodLabel('2027-04-01', 'quarter', 'tr')).toBe('Q2 2027');
    expect(periodLabel('2027-01-04', 'week', 'en')).toBe('Week of Jan 4, 2027');
    expect(periodStart(new Date('2027-01-07T10:00:00Z'), 'week').toISOString()).toBe(
      '2027-01-04T00:00:00.000Z',
    );
  });
});
