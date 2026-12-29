// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How long one statement of the database may take (D-342). It goes with the work that asks, not with
 * the connection: a request sets it, and jobs, upgrades and the command line have none.
 * PostgreSQL stops the statement; the database inside the process (PGlite) cannot.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const limits = new AsyncLocalStorage<number>();

/** Runs `fn` with a limit in milliseconds for each statement; 0 is none. */
export const withTimeLimit = <T>(ms: number, fn: () => T): T => limits.run(ms, fn);

/** The limit of the work under way; 0 is none. */
export const timeLimit = (): number => limits.getStore() ?? 0;

/** Rows that are asked for while they are sent: each part has the limit, whoever asks for it. */
export async function* limitedRows<T>(ms: number, rows: AsyncIterator<T>): AsyncGenerator<T> {
  try {
    for (;;) {
      const next = await withTimeLimit(ms, () => rows.next());
      if (next.done) return;
      yield next.value;
    }
  } finally {
    await rows.return?.();
  }
}
