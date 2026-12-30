// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pageOf, renderPage } from '../model/page-editor.js';
import {
  addFilterOps,
  followFields,
  followOps,
  newFilters,
  removeFilterOps,
  startOps,
  filterField,
} from '../model/page-filter-editor.js';
import { fakeSource } from '../testing/fake-source.js';
import { App } from './app.js';

const APP = resolve(import.meta.dirname, '../../../../examples/purchasing');
const appYaml = readFileSync(resolve(APP, 'views/_app.yaml'), 'utf8');
/** The page as it is without its filters. */
const bare = appYaml.replace(/^ {4}filters:\n(?: {6}.*\n)+/m, '');
let model: SpecModel;

beforeAll(async () => {
  model = (await loadSpecDir(APP)).model!;
  await import('./studio.js');
});
beforeEach(() => {
  localStorage.clear();
});

describe('page filters as patches (faz-30/02b)', () => {
  const overview = pageOf(appYaml, 'overview')!;
  const [period, supplier] = overview.filters;

  it('reads what the file has', () => {
    expect(overview.filters).toMatchObject([
      {
        name: 'period',
        on: [
          ['purchase_order', 'order_date'],
          ['purchase_request', 'request_date'],
        ],
      },
      { name: 'supplier', default: '' },
    ]);
    expect(renderPage(overview)).toContain(
      '  filter supplier purchase_order.supplier supplier.id\n',
    );
    const wrong = pageOf(appYaml, 'overview', 'en', [
      {
        file: 'views/_app.yaml',
        line: appYaml.split('\n').findIndex((l) => l.includes('supplier: id')) + 1,
        code: 'VW018',
        message: 'x',
        hint: '',
      },
    ])!;
    expect(wrong.filters.map((f) => f.problems.length)).toEqual([0, 1]);
  });

  it('offers what the blocks have, one filter for what means the same', () => {
    const page = pageOf(bare, 'overview')!;
    const offered = newFilters(page.blocks, page.filters, model.objects, 'en');
    expect(offered.slice(0, 2)).toEqual([
      {
        name: 'period',
        kind: 'period',
        text: 'Period',
        set: {
          label: 'Period',
          on: { purchase_order: 'order_date', purchase_request: 'request_date' },
        },
      },
      {
        name: 'supplier',
        kind: 'link',
        text: 'Supplier',
        set: { on: { purchase_order: 'supplier', supplier: 'id' } },
      },
    ]);
    // Nothing twice, and names of their own.
    expect(new Set(offered.map((f) => f.name)).size).toBe(offered.length);
    const left = newFilters(overview.blocks, overview.filters, model.objects, 'en');
    expect(left.map((f) => f.name)).not.toContain('period');
    expect(left.map((f) => f.set.on)).not.toContainEqual({ supplier: 'id' });
    expect(addFilterOps('p', [], offered[1]!)).toEqual([
      { at: 'pages.p.filters', set: { supplier: offered[1]!.set } },
    ]);
    expect(addFilterOps('p', [period!], offered[1]!)).toEqual([
      { at: 'pages.p.filters.supplier', set: offered[1]!.set },
    ]);
    expect(removeFilterOps('p', [period!], 'period')).toEqual([
      { at: 'pages.p.filters', remove: true },
    ]);
  });

  it('offers a text and fields of linked records its charts group by (faz-37/04)', () => {
    const { objects } = model;
    const yaml = (group: string) =>
      `pages:\n  p:\n    type: dashboard\n    blocks:\n      - chart: { object: purchase_order, chart: bar, group: ${group} }\n      - list: { object: supplier }\n`;
    const offered = (group: string) => {
      const page = pageOf(yaml(group), 'p')!;
      return newFilters(page.blocks, page.filters, objects, 'en');
    };
    expect(offered('status').flatMap((f) => Object.values(f.set.on))).not.toContainEqual(
      expect.stringMatching(/\.|_name/),
    );
    expect(offered('supplier.supplier_name')).toContainEqual({
      name: 'supplier_name',
      kind: 'value',
      text: 'Supplier',
      set: { on: { purchase_order: 'supplier.supplier_name' } },
    });
    const row = {
      ...supplier!,
      on: [['purchase_order', 'supplier.supplier_name']] as [string, string][],
    };
    expect(filterField(row, objects, 'en')).toMatchObject({ type: 'text' });
    expect(followFields(row, 'supplier', objects, 'en').map((f) => f.name)).toContain(
      'supplier_name',
    );
    expect(followFields(row, 'supplier', objects, 'en').map((f) => f.type)).not.toContain('date');
  });

  it('picks only fields that mean the same, and keeps one', () => {
    const { objects } = model;
    expect(followFields(supplier!, 'purchase_order', objects, 'en').map((f) => f.name)).toEqual([
      'supplier',
    ]);
    const one = { ...period!, on: [period!.on[0]!], default: 'this_year' };
    // Alone it may become something else; a start that does not fit goes with it.
    expect(followFields(one, 'purchase_order', objects, 'en').map((f) => f.name)).toContain(
      'status',
    );
    expect(followOps('p', one, 'purchase_order', 'status', objects, 'en')).toEqual([
      { at: 'pages.p.filters.period.on.purchase_order', set: 'status' },
      { at: 'pages.p.filters.period.default', remove: true },
    ]);
    expect(followOps('p', one, 'purchase_order', '', objects, 'en')).toMatch(/needs an object/);
    expect(followOps('p', period!, 'purchase_order', '', objects, 'en')).toEqual([
      { at: 'pages.p.filters.period.on.purchase_order', remove: true },
    ]);
    expect(startOps('p', period!, 'this_year', filterField(period!, objects, 'en'))).toEqual([
      { at: 'pages.p.filters.period.default', set: 'this_year' },
    ]);
    const bool = { name: 'active', label: 'Active', type: 'bool' };
    expect(startOps('p', period!, 'true', bool)).toEqual([
      { at: 'pages.p.filters.period.default', set: true },
    ]);
  });
});

