// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatDiagnostic,
  loadSpec,
  loadSpecDir,
  searchFields,
  toCanonicalJson,
  type SpecSource,
} from './index.js';

const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
const UPDATE = process.env['UPDATE_GOLDEN'] === '1';

function readCase(dir: string): SpecSource[] {
  const out: SpecSource[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.ya?ml$/.test(e.name))
        out.push({ path: relative(dir, p), text: readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

/** Compares `actual` with the golden file; UPDATE_GOLDEN=1 rewrites it. */
function golden(file: string, actual: string): void {
  if (UPDATE || !existsSync(file)) writeFileSync(file, actual);
  expect(actual).toBe(readFileSync(file, 'utf8'));
}

describe('golden spec cases', () => {
  for (const name of readdirSync(FIXTURES).sort()) {
    it(name, () => {
      const dir = join(FIXTURES, name);
      const result = loadSpec(readCase(dir));
      const text = [...result.diagnostics, ...(result.warnings ?? [])]
        .map(formatDiagnostic)
        .join('\n');
      golden(join(dir, 'expected.txt'), text ? text + '\n' : '');
      if (result.model) golden(join(dir, 'canonical.json'), toCanonicalJson(result.model));
      expect(result.model === undefined).toBe(result.diagnostics.length > 0);
    });
  }
});

describe('loadSpecDir', () => {
  it('reads app.yaml and objects/ from disk', async () => {
    const r = await loadSpecDir(join(FIXTURES, 'valid'));
    expect(r.diagnostics).toEqual([]);
    expect(r.model?.objects.map((o) => o.name)).toEqual(['purchase_order', 'supplier']);
  });

  it('reads views/ too', async () => {
    const r = await loadSpecDir(join(FIXTURES, 'views'));
    expect(r.diagnostics).toEqual([]);
    expect(r.model?.views?.map((v) => `${v.object}.${v.name}:${v.type}`)).toEqual([
      'purchase_order.board:kanban',
      'purchase_order.by_supplier:report',
      'purchase_order.form:form',
      'purchase_order.list:list',
      'purchase_order.plan:calendar',
      'purchase_order.sheet:print',
      'supplier.browse:master_detail',
      'supplier.form:form',
    ]);
    expect(r.model?.pages?.[0]?.blocks.map((b) => b.kind)).toEqual([
      'text',
      'kpi',
      'kpi',
      'chart',
      'list',
      'links',
    ]);
  });

  it('reports a missing app for an empty directory', async () => {
    const r = await loadSpecDir(join(FIXTURES, 'valid', 'objects', 'nope'));
    expect(r.diagnostics.map((d) => d.code)).toEqual(['SD040']);
  });
});

describe('diagnostic format', () => {
  it('is file:line CODE message with a hint line', () => {
    const r = loadSpec([{ path: 'app.yaml', text: 'app: x\nfoo: 1\n' }]);
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "app.yaml:2 SD010 unknown key 'foo'\n  hint: allowed: app, label, description, roles, role_labels, use, currency, currencies, rates, timezone, paper, languages, company, theme, offline, keep_deleted, jobs, webhooks, forms, signals, routes, servers",
    ]);
  });

  it('names the key an agent likely meant (faz-9/08a)', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: 'object: task\nfields:\n  owner: { type: link, target: task }\n',
      },
    ]);
    const hints = r.diagnostics.filter((d) => d.code === 'SD010').map((d) => d.hint);
    expect(hints).toEqual(["did you mean 'to'?"]);
  });
});

describe('list parameters as field names (faz-17/01)', () => {
  it('refuses q, sort, limit and offset, but not in a child table', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: 'object: task\nfields:\n  q: text\n  limit: int\n  rows: { type: table, fields: { sort: int } }\n',
      },
    ]);
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "objects/task.yaml:3 SD032 field name 'q' is a list parameter\n  hint: lists read ?q= themselves; rename it (renamed_from: q keeps the data)",
      "objects/task.yaml:4 SD032 field name 'limit' is a list parameter\n  hint: lists read ?limit= themselves; rename it (renamed_from: limit keeps the data)",
    ]);
  });
});

describe('platform objects', () => {
  it('allows links to user and refuses an object named user', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: 'object: task\nfields:\n  owner: { type: link, to: user }\n',
      },
      { path: 'objects/user.yaml', text: 'object: user\nfields:\n  name: text\n' },
    ]);
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "objects/user.yaml:1 SD032 object name 'user' is a platform object\n  hint: rename it: user and tenant are the platform's own",
    ]);
  });
});

describe('a formula without quotes in { }', () => {
  it('says why it is cut at its comma', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/lease.yaml',
        text: 'object: lease\nfields:\n  first: date\n  last: { type: date, computed: add_months(first, 12) - 1 }\n',
      },
    ]);
    const quotes = "in { ... } a formula with a comma goes in quotes: 'add_months(day, 1)'";
    expect(r.diagnostics.map((d) => [d.code, d.hint])).toEqual([
      ['EX001', `close it; ${quotes}`],
      ['SD010', quotes],
    ]);
  });
});

describe('the language of an email (faz-43/03a)', () => {
  const told = (lang: string, words = '{ en: Hi, tr: Selam }') =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/lessee.yaml',
        text: 'object: lessee\nfields:\n  mail: text\n  tongue: { type: select, options: [en, tr] }\n  kind: { type: select, options: [person, firm] }\n  born: date\n',
      },
      {
        path: 'objects/rent.yaml',
        text: `object: rent\nfields:\n  lessee: { type: link, to: lessee }\nemails:\n  due: { on: create, to: lessee.mail, lang: ${lang}, subject: ${words}, text: ${words} }\n`,
      },
    ]).diagnostics.map((d) => `${d.code} ${d.message}`);
  it('comes from a field that says one', () => {
    expect(told('lessee.tongue')).toEqual([]);
    expect(told('lessee.kind')).toEqual(["SD054 no option of 'lessee.kind' is a language"]);
    expect(told('lessee.born')).toEqual([
      "SD054 'lessee.born' is date; a language comes from a select or text field",
    ]);
    expect(told('lessee.tongue', 'Hi')).toEqual([
      'SD054 lang needs subject and text in each language',
    ]);
    expect(told('lessee.gone')).toHaveLength(1);
  });
});

describe('permission forms', () => {
  it('reports bad map-form permissions at their position', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: [
          'object: task',
          'fields:',
          '  title: text',
          'permissions:',
          '  a: { ops: [read, wirte], only: own }',
          '  b: { ops: all, only: mine }',
          '  c: { op: [read] }',
          '  d: all',
          '',
        ].join('\n'),
      },
    ]);
    expect(r.diagnostics.map((d) => formatDiagnostic(d).split('\n')[0])).toEqual([
      "objects/task.yaml:5 SD013 'wirte' not allowed in 'ops'; expected read|create|update|delete",
      "objects/task.yaml:6 SD013 'mine' not allowed in 'only'; expected own",
      "objects/task.yaml:7 SD011 missing required key 'ops'",
      "objects/task.yaml:7 SD010 unknown key 'op'",
    ]);
  });
});

describe('exclusive bounds and menu views (faz-10/04)', () => {
  it('reports clashing bounds and unknown menu views', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: [
          'object: task',
          'fields:',
          '  a: { type: int, gt: 0, min: 1 }',
          '  b: { type: decimal, gt: 5, lt: 5 }',
          '  c: { type: decimal, max: 9, lt: 10 }',
          '',
        ].join('\n'),
      },
      { path: 'views/task.yaml', text: 'object: task\nviews:\n  sums: { type: report }\n' },
      {
        path: 'views/_app.yaml',
        text: 'menu:\n  - items: [task, task/sums, task/nope, nope/sums, task]\nhidden: [nope, task]\n',
      },
    ]);
    expect(r.diagnostics.map((d) => formatDiagnostic(d).split('\n')[0])).toEqual([
      'objects/task.yaml:3 SD039 give min or gt, not both',
      'objects/task.yaml:4 SD039 no value fits 5..5',
      'objects/task.yaml:5 SD039 give max or lt, not both',
      "views/_app.yaml:2 VW006 unknown menu item 'task/nope'",
      "views/_app.yaml:2 VW006 unknown menu item 'nope/sums'",
      "views/_app.yaml:2 VW011 menu item 'task' is listed twice",
      "views/_app.yaml:3 VW006 unknown object 'nope'",
      "views/_app.yaml:3 VW011 'task' is hidden and in the menu",
    ]);
  });
});

