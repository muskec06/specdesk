// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { loadSpec, modelFor } from './index.js';

const load = (views: string) =>
  loadSpec([
    { path: 'app.yaml', text: 'app: x\nroles: [guest, agent]\n' },
    ...['doc', 'item'].map((o) => ({
      path: `objects/${o}.yaml`,
      text: `object: ${o}\nfields:\n  name: text\npermissions:\n  guest: [read]\n  agent: all\n`,
    })),
    { path: 'views/_app.yaml', text: views },
  ]);
const lines = (views: string) => {
  const r = load(views);
  return [...r.diagnostics, ...(r.warnings ?? [])].map((d) => `${d.line} ${d.code} ${d.message}`);
};

describe('menu groups and pages for roles (faz-20/03)', () => {
  const model = load(`menu:
  - { items: [doc, page:stats] }
  - { group: Office, roles: [agent], items: [item, page:open] }
pages:
  home:
    type: page
    header: { actions: [{ label: S, to: /p/stats }, { label: D, to: /doc }] }
    blocks:
      - links: [{ label: S, to: /p/stats }]
      - section: { label: More, blocks: [{ links: [{ label: S, to: /p/stats }, { label: D, to: /doc }] }] }
  stats: { type: page, roles: [agent], blocks: [{ text: Hi }] }
  open: { type: page, blocks: [{ text: Hi }] }
`).model!;

  it('leaves out what is for other roles, with the links to it', () => {
    const m = modelFor(model, ['guest']);
    expect(m.menu!.map((g) => g.items)).toEqual([['doc']]);
    // Not listed as "the rest" either; its records stay readable.
    expect(m.hidden).toEqual(['item']);
    expect(m.objects.map((o) => o.name)).toEqual(['doc', 'item']);
    expect(m.pages!.map((p) => p.name)).toEqual(['home', 'open']);
    const home = m.pages![0]!;
    expect(home.header!.actions!.map((a) => a.to)).toEqual(['/doc']);
    expect(home.blocks).toHaveLength(1);
    expect(JSON.stringify(home.blocks)).not.toContain('/p/stats');
  });

  it('keeps everything for its roles and for trusted code', () => {
    const m = modelFor(model, ['agent']);
    expect(m.menu).toEqual(model.menu);
    expect(m.pages).toEqual(model.pages);
    expect(m.hidden).toBeUndefined();
    expect(modelFor(model, undefined)).toBe(model);
  });

  it('reports unknown roles', () => {
    expect(
      lines(
        'menu:\n  - { roles: [agnt], items: [doc] }\npages:\n  home:\n    type: page\n    roles: [gest]\n    blocks: [{ text: Hi }]\n',
      ),
    ).toEqual([
      "2 SD036 role 'agnt' is not declared in app.yaml",
      "6 SD036 role 'gest' is not declared in app.yaml",
    ]);
  });

  it('warns about pages nobody finds (VW017)', () => {
    const page = (name: string, extra = '') =>
      `  ${name}: { type: page, ${extra}blocks: [{ text: Hi }] }\n`;
    expect(
      lines(
        `menu:\n  - { roles: [agent], items: [page:a, page:b] }\npages:\n${page('a', 'roles: [guest], ')}${page('b')}${page('c')}  home: { type: page, blocks: [{ links: [{ label: D, to: /p/d }] }] }\n${page('d')}`,
      ),
    ).toEqual([
      "4 VW017 nobody sees page 'a': it is for guest, its menu group for agent",
      "6 VW017 page 'c' is in no menu group and no page links to it",
    ]);
  });
});

describe('views for roles (D-350)', () => {
  const app = (view: string, more = '', perms = 'guest: [read], agent: all') =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\nroles: [guest, agent, crew]\n' },
      {
        path: 'objects/doc.yaml',
        text: `object: doc\nfields: { name: text, size: int }\npermissions: { ${perms} }\n`,
      },
      { path: 'views/doc.yaml', text: `object: doc\nviews:\n${view}` },
      {
        path: 'views/_app.yaml',
        text: `menu:\n  - items: [doc, doc/sizes]\npages:\n  home:\n    type: page\n    blocks:\n      - links: [{ label: S, to: '/doc/views/sizes?size=1' }, { label: D, to: /doc }]\n${more}`,
      },
    ]);
  const said = (...a: Parameters<typeof app>) =>
    app(...a).diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`);
  const SIZES =
    "  sizes: { type: report, group_by: [name], measures: ['sum:size'], roles: [agent] }\n";

  it('are gone for others, with the menu and the links to them', () => {
    const { model } = app(SIZES);
    const m = modelFor(model!, ['guest']);
    expect(m.views).toEqual([]);
    expect(m.menu!.map((g) => g.items)).toEqual([['doc']]);
    expect(JSON.stringify(m.pages)).not.toContain('sizes');
    expect(JSON.stringify(m.pages)).toContain('/doc');
    // The records and their fields stay as they are: it hides no data.
    expect(m.objects).toEqual(model!.objects);
    expect(modelFor(model!, ['guest', 'agent']).views).toHaveLength(1);
  });
  it('are checked', () => {
    expect(said(SIZES)).toEqual([]);
    expect(said(SIZES.replace('[agent]', '[agnt]'))).toEqual([
      "views/doc.yaml:3 SD036 role 'agnt' is not declared in app.yaml",
    ]);
    expect(said(SIZES.replace('[agent]', '[agent, crew]'))).toEqual([
      'views/doc.yaml:3 VW024 crew may not read doc',
    ]);
    expect(said(`${SIZES}  list: { type: list, roles: [agent] }\n`)).toEqual([
      "views/doc.yaml:4 VW004 everybody needs the list 'list'",
    ]);
    expect(
      said(
        SIZES.replace(
          "['sum:size']",
          "[{ measure: 'sum:size', marks: { danger: '<1' }, watch: { to: guest } }]",
        ),
      ),
    ).toEqual(["views/doc.yaml:3 VW020 the report is not for 'guest', and the notice leads there"]);
  });
});
