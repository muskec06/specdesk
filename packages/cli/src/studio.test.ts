// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  applyMigration,
  createPlatform,
  createRecordService,
  testDb,
  toPhysical,
  uuidv7,
  type Db,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  newFieldsOps,
  NO_FIELD,
  editOps,
  headOps,
  moveOps,
  objectFields,
  objectHead,
  removeFieldOps,
  renameOps,
  optionListOps,
  settingOps,
  type PatchOp,
  addBlockOps,
  addGroupOps,
  groupOps,
  menuOf,
  moveItemOps,
  addSectionOps,
  blockOps,
  linkOps,
  pageOf,
  pageOps,
  tabOps,
  addTransitionOps,
  finalOps,
  formLayout,
  permissionOps,
  permissionRows,
  transitionOps,
  workflowOf,
  kanbanOps,
  kanbanSettings,
  newViewOps,
  objectViews,
  reportOps,
  reportSettings,
  moveFieldOps,
  sectionOps,
} from '@specdesk/ui/node';
import { run } from './index.js';
import { createStudioBackend, tagOf } from './studio.js';

const APP = resolve(import.meta.dirname, '../../../examples/purchasing');
const GOLDEN = resolve(import.meta.dirname, '../fixtures/studio');
const root = mkdtempSync(join(tmpdir(), 'specdesk-studio-'));
const dir = join(root, 'app');
let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  cpSync(resolve(import.meta.dirname, '../../../examples/purchasing'), dir, {
    recursive: true,
    filter: (src) => !/node_modules|tsconfig\.json$/.test(src),
  });
  const model = (await loadSpecDir(dir)).model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  for (const role of ['designer', 'buyer']) {
    const u = await pf.createUser({ email: `${role}@acme.test` });
    await pf.addMember(t.id, u.id, [role]);
    tokens[role] = (await pf.issueToken(t.id, u.id, { kind: 'session' })).token;
    tokens[`${role} key`] = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  }
  app = await createServer({
    db,
    model,
    studio: { backend: createStudioBackend(dir), role: 'designer' },
  });
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
  rmSync(root, { recursive: true, force: true });
});