describe('row rules', () => {
  const app = (rule: string) => [
    { path: 'app.yaml', text: 'app: x\n' },
    {
      path: 'objects/doc.yaml',
      text: `object: doc\nfields:\n  title: text\n  due: date\n  owner: { type: link, to: user }\n  rows: { type: table, fields: { a: text } }\npermissions:\n  a: { ops: [read], where: '${rule}' }\n`,
    },
  ];
  it('keeps a valid where and refuses what the server cannot decide', () => {
    const ok = loadSpec(app('owner=$user&due[gte]=$today-7d'));
    expect(ok.diagnostics).toEqual([]);
    expect(ok.model!.objects[0]!.permissions).toEqual({
      a: { ops: ['read'], where: 'owner=$user&due[gte]=$today-7d' },
    });
    expect(loadSpec(app('owner.name=x')).diagnostics[0]).toMatchObject({
      message: "unknown field 'name' of user",
      hint: 'compare the link itself: <link to user>=$user',
    });
    const bad = (rule: string) =>
      loadSpec(app(rule)).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
    expect(bad('titel=x&title[like]=a&title[gt]=a&rows=1&owner=me')).toEqual([
      "8 SD047 unknown field 'titel'",
      "8 SD047 a row rule cannot use [like] on text field 'title'",
      "8 SD047 a row rule cannot use [gt] on text field 'title'",
      "8 SD047 cannot limit rows by table field 'rows'",
      "8 SD047 'me' is not valid for owner",
    ]);
    expect(bad('')).toEqual(['8 SD047 the row rule is empty']);
  });
});

describe('link filters', () => {
  it('keeps a valid filter and reports unknown fields and operators', () => {
    const files = (filter: string) => [
      { path: 'app.yaml', text: 'app: x\n' },
      { path: 'objects/firm.yaml', text: 'object: firm\nfields:\n  active: bool\n' },
      {
        path: 'objects/deal.yaml',
        text: `object: deal\nfields:\n  firm: { type: link, to: firm, filter: "${filter}" }\n`,
      },
    ];
    const ok = loadSpec(files('active=true&record_name[like]=A'));
    expect(ok.diagnostics).toEqual([]);
    expect(ok.model!.objects.find((o) => o.name === 'deal')!.fields[0]!.filter).toBe(
      'active=true&record_name[like]=A',
    );
    expect(loadSpec(files('actve=true&active[is]=1&x')).diagnostics.map(formatDiagnostic)).toEqual([
      "objects/deal.yaml:3 SD044 'actve' is not a field of firm\n  hint: did you mean 'active'?",
      "objects/deal.yaml:3 SD044 unknown operator 'is'\n  hint: operators: eq, ne, gt, gte, lt, lte, in, has, like, null",
      "objects/deal.yaml:3 SD044 'x' is not field=value or field[op]=value\n  hint: operators: eq, ne, gt, gte, lt, lte, in, has, like, null",
    ]);
  });
});

describe('computed expressions', () => {
  const diags = (fields: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\ncurrency: EUR\n' },
      { path: 'objects/doc.yaml', text: `object: doc\nfields:\n${fields}` },
    ]).diagnostics.map(formatDiagnostic);
  const lines = [
    '  lines:',
    '    type: table',
    '    fields:',
    '      qty: decimal',
    '      price: money',
    '      amount: { type: money, computed: "qty * price" }',
    '',
  ].join('\n');

  it('accepts valid expressions over fields and child tables', () => {
    expect(
      diags(
        `${lines}  total: { type: money, computed: "sum(lines.amount)" }\n` +
          '  big: { type: bool, computed: "total > 100 and count(lines) >= 2" }\n',
      ),
    ).toEqual([]);
  });

  it('reports every EX code at the field', () => {
    expect(
      diags(
        `${lines}  a: { type: money, computed: "sum(lines.amount" }\n` +
          '  b: { type: money, computed: "totl + 1" }\n' +
          '  c: { type: money, computed: "lines.amount" }\n' +
          '  d: { type: money, computed: "big" }\n' +
          '  big: { type: bool, computed: "b > 1" }\n' +
          '  e: { type: int, computed: "f + 1" }\n' +
          '  f: { type: int, computed: "e - 1" }\n' +
          '  g: { type: money, computed: "total(lines.amount)" }\n',
      ),
    ).toEqual([
      "objects/doc.yaml:9 EX001 expected ')' at the end (col 17)\n  hint: close it; in { ... } a formula with a comma goes in quotes: 'add_months(day, 1)'",
      "objects/doc.yaml:10 EX002 unknown field 'totl' (col 1)\n  hint: a text needs quotes: 'totl'; fields: lines, a, b, c, d, big, e, f, g",
      "objects/doc.yaml:11 EX003 'lines.amount' must be inside sum/min/max/avg of lines (col 1)\n  hint: wrap table values in sum/min/max/avg, count the rows with count(table)",
      "objects/doc.yaml:12 EX004 gives bool, but 'd' is money (col 1)\n  hint: use values of the type the operator or field needs",
      'objects/doc.yaml:14 EX005 cycle: e -> f -> e\n  hint: break the cycle: one of the fields must not read the other',
      "objects/doc.yaml:16 EX006 unknown function 'total' (col 1)\n  hint: functions: sum min max avg count round ceil floor coalesce if today now hours_between add_minutes add_months weekday month year",
    ]);
  });

  it('checks the purchasing example', () => {
    expect(diags(`${lines}  n: { type: int, computed: "round(1.5, 0)" }\n`)).toEqual([]);
  });
});

describe('row rules over links (D-278)', () => {
  const load = (rule: string, more = '') =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\nroles: [a, b]\n' },
      {
        path: 'objects/trainer.yaml',
        text: 'object: trainer\nfields:\n  name: text\n  user: { type: link, to: user }\n  rate: { type: int, read: [b] }\n',
      },
      {
        path: 'objects/session.yaml',
        text: 'object: session\nfields:\n  trainer: { type: link, to: trainer }\n  day: date\n',
      },
      {
        path: 'objects/booking.yaml',
        text: `object: booking\nfields:\n  session: { type: link, to: session }\n  day: date\npermissions:\n  a: { ops: [read], where: '${rule}' }\n${more}`,
      },
    ]);
  it('resolves the path for the server', () => {
    const r = load('session.trainer.user=$user&session.day[gte]=$today');
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.objects.find((o) => o.name === 'booking')!.linked).toEqual({
      'session.trainer.user': { type: 'link', to: 'user', app: 'x', links: ['session', 'trainer'] },
      'session.day': { type: 'date', app: 'x', links: ['session'] },
    });
    expect(r.model!.objects.find((o) => o.name === 'session')).not.toHaveProperty('linked');
  });
  it('names the part that is wrong', () => {
    const said = (rule: string, more = '') =>
      load(rule, more).diagnostics.map((d) => `${d.code} ${d.message}`);
    expect(said('session.trianer.user=$user')).toEqual([
      "SD047 'trianer' is not a link field of session",
    ]);
    expect(said('session.trainer.usr=$user')).toEqual(["SD047 unknown field 'usr' of trainer"]);
    expect(said('session.trainer.name[like]=x')).toEqual([
      "SD047 a row rule cannot use [like] on text field 'session.trainer.name'",
    ]);
    expect(said('session.trainer.rate=5')).toEqual(["SD048 a cannot read 'session.trainer.rate'"]);
    // The other filters stay on their own object.
    expect(
      said(
        'day[null]=false',
        'reminders:\n  r: { date: day, before: 1, where: session.day=$today, notify: [{ to: a, title: x }] }\n',
      ),
    ).toEqual(["SD047 unknown field 'session.day'"]);
  });
});

