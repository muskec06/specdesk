// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatDiagnostic,
  loadSpec,
  loadSpecDir,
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
      const text = result.diagnostics.map(formatDiagnostic).join('\n');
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
      'purchase_order.form:form',
      'purchase_order.list:list',
      'purchase_order.plan:calendar',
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
      "app.yaml:2 SD010 unknown key 'foo'\n  hint: allowed: app, label, description, roles, currency",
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
      "objects/user.yaml:1 SD032 object name 'user' is a platform object\n  hint: rename it; the platform defines this name itself",
    ]);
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
    expect(loadSpec(files('actve=true&active[has]=1&x')).diagnostics.map(formatDiagnostic)).toEqual(
      [
        "objects/deal.yaml:3 SD044 'actve' is not a field of firm\n  hint: did you mean 'active'?",
        "objects/deal.yaml:3 SD044 unknown operator 'has'\n  hint: operators: eq, ne, gt, gte, lt, lte, in, like, null",
        "objects/deal.yaml:3 SD044 'x' is not field=value or field[op]=value\n  hint: operators: eq, ne, gt, gte, lt, lte, in, like, null",
      ],
    );
  });
});
