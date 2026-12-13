// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { addToMenu, parseFields } from './scaffold.js';

const UPDATE = process.env['UPDATE_GOLDEN'] === '1';
const GOLDEN = resolve(import.meta.dirname, '../fixtures/scaffold');
const root = mkdtempSync(join(tmpdir(), 'specdesk-scaffold-'));
const app = join(root, 'shop');
afterAll(() => rmSync(root, { recursive: true, force: true }));

function golden(path: string, as = path) {
  const got = readFileSync(join(app, path), 'utf8');
  const file = join(GOLDEN, as);
  if (UPDATE) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, got);
  }
  expect(got).toBe(readFileSync(file, 'utf8'));
}

describe('specdesk scaffold', () => {
  it('creates an app that checks, applies and renders', async () => {
    const r = await run(['scaffold', 'app', app, '--roles', 'clerk,manager']);
    expect(r.stdout.split('\n')[1]).toBe('ok shop: 1 objects, 2 fields');
    for (const p of ['app.yaml', 'views/_app.yaml', 'objects/note.yaml', 'package.json']) golden(p);
    expect((await run(['scaffold', 'app', app])).stderr).toMatch(/is not empty/);
  });

  it('adds objects with views and menu entries', async () => {
    await run([
      'scaffold',
      'object',
      app,
      'supplier',
      '--fields',
      'supplier_name:text!,email:text',
    ]);
    const r = await run([
      'scaffold',
      'object',
      app,
      'order',
      '--fields',
      'supplier:link>supplier!,qty:decimal,status:select=draft|sent,notes:longtext',
    ]);
    expect(r).toEqual({
      code: 0,
      stdout:
        'wrote objects/order.yaml, views/order.yaml, views/_app.yaml (menu)\nok shop: 3 objects, 8 fields, 2 views',
      stderr: '',
    });
    for (const p of ['objects/order.yaml', 'views/order.yaml']) golden(p);
    golden('views/_app.yaml', 'views/_app-after-objects.yaml');
    expect((await run(['scaffold', 'object', app, 'order', '--fields', 'a:text'])).stderr).toMatch(
      /already exists/,
    );

    const db = join(root, 'db');
    expect((await run(['db', 'apply', app, '--pglite', db])).code).toBe(0);
    const screen = await run(['render', '--text', app, '/order/new']);
    expect(screen.stdout).toMatch(/^\[form order new\]/);
    expect(screen.stdout).toContain('Supplier*:');
    expect(screen.stdout).toContain('Status: Draft');
  }, 60_000);

  it('reports bad field specs with positions', async () => {
    const r = await run([
      'scaffold',
      'object',
      app,
      'bad',
      '--fields',
      'qty:decimal,x:foo,y:link,id:text',
    ]);
    expect(r.code).toBe(1);
    expect(r.stdout.split('\n').filter((l) => !l.startsWith(' '))).toEqual([
      "--fields:2 SC001 unknown type 'foo' in 'x:foo'",
      "--fields:3 SC001 link needs a target in 'y:link'",
      "--fields:4 SC001 'id' is a platform field in 'id:text'",
    ]);
    expect((await run(['scaffold', 'object', app, 'Bad', '--fields', 'a:text'])).code).toBe(2);
    expect((await run(['scaffold'])).stdout).toMatch(/^usage: specdesk scaffold app/);
    expect(
      (await run(['scaffold', 'object', join(root, 'none'), 'x', '--fields', 'a:text'])).stderr,
    ).toMatch(/no app.yaml/);
  });

  it('parses the compact syntax', () => {
    expect(parseFields('a:select=x|y!,b:link>c')).toEqual([
      { name: 'a', type: 'select', required: true, options: ['x', 'y'] },
      { name: 'b', type: 'link', required: false, to: 'c' },
    ]);
    expect(addToMenu('# nav\nmenu:\n  - group: G\n    items: [a]\n', 'b')).toBe(
      '# nav\nmenu:\n  - group: G\n    items: [ a, b ]\n',
    );
    expect(addToMenu('pages: {}\n', 'b')).toBeUndefined();
  });
});