describe('fetch', () => {
  const diags = (line: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\ncurrency: EUR\n' },
      {
        path: 'objects/item.yaml',
        text: 'object: item\nfields:\n  price: money\n  name: text\n',
      },
      {
        path: 'objects/doc.yaml',
        text: `object: doc\nfields:\n  owner: text\n  lines:\n    type: table\n    fields:\n      item: { type: link, to: item }\n${line}\n`,
      },
    ]).diagnostics.map(formatDiagnostic);

  it('accepts a link field of the same row and a target field of the same type', () => {
    expect(diags('      price: { type: money, fetch: item.price }')).toEqual([]);
  });

  it('goes over two links and says how to come further (D-278)', () => {
    const far = (path: string, read = '') =>
      loadSpec([
        { path: 'app.yaml', text: 'app: x\ncurrency: EUR\nroles: [a, b]\n' },
        {
          path: 'objects/group.yaml',
          text: `object: group\nfields:\n  price: { type: money${read} }\n  name: text\n`,
        },
        {
          path: 'objects/item.yaml',
          text: 'object: item\nfields:\n  group: { type: link, to: group }\n  name: text\n',
        },
        {
          path: 'objects/doc.yaml',
          text: `object: doc\nfields:\n  item: { type: link, to: item }\n  price: { type: money, fetch: ${path} }\npermissions: { a: all, b: [read] }\n`,
        },
      ]).diagnostics.map(formatDiagnostic);
    expect(far('item.group.price')).toEqual([]);
    expect(far('item.grup.price')).toEqual([
      "objects/doc.yaml:4 SD045 'grup' is not a link field of item\n  hint: did you mean 'group'?",
    ]);
    expect(far('item.group.prise')).toEqual([
      "objects/doc.yaml:4 SD045 'prise' is not a field of group\n  hint: did you mean 'price'?",
    ]);
    expect(far('item.group.name')[0]).toContain("SD045 group.name is text, 'price' is money");
    expect(far('item.group.price', ', read: [a]')).toEqual([
      "objects/doc.yaml:4 SD048 shows group.price to b, who cannot read it\n  hint: give 'price' the same read roles",
    ]);
    expect(far('item.group.owner.rate')).toEqual([
      "objects/doc.yaml:4 SD012 'fetch' has invalid format 'item.group.owner.rate'\n  hint: two links deep at most: give the target of 'item' a field with fetch: group.owner.rate and fetch that",
    ]);
  });

  it('reports bad links, fields, types and computed fields', () => {
    const hint = '\n  hint: write fetch: <link field>.<field of its target> with the same type';
    expect(diags('      price: { type: money, fetch: itme.price }')).toEqual([
      "objects/doc.yaml:8 SD045 'itme' is not a link field here\n  hint: did you mean 'item'?",
    ]);
    expect(diags('      price: { type: money, fetch: item.prce }')).toEqual([
      "objects/doc.yaml:8 SD045 'prce' is not a field of item\n  hint: did you mean 'price'?",
    ]);
    expect(diags('      price: { type: money, fetch: item.name }')).toEqual([
      `objects/doc.yaml:8 SD045 item.name is text, 'price' is money${hint}`,
    ]);
    expect(diags('      price: { type: money, computed: "1", fetch: item.price }')).toEqual([
      `objects/doc.yaml:8 SD045 'price' is computed; it cannot also fetch${hint}`,
    ]);
  });
});

describe('search', () => {
  const load = (extra: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/doc.yaml',
        text: `object: doc\nnaming: "D-{####}"\nfields:\n  name: text\n  qty: int\n  kind: { type: select, options: [a, b] }\n${extra}`,
      },
    ]);
  const diags = (extra: string) => load(extra).diagnostics.map((d) => formatDiagnostic(d));

  it('checks search fields and keeps them in the model', () => {
    expect(diags('search: [nme, qty, record_name, kind]')).toEqual([
      "objects/doc.yaml:7 SD046 search field 'nme' not found\n  hint: did you mean 'name'?",
      "objects/doc.yaml:7 SD046 cannot search int field 'qty'\n  hint: list text, longtext or select fields of this object (or record_name with naming)",
    ]);
    const doc = load('search: [kind, name]').model!.objects[0]!;
    expect(doc.search).toEqual(['kind', 'name']);
    expect(searchFields(doc)).toEqual(['kind', 'name']);
    expect(searchFields(load('title_field: kind').model!.objects[0]!)).toEqual([
      'kind',
      'record_name',
      'name',
    ]);
  });
});

describe('hooks', () => {
  const load = (hooks: string, files: Record<string, string>) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      { path: 'objects/doc.yaml', text: `object: doc\nfields:\n  a: text\nhooks:\n${hooks}` },
      ...Object.entries(files).map(([name, text]) => ({ path: `hooks/${name}.ts`, text })),
    ]);

  it('resolves names to exports of the object file or _shared and keeps arrays', () => {
    const r = load('  before_save: [check, audit_it]\n  after_delete: cleanup\n', {
      doc: 'export function check(ctx, doc) {}\nexport async function cleanup() {}\n',
      _shared: 'export const audit_it = () => {};\n',
    });
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.objects[0]!.hooks).toEqual({
      before_save: ['check', 'audit_it'],
      after_delete: ['cleanup'],
    });
  });

  it('reports names that are not exported, at their position', () => {
    const r = load('  before_save: [check, chek_it]\n  after_save: missing\n', {
      doc: 'export function check_it() {}\nfunction check() {}\n',
    });
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "objects/doc.yaml:5 HK001 hook 'check' is not exported by hooks/doc.ts or hooks/_shared.ts\n  hint: add 'export function check(ctx, doc, prev) {...}' to hooks/doc.ts",
      "objects/doc.yaml:5 HK001 hook 'chek_it' is not exported by hooks/doc.ts or hooks/_shared.ts\n  hint: did you mean 'check_it'?",
      "objects/doc.yaml:6 HK001 hook 'missing' is not exported by hooks/doc.ts or hooks/_shared.ts\n  hint: add 'export function missing(ctx, doc, prev) {...}' to hooks/doc.ts",
    ]);
  });

  it('refuses unknown events', () => {
    const r = load('  on_save: check\n', { doc: 'export function check() {}\n' });
    expect(r.diagnostics.map((d) => d.code)).toEqual(['SD010']);
  });
});

