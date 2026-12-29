// SPDX-License-Identifier: AGPL-3.0-or-later
/** Answers nobody reads, over real connections (D-342); in full in scripts/breaks.mjs. */
import { connect, type AddressInfo, type Socket } from 'node:net';
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { afterEach, describe, expect, it } from 'vitest';
import type { AnswerLimits } from './answers.js';
import { createServer } from './app.js';

const MB = 1024 * 1024;
const ends: (() => unknown)[] = [];
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
});

async function server(answers: Partial<AnswerLimits>) {
  const model = loadSpec([
    { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
    {
      path: 'objects/note.yaml',
      text: 'object: note\nfields:\n  text: { type: longtext }\npermissions: { r: all }\n',
    },
  ]).model!;
  const db: Db = await testDb();
  ends.push(() => db.close());
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const t = await pf.createTenant('Acme');
  const token = async (name: string) => {
    const u = await pf.createUser({ email: `${name}@acme.test` });
    await pf.addMember(t.id, u.id, ['r']);
    return (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
  };
  const [ann, bob] = [await token('ann'), await token('bob')];
  const app = await createServer({ db, model, answers });
  ends.push(() => app.close());
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  const call = async (key: string, path: string) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
      headers: { authorization: `Bearer ${key}` },
    });
    const text = await r.text();
    return { status: r.status, text, headers: r.headers };
  };
  /** Asks and reads nothing. */
  const ignore = (key: string, path: string): Socket => {
    const c = connect(port, '127.0.0.1');
    c.on('error', () => undefined);
    c.write(`GET /api/v1${path} HTTP/1.1\r\nhost: x\r\nauthorization: Bearer ${key}\r\n\r\n`);
    c.pause();
    ends.push(() => c.destroy());
    return c;
  };
  for (let i = 0; i < 40; i++) {
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/note',
      headers: { authorization: `Bearer ${ann}` },
      payload: { text: `${i} `.repeat(70_000) },
    });
    expect(r.statusCode).toBe(201);
  }
  return { ann, bob, call, ignore, port };
}
const until = async (what: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await what()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
};

describe('answers nobody reads', () => {
  // Eight megabytes: more than the connection itself takes. One such is always sent.
  const LARGE = '/note?limit=40';
  const SMALL = '/note?limit=1';

  it('refuses more for that person only, and serves them again when they read', async () => {
    const s = await server({ person: 6 * MB });
    expect((await s.call(s.ann, LARGE)).text.length).toBeGreaterThan(7 * MB);
    const sockets = Array.from({ length: 3 }, () => s.ignore(s.ann, LARGE));
    expect(await until(async () => (await s.call(s.ann, SMALL)).status === 429)).toBe(true);
    const no = await s.call(s.ann, SMALL);
    expect(JSON.parse(no.text)).toMatchObject({ errors: [{ target: 'server', code: 'AP009' }] });
    expect(no.headers.get('retry-after')).toBe('5');
    expect((await s.call(s.bob, SMALL)).status).toBe(200);
    sockets.forEach((c) => c.resume());
    expect(await until(async () => (await s.call(s.ann, SMALL)).status === 200)).toBe(true);
  }, 60_000);

  it('ends a connection that takes nothing, and not one that is read', async () => {
    const s = await server({ person: 6 * MB, unread: 300 });
    s.ignore(s.ann, LARGE);
    expect(await until(async () => (await s.call(s.ann, SMALL)).status === 429)).toBe(true);
    // Nobody reads and nobody goes: the server ends them.
    expect(await until(async () => (await s.call(s.ann, SMALL)).status === 200)).toBe(true);
    const csv = await s.call(s.ann, '/note?format=csv');
    expect(csv.text.trim().split('\n')).toHaveLength(41);
  }, 60_000);

  it('answers one after the other when many ask at once, and forgets who left', async () => {
    const s = await server({});
    const some = Array.from({ length: 40 }, () => s.ignore(s.ann, SMALL));
    some.slice(0, 20).forEach((c) => c.destroy());
    const all = await Promise.all(Array.from({ length: 60 }, () => s.call(s.ann, SMALL)));
    expect(all.every((r) => r.status === 200)).toBe(true);
    // A refusal in the line gives the turn on as well.
    const wrong = await Promise.all(Array.from({ length: 40 }, () => s.call(s.ann, '/nothing')));
    expect(wrong.every((r) => r.status === 404)).toBe(true);
    expect((await s.call(s.ann, SMALL)).status).toBe(200);
  }, 60_000);
});
