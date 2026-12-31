// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Files and records are kept in two places, and a server can end between the two. So a file that
 * is about to come or go is noted first; what is still noted an hour later was not finished, and
 * the database tells whether a record has the file (D-326).
 */
import { maybeKept } from '../db/faults.js';
import { ident, sql, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { isUuid } from '../data/uuid.js';
import { appSchema } from '../schema/physical.js';
import type { SystemJob } from '../jobs/runner.js';
import { storeWithNames } from '../data/renames.js';
import { smallKey, TAKE_OUT_FOLDER, type FileStore } from './store.js';

/** An upload of an hour is over; until then its file belongs to who sends it. */
const HOUR = 3_600_000;
export const FILES_JOB = 'sd:files';

/** Notes files whose record is about to go. A full disk must not keep them from going. */
export async function noteGoing(store: FileStore, keys: readonly string[]): Promise<void> {
  await store.journal?.note(keys).catch(() => undefined);
}

/** A picture never leaves its small version behind. */
async function drop(store: FileStore, key: string): Promise<void> {
  await store.delete(smallKey(key));
  await store.delete(key);
}

/** Deletes files no record has. What cannot be deleted now stays noted, and goes later. */
export async function discard(store: FileStore, keys: readonly string[]): Promise<void> {
  for (const key of keys)
    try {
      await drop(store, key);
      await store.journal?.settle([key]);
    } catch {
      // Noted: the next round of `sweepFiles` takes it.
    }
}

/**
 * Keeps files and a record together: the files in `add` are there when `save` runs and go again
 * when it fails, those in `drop` go once it is done.
 */
export async function withFiles<T>(
  store: FileStore,
  o: { add?: readonly { key: string; data: Uint8Array }[]; drop?: readonly string[] },
  save: () => Promise<T>,
): Promise<T> {
  const add = o.add ?? [];
  const going = o.drop ?? [];
  const added = add.map((x) => x.key);
  if (added.length) await store.journal?.note(added);
  if (going.length) await noteGoing(store, going);
  let out: T;
  try {
    for (const x of add) await store.put(x.key, x.data);
    out = await save();
  } catch (e) {
    // The record may be there after all: only the database can tell, later.
    if (!maybeKept(e)) {
      await discard(store, added);
      await store.journal?.settle(going).catch(() => undefined);
    }
    throw e;
  }
  await store.journal?.settle(added).catch(() => undefined);
  await discard(store, going);
  return out;
}

/**
 * The tables that may hold a file with this key. One folder can serve several apps, so it is not
 * the app that sweeps that is asked, but every app of the database.
 */
async function holders(db: Db, object: string): Promise<Sql[]> {
  if (object === TAKE_OUT_FOLDER) return [sql`${ident('sd_core', 'take_outs')}`];
  const rows = await db.query<{ schema: string }>(sql`
    SELECT table_schema AS schema FROM information_schema.columns
    WHERE table_schema LIKE 'app\\_%' AND table_name = ${object} AND column_name = 'tenant_id'`);
  // An object keeps its files where they were before it was renamed (D-387).
  const moved = await db.query<{ app: string; object: string }>(sql`
    SELECT r.app, r.object FROM sd_core.renames r WHERE r.was = ${object} AND r.field = ''
      AND to_regclass(format('%I.%I', 'app_' || r.app, r.object)) IS NOT NULL`);
  return [
    ...rows.map((r) => sql`${ident(r.schema, object)}`),
    ...moved.map((r) => sql`${ident(appSchema(r.app), r.object)}`),
  ];
}

/** Looks at what was noted before `before` and deletes the files no record has; how many. */
export async function sweepFiles(db: Db, store: FileStore, before: Date): Promise<number> {
  let gone = 0;
  for (const key of (await store.journal?.before(before)) ?? []) {
    const [tenant = '', object = '', id = ''] = key.split('/');
    // Of another database that uses the same folder: that one looks after it.
    if (!isUuid(tenant) || !isUuid(id)) continue;
    const [ours] = await db.query(sql`SELECT 1 AS x FROM sd_core.tenants WHERE id = ${tenant}`);
    if (!ours) continue;
    const tables = await holders(db, object);
    // An object no app has any more: its files stay as they are.
    let held = !tables.length;
    for (const table of tables) {
      const [row] = await db.query(sql`SELECT 1 AS x FROM ${table} r
        WHERE r.tenant_id = ${tenant} AND position(${id} in r::text) > 0 LIMIT 1`);
      held ||= row !== undefined;
    }
    if (!held) {
      await drop(storeWithNames(db, store), key);
      gone++;
    }
    await store.journal!.settle([key]);
  }
  return gone;
}

/** The hourly look; `run` can be called at the start of a server too. */
export function filesJob(db: Db, store: FileStore, onDone?: (n: number) => void): SystemJob {
  return {
    name: FILES_JOB,
    cron: '23 * * * *',
    async run(now) {
      const n = await sweepFiles(db, store, new Date(now.getTime() - HOUR));
      if (n) onDone?.(n);
    },
  };
}
