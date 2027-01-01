// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { loadSpec, modelFor } from './index.js';

const doc = (fields: string, rest = '') => [
  { path: 'app.yaml', text: 'app: x\nroles: [guest, agent]\n' },
  {
    path: 'objects/doc.yaml',
    text: `object: doc\nfields:\n${fields}permissions:\n  guest: [read, create, update]\n  agent: all\n${rest}`,
  },
  {
    path: 'objects/item.yaml',
    text: 'object: item\nfields:\n  name: text\n  cost: { type: int, read: [agent] }\npermissions:\n  guest: [read]\n  agent: all\n',
  },
];
const problems = (fields: string, rest?: string) =>
  loadSpec(doc(fields, rest)).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

describe('field permissions (SD048)', () => {
  it('keeps read and write in the model', () => {
    const r = loadSpec(
      doc('  a: { type: text, read: [agent] }\n  b: { type: int, write: [agent] }\n'),
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.objects[0]!.fields).toMatchObject([{ read: ['agent'] }, { write: ['agent'] }]);
  });

  it('reports roles, tables and contradictions', () => {
    expect(
      problems(
        `  a: { type: text, read: [agnt] }
  b: { type: table, fields: { c: { type: text, read: [agent] } } }
  d: { type: text, readonly: true, write: [agent] }
  e: { type: text, read: [agent], write: [guest] }
  f: { type: text, required: true, write: [agent] }
`,
      ),
    ).toEqual([
      "3 SD036 role 'agnt' is not declared",
      "5 SD048 nobody writes 'd': it is readonly",
      "6 SD048 guest cannot read 'e'",
      "7 SD048 guest may create doc but not fill the required 'f'",
    ]);
  });

  it('reports a value behind a link that a role may not read (faz-29/05)', () => {
    expect(
      problems(`  part: { type: link, to: doc, read: [agent] }
  text: text
  one: { type: text, fetch: part.text }
  own: { type: text, fetch: part.text, read: [agent] }
  up: { type: link, to: doc }
  two: { type: text, fetch: up.part.text, live: true }
`),
    ).toEqual([
      '5 SD048 shows what is behind part to guest, who cannot read that link',
      '8 SD048 shows what is behind doc.part to guest, who cannot read that link',
    ]);
  });

  it('asks of who only creates as well: the answer to a save shows the record', () => {
    const files = doc(`  a: { type: int, read: [agent] }
  twice: { type: int, computed: a * 2 }
  lines: { type: table, fields: { n: { type: int }, t: { type: int, computed: n * doc.a } } }
`);
    files[1]!.text = files[1]!.text.replace('guest: [read, create, update]', 'guest: [create]');
    expect(loadSpec(files).diagnostics.map((d) => `${d.line} ${d.message}`)).toEqual([
      "4 shows 'a' to guest, who cannot read it",
      "5 shows 'a' to guest, who cannot read it",
    ]);
  });

  it('reports values that reach a role another way', () => {
    expect(
      problems(
        `  a: { type: int, read: [agent] }
  twice: { type: int, computed: a * 2 }
  item: { type: link, to: item }
  cost: { type: int, fetch: item.cost }
  cheap: { type: link, to: item, filter: 'cost[lt]=5' }
  state: { type: select, options: [open, done], default: open, readonly: true }
`,
        `title_field: a
naming: 'D-{a}'
workflow:
  field: state
  transitions:
    finish: { from: open, to: done, roles: [guest], if: a > 1, require: [a], notify: [{ to: agent, title: 'done {a}' }] }
`,
      ),
    ).toEqual([
      "3 SD048 'a' is the title, which links and notices show",
      "4 SD048 shows 'a' to guest, who cannot read it",
      '6 SD048 shows item.cost to guest, who cannot read it',
      '7 SD048 guest cannot read every field of the filter',
      "17 SD048 guest cannot read 'a'",
      "17 SD048 guest cannot read 'a'",
      "17 SD048 the notice shows 'a', which has read roles",
    ]);
    const files = doc('  a: { type: int, read: [agent] }\n');
    files[1]!.text = files[1]!.text.replace(
      'guest: [read, create, update]',
      "guest: { ops: [read], where: 'a=1' }",
    );
    expect(loadSpec(files).diagnostics.map((d) => d.message)).toEqual(["guest cannot read 'a'"]);
  });
});

