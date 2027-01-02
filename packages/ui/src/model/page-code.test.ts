// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { pageOf, renderPage } from './page-editor.js';

it('names the file of a page that is code (D-418)', () => {
  const info = pageOf(
    'pages:\n  heat:\n    type: component\n    label: Heat\n    component: { name: heat_lines }\n',
    'heat',
  )!;
  expect(info).toMatchObject({ code: 'heat_lines', blocks: [] });
  expect(renderPage(info)).toBe(
    'page heat: component "Heat"\n  drawn by components/heat_lines.tsx',
  );
});
