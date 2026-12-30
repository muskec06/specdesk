// SPDX-License-Identifier: AGPL-3.0-or-later
/** Rows out of a server that does not keep its word (review of phase 36). */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import './data.js'; // the two need each other: this one first
import type { ObjectDef } from '@specdesk/spec';
import { atServer, find } from './data-record.js';
import { exportFromServer } from './data-server.js';

const tmp = mkdtempSync(join(tmpdir(), 'specdesk-out-'));
let server: Server;
let url = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url!.includes('/evil')) {
      res.statusCode = 422;
      const message = 'no\u001b[2J\u001b]0;mine\u0007';
      res.end(JSON.stringify({ errors: [{ target: 'x', code: 'QL001', message }] }));
    } else if (req.url!.includes('/named')) {
      const doc = { id: '1', version: 1, record_name: '\u001b]0;mine\u0007A' };
      res.end(JSON.stringify({ data: req.url!.includes('record_name') ? [] : [doc, doc] }));
    } else if (req.url!.includes('/half')) {
      res.writeHead(200, { 'content-length': '100' });
      res.write('name\nA');
      setTimeout(() => res.destroy(), 20);
    } else res.end('name\nB\n');
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

const get = (object: string, out?: string) =>
  exportFromServer(url, 'k', object, {
    filter: '',
    format: 'csv',
    names: false,
    lang: 'en',
    ...(out ? { out } : {}),
  });

it('keeps the file that is there until the new one is whole', async () => {
  const out = join(tmp, 'rows.csv');
  writeFileSync(out, 'old');
  expect((await get('half', out)).stderr).toMatch(/was cut off; nothing written/);
  expect(readFileSync(out, 'utf8')).toBe('old');
  expect((await get('all', out)).stdout).toBe(`wrote ${out} (7 bytes)`);
  expect(readFileSync(out, 'utf8')).toBe('name\nB\n');
  expect((await get('all', join(tmp, 'none', 'rows.csv'))).stderr).toMatch(
    /^cannot write .*ENOENT/,
  );
  expect((await get('all', tmp)).stderr).toMatch(/^cannot write/);
  expect(readdirSync(tmp)).toEqual(['rows.csv']);
});

it('does not let a server steer the terminal', async () => {
  const { stderr } = await get('evil');
  expect(stderr).toMatch(/^x QL001 no /);
  expect(stderr).not.toMatch(/\p{Cc}/u);
});

it('does not write the password of an address into a message', async () => {
  const at = atServer('http://ann:secret@127.0.0.1:1', 'k', 'x');
  const said = await at.list('limit=1').then(
    () => '',
    (e: Error) => e.message,
  );
  expect(said).toMatch(/^no answer from http:/);
  expect(said).not.toContain('secret');
});

it('names records without what would steer the terminal', async () => {
  const def = { name: 'named', fields: [], title_field: 'name' } as unknown as ObjectDef;
  const said = await find(atServer(url, 'k', 'named'), def, 'A');
  expect(said).toMatch(/is not one alone\n {2}hint: .*mine A, .*mine A$/);
});