describe('page filters on the studio screen', () => {
  it('makes, sets, orders and removes them', async () => {
    const files: Record<string, string> = { 'views/_app.yaml': bare };
    render(
      <App
        source={fakeSource({
          model,
          roles: ['buyer'],
          signedIn: true,
          studio: { ok: true, summary: 'ok', diagnostics: [] },
          studioFiles: files,
        })}
        initialPath="/studio/page/overview"
      />,
    );
    const group = () => screen.getByRole('group', { name: 'Filters of the page' });
    const ready = async (name: string) =>
      waitFor(() => {
        const el = within(group()).getByRole('combobox', { name });
        expect(el.closest('fieldset')).toHaveProperty('disabled', false);
        return el;
      });
    await screen.findByRole('group', { name: 'Filters of the page' });
    await userEvent.selectOptions(await ready('Add filter …'), 'period');
    await userEvent.selectOptions(await ready('Period Starts with'), 'this_year');
    await waitFor(() =>
      expect(within(group()).getByRole('combobox', { name: 'Period Starts with' })).toHaveProperty(
        'value',
        'this_year',
      ),
    );
    await userEvent.selectOptions(await ready('Add filter …'), 'supplier');
    await ready('Supplier Purchase Order');
    await userEvent.click(within(group()).getByRole('button', { name: 'Supplier Move up' }));
    await waitFor(() =>
      expect(
        within(group())
          .getAllByRole('group')
          .map((g) => g.getAttribute('aria-label')),
      ).toEqual(['Supplier', 'Period']),
    );
    await ready('Period Purchase Request');
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    await userEvent.click(save);
    await screen.findByText('Saved.');
    const made = pageOf(files['views/_app.yaml']!, 'overview')!;
    expect(made.filters.map((f) => [f.name, f.default])).toEqual([
      ['supplier', ''],
      ['period', 'this_year'],
    ]);
    await ready('Period Purchase Request');
    await userEvent.click(within(group()).getByRole('button', { name: 'Period Remove' }));
    await waitFor(() =>
      expect(within(group()).queryByRole('group', { name: 'Period' })).toBeNull(),
    );
  });
});