async function call(method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, as = 'designer') {
  const r = await app.inject({
    method,
    url: `/api/v1/_studio${url}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
  const json = r.json() as {
    data?: Record<string, unknown>;
    errors?: { code: string; message: string }[];
  };
  return { status: r.statusCode, data: json.data, error: json.errors?.[0] };
}

it('counts the records that break a rule of the draft, of the own organisation (faz-29/01b)', async () => {
  const model = (await loadSpecDir(APP)).model!;
  const pf = createPlatform(db);
  const svc = createRecordService(db, model);
  const person = async (name: string) => {
    const t = await pf.createTenant(name);
    const u = await pf.createUser({ email: `${name}@rules.test` });
    await pf.addMember(t.id, u.id, ['designer', 'buyer']);
    const { token } = await pf.issueToken(t.id, u.id, { kind: 'session' });
    return { ctx: { tenantId: t.id, userId: u.id, roles: ['designer', 'buyer'] }, token };
  };
  const [mine, theirs] = [await person('mine'), await person('theirs')];
  for (const { ctx } of [mine, theirs, theirs])
    await svc.insert(ctx, 'item', { item_code: `R-${uuidv7()}`, item_name: 'Bolt' });
  const ops = [
    {
      at: 'checks',
      set: { two_names: { must: 'item_code = item_name', message: 'Not the same' } },
    },
  ];
  tokens['mine'] = mine.token;
  tokens['theirs'] = theirs.token;
  const studio = { backend: createStudioBackend(dir, { db }), role: 'designer' };
  const served = await createServer({ db, model, studio });
  onTestFinished(() => served.close());
  const ask = async (as: string, more = ops as unknown[]) => {
    const r = await served.inject({
      method: 'POST',
      url: '/api/v1/_studio/broken',
      headers: { authorization: `Bearer ${tokens[as]}` },
      payload: { path: 'objects/item.yaml', ops: more },
    });
    return { status: r.statusCode, data: r.json<{ data?: unknown }>().data };
  };
  expect((await ask('mine')).data).toMatchObject([{ check: 'two_names', count: 1 }]);
  expect((await ask('theirs')).data).toMatchObject([{ check: 'two_names', count: 2 }]);
  // A mistake in the rule: the check tells it, there is nothing to count.
  const wrong = [{ at: 'checks', set: { x: { must: 'item_code >', message: 'x' } } }];
  expect((await ask('mine', wrong)).data).toEqual([]);
  expect((await ask('buyer')).status).toBe(403);
  // Without a database there is nothing to count.
  const body = { path: 'objects/item.yaml', ops };
  expect((await call('POST', '/broken', body)).status).toBe(404);
  expect(read('objects/item.yaml')).not.toContain('checks');
});

const read = (p: string) => readFileSync(join(dir, p), 'utf8');

describe('studio API', () => {
  it('lists and reads spec files with tags', async () => {
    const files = await call('GET', '/files');
    expect(files.status).toBe(200);
    const list = files.data as unknown as { path: string; tag: string }[];
    expect(list.map((f) => f.path)).toEqual(
      expect.arrayContaining(['app.yaml', 'objects/item.yaml', 'views/_app.yaml']),
    );
    expect(list.find((f) => f.path === 'objects/item.yaml')!.tag).toBe(
      tagOf(read('objects/item.yaml')),
    );
    const file = await call('GET', '/file?path=objects/item.yaml');
    expect(file.data).toEqual({
      path: 'objects/item.yaml',
      text: read('objects/item.yaml'),
      tag: tagOf(read('objects/item.yaml')),
    });
    expect((await call('GET', '/file?path=objects/nope.yaml')).status).toBe(404);
  });

  it('proposes objects from sheets and writes all of them or none (faz-25/03b)', async () => {
    const files = [
      { name: 'visits.csv', csv: 'No;Supplier;Shed\nV1;A;North\nV2;B;South\n' },
      { name: 'sheds.csv', csv: 'Name\nNorth\nSouth\n' },
    ];
    const r = await call('POST', '/propose', { files });
    const found = r.data as unknown as { name: string; file: number; fields: object[] }[];
    expect(found.map((o) => [o.name, o.file])).toEqual([
      ['sheds', 1],
      ['visits', 0],
    ]);
    // `supplier` is in the app already.
    expect(found[1]!.fields).toMatchObject([{ name: 'no' }, { to: 'supplier' }, { to: 'sheds' }]);
    expect(existsSync(join(dir, 'objects/sheds.yaml'))).toBe(false);
    expect(
      (await call('POST', '/propose', { files: [{ name: 'x.xlsx', xlsx: 'UEs=' }] })).status,
    ).toBe(400);
    expect((await call('POST', '/propose', { files }, 'buyer')).status).toBe(403);

    const menu = read('views/_app.yaml');
    const access = { change: ['buyer'], read: ['requester'] };
    const one = {
      name: 'sheds',
      label: 'Sheds',
      fields: [{ name: 'a', label: 'A', type: 'text' }],
    };
    const refused = async (objects: unknown, how: unknown = access) => {
      const x = await call('POST', '/objects', { objects, access: how });
      expect(x.status).toBe(400);
      expect(existsSync(join(dir, 'objects/sheds.yaml'))).toBe(false);
      expect(read('views/_app.yaml')).toBe(menu);
      return x.error!.message;
    };
    const link = { name: 'b', label: 'B', type: 'link', to: 'nowhere' };
    expect(await refused([one, { ...one, name: 'two', fields: [link] }])).toContain("'nowhere'");
    expect(existsSync(join(dir, 'objects/two.yaml'))).toBe(false);
    expect(await refused([{ ...one, name: '../x' }])).toContain('lower_snake_case');
    expect(await refused([one, { ...one, name: 'item' }])).toContain('already exists');
    expect(await refused([one], { change: ['nobody'], read: [] })).toContain("no role 'nobody'");
    expect(await refused([{ ...one, hooks: {} }])).toMatch(/hooks/);
    // A text of the sheet is a value, never YAML of its own.
    const odd = 'x }\npermissions: { buyer: all';
    const made = await call('POST', '/objects', {
      objects: [{ ...one, label: odd, fields: [{ ...one.fields[0], label: odd }] }],
      access,
    });
    expect(made.data).toEqual({ names: ['sheds'] });
    const def = (await loadSpecDir(dir)).model!.objects.find((o) => o.name === 'sheds')!;
    expect([def.label['en'], def.fields[0]!.label['en']]).toEqual([odd, odd]);
    expect(def.permissions['requester']!.ops).toEqual(['read']);
    rmSync(join(dir, 'objects/sheds.yaml'));
    writeFileSync(join(dir, 'views/_app.yaml'), menu);
  });

  it('patches with dry run, base tag and check results', async () => {
    const before = read('objects/item.yaml');
    const op = { at: 'fields.weight', set: { type: 'decimal', min: 0 } };
    const dry = await call('POST', '/patch', {
      path: 'objects/item.yaml',
      ops: [op],
      dry_run: true,
    });
    expect(dry.status).toBe(200);
    expect(dry.data).toMatchObject({ ok: true, written: false, changes: ['added fields.weight'] });
    expect(read('objects/item.yaml')).toBe(before);

    const done = await call('POST', '/patch', {
      path: 'objects/item.yaml',
      ops: [op],
      base: tagOf(before),
    });
    expect(done.data).toMatchObject({ ok: true, written: true, diagnostics: [] });
    expect(done.data!['tag']).toBe(tagOf(read('objects/item.yaml')));
    expect(read('objects/item.yaml')).toMatch(/weight:/);

    // The editor still holds the old tag: someone else wrote in between.
    const stale = await call('POST', '/patch', {
      path: 'objects/item.yaml',
      ops: [{ at: 'fields.weight.min', set: 1 }],
      base: tagOf(before),
    });
    expect(stale.status).toBe(409);
    expect(stale.error!.code).toBe('ST002');
  });

  it('writes whole files and reports located check messages', async () => {
    const bad = await call('PUT', '/file', {
      path: 'views/item.yaml',
      yaml: 'object: item\nviews:\n  list: { type: list, columns: [nope] }\n',
      dry_run: true,
    });
    expect(bad.status).toBe(200);
    expect(bad.data).toMatchObject({ ok: false, written: false });
    expect((bad.data!['diagnostics'] as { file: string; code: string }[])[0]).toMatchObject({
      file: 'views/item.yaml',
      code: 'VW002',
    });
    const check = await call('GET', '/check');
    expect(check.data).toMatchObject({ ok: true, diagnostics: [] });
  });

  it('serves the model of the saved files, ahead of the running app (faz-21/05)', async () => {
    const path = 'objects/item.yaml';
    const before = read(path);
    const be = createStudioBackend(dir);
    const fields = (m: Record<string, unknown>) =>
      (m as unknown as SpecModel).objects.find((o) => o.name === 'item')!.fields.map((f) => f.name);
    await be.patch(path, [{ at: 'fields.shelf', set: { type: 'text' } }], { dryRun: false });
    expect(fields((await call('GET', '/model')).data!)).toContain('shelf');
    expect((await call('GET', '/model', undefined, 'buyer')).status).toBe(403);
    writeFileSync(join(dir, path), `${before}\nnope: 1\n`);
    expect((await call('GET', '/model')).data).toBeNull();
    writeFileSync(join(dir, path), before);
  });

  it('refuses other roles, bad paths and bad bodies', async () => {
    expect((await call('GET', '/files', undefined, 'buyer')).error!.code).toBe('ST003');
    const me = async (as: string) =>
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/_auth/me',
          headers: { authorization: `Bearer ${tokens[as]}` },
        })
      ).json().data.studio;
    expect([await me('designer'), await me('buyer')]).toEqual([true, undefined]);
    // A key of the designer reads the files but does not change the app (D-230).
    expect((await call('GET', '/files', undefined, 'designer key')).status).toBe(200);
    const byKey = await call('POST', '/object', { name: 'x', fields: 'a:text' }, 'designer key');
    expect([byKey.status, byKey.error!.code]).toEqual([403, 'AU014']);
    const escape = await call('PUT', '/file', { path: '../evil.yaml', yaml: 'a: 1' });
    expect([escape.status, escape.error!.code]).toEqual([400, 'ST001']);
    expect(existsSync(join(root, 'evil.yaml'))).toBe(false);
    const hook = await call('PUT', '/file', { path: 'hooks/item.ts', yaml: 'x' });
    expect(hook.error!.code).toBe('ST001');
    expect((await call('POST', '/patch', { path: 'objects/item.yaml', ops: [] })).status).toBe(400);
  });
});

describe('object editor writes', () => {
  it('keeps comments and order (golden) and can edit inside a new field', async () => {
    const path = 'objects/supplier.yaml';
    writeFileSync(
      join(dir, path),
      `# Suppliers we buy from\n${read(path).replace('  email:', '  # contact\n  email:')}`,
    );
    const be = createStudioBackend(dir);
    const { rows } = objectFields(read(path), 'en');
    const row = (n: string) => rows.find((r) => r.name === n)!;
    const ops = [
      ...editOps(row('email'), { required: true, label: 'E-mail' }, 'en'),
      ...editOps(row('payment_terms_days'), { default: '45' }),
      ...removeFieldOps(row('website')),
      ...(newFieldsOps(rows, [{ ...NO_FIELD, label: 'rating', type: 'int' }]) as PatchOp[]),
      { at: 'fields.rating.min', set: 1 },
    ];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(read(path)) });
    expect(r).toMatchObject({ ok: true, written: true });
    const file = join(GOLDEN, 'supplier-edited.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
  });
});