describe('workflow', () => {
  const STATUS =
    '  status: { type: select, readonly: true, default: draft, options: [draft, open, done, lost] }\n';
  const load = (wf: string, extra = '') =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/doc.yaml',
        text:
          'object: doc\nfields:\n' +
          STATUS +
          '  total: decimal\n  owner: { type: link, to: user }\n  closed_at: datetime\n' +
          '  lines: { type: table, fields: { qty: int } }\n' +
          `${extra}permissions:\n  clerk: [read, create, update]\n  boss: [read]\nworkflow:\n${wf}`,
      },
      { path: 'hooks/doc.ts', text: 'export function on_close() {}\n' },
    ]);
  const diags = (wf: string, extra = '') => load(wf, extra).diagnostics.map(formatDiagnostic);

  it('normalizes defaults: initial from the field, final, roles from update permission', () => {
    const r = load(
      '  field: status\n  transitions:\n' +
        '    open: { from: draft, to: open, require: [lines, total] }\n' +
        '    close: { from: [open], to: done, roles: [boss], if: total > 0, set: { owner: $user, closed_at: now() }, hook: on_close }\n' +
        '    lose: { from: [draft, open], to: lost, label: { en: Lost, tr: Kayıp } }\n',
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.objects[0]!.workflow).toEqual({
      field: 'status',
      initial: 'draft',
      final: ['done', 'lost'],
      transitions: [
        {
          name: 'open',
          label: { en: 'Open' },
          from: ['draft'],
          to: 'open',
          roles: ['clerk'],
          require: ['lines', 'total'],
        },
        {
          name: 'close',
          label: { en: 'Close' },
          from: ['open'],
          to: 'done',
          roles: ['boss'],
          if: 'total > 0',
          set: { owner: '$user', closed_at: 'now()' },
          hook: 'on_close',
        },
        {
          name: 'lose',
          label: { en: 'Lost', tr: 'Kayıp' },
          from: ['draft', 'open'],
          to: 'lost',
          roles: ['clerk'],
        },
      ],
    });
  });

  it('WF001 unknown state, WF002 unreachable state, WF003 leaving a final state', () => {
    expect(
      diags(
        '  field: status\n  final: [done, gone]\n  transitions:\n' +
          '    open: { from: draft, to: opne }\n' +
          '    reopen: { from: done, to: draft }\n',
      ),
    ).toEqual([
      "objects/doc.yaml:3 WF002 state 'open' cannot be reached from 'draft'\n  hint: add a transition with 'to: open', or remove the option",
      "objects/doc.yaml:3 WF002 state 'done' cannot be reached from 'draft'\n  hint: add a transition with 'to: done', or remove the option",
      "objects/doc.yaml:3 WF002 state 'lost' cannot be reached from 'draft'\n  hint: add a transition with 'to: lost', or remove the option",
      "objects/doc.yaml:13 WF001 'gone' in final is not an option of status\n  hint: did you mean 'done'?",
      "objects/doc.yaml:15 WF001 'opne' in open.to is not an option of status\n  hint: did you mean 'open'?",
      "objects/doc.yaml:16 WF003 'done' is a final state; 'reopen' cannot leave it\n  hint: remove 'done' from final or from this transition",
    ]);
  });

  it('WF004 roles, WF005 fields, expression and hook errors', () => {
    const out = diags(
      '  field: status\n  transitions:\n' +
        '    go: { from: draft, to: open, roles: [bos], require: [totl] }\n' +
        '    end: { from: open, to: done, if: total + 1, set: { lines: "1", total: "\'x\'", status: "\'done\'" }, hook: nope }\n' +
        '    lose: { from: [draft, open], to: lost, set: { owner: $usr } }\n',
    );
    expect(out.map((l) => l.split('\n')[0])).toEqual([
      "objects/doc.yaml:14 WF004 role 'bos' has no permission on doc",
      "objects/doc.yaml:14 WF005 'totl' is not a field of doc",
      "objects/doc.yaml:15 EX004 gives number, but 'if' needs bool (col 1)",
      'objects/doc.yaml:15 WF005 a table field cannot be set',
      "objects/doc.yaml:15 EX004 gives string, but 'total' (decimal) needs number (col 1)",
      "objects/doc.yaml:15 WF005 'status' is the workflow field; use 'to'",
      "objects/doc.yaml:15 HK001 hook 'nope' is not exported by hooks/doc.ts or hooks/_shared.ts",
      "objects/doc.yaml:16 EX002 unknown field '$usr' (col 1)",
    ]);
  });

  it('WF004 without updaters, WF006 not readonly, WF007 not a select', () => {
    const noUpdate = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/doc.yaml',
        text: `object: doc\nfields:\n${STATUS}  kind: text\npermissions:\n  boss: [read]\nworkflow:\n  field: status\n  transitions:\n    go: { from: draft, to: open }\n    a: { from: open, to: done, roles: [boss] }\n    b: { from: open, to: lost, roles: [boss] }\n`,
      },
    ]);
    expect(noUpdate.diagnostics.map((d) => `${d.line} ${d.code}`)).toEqual(['10 WF004']);
    const writable = load(
      '  field: status\n  transitions: {}\n'.replace('{}', '{ a: { from: draft, to: open } }'),
    ).diagnostics;
    expect(writable.map((d) => d.code)).toEqual(['WF002', 'WF002']);
    expect(diags('  field: kind\n  transitions: {}\n', '').map((l) => l.split('\n')[0])).toEqual([
      "objects/doc.yaml:12 WF007 field 'kind' not found",
    ]);
    expect(diags('  field: total\n  transitions: {}\n').map((l) => l.split('\n')[0])).toEqual([
      "objects/doc.yaml:12 WF007 'total' is decimal, not select",
    ]);
    const rw = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/doc.yaml',
        text: 'object: doc\nfields:\n  status: { type: select, options: [a, b] }\npermissions:\n  c: all\nworkflow:\n  field: status\n  transitions:\n    go: { from: a, to: b }\n',
      },
    ]);
    expect(rw.diagnostics.map((d) => `${d.line} ${d.code}`)).toEqual(['3 WF006']);
  });

  it('SD053 of keeping times', () => {
    const check = (keep: string, more = '') =>
      loadSpec([
        { path: 'app.yaml', text: 'app: x\n' },
        {
          path: 'objects/doc.yaml',
          text: `object: doc\nkeep: ${keep}\nfields:\n  closed: {type: date}\n  name: {type: text${more}}\n`,
        },
      ]);
    const codes = (keep: string, more?: string) =>
      check(keep, more).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
    const ok = check('{after: closed, for: 2 years, then: erase}', ', personal: true');
    expect(ok.model?.objects[0]?.keep).toEqual({ after: 'closed', for: '2 years', then: 'erase' });
    expect(codes('{after: created_at, for: 1 day, then: delete, where: name=x}')).toEqual([]);
    expect(codes('{after: name, for: 90 days, then: erase, where: name=$user}')).toEqual([
      "2 SD053 'name' is not a date field of doc",
      '2 SD053 doc has no personal fields to erase',
      '2 SD053 nobody is signed in when the time is over',
    ]);
    for (const bad of ['2 weeks', '0 days', '5'])
      expect(codes(`{after: closed, for: ${bad}, then: delete}`)).toHaveLength(1);
  });

  it('SD058 warns about names two records can get', () => {
    const say = (naming: string, more = '') =>
      (
        loadSpec([
          { path: 'app.yaml', text: 'app: x\n' },
          {
            path: 'objects/a.yaml',
            text: `object: a\nnaming: '${naming}'\nfields: { city: { type: text${more} } }\n`,
          },
        ]).warnings ?? []
      ).map((w) => `${w.line} ${w.code} ${w.message}`);
    expect(say('X-{city}')).toEqual([
      "2 SD058 two records can get the same name from 'X-{city}'; the second one is refused",
    ]);
    expect(say('{YYYY}')).toHaveLength(1);
    expect(say('X-{city}-{##}')).toEqual([]);
    expect(say('X-{city}', ', unique: true')).toEqual([]);
  });

  it('SD052 warns about copies of personal data that are not marked', () => {
    const doc = (more: string) => `object: doc
naming: 'D-{email}-{#}'
fields:
  person: {type: link, to: person}
  email: {type: text, required: true, personal: true}
  copy: {type: text, fetch: person.name${more}}
  city: {type: text, fetch: person.city}
  born: {type: date, personal: true}
  adult: {type: bool, computed: 'born < today()'${more}}
  rows: {type: table, fields: {fee: {type: int, personal: true}, two: {type: int, computed: 'fee * 2'${more}}}}
`;
    const check = (more: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: x\n' },
        {
          path: 'objects/person.yaml',
          text: 'object: person\nfields:\n  name: {type: text, personal: true}\n  city: {type: text}\n',
        },
        { path: 'objects/doc.yaml', text: doc(more) },
      ]);
    const r = check('');
    expect(r.diagnostics).toEqual([]);
    expect(r.warnings?.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      "2 SD052 the record name holds personal data ('email')",
      "6 SD052 'copy' copies personal data ('person.name')",
      "9 SD052 'adult' is computed from personal data ('born')",
      "10 SD052 'two' is computed from personal data ('fee')",
    ]);
    expect(check(', personal: true').warnings).toHaveLength(1);
  });

  it('SD051, SD047, WF008 and WF009 of reminders', () => {
    const doc = (reminders: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: x\n' },
        {
          path: 'objects/doc.yaml',
          text: `object: doc\nfields:\n  title: text\n  ends: date\n  owner: { type: link, to: user }\npermissions:\n  boss: all\nreminders:\n${reminders}`,
        },
      ]);
    const r = doc(
      '  a: { date: end, before: 3, notify: [{ to: bos, title: "{titel}" }] }\n' +
        '  b: { date: ends, before: 3, after: 1, notify: [{ to: boss, title: x }] }\n' +
        '  c: { date: ends, notify: [{ to: owner, title: x }] }\n' +
        '  d: { date: ends, after: 0, where: owner=$user, notify: [{ to: $creator, title: x }] }\n' +
        '  e: { date: ends, after: 0, where: "title[like]=a", notify: [{ to: boss, title: x }] }\n',
    );
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      "9 SD051 'end' is not a date field of doc",
      "9 WF008 'bos' is not a role, a user link field or $creator",
      "9 WF009 '{titel}' is not a field of doc",
      "10 SD051 reminder 'b' needs one of before and after",
      "11 SD051 reminder 'c' needs one of before and after",
      '12 SD051 nobody is signed in when reminders are sent',
      "13 SD047 a row rule cannot use [like] on text field 'title'",
    ]);
    const ok = doc('  a: { date: ends, before: 3, notify: [{ to: boss, title: "{title}" }] }\n');
    expect(ok.model!.objects[0]!.reminders).toEqual([
      { name: 'a', date: 'ends', before: 3, notify: [{ to: 'boss', title: { en: '{title}' } }] },
    ]);
  });

  it('WF010 and WF004 of amend; its defaults are the final states and who may create', () => {
    const wf = (amend: string) =>
      `  field: status\n  amend: ${amend}\n  transitions:\n` +
      '    open: { from: draft, to: open }\n' +
      '    close: { from: open, to: done }\n' +
      '    lose: { from: [draft, open], to: lost }\n';
    expect(diags(wf('{ from: [draft, opn], roles: [bos] }')).map((l) => l.split('\n')[0])).toEqual([
      "objects/doc.yaml:13 WF010 a record in 'draft' is still open: change it instead",
      "objects/doc.yaml:13 WF001 'opn' in amend.from is not an option of status",
      "objects/doc.yaml:13 WF004 role 'bos' may not create doc",
    ]);
    const ok = load(wf('{}'));
    expect(ok.diagnostics).toEqual([]);
    expect(ok.model!.objects[0]!.workflow!.amend!.from).toEqual(['done', 'lost']);
    const taken = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/doc.yaml',
        text: `object: doc\nfields:\n${STATUS}  amends: text\npermissions:\n  boss: all\nworkflow:\n${wf('{}')}`,
      },
    ]);
    expect(taken.diagnostics.map((d) => d.code)).toEqual(['WF010']);
  });

  it('WF008 notification target, WF009 title placeholder; notify is kept', () => {
    const wf =
      '  field: status\n  transitions:\n' +
      '    open: { from: draft, to: open, notify: [{ to: boss, title: "{record_name} {total} open" }, { to: owner, title: x }] }\n' +
      '    close: { from: open, to: done, notify: [{ to: $creator, title: done }] }\n' +
      '    lose: { from: [draft, open], to: lost, notify: [{ to: bos, title: "{totl} lost" }] }\n';
    expect(diags(wf).map((l) => l.split('\n')[0])).toEqual([
      "objects/doc.yaml:16 WF008 'bos' is not a role, a user link field or $creator",
      "objects/doc.yaml:16 WF009 '{totl}' is not a field of doc",
    ]);
    const ok = load(wf.replace('{ to: bos, title: "{totl} lost" }', '{ to: owner, title: lost }'));
    expect(ok.diagnostics).toEqual([]);
    expect(ok.model!.objects[0]!.workflow!.transitions[0]!.notify).toEqual([
      { to: 'boss', title: { en: '{record_name} {total} open' } },
      { to: 'owner', title: { en: 'x' } },
    ]);
    // One text for each language (D-370): each is checked where it stands.
    const both = wf.replace('"{totl} lost"', '{ en: "{total} lost", tr: "{totl} gitti" }');
    expect(diags(both).map((l) => l.split('\n')[0])[1]).toBe(
      "objects/doc.yaml:16 WF009 '{totl}' is not a field of doc",
    );
  });
});

