// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a component says it reads and writes (D-417). */
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';

const load = (ts: string, tsx: string, more: { path: string; text: string }[] = []) => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: desk\nroles: [clerk]\n' },
    {
      path: 'objects/order.yaml',
      text: 'object: order\nfields: { name: text }\npermissions: { clerk: all }\n',
    },
    { path: 'components/board.ts', text: `${ts}\nexport function text() {}\n` },
    { path: 'components/board.tsx', text: tsx },
    ...more,
  ]);
  return {
    writes: r.model?.components?.[0]?.writes,
    said: r.diagnostics.map(
      (d) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.message} | ${d.hint}`,
    ),
  };
};
const PROPS = 'export const props = {};';

it('takes objects, and props that name one', () => {
  expect(
    load(
      `export const props = { what: 'object' };\nexport const writes = ['order', 'what'] as const;`,
      `useActions('order');\nuseActions(props.what);\n<Steps\n  object="order"\n  record={r} />`,
    ),
  ).toEqual({ writes: ['order', 'what'], said: [] });
});

it('tells what is no object, and what is changed without a word', () => {
  expect(load(`${PROPS}\nexport const writes = ['oder'];`, '').said).toEqual([
    "components/board.ts:2:1 CM005 writes names 'oder', no object | did you mean 'order'?",
  ]);
  expect(
    load(
      PROPS,
      `// useActions('nothing')\nconst r = useRecords('oder');\n  const a = useActions('order');\n<Steps object="order" record={r} />`,
    ).said,
  ).toEqual([
    "components/board.tsx:2:11 CM005 unknown object 'oder' | did you mean 'order'?",
    "components/board.tsx:3:13 CM005 component 'board' changes order and does not say so | export const writes = ['order'] as const; in components/board.ts",
    "components/board.tsx:4:1 CM005 component 'board' changes order and does not say so | export const writes = ['order'] as const; in components/board.ts",
  ]);
  expect(load(`${PROPS}\nexport const writes = names;`, '').said[0]).toContain(
    'board.ts:2:1 CM002 writes is not a list of objects',
  );
});

it('is no field widget', () => {
  const r = load(
    `export const props = { value: 'string?' };\nexport const writes = ['order'];`,
    '',
    [
      {
        path: 'objects/item.yaml',
        text: 'object: item\nfields: { name: { type: text, widget: board } }\npermissions: { clerk: all }\n',
      },
    ],
  );
  expect(r.said[0]).toContain("CM004 component 'board' writes, which a widget does not");
});