describe('object editor settings writes', () => {
  it('renames in place with renamed_from, moves and sets options (golden)', async () => {
    const path = 'objects/item.yaml';
    const original = read(path);
    writeFileSync(join(dir, path), readFileSync(join(APP, path), 'utf8'));
    const be = createStudioBackend(dir);
    const { rows } = objectFields(read(path), 'en');
    const row = (n: string) => rows.find((r) => r.name === n)!;
    const ops = [
      ...(optionListOps(row('unit'), [...row('unit').optionItems.slice(0, 2), 'box']) as PatchOp[]),
      ...settingOps(row('item_code'), 'max_length', '50'),
      ...(renameOps(rows, row('image'), 'photo', true) as PatchOp[]),
      ...moveOps(row('active'), -2),
      ...headOps(objectHead(read(path), 'tr'), { label: 'Ürün' }, 'tr'),
    ];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(read(path)) });
    expect(r.changes).toEqual([
      'replaced fields.unit.options',
      'replaced fields.item_code.max_length',
      'renamed fields.image to photo',
      'added fields.photo.renamed_from',
      'moved fields.active to place 6',
      'replaced label.tr',
    ]);
    // The item form and the catalog page still use `image`: the check points at them
    // (rename does not edit views).
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => `${d.file} ${d.code}`)).toEqual([
      'views/_app.yaml VW002',
      'views/_app.yaml VW002',
      'views/item.yaml VW002',
    ]);
    const file = join(GOLDEN, 'item-settings.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
    writeFileSync(join(dir, path), original);
  });

  it('creates an object from the compact field form', async () => {
    const created = await call('POST', '/object', {
      name: 'book',
      fields: 'title:text!,pages:int',
    });
    expect(created.status).toBe(200);
    expect(created.data).toMatchObject({ ok: true, written: true });
    expect(read('objects/book.yaml')).toMatch(/title:/);
    const again = await call('POST', '/object', { name: 'book', fields: 'a:text' });
    expect([again.status, again.error!.code]).toEqual([400, 'ST001']);
    expect(again.error!.message).toMatch(/already exists/);
    // Who may change it and who may read it (faz-20/03).
    const access = (v: unknown, name = 'shelf') =>
      call('POST', '/object', { name, fields: 'a:text', access: v });
    expect((await access({ change: ['buyer'], read: ['approver'] })).data?.ok).toBe(true);
    expect(read('objects/shelf.yaml')).toContain(
      'permissions:\n  buyer: all\n  approver: [read]\n',
    );
    expect((await access({ change: ['byer'] }, 'x')).error!.message).toMatch(/no role 'byer'/);
    expect((await access({ change: [], read: ['buyer'] }, 'x')).error!.code).toBe('ST001');
    expect((await access({ change: 'buyer' }, 'x')).error!.code).toBe('AP001');
    const bad = await call('POST', '/patch', {
      path: 'objects/book.yaml',
      ops: [{ at: 'fields.title', rename: 7 }],
    });
    expect(bad.status).toBe(400);
  });
});