describe('jobs', () => {
  const load = (jobs: string, files: Record<string, string> = {}) =>
    loadSpec([
      { path: 'app.yaml', text: `app: x\njobs:\n${jobs}` },
      ...Object.entries(files).map(([n, text]) => ({ path: `hooks/${n}.ts`, text })),
    ]);

  it('keeps jobs in spec order with defaults', () => {
    const r = load(
      '  nightly: { cron: "0 2 * * *", hook: tidy }\n  hourly: { cron: "0 * * * *", hook: ping, label: Ping }\n',
      {
        _jobs: 'export async function tidy(ctx) {}\n',
        _shared: 'export const ping = () => {};\n',
      },
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.app.jobs).toEqual([
      {
        name: 'nightly',
        label: { en: 'Nightly' },
        cron: '0 2 * * *',
        hook: 'tidy',
        tenant: 'each',
      },
      { name: 'hourly', label: { en: 'Ping' }, cron: '0 * * * *', hook: 'ping', tenant: 'each' },
    ]);
  });

  it('JB001 cron syntax, JB002 missing hook', () => {
    const r = load('  a: { cron: "0 25 * * *", hook: tidy }\n  b: { cron: daily, hook: tdy }\n', {
      _jobs: 'export function tidy() {}\n',
    });
    expect(r.diagnostics.map(formatDiagnostic)).toEqual([
      "app.yaml:3 JB001 hour '25' is outside 0-23\n  hint: use 5 fields: minute hour day month weekday, e.g. '0 6 * * *'",
      "app.yaml:4 JB001 cron needs 5 fields (minute hour day month weekday), got 1\n  hint: use 5 fields: minute hour day month weekday, e.g. '0 6 * * *'",
      "app.yaml:4 JB002 hook 'tdy' is not exported by hooks/_jobs.ts or hooks/_shared.ts\n  hint: did you mean 'tidy'?",
    ]);
  });
});

