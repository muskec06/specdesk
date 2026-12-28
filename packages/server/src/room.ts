// SPDX-License-Identifier: AGPL-3.0-or-later
import { databaseFull, type Db } from '@specdesk/core';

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
      if (databaseFull(e)) full = true;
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
