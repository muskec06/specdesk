// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { createMcpServer } from './mcp.js';
import { appFile, droppedKeys, hookSyntax, patchYaml } from './mcp-write.js';

const EXAMPLE = resolve(import.meta.dirname, '../../../examples/purchasing');
let dir: string;
let client: Client;

type Out = { content: { text: string }[]; isError?: boolean };
const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as Out;
  return { text: r.content.map((c) => c.text).join('\n'), error: r.isError === true };
};
const read = (p: string) => readFileSync(join(dir, p), 'utf8');

beforeAll(async () => {
  dir = join(mkdtempSync(join(tmpdir(), 'specdesk-mcp-')), 'app');
  for (const p of ['app.yaml', 'objects', 'views', 'hooks', 'components'])
    cpSync(join(EXAMPLE, p), join(dir, p), {
      recursive: true,
      filter: (f) => !f.endsWith('tsconfig.json'), // extends a path of the repo
    });
  const server = createMcpServer({ dir }, run, '0.0.0');
  client = new Client({ name: 'test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterAll(async () => {
  await client.close();
  rmSync(join(dir, '..'), { recursive: true, force: true });
});

const TAG = `object: tag
label: { en: Tag, tr: Etiket }
fields:
  tag_name: { type: text, label: { en: Name, tr: Ad }, required: true }
permissions:
  buyer: [read, create]
`;

describe('specdesk mcp (write tools)', () => {
  it('spec_write writes and returns check; dry_run writes nothing', async () => {
    const dry = await call('spec_write', { path: 'objects/tag.yaml', yaml: TAG, dry_run: true });
    expect(dry).toEqual({
      text: expect.stringMatching(/^dry run, nothing written\nok purchasing: 6 objects/),
      error: false,
    });
    expect(() => read('objects/tag.yaml')).toThrow();
    const r = await call('spec_write', { path: 'objects/tag.yaml', yaml: TAG });
    expect(r.text).toMatch(/^wrote objects\/tag.yaml\nok purchasing: 6 objects/);
    expect(read('objects/tag.yaml')).toBe(TAG);
  });

  it('a failing check still writes and reports the lines', async () => {
    const r = await call('spec_write', {
      path: 'objects/tag.yaml',
      yaml: TAG.replace('type: text', 'type: txt'),
    });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(/objects\/tag.yaml:4 SD\d{3} /);
    expect(read('objects/tag.yaml')).toContain('type: txt');
  });

  it('names errors of other files in one line, apart from its own (faz-29/04)', async () => {
    // The object of the last test is still broken.
    const r = await call('spec_write', {
      path: 'objects/box.yaml',
      yaml: TAG.replaceAll('tag', 'box'),
    });
    expect(r.text).toMatch(
      /^wrote objects\/box\.yaml\nin other files: objects\/tag\.yaml:4 SD\d{3} [^\n]+\n1 error in 1 file$/,
    );
    const own = await call('spec_write', {
      path: 'objects/box.yaml',
      yaml: TAG.replaceAll('tag', 'box').replace('type: text', 'type: txt'),
    });
    expect(own.text).toMatch(/objects\/box\.yaml:4 SD\d{3} [^\n]+\n {2}hint: /);
    expect(own.text.split('\n').at(-2)).toMatch(/^in other files: objects\/tag\.yaml:4 /);
    rmSync(join(dir, 'objects/box.yaml'));
  });

  it('spec_patch sets and removes keys, keeping comments', async () => {
    await call('spec_write', { path: 'objects/tag.yaml', yaml: `# tags for items\n${TAG}` });
    const r = await call('spec_patch', {
      path: 'objects/tag.yaml',
      ops: [
        { at: 'fields.tag_name.max_length', set: 40 },
        { at: 'permissions.buyer', set: ['read', 'create', 'update'] },
        { at: 'label.tr', remove: true },
      ],
    });
    expect(r.text).toMatch(
      /^added fields.tag_name.max_length\nreplaced permissions.buyer\nremoved label.tr\nwrote objects\/tag.yaml\n(?:.*\n)*ok /,
    );
    const out = read('objects/tag.yaml');
    expect(out).toMatch(/^# tags for items\n/);
    expect(out).toContain('max_length: 40');
    expect(out).toContain('update');
    expect(out).not.toContain('Etiket');
    const bad = await call('spec_patch', {
      path: 'objects/tag.yaml',
      ops: [{ at: 'nope.x', remove: true }],
    });
    expect(bad).toEqual({ text: expect.stringContaining("nothing at 'nope.x'"), error: true });
    const missing = await call('spec_patch', {
      path: 'objects/x.yaml',
      ops: [{ at: 'a', set: 1 }],
    });
    expect(missing.text).toContain('create it with spec_write');
  });

  it('spec_patch starts a views file that is not there yet (faz-20/06)', async () => {
    await call('spec_write', { path: 'objects/tag.yaml', yaml: TAG });
    const path = 'views/tag.yaml';
    const ops = [{ at: 'views.short', set: { type: 'list', columns: ['tag_name'] } }];
    await call('spec_patch', { path, ops, dry_run: true });
    expect(existsSync(join(dir, path))).toBe(false);
    const r = await call('spec_patch', { path, ops });
    expect(r.error).toBe(false);
    expect(read(path)).toMatch(/^object: tag\nviews:\n {2}short:/);
    await call('spec_write', { path, yaml: '' });
    expect(patchYaml('', [{ at: 'pages.a.type', set: 'page' }])).toBe(
      'pages:\n  a:\n    type: page\n',
    );
  });

  it('hook_write refuses syntax errors with lines, then checks exports', async () => {
    const bad = await call('hook_write', {
      path: 'hooks/tag.ts',
      code: 'export function x(a: number) {\n  return a +;\n}\n',
    });
    expect(bad).toEqual({
      text: 'hooks/tag.ts:2 HK002 Expression expected.\nnothing written',
      error: true,
    });
    const en = await call('hook_write', { path: 'hooks/tag.ts', code: 'enum A { x }\n' });
    expect(en.text).toMatch(/^hooks\/tag.ts:1 HK002 .*enum/);
    await call('spec_patch', {
      path: 'objects/tag.yaml',
      ops: [{ at: 'hooks', set: { before_save: 'tidy' } }],
    });
    const ok = await call('hook_write', {
      path: 'hooks/tag.ts',
      code: "export function tidy(_ctx: unknown, doc: Record<string, unknown>): void {\n  doc['tag_name'] = String(doc['tag_name']).trim();\n}\n",
    });
    expect(ok).toEqual({
      text: expect.stringMatching(/^wrote hooks\/tag.ts\n(?:.*\n)*ok /),
      error: false,
    });
  });

  it('spec_write refuses to drop pages or views unless replace is set (faz-14/02)', async () => {
    const before = read('views/_app.yaml');
    const r = await call('spec_write', { path: 'views/_app.yaml', yaml: 'menu: [item]\n' });
    expect(r.error).toBe(true);
    expect(r.text).toMatch(
      /^mcp views\/_app.yaml: this write would drop pages; nothing written\n {2}hint: .*spec_patch.*replace: true/,
    );
    expect(read('views/_app.yaml')).toBe(before);
    const dry = await call('spec_write', {
      path: 'views/_app.yaml',
      yaml: 'menu: [item]\n',
      replace: true,
      dry_run: true,
    });
    expect(dry.text).toMatch(/^dry run, nothing written/);
    expect(read('views/_app.yaml')).toBe(before);
  });

  it('spec_write with empty yaml deletes a spec file', async () => {
    await call('spec_write', { path: 'objects/gone.yaml', yaml: TAG.replace('tag', 'gone') });
    await call('spec_write', { path: 'views/gone.yaml', yaml: 'object: gone\n' });
    expect(
      await call('spec_write', { path: 'objects/gone.yaml', yaml: '', dry_run: true }),
    ).toEqual({
      text: 'dry run: would delete objects/gone.yaml',
      error: false,
    });
    const r = await call('spec_write', { path: 'objects/gone.yaml', yaml: '' });
    expect(r.text).toMatch(/^deleted objects\/gone.yaml, views\/gone.yaml\n(?:.*\n)*ok /);
    expect(() => read('objects/gone.yaml')).toThrow();
    expect((await call('spec_write', { path: 'objects/gone.yaml', yaml: '' })).error).toBe(true);
  });

  it('refuses paths outside the app and other file kinds', async () => {
    for (const path of ['../evil.yaml', 'objects/../../x.yaml', 'package.json', 'hooks/a.ts']) {
      const r = await call('spec_write', { path, yaml: 'x: 1' });
      expect(r.error).toBe(true);
      expect(r.text).toMatch(/is not app.yaml, objects/);
    }
    expect((await call('hook_write', { path: 'objects/a.yaml', code: '' })).error).toBe(true);
  });

  it('helpers', () => {
    expect(appFile('/a', 'objects/x.yaml', /^objects\/x\.yaml$/, 'x')).toBe('/a/objects/x.yaml');
    expect(patchYaml('a: [1\n', [{ at: 'a', set: 1 }])).toMatchObject({ code: 1 });
    expect(patchYaml('a: { b: 1 }\n', [{ at: 'a.b.c', set: 1 }])).toMatchObject({ code: 1 });
    expect(patchYaml('a: [x, y]\n', [{ at: 'a.1', set: 'z' }])).toBe('a: [x, z]\n');
    // A field in its short form gets settings all the same.
    expect(patchYaml('fields:\n  n: int\n', [{ at: 'fields.n.min', set: 1 }])).toBe(
      'fields:\n  n: { type: int, min: 1 }\n',
    );
    expect(patchYaml('fields:\n  n: int\n', [{ at: 'fields.n.type', set: 'money' }])).toBe(
      'fields:\n  n: { type: money }\n',
    );
    const log: string[] = [];
    expect(
      patchYaml(
        'a: [x]\n',
        [
          { at: 'a.-', set: 'y' },
          { at: 'a.0', set: 'w' },
        ],
        log,
      ),
    ).toBe('a: [w, y]\n');
    expect(log).toEqual(['added a.1', 'replaced a.0']);
    expect(patchYaml('a: { b: 1 }\n', [{ at: 'a.-', set: 1 }])).toMatchObject({ code: 1 });
    expect(hookSyntax('h.ts', 'export const a = 1;')).toEqual([]);
  });

  it('moves and renames a key that the same patch made (faz-30/02b)', () => {
    const made = patchYaml('a:\n  x: 1\n', [
      { at: 'a.y', set: { z: 2 } },
      { at: 'a.y', move: -1 },
      { at: 'a.y.z', rename: 'w' },
    ]);
    expect(made).toBe('a:\n  y:\n    w: 2\n  x: 1\n');
  });

  it('begins a list that is not there yet', () => {
    expect(patchYaml('pages: {}\n', [{ at: 'menu.-', set: { items: ['page:trade'] } }])).toContain(
      'menu:',
    );
    // Not one that is meant further down.
    expect(patchYaml('a: { b: [1] }\n', [{ at: 'b.-', set: 2 }])).toMatchObject({ code: 1 });
  });

  it('suggests the full path and names keys a whole-file write drops (faz-9/08a)', () => {
    const view = 'object: item\nviews:\n  list: { columns: [a, b] }\n';
    const r = patchYaml(view, [{ at: 'list.columns.-', set: 'c' }]);
    expect(r).toMatchObject({ code: 1 });
    expect((r as { stderr: string }).stderr).toContain("did you mean 'views.list.columns.-'?");
    const other = patchYaml('object: item\nfields: {}\n', [
      { at: 'views.list.columns.-', set: 'c' },
    ]) as { stderr: string };
    expect(other.stderr).toContain("views of 'item' are in views/item.yaml");
    const gone = patchYaml(view, [{ at: 'list', remove: true }]) as { stderr: string };
    expect(gone.stderr).toContain("did you mean 'views.list'?");
    const app = 'menu: [a]\npages:\n  overview: { blocks: [] }\n  team: { blocks: [] }\n';
    expect(droppedKeys(app, 'menu: [a, b]\npages:\n  team: { blocks: [] }\n')).toEqual([
      'pages.overview',
    ]);
    expect(droppedKeys(app, 'menu: [a]\n')).toEqual(['pages']);
  });

  it('says that an object without permissions is closed to every role (faz-17/05)', async () => {
    const path = 'objects/shelf.yaml';
    const bare = 'object: shelf\nfields: { name: text }\n';
    const note = 'note: no permissions, so no role can use it';
    expect((await call('spec_write', { path, yaml: bare })).text).toContain(note);
    const open = `${bare}permissions: { buyer: all }\n`;
    const r = await call('spec_write', { path, yaml: open });
    expect(r.text).not.toContain(note);
    expect((await call('spec_write', { path, yaml: '' })).error).toBe(false);
  });

  it('hook_write tells a name the app does not have', async () => {
    // A name the app does not have: written all the same, and told with its line (faz-39/01).
    const code =
      "import type { HookContext, HookDoc } from '@specdesk/core';\nexport function f(ctx: HookContext, doc: HookDoc) {\n  if (!doc.item_cod) ctx.fail('item_code', 'XX001', 'x');\n}\n";
    for (const dry_run of [true, false]) {
      const w = await call('hook_write', { path: 'hooks/item.ts', code, dry_run });
      expect(w.error).toBe(false);
      expect(w.text).toContain(
        "hooks/item.ts:3 HK005 'item_cod' is not a field of item\n  hint: did you mean 'item_code'?",
      );
    }
    rmSync(join(dir, 'hooks/item.ts'));
  });
});

it('gives the untouched sample note the new roles of app.yaml (faz-18/02a)', async () => {
  const app = join(mkdtempSync(join(tmpdir(), 'specdesk-note-')), 'shop');
  expect((await run(['scaffold', 'app', app, '--roles', 'admin'])).code).toBe(0);
  const c = new Client({ name: 'test', version: '0.0.0' });
  const [x, y] = InMemoryTransport.createLinkedPair();
  await Promise.all([createMcpServer({ dir: app }, run, '0.0.0').connect(x), c.connect(y)]);
  const write = async (roles: string, dry_run = false) => {
    const yaml = `app: shop\nroles: [${roles}]\n`;
    const r = (await c.callTool({
      name: 'spec_write',
      arguments: { path: 'app.yaml', yaml, dry_run },
    })) as Out;
    return r.content[0]!.text;
  };
  const note = join(app, 'objects/note.yaml');
  const before = readFileSync(note, 'utf8');
  expect(await write('clerk, boss', true)).toMatch(/nothing written\nok shop/);
  expect(readFileSync(note, 'utf8')).toBe(before);
  expect(await write('clerk, boss')).toMatch(
    /^wrote app\.yaml.*; objects\/note\.yaml \(sample\) got the new roles\nok shop/,
  );
  expect(readFileSync(note, 'utf8')).toContain('  clerk: all\n  boss: all');
  // A note somebody changed is theirs.
  writeFileSync(note, `${readFileSync(note, 'utf8')}# ours\n`);
  expect(await write('chief')).toMatch(
    /^wrote app\.yaml[^\n]*\nin other files: objects\/note\.yaml:\d+ /,
  );
  await c.close();
});
