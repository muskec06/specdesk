// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rate counters in PostgreSQL (faz-13/04a, D-163), so every server process behind a load
 * balancer sees the same counts: fixed windows for request limits, a failure log for
 * sign-in attempts. Times are epoch milliseconds from the caller's clock.
 */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';

export interface RateStore {
  /** Counts a hit in the window of `now`; returns the count including this hit. */
  hit(key: string, windowMs: number, now: number): Promise<number>;
  /** Failures of `key` since `since`: how many and the oldest time. */
  failures(key: string, since: number): Promise<{ count: number; oldest: number | null }>;
  addFailure(key: string, now: number): Promise<void>;
  clearFailures(key: string): Promise<void>;
}

/** Old rows are removed now and then, by whichever process happens to count. */
const SWEEP_EVERY = 500;

export function createRateStore(db: Db): RateStore {
  let calls = 0;
  const sweep = async (now: number) => {
    if (++calls % SWEEP_EVERY) return;
    // Nothing here is kept longer than a day.
    const before = now - 86_400_000;
    await db.query(sql`DELETE FROM sd_core.rate_windows WHERE window_start < ${before}`);
    await db.query(sql`DELETE FROM sd_core.login_failures WHERE at < ${before}`);
  };
  return {
    async hit(key, windowMs, now) {
      const start = Math.floor(now / windowMs) * windowMs;
      const [r] = await db.query<{ count: number }>(sql`
        INSERT INTO sd_core.rate_windows (key, window_start, count) VALUES (${key}, ${start}, 1)
        ON CONFLICT (key, window_start) DO UPDATE SET count = sd_core.rate_windows.count + 1
        RETURNING count`);
      await sweep(now);
      return r!.count;
    },
    async failures(key, since) {
      const [r] = await db.query<{ count: number; oldest: number | null }>(sql`
        SELECT count(*)::int AS count, min(at)::float8 AS oldest FROM sd_core.login_failures
        WHERE key = ${key} AND at > ${since}`);
      return { count: r!.count, oldest: r!.oldest === null ? null : Number(r!.oldest) };
    },
    async addFailure(key, now) {
      await db.query(sql`INSERT INTO sd_core.login_failures (key, at) VALUES (${key}, ${now})`);
      await sweep(now);
    },
    async clearFailures(key) {
      await db.query(sql`DELETE FROM sd_core.login_failures WHERE key = ${key}`);
    },
  };
}
