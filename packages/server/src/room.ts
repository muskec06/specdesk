// SPDX-License-Identifier: AGPL-3.0-or-later
import { faultOf, type Db } from '@specdesk/core';

/** Not at every call: anyone may ask for the health. */
const EVERY = 5_000;
class Enough extends Error {}

/**
 * Whether the disk of the database is full. PostgreSQL has no question for that, so it is known
 * once a save meets it; from then on each look tries to write a little, until that works.
 */
export function databaseRoom(db: Db, every = EVERY) {
  let full = false;
  let looked = 0;
  return {
    met(e: unknown) {
      // 53100 is the word of PostgreSQL; a full disk of the files has another.
      if (faultOf(e) === 'room' && says53100(e)) full = true;
    },
    async look(): Promise<'no room' | undefined> {
      if (full && Date.now() - looked >= every) {
        looked = Date.now();
        try {
          await db.transaction(async (tx) => {
            // About a megabyte, and nothing of it stays.
            await tx.exec(
              'CREATE TEMP TABLE sd_room ON COMMIT DROP AS SELECT generate_series(1, 25000) AS n',
            );
            throw new Enough();
          });
        } catch (e) {
          full = !(e instanceof Enough);
        }
      }
      return full ? 'no room' : undefined;
    },
  };
}

function says53100(e: unknown): boolean {
  for (let at = e, n = 0; at instanceof Error && n < 5; at = at.cause, n++)
    if ((at as { code?: unknown }).code === '53100') return true;
  return false;
}