describe('webhooks (faz-11/02)', () => {
  const task = {
    path: 'objects/task.yaml',
    text: [
      'object: task',
      'fields:',
      '  title: text',
      '  status: { type: select, options: [open, done], readonly: true }',
      'permissions:',
      '  user: all',
      'workflow:',
      '  field: status',
      '  transitions:',
      '    finish: { from: open, to: done }',
      '',
    ].join('\n'),
  };
  it('reads webhooks into the model', () => {
    const r = loadSpec([
      {
        path: 'app.yaml',
        text: [
          'app: x',
          'webhooks:',
          '  sync: { url: "${SYNC_URL}/in", on: [task.finish, task.insert], secret_env: SYNC_SECRET }',
          '  audit: { url: https://audit.example.com, on: [task.delete] }',
          '',
        ].join('\n'),
      },
      task,
    ]);
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.app.webhooks).toEqual([
      { name: 'audit', url: 'https://audit.example.com', on: ['task.delete'] },
      {
        name: 'sync',
        url: '${SYNC_URL}/in',
        on: ['task.finish', 'task.insert'],
        secretEnv: 'SYNC_SECRET',
      },
    ]);
  });
  it('reports unknown objects and events', () => {
    const r = loadSpec([
      {
        path: 'app.yaml',
        text: 'app: x\nwebhooks:\n  sync: { url: "https://h.example.com", on: [tsk.insert, task.approve] }\n',
      },
      task,
    ]);
    expect(r.diagnostics.map((d) => formatDiagnostic(d).split('\n'))).toEqual([
      ["app.yaml:3 WH001 unknown object 'tsk' in 'tsk.insert'", "  hint: did you mean 'task'?"],
      [
        "app.yaml:3 WH001 unknown event 'approve' of task",
        '  hint: events of task: insert, update, delete, restore, finish',
      ],
    ]);
  });
});

describe('theme (faz-12/01)', () => {
  const task = { path: 'objects/task.yaml', text: 'object: task\nfields:\n  title: text\n' };
  const load = (theme: string) =>
    loadSpec([{ path: 'app.yaml', text: `app: x\ntheme:\n${theme}` }, task]);
  it('keeps the theme as written', () => {
    const r = load('  accent: teal\n  neutral: slate\n  radius: large\n  logo: assets/logo.svg\n');
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.app.theme).toEqual({
      accent: 'teal',
      neutral: 'slate',
      radius: 'large',
      logo: 'assets/logo.svg',
    });
  });
  it('says who keeps the details of an organisation', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: shop\ncompany:\n  name: Acme\n  tax_no: 12\n' },
      { path: 'objects/task.yaml', text: 'object: task\nfields:\n  title: text\n' },
    ]);
    expect(r.diagnostics.map((d) => [d.code, d.hint])).toEqual([
      ['SD010', expect.stringMatching(/admin .* \/admin\/organisation.*\{company\.tax_no\}/)],
    ]);
  });
  it('reports bad colors, low contrast and unknown keys', () => {
    const lines = (t: string) => load(t).diagnostics.map((d) => formatDiagnostic(d).split('\n')[0]);
    expect(lines('  accent: tael\n')).toEqual(["app.yaml:3 TH001 'tael' is not a color"]);
    expect(load('  accent: tael\n').diagnostics[0]!.hint).toBe("did you mean 'teal'?");
    const low = load("  accent: '#f2c94c'\n").diagnostics;
    expect(low.map((d) => d.code)).toEqual(['TH002']);
    expect(low[0]!.message).toMatch(/contrast 1\.\d\d:1 against #[0-9a-f]{6} \(needs 4\.5\)/);
    expect(low[0]!.hint).toMatch(/^use '#[0-9a-f]{6}' \(same hue, passes AA\)$/);
    expect(lines('  colour: red\n')[0]).toMatch(/^app\.yaml:3 SD010 unknown key 'colour'/);
    expect(lines('  radius: huge\n')[0]).toMatch(/^app\.yaml:3 SD013/);
  });
});

describe('page layout (faz-12/02)', () => {
  const task = { path: 'objects/task.yaml', text: 'object: task\nfields:\n  title: text\n' };
  const load = (page: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      task,
      { path: 'views/_app.yaml', text: `pages:\n  home:\n    type: dashboard\n${page}` },
    ]);
  it('reads columns, header, spans, sections and tabs', () => {
    const r = load(
      [
        '    columns: 3',
        '    header: { subtitle: Hi, band: true, actions: [{ label: New, to: /task/new }] }',
        '    blocks:',
        '      - kpi: { object: task, measure: count, span_md: 2 }',
        '      - chart: { object: task, chart: bar, group: title, card: false }',
        '      - section:',
        '          label: More',
        '          columns: 2',
        '          collapsed: true',
        '          blocks: [{ list: { object: task, span: 2 } }]',
        '      - tabs:',
        '          - { label: A, blocks: [{ list: { object: task } }] }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics).toEqual([]);
    const page = r.model!.pages![0]!;
    expect(page.columns).toBe(3);
    expect(page.header).toEqual({
      subtitle: { en: 'Hi' },
      band: true,
      actions: [{ label: { en: 'New' }, to: '/task/new' }],
    });
    const [kpi, chart, section, tabs] = page.blocks;
    expect([kpi!.span, kpi!.spanMd, chart!.span, chart!.card]).toEqual([1, 2, 2, false]);
    expect(section).toMatchObject({
      kind: 'section',
      span: 3,
      columns: 2,
      collapsible: true,
      collapsed: true,
      blocks: [{ kind: 'list', span: 2, spanMd: 2 }],
    });
    expect(tabs).toMatchObject({ kind: 'tabs', span: 3, tabs: [{ label: { en: 'A' } }] });
  });
  it('reports wide spans, empty groups, nesting and unknown keys', () => {
    const codes = (page: string) =>
      load(page).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
    expect(
      codes(
        [
          '    columns: 2',
          '    blocks:',
          '      - list: { object: task, span: 3 }',
          '      - section: { blocks: [] }',
          '      - tabs: [{ label: A, blocks: [] }]',
          '      - section: { blocks: [{ tabs: [{ label: B, blocks: [{ list: { object: task } }] }] }] }',
          '',
        ].join('\n'),
      ),
    ).toEqual([
      '6 VW012 span 3 is wider than the 2 columns',
      '7 VW013 empty section',
      '8 VW013 empty tab',
      '9 VW014 tabs inside a section or tab',
    ]);
    expect(
      codes(
        '    blocks:\n      - list: { object: task, sort: "-titel" }\n      - list: { object: task, sort: title }\n',
      ).map((d) => d.replace(/^\d+ /, '')),
    ).toEqual(["VW004 unknown sort field 'titel'"]);
    expect(codes('    grid: 2\n    blocks: [{ list: { object: task } }]\n')[0]).toMatch(
      /^4 SD010 unknown key 'grid'/,
    );
  });
});

describe('data blocks (faz-12/03a)', () => {
  const task = {
    path: 'objects/task.yaml',
    text: 'object: task\nfields:\n  title: text\n  due: date\n  hours: decimal\n  done: bool\n',
  };
  const load = (blocks: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      task,
      {
        path: 'views/_app.yaml',
        text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks}`,
      },
    ]);
  it('reads timeline, progress and compare', () => {
    const r = load(
      [
        '      - timeline: { object: task, date: due, fields: [hours], limit: 5 }',
        '      - progress: { object: task, measure: count, filter: done=true, goal: count }',
        '      - progress: { object: task, measure: "sum:hours", goal: 40 }',
        '      - compare: { object: task, date: due, group: done }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.pages![0]!.blocks).toMatchObject([
      { kind: 'timeline', span: 2, date: 'due', fields: ['hours'], limit: 5 },
      { kind: 'progress', span: 1, measure: 'count', goal: 'count', filter: 'done=true' },
      { kind: 'progress', measure: 'sum:hours', goal: 40 },
      { kind: 'compare', span: 2, measure: 'count', period: 'month', group: 'done' },
    ]);
  });
  it('checks dates, groups, measures and the goal filter', () => {
    const r = load(
      [
        '      - timeline: { object: task, date: title, fields: [hrs] }',
        '      - progress: { object: task, measure: "sum:title", goal: 3, goal_filter: done=true }',
        '      - compare: { object: task, date: due, group: hours }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      "5 VW003 'title' is text; timeline needs a date field",
      "5 VW002 unknown field 'hrs'",
      expect.stringMatching(/^6 VW00\d .*title/),
      '6 VW004 goal_filter needs a measure goal',
      "7 VW003 'hours' is decimal; compare groups by a select, link or bool field",
    ]);
  });
  it('reads the activity block (faz-15/03b)', () => {
    const r = load('      - activity: { object: task, limit: 5, span: 1 }\n');
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.pages![0]!.blocks).toEqual([
      { kind: 'activity', span: 1, spanMd: 1, object: 'task', limit: 5 },
    ]);
    const bad = load('      - activity: { object: tsk, filter: done=true }\n');
    expect(bad.diagnostics.map((d) => d.code)).toEqual(['VW001', 'SD010']);
    expect(load('      - activity: { object: tsk }\n').diagnostics[0]!.code).toBe('VW001');
  });
});

describe('picture blocks (faz-12/03b)', () => {
  const load = (blocks: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: 'object: task\nfields:\n  title: text\n  photo: { type: attachment, accept: [image/*] }\n',
      },
      {
        path: 'views/_app.yaml',
        text: `pages:\n  home:\n    type: dashboard\n    columns: 3\n    blocks:\n${blocks}`,
      },
    ]);
  it('reads assets and attachment fields', () => {
    const r = load(
      [
        '      - image: { src: assets/a.svg, alt: Cover, to: /task, height: large }',
        '      - image: { object: task, field: photo, filter: title=x }',
        '      - gallery: { images: [{ src: assets/b.png, to: /p/home }] }',
        '      - gallery: { object: task, field: photo, fit: contain }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.pages![0]!.blocks).toMatchObject([
      { kind: 'image', span: 2, src: 'assets/a.svg', fit: 'cover', height: 'large', to: '/task' },
      { kind: 'image', object: 'task', field: 'photo', filter: 'title=x', height: 'medium' },
      { kind: 'gallery', span: 3, images: [{ src: 'assets/b.png', to: '/p/home' }] },
      { kind: 'gallery', object: 'task', field: 'photo', limit: 8, fit: 'contain' },
    ]);
  });
  it('needs one source, an attachment field and known links', () => {
    const r = load(
      [
        '      - image: { src: assets/a.svg, object: task, field: photo }',
        '      - gallery: { label: x }',
        '      - image: { object: task }',
        '      - gallery: { images: [{ src: assets/a.svg }], limit: 3 }',
        '      - image: { object: task, field: title, to: /nope }',
        '      - image: { src: logo.svg }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      '6 VW015 image needs src or object and field, not both',
      '7 VW015 gallery needs images or object and field, not neither',
      '8 VW015 object and field go together',
      '9 VW015 limit goes with object and field',
      "10 VW003 'title' is text; image needs an attachment field",
      "10 VW006 unknown link target '/nope'",
      "11 SD012 'src' has invalid format 'logo.svg'",
    ]);
  });
});

describe('record block (faz-12/03c)', () => {
  const load = (blocks: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/task.yaml',
        text: 'object: task\nfields:\n  title: { type: text, required: true }\n  due: date\n  photo: attachment\n  steps: { type: table, fields: { what: text } }\n',
      },
      {
        path: 'views/_app.yaml',
        text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks}`,
      },
    ]);
  it('reads a picked record and a quick-entry form', () => {
    const r = load(
      [
        '      - record: { object: task, filter: "due[null]=false", sort: -due, mine: true, fields: [title, due], history: 3 }',
        '      - record: { object: task, id: abc }',
        '      - record: { object: task, form: true, fields: [title, due] }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.pages![0]!.blocks).toMatchObject([
      { kind: 'record', span: 2, filter: 'due[null]=false', sort: '-due', mine: true, history: 3 },
      { kind: 'record', id: 'abc' },
      { kind: 'record', form: true, fields: ['title', 'due'] },
    ]);
  });
  it('needs one way to pick and fields it can show', () => {
    const r = load(
      [
        '      - record: { object: task }',
        '      - record: { object: task, id: abc, mine: true }',
        '      - record: { object: task, form: true, history: 2 }',
        '      - record: { object: task, mine: true, fields: [steps, nope] }',
        '      - record: { object: task, form: true, fields: [photo] }',
        '      - record: { object: task, sort: -size }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      '5 VW016 record needs id, filter, sort or mine: true',
      '6 VW016 record has an id; mine does not apply',
      '7 VW016 history does not go with form: true',
      "8 VW003 'steps' is table; a record block cannot show it",
      "8 VW002 unknown field 'nope'",
      "9 VW003 'photo' is attachment; a quick-entry form cannot show it",
      expect.stringMatching(/^10 VW00\d .*size/),
    ]);
  });
});

