// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ConnectionFault,
  HookError,
  memoryStore,
  testDb,
  TimeLimitFault,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { toHttp } from './errors.js';
import { databaseRoom } from './room.js';

const full = () => Object.assign(new Error('could not extend file'), { code: '53100' });

describe('faults of the machines (faz-32/09)', () => {
  it('have codes of their own, without what the machine said', () => {
    const gone = new Error('connect ECONNREFUSED 10.0.0.7:5432');
    const cases: [unknown, number, string, RegExp][] = [
      [new ConnectionFault(gone), 503, 'AP503', /nothing was saved/],
      [new ConnectionFault(gone, true), 503, 'AP503', /look whether it is there/],
      [full(), 507, 'AP507', /no room/],
      [new TimeLimitFault(30_000, gone), 504, 'AP504', /too long.*nothing was saved/],
      [new HookError('h', 'o', 'after_save', full()), 507, 'AP507', /no room/],
    ];
    for (const [e, status, code, says] of cases) {
      const r = toHttp(e);
      expect(r.status).toBe(status);
      expect(r.errors[0]).toMatchObject({ code, message: expect.stringMatching(says) as string });
      expect(JSON.stringify(r)).not.toContain('10.0.0.7');
    }
  });

  it('remembers a full database until something can be written again', async () => {
    const db = await testDb();
    let no = false;
    const some: Db = {
      ...db,
      transaction: (fn) => (no ? Promise.reject(full()) : db.transaction(fn)),
    };
    const room = databaseRoom(some, 0);
    expect(await room.look()).toBeUndefined();
    no = true;
    room.met(Object.assign(new Error('x'), { code: 'ENOSPC' }));
    expect(await room.look()).toBeUndefined();
    room.met(full());
    expect(await room.look()).toBe('no room');
    no = false;
    expect(await room.look()).toBeUndefined();
    expect(await db.query({ text: `SELECT to_regclass('sd_room') AS t`, values: [] })).toEqual([
      { t: null },
    ]);
    await db.close();
  }, 30_000);

  it('are in the health, which stays 200 while people can read', async () => {
    const db = await testDb();
    const { model } = loadSpec([{ path: 'app.yaml', text: 'app: a\nroles: [r]\n' }]);
    const files = { ...memoryStore(), fault: () => Promise.resolve('no room' as const) };
    const app = await createServer({ db, model: model!, files });
    const r = await app.inject({ url: '/api/v1/_health' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: 'limited', files: 'no room' });
    await app.close();
    await db.close();
  }, 30_000);
});