describe('studio text dump', () => {
  it('deletes an object, but not one something needs, and starts the first page', async () => {
    const own = join(root, 'own');
    await run(['scaffold', 'app', own]);
    const be = createStudioBackend(own);
    await be.createObject('box', 'name:text!');
    // No views file: the app shows every field until the views are started (faz-19/04).
    expect(existsSync(join(own, 'views/box.yaml'))).toBe(false);
    expect(readFileSync(join(own, 'objects/box.yaml'), 'utf8')).toContain('title_field: name');
    await be.createObject('part', 'name:text!,box:link>box');
    const menu = readFileSync(join(own, 'views/_app.yaml'), 'utf8');
    await expect(be.deleteObject('box')).rejects.toThrow(/objects\/part.yaml:\d+ .*'box'/);
    expect(existsSync(join(own, 'objects/box.yaml'))).toBe(true);
    expect(readFileSync(join(own, 'views/_app.yaml'), 'utf8')).toBe(menu);
    await expect(be.deleteObject('nope')).rejects.toThrow(/does not exist/);
    expect((await be.deleteObject('note')).deleted).toEqual([
      'objects/note.yaml',
      'menu item note',
    ]);
    rmSync(join(own, 'views/_app.yaml'));
    expect(await be.read('views/_app.yaml')).toMatchObject({ text: '', tag: '' });
    const page = { type: 'page', blocks: [{ text: 'Hi' }] };
    const r = await be.patch('views/_app.yaml', [{ at: 'pages.home', set: page }], {
      dryRun: false,
    });
    expect(r).toMatchObject({ ok: true, written: true });
  });

  it('renders /studio with the check of the files on disk', async () => {
    const r = await run(['render', '--text', dir, '/studio/object/item']);
    expect(r.code).toBe(0);
    expect(r.stdout.split('\n')).toEqual(
      expect.arrayContaining(['[studio purchasing] object item', 'file: objects/item.yaml']),
    );
    expect(r.stdout).toMatch(/^check: ok purchasing/m);
  });
});