describe('modelFor', () => {
  const files = [
    ...doc(
      '  t: text\n  a: { type: int, read: [agent] }\n  s: { type: select, options: [x], write: [agent] }\n  on: { type: date, read: [agent] }\n  under: { type: link, to: doc, read: [agent] }\n  part: { type: link, to: doc }\n  due: date\n  since: date\n',
    ),
    {
      path: 'views/doc.yaml',
      text: `object: doc
views:
  list: { type: list, columns: [t, a], sort: '-a,t' }
  dear: { type: list, filter: 'a[gt]=5' }
  form: { type: form, layout: [{ section: One, fields: [t, s] }, { section: Two, fields: [a] }], rules: { t: { show_if: a=1 } } }
  when: { type: calendar, date_field: due, end_field: on }
  days: { type: calendar, date_field: on }
  plan: { type: gantt, start: due, end: on }
  line: { type: gantt, start: due, end: since, group_by: under, color_by: s }
  gone: { type: tree, parent: under }
  tree: { type: tree, parent: part, columns: [t, a] }
  sums: { type: report, group_by: s, measures: ['sum:a'] }
  counts: { type: report, group_by: s, measures: ['count where a[gt]=1'] }
  sheet: { type: print, header: [t, a], totals: [a] }
`,
    },
    {
      path: 'views/_app.yaml',
      text: `menu: [{ items: [doc, doc/dear] }]
pages:
  p:
    type: page
    blocks:
      - kpi: { object: doc, measure: 'sum:a' }
      - kpi: { object: doc, measure: count, filter: a=1 }
      - list: { object: doc, view: dear }
      - section: { blocks: [{ kpi: { object: doc, measure: count } }] }
`,
    },
  ];

  it('drops hidden fields with every place that needs them', () => {
    const r = loadSpec(files);
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([]);
    const model = r.model!;
    expect(modelFor(model, undefined)).toBe(model);
    const m = modelFor(model, ['guest']);
    expect(modelFor(model, ['guest', 'nobody'])).toBe(m);
    expect(modelFor(m, ['guest']).objects).toEqual(m.objects);
    const fields = m.objects[0]!.fields;
    expect(fields.map((f) => [f.name, f.readonly])).toEqual([
      ['t', false],
      ['s', true],
      ['part', false],
      ['due', false],
      ['since', false],
    ]);
    const view = Object.fromEntries(m.views!.map((v) => [v.name, v]));
    expect(Object.keys(view).sort()).toEqual(['form', 'line', 'list', 'sheet', 'tree', 'when']);
    expect(view['list']).toMatchObject({ columns: ['t'], sort: 't' });
    expect(view['form']).toMatchObject({ layout: [{ fields: ['t', 's'] }], rules: {} });
    expect(view['tree']).toMatchObject({ parent: 'part', columns: ['t'] });
    expect(view['line']).not.toHaveProperty('group_by');
    expect(view['when']).not.toHaveProperty('end_field');
    expect(view['sheet']).toMatchObject({ header: ['t'], totals: [] });
    expect(m.menu).toMatchObject([{ items: ['doc'] }]);
    expect(m.pages![0]!.blocks).toMatchObject([{ kind: 'section', blocks: [{ kind: 'kpi' }] }]);
    // Nothing of the hidden fields is left in the views and pages.
    expect(JSON.stringify([m.views, m.pages])).not.toMatch(/"-?a"|a\[|a=1|:a"|"on"/);
    const all = modelFor(model, ['agent']);
    expect(all.views).toEqual(model.views);
    expect(all.pages).toEqual(model.pages);
    expect(all.objects).toEqual(model.objects);
  });
});

describe('columns of a table (faz-44/03)', () => {
  it('are refused where the value would show another way', () => {
    expect(
      problems(
        `  hours: { type: decimal, computed: sum(lines.hours) }
  total: { type: decimal, computed: sum(lines.cost) }
  lines:
    type: table
    fields:
      hours: { type: decimal }
      wage: { type: decimal, read: [agent] }
      cost: { type: decimal, computed: hours * wage }
      must: { type: text, required: true, write: [agent] }
      b: { type: text, read: [agent], write: [guest] }
      z: { type: text, computed: "'x'", write: [agnt] }
`,
      ),
    ).toEqual([
      "10 SD048 shows 'wage' to guest, who cannot read it",
      "11 SD048 guest may add rows to 'lines' but not fill the required 'must'",
      "12 SD048 guest cannot read 'b'",
      "13 SD048 nobody writes 'z': it is computed",
      "13 SD036 role 'agnt' is not declared",
    ]);
    const lines = `  lines:
    type: table
    fields:
      item: { type: link, to: item }
      wage: { type: decimal, read: [agent] }
      cost: { type: int, fetch: item.cost }
`;
    expect(
      problems(`  a: { type: decimal, computed: sum(lines.wage) }
  b: { type: decimal, computed: sum(lines.wage), read: [agent] }
${lines}`),
    ).toEqual([
      "3 SD048 shows 'lines.wage' to guest, who cannot read it",
      '10 SD048 shows item.cost to guest, who cannot read it',
    ]);
    expect(problems(lines.replace('fetch: item.cost', 'fetch: item.cost, read: [agent]'))).toEqual(
      [],
    );
  });
});
