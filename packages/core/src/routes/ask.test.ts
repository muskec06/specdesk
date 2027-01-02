// SPDX-License-Identifier: AGPL-3.0-or-later
/** Questions to other servers (D-422), asked of a server of this test. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import type { ServerDef, SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AskFault, createAsk, createAskSender, givenAnswers, type AskRequest } from './ask.js';

const KEY = 'k3y-hunter2';
let http: Server;
let base: string;
let seen: { method: unknown; url: unknown; headers: IncomingMessage['headers']; body: string }[];

const answers: Record<string, (res: ServerResponse) => unknown> = {
  '/v1/ok': (res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"n":1}'),
  '/v1/text': (res) => res.writeHead(200, { 'content-type': 'text/plain' }).end('fine'),
  '/v1/empty': (res) => res.writeHead(204).end(),
  '/v1/bad': (res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"n":'),
  '/v1/no': (res) =>
    res.writeHead(422, { 'content-type': 'application/json' }).end('{"why":"closed"}'),
  '/v1/away': (res) => res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end(),
  // The head comes, the rest does not.
  '/v1/half': (res) => res.writeHead(200, { 'content-type': 'application/json' }).write('{"n"'),
  '/v1/slow': () => undefined,
  '/v1/cut': (res) => res.destroy(),
  '/v1/big': (res) => res.writeHead(200).end(Buffer.alloc(5_000_001, 'x')),
};

beforeAll(async () => {
  http = createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => (body += d.toString()));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const path = req.url!.split('?')[0]!;
      (answers[path] ?? ((r: ServerResponse) => r.writeHead(404).end()))(res);
    });
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}/v1`;
});
afterAll(() => {
  http.closeAllConnections();
  http.close();
});

const maker: ServerDef = {
  name: 'maker',
  url: '${MAKER_URL}',
  headers: { authorization: 'Bearer ${MAKER_KEY}' },
  timeout: 300,
};
const asking = (
  env: Record<string, string> = {},
  { allowPrivate = true, reads = false, stop = new AbortController().signal } = {},
) => {
  seen = [];
  const send = createAskSender({
    env: { MAKER_URL: base, MAKER_KEY: KEY, ...env },
    allowPrivate,
  });
  return createAsk({ app: { servers: [maker] } } as unknown as SpecModel, send, stop, reads);
};
const fault = async (r: AskRequest, env?: Record<string, string>, more?: object) => {
  const e = await asking(env, more)('maker', r).then(
    () => 'answered',
    (x: unknown) => x,
  );
  // Neither what is logged nor what is told has the key.
  expect(inspect(e, { showHidden: true, depth: 9 })).not.toContain('hunter2');
  return e instanceof AskFault ? `${e.reason} | ${e.said} | ${e.message}` : (e as Error).message;
};

describe('asking another server', () => {
  it('asks below its address, with its key, and reads what comes', async () => {
    const ask = asking();
    expect(await ask('maker', { path: '/ok', query: { type: 'a&b', no: null, n: 2 } })).toEqual({
      n: 1,
    });
    expect(seen[0]).toMatchObject({ method: 'GET', url: '/v1/ok?type=a%26b&n=2', body: '' });
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(await ask('maker', { path: '/ok', body: { a: 1 } })).toEqual({ n: 1 });
    expect(seen[1]).toMatchObject({ method: 'POST', body: '{"a":1}' });
    expect(await ask('maker', { path: '/text' })).toBe('fine');
    expect(await ask('maker', { path: '/empty' })).toBeNull();
  });

  it('tells what happened instead of an answer', async () => {
    const said = await Promise.all(
      ['/slow', '/half', '/cut', '/bad', '/big', '/away'].map((path) => fault({ path })),
    );
    expect(said).toEqual([
      'late | maker did not answer in time | maker did not answer in time: 300 ms',
      'late | maker did not answer in time | maker did not answer in time: 300 ms',
      expect.stringMatching(/^gone \| maker cannot be reached \|/),
      'wrong | maker gave an answer that cannot be read | maker gave an answer that cannot be read: no JSON',
      expect.stringMatching(/^wrong .*more than 5000000 bytes$/),
      'status | maker answered 302 | maker answered 302',
    ]);
    const e = (await asking()('maker', { path: '/no' }).catch((x: unknown) => x)) as AskFault;
    expect([e.status, e.answer]).toEqual([422, { why: 'closed' }]);
    // A log prints the fields of an error: what another server said stays out of it.
    expect(JSON.stringify({ ...e })).not.toContain('closed');
    expect(await fault({ path: '/ok' }, { MAKER_URL: 'http://127.0.0.1:1' })).toMatch(
      /^gone \| maker cannot be reached \|/,
    );
  });

  it('ends with the route that waits for it', async () => {
    const stop = new AbortController();
    const ask = asking({}, { stop: stop.signal });
    setTimeout(() => stop.abort(), 30);
    await expect(ask('maker', { path: '/slow' })).rejects.toMatchObject({ reason: 'late' });
  });

  it('what is not set up is told without its value', async () => {
    const setup = /^setup \| maker is not set up here \| maker is not set up here: /;
    expect(await fault({}, { MAKER_KEY: '' })).toMatch(/MAKER_KEY is not set$/);
    for (const env of [
      { MAKER_KEY: `${KEY}\nx: y` },
      { MAKER_URL: `https://me:${KEY}@api.test` },
      { MAKER_URL: `https://api.test/?key=${KEY}` },
      { MAKER_URL: `file:///${KEY}` },
      { MAKER_URL: KEY },
    ])
      expect(await fault({ path: '/ok' }, env)).toMatch(setup);
    expect(await fault({ path: '/ok' }, {}, { allowPrivate: false })).toMatch(
      /setup .* private address \(127\.0\.0\.1\); set WEBHOOK_ALLOW_PRIVATE=true/,
    );
    expect(seen).toEqual([]);
  });

  it('goes nowhere else', async () => {
    const ask = asking();
    for (const path of ['ok', '/../ok', '/a/%2E%2e/ok', '/ok?x=1', '/ok#a', '/a\\b', '/./ok'])
      await expect(ask('maker', { path })).rejects.toThrow('path begins with /');
    // Two slashes are a path, not another server.
    await expect(ask('maker', { path: '//other.test/ok' })).rejects.toMatchObject({ status: 404 });
    await expect(ask('other')).rejects.toThrow("ctx.ask('other'): no such server; servers: maker");
    await expect(ask('maker', { method: 'GET', body: 1 })).rejects.toThrow('a GET has no body');
    await expect(asking({}, { reads: true })('maker', { path: '/ok', body: {} })).rejects.toThrow(
      'a route with method: get asks with GET',
    );
    expect(seen).toEqual([]);
  });

  it('is answered in a test without a network', async () => {
    const model = { app: { servers: [maker] } } as unknown as SpecModel;
    const ask = createAsk(
      model,
      givenAnswers({
        'maker GET /a': [1],
        'maker GET /b': { $fails: 503 },
        'maker GET /c': { $fails: 'late' },
      }),
      new AbortController().signal,
      false,
    );
    expect(await ask('maker', { path: '/a' })).toEqual([1]);
    await expect(ask('maker', { path: '/b' })).rejects.toMatchObject({ status: 503 });
    await expect(ask('maker', { path: '/c' })).rejects.toMatchObject({ reason: 'late' });
    await expect(ask('maker', { path: '/d' })).rejects.toThrow(
      "no answer is given for 'maker GET /d'",
    );
  });
});