describe('view editor preview', () => {
  it('renders a screen with sample data from the unsaved ops', async () => {
    const before = read('views/item.yaml');
    const ops = [
      { at: 'views.list.columns', set: ['item_code', 'description'] },
      { at: 'views.cheap', set: { type: 'list', columns: ['item_name', 'last_price'] } },
    ];
    const list = await call('POST', '/preview', { path: 'views/item.yaml', ops, route: '/item' });
    expect(list.status).toBe(200);
    expect(list.data?.code).toBe(0);
    expect(String(list.data?.text).split('\n')[1]).toMatch(/^\| Code +\| Description +\|$/);
    expect(String(list.data?.text)).not.toContain(dir);
    const cheap = await call('POST', '/preview', {
      path: 'views/item.yaml',
      ops,
      route: '/item/views/cheap',
    });
    expect(cheap.data?.code).toBe(0);
    expect(String(cheap.data?.text)).toMatch(/^\| Name +\| Last price +\|$/m);
    expect(read('views/item.yaml')).toBe(before);
    // With the eyes of a role, on the unsaved ops too (faz-20/03).
    const page = (as?: string) =>
      call('POST', '/preview', {
        path: 'views/_app.yaml',
        ops: [{ at: 'pages.overview.roles', set: ['approver'] }],
        route: '/p/overview',
        as,
      });
    expect((await page('approver')).data?.code).toBe(0);
    expect((await page('requester')).data).toEqual({
      code: 1,
      text: '/p/overview is for approver, not for requester',
    });
    const bad = await call('POST', '/preview', { path: 'views/item.yaml', ops, route: '/studio' });
    expect(bad.error?.code).toBe('ST001');
  }, 30_000);

  it('dumps the views of an object', async () => {
    const r = await run(['render', '--text', dir, '/studio/view/item']);
    expect(r.stdout).toContain(
      [
        'views of item:',
        '  list: list',
        '    columns: item_name, item_code, unit, default_supplier, last_price, active',
        '    sort: item_code',
      ].join('\n'),
    );
  });
});

describe('form and kanban editor writes', () => {
  it('edits sections, tabs and the board in place (golden)', async () => {
    const path = 'views/item.yaml';
    const original = read(path);
    const be = createStudioBackend(dir);
    const layout = formLayout(original, 'form', 'tr')!;
    const board = kanbanSettings(original, 'by_unit');
    const ops = [
      ...(sectionOps('form', 0, layout[0]!, { label: 'Kart', columns: '3' }, 'tr') as PatchOp[]),
      ...(sectionOps('form', 2, layout[2]!, { kind: 'section' }) as PatchOp[]),
      ...(moveFieldOps('form', layout, 'active', 0, 1) as PatchOp[]),
      ...(addSectionOps('form', layout, 'tab', 'Notes', 'description') as PatchOp[]),
      ...(kanbanOps('by_unit', board, {
        card: ['item_name', 'last_price'],
        filter: '',
      }) as PatchOp[]),
    ];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(original) });
    expect(r.ok).toBe(true);
    expect(r.changes).toEqual([
      'replaced views.form.layout.0.section.tr',
      'added views.form.layout.0.columns',
      'renamed views.form.layout.2.tab to section',
      'replaced views.form.layout.0.fields',
      'replaced views.form.layout.1.fields',
      'replaced views.form.layout.2.fields',
      'added views.form.layout.3',
      'replaced views.by_unit.card',
      'removed views.by_unit.filter',
    ]);
    const file = join(GOLDEN, 'item-views.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));

    const form = await call('POST', '/preview', {
      path,
      ops: [{ at: 'views.form.layout.0.section', set: 'Head' }],
      route: '/item/@1',
    });
    expect(String(form.data?.text)).toMatch(/^-- Head --$/m);
    writeFileSync(join(dir, path), original);
  }, 30_000);
});

