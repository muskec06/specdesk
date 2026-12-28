// SPDX-License-Identifier: AGPL-3.0-or-later
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { HookError } from '../hooks/types.js';
import { ConnectionFault, databaseFull, faultOf, maybeKept } from './faults.js';
import { createPgDb, type PgPoolLike } from './pg.js';

const lost = () => new Error('Connection terminated unexpectedly');
const coded = (code: string) => Object.assign(new Error(code), { code });

/** A pool whose connection is gone from the statement `from` on. */
function pool(from: string) {
  const conn = new EventEmitter();
  const released: unknown[] = [];
  let gone = false;
  const query = (text: string) => {
    if (text.startsWith(from)) gone = true;
    return gone ? Promise.reject(lost()) : Promise.resolve({ rows: [] });
  };
  const p = Object.assign(new EventEmitter(), {
    query,
    connect: () =>
      Promise.resolve(Object.assign(conn, { query, release: (e?: unknown) => released.push(e) })),
    end: () => Promise.resolve(),
  });
  return { db: createPgDb(p as unknown as PgPoolLike), p, conn, released };
}
const failure = (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) => e,
  );

describe('a connection that is lost (faz-32/09)', () => {
  it('tells the first thing that went wrong and does not give the connection back', async () => {
    const { db, conn, released } = pool('insert');
    const e = await failure(db.transaction((tx) => tx.exec('insert')));
    expect(e).toBeInstanceOf(ConnectionFault);
    expect((e as Error).message).toBe(
      'the database does not answer: Connection terminated unexpectedly',
    );
    expect(maybeKept(e)).toBe(false);
    expect(released).toEqual([expect.any(Error)]);
    // Said once more by the client later: nobody falls over it.
    expect(() => conn.emit('error', lost())).not.toThrow();
  });

  it('keeps the error of the work when only the rollback fails', async () => {
    const { db, released } = pool('ROLLBACK');
    const e = await failure(db.transaction(() => Promise.reject(new Error('mine'))));
    expect((e as Error).message).toBe('mine');
    expect(released).toEqual([expect.any(Error)]);
  });

  it('tells it from inside a savepoint too, where rolling back fails as well', async () => {
    const e = await failure(
      pool('insert').db.transaction((tx) => tx.transaction((t) => t.exec('insert'))),
    );
    expect(faultOf(e)).toBe('connection');
  });

  it('says that it does not know when the answer to the commit is missing', async () => {
    const e = await failure(pool('COMMIT').db.transaction(() => Promise.resolve(1)));
    expect(maybeKept(e)).toBe(true);
    expect((e as Error).message).toContain('before it confirmed the work');
  });

  it('lives on when an idle one breaks', () => {
    const { p } = pool('none');
    expect(() => p.emit('error', lost())).not.toThrow();
  });
});

describe('LISTEN on a connection', () => {
  const listening = async () => {
    const x = pool('none');
    const stop = await x.db.listen!('c', () => undefined);
    return { ...x, stop };
  };

  it('is given back once, also when that connection breaks later', async () => {
    const { conn, released, stop } = await listening();
    await stop();
    conn.emit('error', lost());
    expect(released).toEqual([undefined]);
  });

  it('is not given back again by the end when it broke before', async () => {
    const { conn, released, stop } = await listening();
    conn.emit('error', lost());
    await stop();
    expect(released).toEqual([expect.any(Error)]);
  });

  it('lets go of a connection that comes after the end', async () => {
    vi.useFakeTimers();
    const { p, conn, released, stop } = await listening();
    conn.emit('error', lost());
    const { connect } = p;
    let come: () => void = () => undefined;
    p.connect = () => new Promise((r) => (come = () => void connect().then(r)));
    await vi.advanceTimersByTimeAsync(1100);
    await stop();
    come();
    await vi.advanceTimersByTimeAsync(10);
    vi.useRealTimers();
    expect(released).toEqual([expect.any(Error), undefined]);
  });
});

describe('faultOf', () => {
  it('knows a full disk and a lost database, also behind the error of a hook', () => {
    for (const code of ['53100', 'ENOSPC', 'EDQUOT']) expect(faultOf(coded(code))).toBe('room');
    // A new connection to a database whose disk is full: no code of its own.
    const init = Object.assign(new Error('could not write init file'), { code: 'XX000' });
    expect(faultOf(init)).toBe('room');
    expect(databaseFull(init)).toBe(true);
    expect(databaseFull(coded('ENOSPC'))).toBe(false);
    expect(faultOf(new HookError('h', 'o', 'after_save', new ConnectionFault(lost())))).toBe(
      'connection',
    );
  });
  it('leaves others alone: a mail server that refuses is not the database', () => {
    for (const e of [
      coded('ECONNREFUSED'),
      coded('23505'),
      coded('XX000'),
      new Error('x'),
      'text',
      undefined,
    ])
      expect(faultOf(e)).toBeUndefined();
  });
});
