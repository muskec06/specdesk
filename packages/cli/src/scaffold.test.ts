// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { addToMenu, parseFields, removeFromMenu } from './scaffold.js';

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
        'wrote objects/order.yaml, views/order.yaml, views/_app.yaml (menu: + order)\nok shop: 3 objects, 8 fields, 2 views',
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

  it('adds a workflow and hook stubs', async () => {
    const wf = await run(['scaffold', 'workflow', app, 'order', '--states', 'draft,sent']);
    expect(wf.stdout).toBe(
      'wrote objects/order.yaml (workflow on status)\n' +
        'named after their state: sent; better what one does: send:sent\nok shop: 3 objects, 8 fields, 2 views',
    );
    await run(['scaffold', 'hook', app, 'order', 'before_save', 'check_qty']);
    await run(['scaffold', 'hook', app, 'order', 'before_save', 'check_more']);
    const h = await run(['scaffold', 'hook', app, 'order', 'after_save', 'log_it']);
    expect(h.stdout).toMatch(
      /^wrote objects\/order.yaml \(hooks.after_save\), hooks\/order.ts\nok /,
    );
    // Again, or named in the object before the code exists: nothing is written twice.
    expect((await run(['scaffold', 'hook', app, 'order', 'after_save', 'log_it'])).stderr).toMatch(
      /order already has the after_save hook 'log_it'/,
    );
    const hooksFile = join(app, 'hooks/order.ts');
    const code = readFileSync(hooksFile, 'utf8');
    writeFileSync(hooksFile, code.slice(0, code.indexOf('\n/** after_save')));
    expect((await run(['scaffold', 'hook', app, 'order', 'after_save', 'log_it'])).stdout).toMatch(
      /^wrote hooks\/order.ts\nok /,
    );
    golden('objects/order.yaml', 'objects/order-after-logic.yaml');
    golden('hooks/order.ts', 'hooks/order.ts.txt');
    const cnew = await run([
      'scaffold',
      'object',
      app,
      'ticket',
      '--fields',
      'state:select=open|closed',
    ]);
    expect(cnew.code).toBe(0);
    expect(
      (
        await run([
          'scaffold',
          'workflow',
          app,
          'ticket',
          '--states',
          'open,closed',
          '--field',
          'state',
        ])
      ).code,
    ).toBe(0);
    // The orders of a bakery, from one line.
    await run(['scaffold', 'object', app, 'cake', '--fields', 'name:text!']);
    const drawn = await run([
      'scaffold',
      'workflow',
      app,
      'cake',
      '--states',
      'draft > send:sent > accept:accepted | decline:declined, accepted > deliver:delivered',
    ]);
    expect(drawn.stdout).toMatch(/^wrote objects\/cake.yaml \(workflow on status\)\nok /);
    expect(readFileSync(join(app, 'objects/cake.yaml'), 'utf8'))
      .toContain(`  final: [ declined, delivered ]
  transitions:
    send: { from: draft, to: sent }
    accept: { from: sent, to: accepted }
    decline: { from: sent, to: declined }
    deliver: { from: accepted, to: delivered }
`);
    const bad = [
      ['workflow', app, 'supplier', '--states', 'a > b, c > b:d'],
      ['workflow', app, 'supplier', '--states', 'a > b | b'],
      ['workflow', app, 'order', '--states', 'a,b'],
      ['workflow', app, 'order', '--states', 'a'],
      ['hook', app, 'order', 'before_save', 'check_qty'],
      ['hook', app, 'nope', 'before_save', 'x'],
      ['hook', app, 'order', 'on_save', 'x'],
    ].map(async (a) => (await run(['scaffold', ...a])).stderr.split('\n')[0]);
    expect(await Promise.all(bad)).toEqual([
      "cli --states: two transitions are called 'b'; name them: name:state",
      "cli --states: 'b' stands twice in 'b | b'",
      'cli --states: none of these states is in the workflow; it is: draft > sent:sent',
      'cli --states: a workflow needs two states',
      "cli order already has the before_save hook 'check_qty'",
      "cli no object 'nope' (objects/nope.yaml)",
      "cli unknown event 'on_save'; events: before_save, after_save, before_delete, after_delete, after_restore",
    ]);
  });

  it('draws a workflow again, and keeps what its steps have (faz-37/05)', async () => {
    const file = join(app, 'objects/parcel.yaml');
    const db = join(root, 'parcels');
    await run(['scaffold', 'object', app, 'parcel', '--fields', 'name:text!']);
    const flow = (...states: string[]) =>
      run(['scaffold', 'workflow', app, 'parcel', ...states.flatMap((s) => ['--states', s])]);
    expect((await flow()).stderr).toMatch(/needs --states/);
    await flow('open > ship:shipped > close:closed, open > drop:dropped');
    // Somebody goes on with it by hand.
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace(
          'ship: { from: open, to: shipped }',
          'ship: { from: open, to: shipped, roles: [clerk], if: "name != null" } # by van',
        )
        .replace(
          'close: { from: shipped, to: closed }',
          'close: { from: shipped, to: closed, roles: [manager], notify: [{ to: clerk, title: "{name} is done" }] }',
        ),
    );
    expect((await flow()).stdout).toBe(
      'parcel: open > ship:shipped | drop:dropped, shipped > close:closed',
    );
    expect((await run(['db', 'apply', app, '--pglite', db])).code).toBe(0);

    const more = await flow(
      'open > ship:shipped > arrive:arrived > close:closed, open > drop:dropped',
    );
    expect(more).toMatchObject({ code: 0, stderr: '' });
    expect(more.stdout.split('\n').slice(0, 3)).toEqual([
      'wrote objects/parcel.yaml (workflow on status)',
      'added: state arrived; step arrive: shipped -> arrived (no roles: for all who may change the record)',
      'changed: step close: arrived -> closed',
    ]);
    const less = await flow('open > ship:shipped > arrive:arrived > close:closed');
    expect(less.stdout.split('\n').slice(0, 3)).toEqual([
      'wrote objects/parcel.yaml (workflow on status)',
      'gone: step drop; state dropped',
      'db plan refuses while records are in a state that goes',
    ]);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain(
      'ship: { from: open, to: shipped, roles: [clerk], if: "name != null" } # by van',
    );
    expect(text).toMatch(
      /close: \{ from: arrived, to: closed, roles: \[ ?manager ?\], notify: \[ ?\{ to: clerk, title: "\{name\} is done" \} ?\] \}/,
    );
    expect(text).toMatch(/options: \[ ?open, shipped, arrived, closed ?\]/);
    expect(text).toMatch(/final: \[ ?closed ?\]/);
    const again = await flow('open > ship:shipped > arrive:arrived > close:closed');
    expect(again.stdout).toMatch(/^objects\/parcel.yaml has this workflow already\nok /);
    expect(
      (await run(['scaffold', 'workflow', app, 'parcel', '--states', 'open', '--field', 'x']))
        .stderr,
    ).toMatch(/is on 'status', not 'x'/);
    expect((await run(['db', 'plan', app, '--pglite', db])).stdout).toMatch(/~ rule parcel.status/);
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
    expect(parseFields('b>c!,d:link!>e,f:select!=x|y')).toEqual([
      { name: 'b', type: 'link', required: true, to: 'c' },
      { name: 'd', type: 'link', required: true, to: 'e' },
      { name: 'f', type: 'select', required: true, options: ['x', 'y'] },
    ]);
    expect(parseFields('a:select=x|y!,b:link>c')).toEqual([
      { name: 'a', type: 'select', required: true, options: ['x', 'y'] },
      { name: 'b', type: 'link', required: false, to: 'c' },
    ]);
    expect(addToMenu('# nav\nmenu:\n  - group: G\n    items: [a]\n', 'b')).toBe(
      '# nav\nmenu:\n  - group: G\n    items: [a, b]\n',
    );
    expect(addToMenu('pages: {}\n', 'b')).toBeUndefined();
    const two = '# nav\nmenu:\n  - group: G\n    items: [a, b]\n  - items: [c]\n';
    expect(removeFromMenu(two, 'b')).toBe(
      '# nav\nmenu:\n  - group: G\n    items: [a]\n  - items: [c]\n',
    );
    expect(removeFromMenu(two, 'c')).toBe('# nav\nmenu:\n  - group: G\n    items: [a, b]\n');
    expect(removeFromMenu('menu:\n  - items: [note]\n', 'note')).toBe('');
    expect(removeFromMenu(two, 'x')).toBeUndefined();
  });
});

describe('removeFromMenu', () => {
  it('drops the object from groups and hidden, and keeps the pages', () => {
    const pages = 'pages:\n  home: { type: page, blocks: [{ text: Hi }] }\n';
    expect(removeFromMenu(`menu:\n  - items: [note]\n${pages}`, 'note')).toBe(pages);
    expect(removeFromMenu('menu:\n  - items: [a]\nhidden: [note]\n', 'note')).toBe(
      'menu:\n  - items: [a]\n',
    );
    expect(removeFromMenu('menu:\n  - items: [note]\n', 'note')).toBe('');
    expect(removeFromMenu('menu:\n  - items: [a]\n', 'note')).toBeUndefined();
  });
});