describe('report editor writes', () => {
  it('edits a report and adds one in place (golden), with the server preview', async () => {
    const path = 'views/purchase_order.yaml';
    const original = read(path);
    const be = createStudioBackend(dir);
    const cur = reportSettings(original, 'spend');
    const ops = [
      ...reportOps('spend', cur, {
        groupBy: [cur.groupBy[0]!, { field: 'order_date', by: 'quarter' }],
        measures: [...cur.measures, { measure: 'avg:grand_total', label: 'Average' }],
        sort: '-sum:grand_total',
      }),
      ...(newViewOps(
        objectViews(original).views,
        'by_status',
        'report',
        objectFields('fields: { status: { type: select } }').rows,
      ) as PatchOp[]),
    ];
    const preview = await call('POST', '/preview', {
      path,
      ops,
      route: '/purchase_order/views/spend',
    });
    expect(String(preview.data?.text).split('\n')[1]).toMatch(
      /^\| Supplier +\| Order date \| Orders \| +Spend \| +Average \|$/,
    );
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(original) });
    expect(r.diagnostics).toEqual([]);
    expect(r.ok).toBe(true);
    const file = join(GOLDEN, 'purchase-order-reports.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
    const dump = await run(['render', '--text', dir, '/purchase_order/views/by_status']);
    expect(dump.stdout.split('\n')[0]).toMatch(
      /^\[report purchase_order\.by_status\] By Status · 1 group/,
    );
    writeFileSync(join(dir, path), original);
  }, 30_000);
});

describe('extend file writes (faz-10/05)', () => {
  it('adds a field and a permission to a package object through its extend file', async () => {
    const path = 'objects/contact.yaml';
    const original = read(path);
    const be = createStudioBackend(dir);
    const { rows } = objectFields(original, 'en');
    const add = newFieldsOps(rows, [{ ...NO_FIELD, label: 'role' }]) as PatchOp[];
    const perms = permissionRows(original, ['buyer', 'approver', 'requester']);
    const ops = [...add, ...permissionOps(perms[1]!, ['read', 'update'], '')];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(original) });
    onTestFinished(() => writeFileSync(join(dir, path), original));
    expect(r.diagnostics).toEqual([]);
    expect(r.ok).toBe(true);
    expect(read(path)).toMatch(/^extend: contact$/m);
    expect(read(path)).toMatch(/^ {2}role:/m);
    expect(read(path)).toMatch(/^ {2}approver: \[read, update\]/m);
    const dump = await run(['render', '--text', dir, '/studio/object/contact']);
    expect(dump.stdout).toMatch(/^objects: .*\bcontact \[contacts@1\.0\.0, extend\]/m);
    expect(dump.stdout).toContain('package: contacts@1.0.0 (extend)');
    expect(dump.stdout).toMatch(/^package fields: .*email.*$/m);
    expect(dump.stdout).not.toMatch(/^package fields: .*\brole\b/m);
  }, 30_000);
});

describe('permission and workflow writes', () => {
  it('edits the matrix and transitions in place (golden) and dumps them', async () => {
    const path = 'objects/purchase_request.yaml';
    const original = read(path);
    const be = createStudioBackend(dir);
    const roles = ['requester', 'buyer', 'approver'];
    const perms = permissionRows(original, roles);
    const wf = workflowOf(original, 'tr')!;
    const tr = (n: string) => wf.transitions.find((x) => x.name === n)!;
    const ops = [
      ...permissionOps(perms[1]!, ['read', 'create', 'update', 'delete'], ''),
      ...permissionOps(perms[0]!, ['read', 'create'], 'own'),
      ...(transitionOps(tr('reject'), { from: ['submitted', 'approved'] }) as PatchOp[]),
      ...(transitionOps(tr('order'), { roles: [], label: 'Sipariş' }, 'tr') as PatchOp[]),
      ...(addTransitionOps(wf, 'reopen', 'rejected', 'draft') as PatchOp[]),
      ...finalOps(wf, ['ordered']),
    ];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(original) });
    expect(r.diagnostics).toEqual([]);
    expect(r.ok).toBe(true);
    const file = join(GOLDEN, 'purchase-request-access.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
    const dump = await run(['render', '--text', dir, '/studio/object/purchase_request']);
    expect(dump.stdout).toContain(
      [
        'permissions:',
        '  requester: read, create (only own)',
        '  buyer: all',
        '  approver: read, update',
        'workflow on status (initial draft; final ordered):',
      ].join('\n'),
    );
    expect(dump.stdout).toContain('  reject: submitted|approved -> rejected [approver]');
    expect(dump.stdout).toContain('  reopen: rejected -> draft');
    writeFileSync(join(dir, path), original);
  }, 30_000);
});