describe('component blocks (faz-12/04a)', () => {
  const comp = (text: string) => ({ path: 'components/steps.ts', text });
  const good = [
    "export const props = { object: 'object', field: 'string', skip: 'string[]?', size: 'number?' } as const;",
    'export function data(p) { return { object: p.object }; }',
    'export function text() { return "x"; }',
  ].join('\n');
  const load = (blocks: string, files = [comp(good), { path: 'components/steps.tsx', text: '' }]) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      { path: 'objects/task.yaml', text: 'object: task\nfields:\n  title: text\n' },
      ...files,
      {
        path: 'views/_app.yaml',
        text: `pages:\n  home:\n    type: dashboard\n    blocks:\n${blocks}`,
      },
    ]);
  it('reads components and checks block props', () => {
    const r = load(
      '      - component: { name: steps, props: { object: task, field: title, size: 3 }, span: 4 }\n',
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.components).toEqual([
      {
        name: 'steps',
        props: {
          object: { type: 'object', optional: false },
          field: { type: 'string', optional: false },
          skip: { type: 'string[]', optional: true },
          size: { type: 'number', optional: true },
        },
        data: true,
        view: true,
      },
    ]);
    expect(r.model!.pages![0]!.blocks[0]).toEqual({
      kind: 'component',
      span: 4,
      spanMd: 2,
      name: 'steps',
      props: { object: 'task', field: 'title', size: 3 },
    });
  });
  it('reports unknown components and wrong props', () => {
    const r = load(
      [
        '      - component: { name: step }',
        '      - component: { name: steps, props: { object: nope, size: "3", color: red } }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      "5 CM001 unknown component 'step'",
      "6 CM003 missing prop 'field' (string)",
      "6 CM003 unknown object 'nope' in prop 'object'",
      "6 CM003 prop 'size' must be number",
      "6 CM003 unknown prop 'color'; props: object, field, skip, size",
    ]);
  });
  it('finds signals a component names that are not there (D-332)', () => {
    const app = (signals: string) => [
      { path: 'app.yaml', text: `app: a\nroles: [r]\n${signals}` },
      comp(good),
      {
        path: 'components/steps.tsx',
        text: "// useSignal('old')\nconst a = useSignal('heat');\nconst b = useSignal( \"haet\", key);\n",
      },
      {
        path: 'components/wall.ts',
        text: "export const props = {};\nexport const signals = () => [{ signal: 'speed' }];\nexport const text = () => '';\n",
      },
    ];
    const said = (signals: string) =>
      loadSpec(app(signals)).diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`);
    expect(said('signals: { heat: { type: int, read: [r], write: [r] } }\n')).toEqual([
      "components/steps.tsx:3 SG001 unknown signal 'haet'",
      "components/wall.ts:2 SG001 unknown signal 'speed'",
    ]);
    expect(said('')).toHaveLength(3);
  });
  it('reads which field types a widget edits, and checks the field against them (D-324)', () => {
    const widget = (edits: string, type: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
        {
          path: 'objects/x.yaml',
          text: `object: x\nfields:\n  f: { type: ${type}, widget: w }\npermissions: { r: all }\n`,
        },
        {
          path: 'components/w.ts',
          text: `export const props = { value: 'string?' };\n${edits}\nexport function text() { return ''; }\n`,
        },
      ]);
    const said = (r: ReturnType<typeof widget>) =>
      r.diagnostics.map((d) => `${d.code} ${d.message}`);
    const both = 'export const edits = [\'text\', "int"] as const;';
    expect(widget(both, 'int').model!.components![0]!.edits).toEqual(['text', 'int']);
    expect(widget('', 'int').model!.components![0]).not.toHaveProperty('edits');
    expect(said(widget(both, 'date'))).toEqual(["CM004 component 'w' edits text/int, not date"]);
    expect(said(widget(both, 'date, readonly: true'))).toEqual([]);
    expect(said(widget("export const edits = ['table'];", 'int'))[0]).toMatch(
      /^CM002 edits names 'table'; it can be text, /,
    );
    expect(said(widget('export const edits = TYPES;', 'int'))[0]).toMatch(
      /^CM002 edits is not a list of field types/,
    );
  });

  it('reports broken component files', () => {
    const r = load('      - text: hi\n', [
      { path: 'components/a.ts', text: 'export const props = {};\n' },
      {
        path: 'components/b.ts',
        text: "export const props = { n: 'int' };\nexport function text() {}\n",
      },
      { path: 'components/c.tsx', text: '' },
    ]);
    expect(r.diagnostics.map((d) => `${d.file} ${d.line} ${d.code} ${d.message}`)).toEqual([
      "components/a.ts 1 CM002 component 'a' does not export text",
      "components/b.ts 1 CM002 prop 'n' has unknown type 'int'; it can be string, number, boolean, object, string[], with ? when optional",
      "components/c.tsx 1 CM002 component 'c' has a view but no components/c.ts",
    ]);
  });
});

describe('field widgets (faz-12/04b)', () => {
  const load = (fields: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      { path: 'objects/task.yaml', text: `object: task\nfields:\n${fields}` },
      {
        path: 'components/steps.ts',
        text: "export const props = { value: 'string?' };\nexport function text() { return ''; }\n",
      },
      {
        path: 'components/chart.ts',
        text: "export const props = { object: 'object' };\nexport function text() { return ''; }\n",
      },
      {
        path: 'components/needy.ts',
        text: "export const props = { value: 'string?', size: 'number' };\nexport function text() { return ''; }\n",
      },
    ]);
  it('keeps the widget of a field', () => {
    const r = load('  state: { type: select, options: [a, b], widget: steps }\n');
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.objects[0]!.fields[0]).toMatchObject({ name: 'state', widget: 'steps' });
  });
  it('needs a widget component on a top-level field', () => {
    const r = load(
      [
        '  a: { type: text, widget: step }',
        '  b: { type: text, widget: chart }',
        '  c: { type: text, widget: needy }',
        '  d: { type: table, fields: { x: { type: text, widget: steps } } }',
        '',
      ].join('\n'),
    );
    expect(r.diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`)).toEqual([
      "3 CM001 unknown component 'step'",
      "4 CM004 component 'chart' is not a widget: its props have no value",
      "5 CM004 component 'needy' needs prop 'size', which a widget cannot give",
      '6 CM004 widgets show top-level fields only',
    ]);
  });
});

