// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from './index.js';
import { createMcpServer, parseMcpArgs } from './mcp.js';

const APP = resolve(import.meta.dirname, '../../../examples/purchasing');
const BROKEN = resolve(import.meta.dirname, '../../spec/fixtures/references');

async function connect(dir: string) {
  const server = createMcpServer({ dir }, run, '0.0.0');
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type Out = { content: { type: string; text: string }[]; isError?: boolean };
const textOf = (r: unknown) => (r as Out).content.map((c) => c.text).join('\n');

let client: Client;
beforeAll(async () => {
  client = await connect(APP);
});
afterAll(() => client.close());

describe('specdesk mcp (read tools)', () => {
  it('lists small tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'schema',
      'check',
      'objects',
      'render',
      'explain',
      'scaffold',
      'add_package',
      'spec_write',
      'spec_patch',
      'hook_write',
      'db_plan',
      'db_apply',
      'data',
    ]);
    const bytes = JSON.stringify(tools).length;
    console.log(`[size] MCP tools/list: ${bytes} bytes`);
    expect(bytes).toBeLessThan(5000); // + after_restore (21/02a), 4.5 KB until data import (D-106), + add_package (D-126), + data as (20/03)
  });

  it('schema and check return the CLI text', async () => {
    const schema = textOf(await client.callTool({ name: 'schema', arguments: {} }));
    expect(schema).toBe((await run(['schema'])).stdout);
    const wf = textOf(await client.callTool({ name: 'schema', arguments: { topic: 'workflow' } }));
    expect(wf).toContain('transitions');
    const check = await client.callTool({ name: 'check', arguments: {} });
    expect((check as Out).isError).toBeUndefined();
    expect(textOf(check)).toMatch(/^ok /);
  });

  it('objects: one line each, detail for one', async () => {
    const all = textOf(await client.callTool({ name: 'objects', arguments: {} }));
    expect(all.split('\n')).toContain(
      'purchase_order: 12 fields; views board, deliveries, form, items_bought, list, order_print, schedule, spend, spend_by_month, spend_this_year; workflow on status',
    );
    const po = textOf(
      await client.callTool({ name: 'objects', arguments: { object: 'purchase_order' } }),
    );
    expect(po).toContain('  supplier link>supplier*');
    expect(po).toContain('  grand_total money = subtotal + tax_total');
    expect(po).toContain('price money* <- item.last_price');
    expect(po).toContain('hook before_save: check_dates');
    expect(po).toContain(
      '  status select(draft|pending_approval|approved|sent|received|cancelled)',
    );
    expect(po).toContain('permissions: buyer read,create,update,delete; approver read,update;');
    expect(po).toContain(
      'transition approve: pending_approval -> approved (approver) if grand_total > 0 approvals 2 if grand_total > 50000 not_by',
    );
    expect(po).toContain('final ');
    const bad = await client.callTool({ name: 'objects', arguments: { object: 'order' } });
    expect((bad as Out).isError).toBe(true);
    expect(textOf(bad)).toContain("unknown object 'order'");
  });

  it('render prints a screen with sample data', async () => {
    const r = await client.callTool({
      name: 'render',
      arguments: { route: '/purchase_order/@1', lang: 'en' },
    });
    expect(textOf(r)).toMatch(/^\[form purchase_order PO-/);
    expect(textOf(r)).toContain('transitions:');
    const bad = await client.callTool({ name: 'render', arguments: { route: '/nope' } });
    expect((bad as Out).isError).toBe(true);
  }, 30_000);

  it('explain and bad input are tool results, not protocol errors', async () => {
    expect(
      textOf(await client.callTool({ name: 'explain', arguments: { code: 'WF001' } })),
    ).toContain('WF001');
    const r = await client.callTool({ name: 'schema', arguments: { topic: 'nope' } });
    expect((r as Out).isError).toBe(true);
  });

  it('a broken spec reports through check and objects', async () => {
    const c = await connect(BROKEN);
    const check = await c.callTool({ name: 'check', arguments: {} });
    expect((check as Out).isError).toBe(true);
    expect(textOf(check)).toMatch(/:\d+ [A-Z]{2}\d{3} /);
    const objects = await c.callTool({ name: 'objects', arguments: {} });
    // The errors themselves, where and what (faz-35/06).
    expect(textOf(objects)).toMatch(/^mcp spec has \d+ error\(s\)\n\S+:\d+ [A-Z]{2}\d{3} /);
    await c.close();
  });

  it('parses arguments', () => {
    expect(parseMcpArgs(['app'])).toEqual({ dir: 'app' });
    expect(parseMcpArgs([])).toMatchObject({ code: 2 });
    expect(parseMcpArgs(['app', '--pglite', 'x', '--allow-apply'])).toEqual({
      dir: 'app',
      pglite: 'x',
      allowApply: true,
    });
    expect(parseMcpArgs(['app', '--nope'])).toMatchObject({ code: 2 });
  });
});