describe('page block writes', () => {
  it('renders a KPI added in the studio on the page and writes it (golden)', async () => {
    const path = 'views/_app.yaml';
    const original = read(path);
    writeFileSync(join(dir, path), readFileSync(join(APP, path), 'utf8'));
    const be = createStudioBackend(dir);
    const home = pageOf(read(path), 'home', 'tr')!;
    const ops = [
      ...(addBlockOps('overview', 'kpi', 'item') as PatchOp[]),
      { at: 'pages.overview.blocks.5.kpi.label', set: 'Items' },
      { at: 'pages.overview.blocks.5.kpi.filter', set: 'active=true' },
      ...(blockOps('home', home.blocks[2]!, 'span', '2') as PatchOp[]),
      ...(linkOps(home.blocks[1]!.links![0]!, { label: 'Talep' }, 'tr') as PatchOp[]),
      { at: home.blocks[1]!.links![2]!.path, remove: true },
      { at: home.blocks[1]!.links![1]!.path, remove: true },
    ];
    const preview = await call('POST', '/preview', { path, ops, route: '/p/overview' });
    expect(preview.data?.code).toBe(0);
    expect(String(preview.data?.text)).toMatch(/^# Items: 4$/m);
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(read(path)) });
    expect(r.diagnostics).toEqual([]);
    const file = join(GOLDEN, 'app-pages.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
    const dump = await run(['render', '--text', dir, '/studio/page/overview']);
    expect(dump.stdout).toContain(
      '  6. kpi label=Items object=item measure=count filter=active=true',
    );

    // A block with an unknown kind: the check message lands on that block.
    const bad = await be.patch(path, [{ at: 'pages.overview.blocks.0', set: { kpis: {} } }], {
      dryRun: true,
    });
    const info = pageOf(bad.text, 'overview', 'en', bad.diagnostics)!;
    expect(info.blocks[0]!.problems.map((p) => p.code)).toEqual(['VW007']);
    writeFileSync(join(dir, path), original);
  }, 30_000);
});

describe('page layout writes (faz-12/02b)', () => {
  it('adds columns, a section with blocks and tabs (golden) and dumps them', async () => {
    const path = 'views/_app.yaml';
    const original = read(path);
    writeFileSync(join(dir, path), readFileSync(join(APP, path), 'utf8'));
    const be = createStudioBackend(dir);
    const home = pageOf(read(path), 'home')!;
    const first = [
      ...(pageOps(home, 'columns', '3') as PatchOp[]),
      ...(blockOps('home', home.blocks[4]!, 'span', '3') as PatchOp[]),
      ...(blockOps('home', home.blocks[5]!, 'span', '3') as PatchOp[]),
      ...(pageOps(home, 'subtitle', 'Start here') as PatchOp[]),
      ...(addBlockOps('home', 'section', '') as PatchOp[]),
      ...(addBlockOps('home', 'tabs', '') as PatchOp[]),
    ];
    const dry = await be.patch(path, first, { dryRun: true });
    const page = pageOf(dry.text, 'home')!;
    const [section, tabs] = page.blocks.slice(-2);
    const ops = [
      ...first,
      ...(addBlockOps('home', 'kpi', 'item', 'en', `${section!.path}.section.blocks`) as PatchOp[]),
      ...(blockOps('home', section!, 'label', 'Stock') as PatchOp[]),
      ...(tabOps(tabs!, 'add') as PatchOp[]),
      ...(tabOps(tabs!, 'rename', 0, 'Open') as PatchOp[]),
    ];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(read(path)) });
    expect(r.diagnostics).toEqual([]);
    const file = join(GOLDEN, 'app-layout.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
    const dump = await run(['render', '--text', dir, '/studio/page/home']);
    expect(dump.stdout).toContain(
      [
        '  7. section label=Stock',
        '     1. text "New text"',
        '     2. kpi label=Count object=item measure=count',
        '  8. tabs (2)',
        '     tab 1 "Open"',
        '       1. text "New text"',
        '     tab 2 "Tab 2"',
      ].join('\n'),
    );
    const page2 = await run(['render', '--text', dir, '/p/home']);
    expect(page2.stdout).toContain('grid: 3 columns');
    expect(page2.stdout).toContain('=== tab: Open ===');
    writeFileSync(join(dir, path), original);
  }, 30_000);
});

