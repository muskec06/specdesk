// SPDX-License-Identifier: AGPL-3.0-or-later
/** Tree views in the spec (faz-22/04). */
import { describe, expect, it } from 'vitest';
import { loadSpec } from './load.js';

const load = (view: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: t\nroles: [boss]\n' },
    {
      path: 'objects/firm.yaml',
      text: 'object: firm\nfields: { name: text }\npermissions: { boss: all }\n',
    },
    {
      path: 'objects/unit.yaml',
      text: 'object: unit\nfields: { name: text, up: { type: link, to: unit }, firm: { type: link, to: firm } }\npermissions: { boss: all }\n',
    },
    { path: 'views/unit.yaml', text: `object: unit\nviews:\n  t: { type: tree, ${view} }\n` },
  ]);

describe('tree views', () => {
  it('mark the link they go by', () => {
    const r = load('parent: up, columns: [name], sort: name');
    expect(r.diagnostics).toEqual([]);
    const fields = r.model!.objects.find((o) => o.name === 'unit')!.fields;
    expect(fields.filter((f) => f.tree).map((f) => f.name)).toEqual(['up']);
  });

  it('need a link of the object to itself', () => {
    const says = (view: string) => load(view).diagnostics.map((d) => `${d.code} ${d.message}`);
    expect(says('parent: firm')).toEqual(["VW003 'firm' links to firm, not unit"]);
    expect(says('parent: name')).toEqual([expect.stringMatching(/^VW003 'name' is text/)]);
    expect(says('columns: [name]')).toHaveLength(1);
  });
});
