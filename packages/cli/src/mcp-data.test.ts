// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  applyMigration,
  createPgDb,
  createPgliteDb,
  createPlatform,
  sql,
  toPhysical,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpServer, type McpOptions } from './mcp.js';
import { registerDataTools } from './mcp-data.js';

const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];
const EXAMPLE = resolve(import.meta.dirname, '../../../examples/purchasing');
let root: string;
let dir: string;
let pglite: string;

type Out = { content: { text: string }[]; isError?: boolean };
async function connect(opts: Omit<McpOptions, 'dir'>) {
  const server = createMcpServer({ dir, ...opts }, run, '0.0.0');
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as Out;
    return { text: r.content.map((c) => c.text).join('\n'), error: r.isError === true };
  };
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'specdesk-mcpdata-'));
  dir = join(root, 'app');
  pglite = join(root, 'db');
  for (const p of ['app.yaml', 'objects', 'views', 'hooks', 'components'])
    cpSync(join(EXAMPLE, p), join(dir, p), {
      recursive: true,
      filter: (f) => !f.endsWith('tsconfig.json'), // extends a path of the repo
    });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('specdesk mcp (database and data tools)', () => {
  it('builds and uses an app end to end', async () => {
    const call = await connect({ pglite });
    expect((await call('data', { op: 'list', object: 'item' })).text).toContain(
      'call db_apply first',
    );
    expect((await call('db_plan')).text).toMatch(/planned$/m);
    // faz-11/04: a passing check names the pending migration until db_apply runs.
    expect((await call('check')).text).toMatch(
      /\ndatabase: \d+ change\(s\) pending; call db_apply$/,
    );
    const applied = await call('db_apply');
    expect(applied.error).toBe(false);
    expect(applied.text).toMatch(/agent@example.com acts with roles requester, buyer, approver$/);

    const w = await call('spec_write', {
      path: 'objects/tag.yaml',
      yaml: 'object: tag\nlabel: { en: Tag, tr: Etiket }\nfields:\n  tag_name: { type: text, label: { en: Name, tr: Ad }, required: true }\npermissions:\n  buyer: [read, create, update]\n',
    });
    expect(w.error).toBe(false);
    expect(w.text).toMatch(/database: 1 change\(s\) pending; call db_apply$/);
    // faz-14/02: hook_write names the pending migration too.
    const h = await call('hook_write', { path: 'hooks/tag.ts', code: 'export {};\n' });
    expect(h.text).toMatch(
      /^wrote hooks\/tag.ts\n(?:.*\n)*database: 1 change\(s\) pending; call db_apply$/,
    );
    expect((await call('db_apply')).text).toContain('tag');
    expect((await call('check')).text).not.toContain('pending');
    const tag = await call('data', { op: 'insert', object: 'tag', values: { tag_name: 'urgent' } });
    expect(tag.text).toMatch(/^[0-9a-f-]{36} v1 tag_name=urgent$/);
    expect((await call('data', { op: 'insert', object: 'tag', values: {} })).text).toBe(
      "tag.tag_name DV001 'tag_name' is required",
    );

    // What a tool does not know or do is refused, not dropped in silence (faz-20/06).
    const cold = { op: 'insert', object: 'tag', values: { tag_name: 'cold' } };
    const get = { op: 'get', object: 'tag', id: 'urgent', dry_run: true };
    expect((await call('data', get)).text).toContain(
      'dry_run works with insert, update, transition, import; nothing done',
    );
    // A write is tried as on the command line: refused as it would be, or done and taken back.
    const tried = (await call('data', { ...cold, dry_run: true })).text;
    expect(tried).toMatch(/^[0-9a-f-]{36} v1 tag_name=cold\n/);
    expect(tried).toMatch(/nothing/);
    expect((await call('data', { ...cold, values: {}, dry_run: true })).text).toBe(
      "tag.tag_name DV001 'tag_name' is required",
    );
    const typo = await call('data', { ...cold, dryrun: true });
    expect(typo.error).toBe(true);
    expect(typo.text).toMatch(/unknown argument 'dryrun' \(arguments: op, object, .*nothing done/);
    expect((await call('db_plan', { x: 1 })).text).toContain('(arguments: allow_destructive)');
    expect((await call('data', { op: 'list', object: 'tag' })).text).not.toContain('cold');

    const csv = 'tag_name\nhot\ncold\n';
    expect((await call('data', { op: 'import', object: 'tag', csv, dry_run: true })).text).toBe(
      'dry run ok: 2 row(s), 2 to insert, 0 to update; nothing written',
    );
    expect((await call('data', { op: 'import', object: 'tag', csv })).text).toBe(
      'ok: 2 row(s), 2 inserted, 0 updated',
    );
    expect((await call('data', { op: 'import', object: 'tag', csv: 'colour\nred\n' })).text).toBe(
      "csv:1 colour IM001 no field 'colour' in tag\n  hint: name a field (or its label) in the header row\n1 problem(s) in 1 row(s); nothing written",
    );
    const id = (t: string) => t.split(' ')[0]!;
    const sup = id(
      (await call('data', { op: 'insert', object: 'supplier', values: { supplier_name: 'Acme' } }))
        .text,
    );
    const item = id(
      (
        await call('data', {
          op: 'insert',
          object: 'item',
          values: { item_code: 'B', item_name: 'Bolt' },
        })
      ).text,
    );
    const late = await call('data', {
      op: 'insert',
      object: 'purchase_order',
      values: {
        supplier: sup,
        order_date: '2026-03-10',
        delivery_date: '2026-03-01',
        lines: [{ item, qty: 2, price: '5.00' }],
      },
    });
    expect(late).toEqual({
      text: expect.stringMatching(
        /^purchase_order.delivery_date PO001 delivery date 2026-03-01 is before/,
      ),
      error: true,
    });
    const po = await call('data', {
      op: 'insert',
      object: 'purchase_order',
      values: { supplier: sup, order_date: '2026-03-10', lines: [{ item, qty: 2, price: '5.00' }] },
    });
    expect(po.text).toMatch(/ v1 PO-\d{4}-\d{5} .*status=draft.*grand_total=12.00/);
    expect(po.text).toMatch(
      /\n {2}lines\[0\] item=\S+ qty=2.000 price=5.00 tax_rate=20.00 amount=10.00$/,
    );
    // By record name, on the latest version (faz-10/03).
    const sent = await call('data', {
      op: 'transition',
      object: 'purchase_order',
      id: /PO-\d{4}-\d{5}/.exec(po.text)![0],
      name: 'submit',
    });
    expect(sent.text).toMatch(/ v2 .*status=pending_approval/);
    const listed = await call('data', {
      op: 'list',
      object: 'purchase_order',
      query: 'status=pending_approval',
    });
    expect(listed.text.split('\n')[0]).toBe('1 total');
    expect(
      (await call('data', { op: 'list', object: 'purchase_order', query: 'colour=red' })).text,
    ).toMatch(/^colour QL001 unknown field/);
    const r = await call('render', { route: '/tag/@1' });
    expect(r.text).toMatch(/^\[form tag /);
    expect(r.text).toContain('Name*: cold'); // newest tag: imported after 'urgent'
    const found = await call('data', { op: 'list', object: 'tag', query: 'q=COL' });
    expect(found.text.split('\n')[0]).toBe('1 total'); // q= (faz-16/01)
    const everywhere = await call('data', { op: 'list', object: '*', query: 'q=cold' });
    expect(everywhere.text).toMatch(/^tag: 1 total\n {2}\S+ cold$/); // faz-16/02
    expect((await call('data', { op: 'get', object: '*', id: 'x' })).text).toMatch(
      /^mcp object \* works with list only/,
    );
    // Users, for links to them (faz-17/04c1).
    const users = await call('data', { op: 'list', object: 'user' });
    expect(users.text).toMatch(/^1 total\n[0-9a-f-]{36} agent@example\.com Agent$/);
    expect((await call('data', { op: 'insert', object: 'user', values: {} })).error).toBe(true);
    // A link to a user takes the email, in values and in an import (faz-17/04c2).
    const person = await call('scaffold', {
      kind: 'object',
      object: 'desk',
      fields: 'name:text!,owner:link>user',
    });
    expect(person.error).toBe(false);
    expect((await call('db_apply')).error).toBe(false);
    const own = { name: 'D', owner: 'Agent@example.com' };
    const desk = await call('data', { op: 'insert', object: 'desk', values: own });
    expect(desk.text).toMatch(/ name=D owner=[0-9a-f-]{36}$/);
    const desks = 'name,owner\nE,agent@example.com\n';
    const imported = await call('data', { op: 'import', object: 'desk', csv: desks });
    expect(imported.error).toBe(false);
    // Files in the folder of the app, and no others (faz-25/03a).
    writeFileSync(join(dir, 'chairs.csv'), 'Label;Desk;Price\nA;D;1.250,50\nB;E;10,00\n');
    const chair = await call('scaffold', { kind: 'object', object: 'chair', from: 'chairs.csv' });
    expect(chair.text).toMatch(/^chair: label:text, desk:link>desk, price:money! \(2 rows\)/);
    expect((await call('db_apply')).error).toBe(false);
    const rows = { op: 'import', object: 'chair' };
    expect((await call('data', { ...rows, csv: 'chairs.csv' })).text).toMatch(/^ok: 2 row/);
    for (const csv of ['../x.csv', '/etc/hosts.csv'])
      expect((await call('data', { ...rows, csv })).text).toContain(
        "not a .csv or .xlsx file in the app's folder",
      );
    expect((await call('data', { ...rows, csv: 'none.csv' })).text).toContain('no file');
    const passwd = { kind: 'object', object: 'p', from: '/etc/passwd' };
    expect((await call('scaffold', passwd)).error).toBe(true);
    const nobody = { name: 'F', owner: 'no@example.com' };
    expect((await call('data', { op: 'insert', object: 'desk', values: nobody })).text).toMatch(
      /^desk\.owner DV019 no user 'no@example\.com'/,
    );
  }, 60_000);

  it('scaffolds an object with a workflow and a hook, then runs it', async () => {
    const call = await connect({ pglite });
    const o = await call('scaffold', {
      kind: 'object',
      object: 'job',
      fields: 'title:text!,hours:int',
    });
    expect(o.text).toMatch(
      /^wrote objects\/job.yaml, views\/job.yaml, views\/_app.yaml \(menu: \+ job\)\napp.yaml:\d+ IN002 .* 3 in objects\/job.yaml\n.*\nok /,
    );
    expect(
      (await call('scaffold', { kind: 'workflow', object: 'job', states: 'open,done' })).error,
    ).toBe(false);
    expect(
      (await call('scaffold', { kind: 'hook', object: 'job', event: 'before_save', name: 'limit' }))
        .error,
    ).toBe(false);
    await call('hook_write', {
      path: 'hooks/job.ts',
      code: "import type { HookContext, HookDoc } from '@specdesk/core';\nexport function limit(ctx: HookContext, doc: HookDoc): void {\n  if (Number(doc['hours']) > 8) ctx.fail('hours', 'JOB01', 'at most 8 hours');\n}\n",
    });
    expect((await call('db_apply')).error).toBe(false);
    expect(
      (await call('data', { op: 'insert', object: 'job', values: { title: 'x', hours: 9 } })).text,
    ).toBe('job.hours JOB01 at most 8 hours');
    const job = await call('data', {
      op: 'insert',
      object: 'job',
      values: { title: 'Fix', hours: 2 },
    });
    expect(job.text).toMatch(/ v1 title=Fix hours=2 status=open$/);
    const done = await call('data', {
      op: 'transition',
      object: 'job',
      id: job.text.split(' ')[0],
      name: 'done',
      version: 1,
      values: { hours: 3 },
    });
    expect(done.text).toMatch(/ v3 .*hours=3 status=done$/);
    expect(
      (await call('scaffold', { kind: 'object', object: 'x', fields: 'a:nope' })).text,
    ).toContain('SC001');
  }, 60_000);

  it('acts as the given user: permissions apply', async () => {
    const db = await createPgliteDb(pglite);
    const pf = createPlatform(db);
    const u = await pf.createUser({ email: 'rita@example.com' });
    const [tenant] = await pf.tenantsOf((await pf.findUserByEmail('agent@example.com'))!.id);
    await pf.addMember(tenant!.id, u.id, ['requester']);
    await db.close();
    const call = await connect({ pglite, user: 'rita@example.com' });
    const r = await call('data', {
      op: 'insert',
      object: 'item',
      values: { item_code: 'X', item_name: 'X' },
    });
    expect(r).toEqual({ text: expect.stringMatching(/^item PE001 .*\n {2}hint: /), error: true });
    expect((await call('data', { op: 'get', object: 'item' })).text).toContain('get needs id');
    expect((await call('data', { op: 'list', object: 'nope' })).text).toContain(
      "unknown object 'nope'",
    );
  }, 30_000);

  it('a real database: changes need a reason, import is off; refused before connecting', async () => {
    const server = new McpServer({ name: 'specdesk', version: '0.0.0' });
    // Nothing listens on port 1: a write that connected would fail differently.
    registerDataTools(server, { dir }, run, { DATABASE_URL: 'postgres://x:y@127.0.0.1:1/none' });
    const client = new Client({ name: 'test', version: '0.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const as = { op: 'list', object: 'supplier', as: 'buyer' };
    const refused = (await client.callTool({ name: 'data', arguments: as })) as Out;
    expect(refused.content[0]!.text).toContain('only on a database without real data');
    for (const args of [
      { op: 'insert', object: 'supplier', values: { supplier_name: 'X' } },
      { op: 'update', object: 'supplier', id: 'S-1', version: 1, values: {} },
      { op: 'transition', object: 'purchase_order', id: 'PO-1', name: 'submit' },
      { op: 'comment', object: 'supplier', id: 'S-1', values: { body: 'x' } },
      { op: 'import', object: 'supplier', csv: 'supplier_name\nX', dry_run: true },
    ]) {
      const r = (await client.callTool({ name: 'data', arguments: args })) as Out;
      expect(r.isError).toBe(true);
      expect(r.content[0]!.text).toContain(
        args.op === 'import'
          ? 'data import is off on a real database'
          : `data ${args.op} on a real database needs reason`,
      );
    }
  });

  // A real PostgreSQL (nightly; locally with SPECDESK_TEST_DATABASE_URL): changes become
  // proposals and nothing is written (faz-15/05a).
  it.skipIf(!PG_URL)('a real database: changes become proposals', async () => {
    const name = `specdesk_mcp_${Date.now()}`;
    const admin = createPgDb(PG_URL!);
    await admin.exec(`CREATE DATABASE ${name}`);
    const url = PG_URL!.replace(/\/[^/]*$/, `/${name}`);
    const db = createPgDb(url);
    try {
      const { model } = await loadSpecDir(dir);
      await applyMigration(db, toPhysical(model!), { model: model! });
      const pf = createPlatform(db);
      const t = await pf.createTenant('T');
      const u = await pf.createUser({ email: 'agent@x.test' });
      await pf.addMember(t.id, u.id, ['buyer']);
      const server = new McpServer({ name: 'specdesk', version: '0.0.0' });
      registerDataTools(server, { dir, user: 'agent@x.test' }, run, { DATABASE_URL: url });
      const client = new Client({ name: 'test', version: '0.0.0' });
      const [a, b] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(a), client.connect(b)]);
      const call = async (args: Record<string, unknown>) =>
        ((await client.callTool({ name: 'data', arguments: args })) as Out).content[0]!.text;
      expect(
        await call({
          op: 'insert',
          object: 'supplier',
          values: { supplier_name: 'Acme' },
          reason: 'on an invoice',
        }),
      ).toMatch(/^proposal [0-9a-f-]{36} insert supplier open; a person approves or rejects it$/);
      expect(await call({ op: 'list', object: 'supplier' })).toBe('0 total');
      const [p] = await db.query<{ proposed_by: string; status: string }>(
        sql`SELECT proposed_by, status FROM sd_core.proposals`,
      );
      expect(p).toEqual({ proposed_by: u.id, status: 'open' });
    } finally {
      await db.close();
      await admin.exec(`DROP DATABASE ${name}`);
      await admin.close();
    }
  });

  it('--agent treats the PGlite database as real: changes become proposals (faz-15/05b)', async () => {
    const call = await connect({ pglite, agent: true });
    const before = (await call('data', { op: 'list', object: 'supplier' })).text.split('\n')[0];
    const r = await call('data', {
      op: 'insert',
      object: 'supplier',
      values: { supplier_name: 'Proposed Co' },
      reason: 'seen on an invoice',
    });
    expect(r).toEqual({
      text: expect.stringMatching(/^proposal [0-9a-f-]{36} insert supplier open; a person/),
      error: false,
    });
    expect((await call('data', { op: 'list', object: 'supplier' })).text.split('\n')[0]).toBe(
      before,
    );
    expect((await call('data', { op: 'insert', object: 'supplier', values: {} })).text).toContain(
      'needs reason',
    );
    // Refused at once, with the field names (faz-17/01).
    const bad = await call('data', {
      op: 'insert',
      object: 'supplier',
      values: { suplier_name: 'X' },
      reason: 'r',
    });
    expect(bad.error).toBe(true);
    expect(bad.text).toMatch(
      /DA002 .*\n {2}hint: did you mean 'supplier_name'\? fields: supplier_n/,
    );
    // The people who may decide hear about it, as over the API.
    const db = await createPgliteDb(pglite);
    const notes = await db.query<{ title: string }>(
      sql`SELECT title FROM sd_core.notifications WHERE link = '/_proposals'`,
    );
    await db.close();
    expect(notes.map((n) => n.title)).toEqual([expect.stringMatching(/ proposes a new supplier$/)]);
    const page = (await call('render', { route: '/_proposals' })).text;
    expect(page).toMatch(/^\[proposals\] Agent proposals · open 1\n {2}Supplier · New Supplier · /);
    expect(page).toContain('    Name: Proposed Co\n    seen on an invoice');
  });

  it('data as a role acts with that role only, and never where data may be real', async () => {
    const call = await connect({ pglite });
    const values = { supplier_name: 'By role' };
    const no = await call('data', { op: 'insert', object: 'supplier', values, as: 'requester' });
    expect(no).toMatchObject({
      error: true,
      text: expect.stringContaining('requester cannot create'),
    });
    expect((await call('data', { op: 'list', object: 'supplier', as: 'buyer' })).error).toBe(false);
    expect((await call('data', { op: 'list', object: 'supplier', as: 'boss' })).text).toMatch(
      /unknown role 'boss'\n.*roles: requester, buyer, approver/,
    );
    const agent = await connect({ pglite, agent: true });
    expect(await agent('data', { op: 'list', object: 'supplier', as: 'buyer' })).toMatchObject({
      error: true,
      text: expect.stringContaining('only on a database without real data'),
    });
  });

  it('db_apply on PostgreSQL needs --allow-apply', async () => {
    const call = await connect({});
    expect((await call('db_apply')).text).toContain('no database');
  });
});