describe('menu writes', () => {
  it('edits groups and items in place (golden) and dumps the menu', async () => {
    const path = 'views/_app.yaml';
    const original = read(path);
    writeFileSync(join(dir, path), readFileSync(join(APP, path), 'utf8'));
    const be = createStudioBackend(dir);
    const menu = menuOf(read(path), 'tr')!;
    const ops = [
      ...(groupOps(menu[1]!, { label: 'Alım' }, 'tr') as PatchOp[]),
      ...(moveItemOps(menu, 'item', 2, 1) as PatchOp[]),
      ...(addGroupOps(menu, 'Start', 'page:home') as PatchOp[]),
    ];
    const r = await be.patch(path, ops, { dryRun: false, base: tagOf(read(path)) });
    expect(r.diagnostics).toEqual([]);
    const file = join(GOLDEN, 'app-menu.yaml');
    if (process.env['UPDATE_GOLDEN']) writeFileSync(file, read(path));
    expect(read(path)).toBe(readFileSync(file, 'utf8'));
    const dump = await run(['render', '--text', dir, '/studio/app/menu']);
    expect(dump.stdout).toContain(
      [
        'menu:',
        '  (no heading): page:overview',
        '  "Buying": purchase_request, purchase_order, item',
        '  "Master data": supplier, contact',
        '  "Start": page:home',
      ].join('\n'),
    );
    writeFileSync(join(dir, path), original);
  }, 30_000);
});

describe('agent and studio on one file', () => {
  it('detects an MCP write made during a studio edit (shared content tag)', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { createMcpServer } = await import('./mcp.js');
    const mcp = createMcpServer({ dir }, run, '0.0.0');
    const client = new Client({ name: 'test', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcp.connect(a), client.connect(b)]);
    const path = 'objects/supplier.yaml';
    const original = read(path);
    try {
      // The studio reads the file, then the agent patches it.
      const opened = await call('GET', `/file?path=${path}`);
      const base = String(opened.data?.['tag']);
      const before = (await call('GET', '/files')).data as unknown as {
        path: string;
        tag: string;
      }[];
      expect(before.find((f) => f.path === path)?.tag).toBe(base);
      const r = (await client.callTool({
        name: 'spec_patch',
        arguments: { path, ops: [{ at: 'fields.notes', set: { type: 'longtext' } }] },
      })) as { isError?: boolean };
      expect(r.isError).toBeFalsy();
      const after = (await call('GET', '/files')).data as unknown as {
        path: string;
        tag: string;
      }[];
      expect(after.find((f) => f.path === path)?.tag).toBe(tagOf(read(path)));
      expect(after.find((f) => f.path === path)?.tag).not.toBe(base);
      // The studio's save with its old tag is refused; nothing is lost.
      const stale = await call('POST', '/patch', {
        path,
        ops: [{ at: 'label', set: 'Vendor' }],
        base,
      });
      expect(stale.status).toBe(409);
      expect(stale.error?.code).toBe('ST002');
      expect(read(path)).toMatch(/notes: \{ ?type: longtext ?\}/);
      expect(read(path)).not.toMatch(/Vendor/);

      // Source round trip: the whole text through PUT /_studio/file with the new tag.
      const text = `${read(path)}# reviewed\n`;
      const put = await call('PUT', '/file', { path, yaml: text, base: tagOf(read(path)) });
      expect(put.data).toMatchObject({ ok: true, written: true, tag: tagOf(text) });
      expect(read(path)).toBe(text);
    } finally {
      await client.close();
      writeFileSync(join(dir, path), original);
    }
  }, 30_000);
});

describe('studio off', () => {
  it('has no studio routes without the option', async () => {
    const model = (await loadSpecDir(dir)).model!;
    const plain = await createServer({ db, model });
    const r = await plain.inject({
      method: 'GET',
      url: '/api/v1/_studio/files',
      headers: { authorization: `Bearer ${tokens['designer']}` },
    });
    expect(r.statusCode).toBe(404);
    await plain.close();
  });
});