describe('a view file without its keys (faz-17/05)', () => {
  const at = (text: string) =>
    loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      { path: 'objects/book.yaml', text: 'object: book\nfields: { t: text }\n' },
      { path: 'views/book.yaml', text },
    ]).diagnostics.map((d) => `${d.file} ${d.code} ${d.message}`);

  it('asks for views and object, not for fields', () => {
    expect(at('object: book\nlist:\n  columns: [t]\n')).toEqual([
      "views/book.yaml SD011 missing required key 'views'",
    ]);
    expect(at('list:\n  columns: [t]\n')).toEqual([
      "views/book.yaml SD011 missing required key 'object'",
    ]);
  });
});

describe('shapes agents get wrong (faz-17/05)', () => {
  it('reads object beside extend as an extension: one error', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      { path: 'objects/book.yaml', text: 'object: book\nfields: { t: text }\n' },
      { path: 'objects/more.yaml', text: 'object: book\nextend: book\nfields: { u: text }\n' },
    ]);
    expect(r.diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`)).toEqual([
      "objects/more.yaml:1 SD010 'object' cannot stand beside 'extend'",
    ]);
  });

  it('shows the shape of a form layout, once (faz-19/05)', () => {
    const at = (form: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
        { path: 'objects/book.yaml', text: 'object: book\nfields: { t: text, u: text }\n' },
        {
          path: 'views/book.yaml',
          text: `object: book\nviews:\n  form:\n    type: form\n    ${form}\n`,
        },
      ]).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}; ${d.hint}`);
    const shape = '[{ section: <label>, fields: [..] }]';
    expect(at('fields: [t, u]')).toEqual([
      `5 SD010 unknown key 'fields'; use layout: ${shape}, or leave it out: the form shows every field`,
    ]);
    expect(at('layout: [t, u]')).toEqual([`5 SD012 'layout' must be object, got string; ${shape}`]);
  });

  it('says where a sort goes that was written into a filter (faz-19/05)', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      { path: 'objects/book.yaml', text: 'object: book\nfields: { t: text }\n' },
      {
        path: 'views/book.yaml',
        text: 'object: book\nviews:\n  l: { type: list, columns: [t], filter: t=a&sort=t }\n',
      },
    ]);
    expect(r.diagnostics.map((d) => `${d.code} ${d.message}; ${d.hint}`)).toEqual([
      "VW004 unknown filter field 'sort'; a filter has no sort: write 'sort: -a,b' beside the filter, in a list view or list block",
    ]);
  });

  it('shows the shape of transitions', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
      {
        path: 'objects/job.yaml',
        text: 'object: job\nfields: { s: { type: select, options: [a, b], readonly: true } }\nworkflow:\n  field: s\n  transitions:\n    - { from: a, to: b }\n',
      },
    ]);
    expect(r.diagnostics.map((d) => `${d.code} ${d.hint}`)).toEqual([
      'SD012 <name>: { from: <state>, to: <state>, roles: [..] }',
    ]);
  });
});

it('IN003: languages nobody speaks there (faz-45/04)', () => {
  const said = (langs: string, tongue: string, texts: string, lang = 'lang: tongue') => {
    const r = loadSpec([
      { path: 'app.yaml', text: `app: a\nlanguages: [${langs}]\n` },
      {
        path: 'objects/c.yaml',
        text: `object: c
label: { en: C, tr: C, de: C }
fields:
  mail: { type: text, label: { en: M, tr: M, de: M } }
  tongue: { ${tongue}, label: { en: L, tr: L, de: L } }
permissions: { all: all }
emails:
  hi:
    on: create
    to: mail
    ${lang}
    subject: ${texts}
    text: ${texts}
`,
      },
    ]);
    return [...r.diagnostics, ...(r.warnings ?? [])]
      .filter((d) => d.code !== 'IN001' && d.code !== 'IN002')
      .map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`);
  };
  const three = 'type: select, options: [en, tr, de]';
  expect(said('en, tr', three, '{ en: a, tr: b, de: c }')).toEqual([]);
  expect(said('en, tr', three, '{ en: a, tr: b }')).toEqual([
    "objects/c.yaml:11 IN003 email 'hi' has no text in 'de', which 'tongue' may say: it goes out in 'en'",
  ]);
  expect(said('en', 'type: select, options: [en, tr]', '{ en: a, tr: b, de: c }')).toEqual([
    "objects/c.yaml:12 IN003 nobody gets email 'hi' in 'de': 'tongue' never says it",
  ]);
  expect(said('en', 'type: text', '{ en: a, fr: c }')).toEqual([]);
  expect(said('en', 'type: text', '{ en: a, fr: c }', 'print: p').join()).toContain('SD054');
  expect(said('en, de', three, '{ en: a, tr: b, de: c }')).toEqual([
    "app.yaml:2 IN003 the screens are in English and Turkish, not in 'de'; emails may be",
  ]);
});
