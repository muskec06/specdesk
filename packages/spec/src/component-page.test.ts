// SPDX-License-Identifier: AGPL-3.0-or-later
/** A page that is one component (D-418). */
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';

const load = (page: string) => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [clerk]\n' },
    {
      path: 'objects/order.yaml',
      text: 'object: order\nfields: { name: text, open: bool }\npermissions: { clerk: all }\n',
    },
    {
      path: 'components/board.ts',
      text: "export const props = { of: 'object?' };\nexport function text() {}\n",
    },
    { path: 'components/board.tsx', text: '' },
    {
      path: 'views/_app.yaml',
      text: `menu: [{ items: ["page:hall"] }]\npages:\n  hall: ${page}\n`,
    },
  ]);
  return {
    page: r.model?.pages?.[0],
    said: r.diagnostics.map((d) => `${d.line}:${d.col} ${d.code} ${d.message}`),
  };
};

it('is a page like any other, with one block over the whole of it', () => {
  const { page, said } = load(
    '{ type: component, label: Hall, icon: factory, roles: [clerk], filters: { open: { on: { order: open } } }, component: { name: board, props: { of: order } } }',
  );
  expect(said).toEqual([]);
  expect(page).toMatchObject({
    type: 'component',
    full: 'page',
    icon: 'factory',
    roles: ['clerk'],
    columns: 1,
    blocks: [{ kind: 'component', name: 'board', props: { of: 'order' }, span: 1 }],
  });
  expect(page!.filters).toHaveLength(1);
  expect(load('{ type: component, window: true, component: { name: board } }').page?.full).toBe(
    'window',
  );
  expect(load('{ type: page, blocks: [{ text: Hi }] }').page?.full).toBeUndefined();
});

it('says what does not go together', () => {
  expect(load('{ type: component }').said).toEqual([
    '3:17 VW026 a page of type component names no component',
  ]);
  expect(load('{ type: page }').said).toEqual(['3:17 VW026 a page of type page has no blocks']);
  expect(load('{ type: component, columns: 2, component: { name: board } }').said).toEqual([
    '3:28 VW026 a page of type component has no columns',
  ]);
  expect(load('{ type: page, window: true, blocks: [{ text: Hi }] }').said).toEqual([
    '3:23 VW026 a page of type page has no window',
  ]);
  expect(load('{ type: component, component: { name: bord } }').said[0]).toContain(
    "CM001 unknown component 'bord'",
  );
  expect(
    load('{ type: component, component: { name: board, props: { off: order } } }').said[0],
  ).toMatch(/CM003/);
});
