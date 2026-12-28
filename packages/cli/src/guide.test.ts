// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { allCodes, guide, run } from './index.js';
import { createMcpServer } from './mcp.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const text = guide();

/** Source files of the packages (tests and fixtures left out). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' || n === 'dist' ? [] : sources(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('agent guide (llms.txt)', () => {
  it('stays small and docs/llms.txt is the same file', async () => {
    const bytes = Buffer.byteLength(text);
    console.log(`[size] llms.txt: ${bytes} bytes`);
    expect(bytes).toBeLessThan(4096);
    expect(readFileSync(join(ROOT, 'docs/llms.txt'), 'utf8').trimEnd()).toBe(text);
    expect((await run(['guide'])).stdout).toBe(text);
  });

  it('names only commands and tools that exist', async () => {
    const usage = (await run(['--help'])).stdout;
    const cli = text.slice(text.indexOf('## CLI'), text.indexOf('## Compact'));
    const scaffold = (await run(['scaffold'])).stdout;
    for (const cmd of cli.matchAll(/(?:^specdesk |\| )([a-z0-9]+)/gm))
      expect(`${usage}\n${scaffold.replace(/scaffold /g, '  ')}`, `command ${cmd[1]}`).toContain(
        `  ${cmd[1]} `,
      );
    const server = createMcpServer({ dir: join(ROOT, 'examples/purchasing') }, run, '0');
    const client = new Client({ name: 't', version: '0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const tools = (await client.listTools()).tools.map((t) => t.name);
    const section = text.slice(text.indexOf('## MCP tools'), text.indexOf('## CLI'));
    const named = [...section.matchAll(/(?:^- [a-z]+: |, )([a-z_]+)/gm)].map((m) => m[1]!);
    expect(new Set(named)).toEqual(new Set(tools));
    expect(client.getInstructions()).toBe(text);
    const prompt = await client.getPrompt({ name: 'guide' });
    expect(prompt.messages[0]!.content).toEqual({ type: 'text', text });
    await client.close();
  });

  it('every code in the sources can be explained', async () => {
    const codes = allCodes();
    const used = new Set<string>();
    for (const f of sources(join(ROOT, 'packages')))
      for (const m of readFileSync(f, 'utf8').matchAll(/'([A-Z]{2}\d{3})'/g)) used.add(m[1]!);
    used.delete('XX001'); // the placeholder in hook stubs
    used.delete('XX000'); // PostgreSQL's own (db/faults.ts)
    for (const alg of ['RS256', 'ES256']) used.delete(alg); // JWT algorithms (oidc.ts)
    expect([...used].filter((c) => !codes.has(c))).toEqual([]);
    const families = text.slice(text.indexOf('## Code families'), text.indexOf('## Routes'));
    const named = new Set([...families.matchAll(/\b([A-Z]{2})\b/g)].map((m) => m[1]!));
    expect(named).toEqual(new Set([...codes.keys()].map((c) => c.slice(0, 2))));
    expect((await run(['explain', 'PL004'])).stdout).toBe(
      'PL004 no such user\nfix: create it with specdesk admin create-user',
    );
  });
});
