// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Files and records are kept in two places, and a server can end between the two. So a file that
 * is about to come or go is noted first; what is still noted an hour later was not finished, and
 * the database tells whether a record has the file (D-326).
 */
import type { SpecModel } from '@specdesk/spec';
import { maybeKept } from '../db/faults.js';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { isUuid } from '../data/uuid.js';
import type { SystemJob } from '../jobs/runner.js';
import { toPhysical } from '../schema/physical.js';
import type { FileStore } from './store.js';

/** An upload of an hour is over; until then its file belongs to who sends it. */
const HOUR = 3_600_000;
export const FILES_JOB = 'sd:files';

/** Notes files whose record is about to go. A full disk must not keep them from going. */
export async function noteGoing(store: FileStore, keys: readonly string[]): Promise<void> {
  await store.journal?.note(keys).catch(() => undefined);
}

/** Deletes files no record has. What cannot be deleted now stays noted, and goes later. */
export async function discard(store: FileStore, keys: readonly string[]): Promise<void> {
  for (const key of keys)
    try {
      await store.delete(key);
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
  const drop = o.drop ?? [];
  const added = add.map((x) => x.key);
  if (added.length) await store.journal?.note(added);
  if (drop.length) await noteGoing(store, drop);
  let out: T;
  try {
    for (const x of add) await store.put(x.key, x.data);
    out = await save();
  } catch (e) {
    // The record may be there after all: only the database can tell, later.
    if (!maybeKept(e)) {
      await discard(store, added);
      await store.journal?.settle(drop).catch(() => undefined);
    }
    throw e;
  }
  await store.journal?.settle(added).catch(() => undefined);
  await discard(store, drop);
  return out;
}

/** Looks at what was noted before `before` and deletes the files no record has; how many. */
export async function sweepFiles(
  db: Db,
  model: SpecModel,
  store: FileStore,
  before: Date,
): Promise<number> {
  const { schema } = toPhysical(model);
  let gone = 0;
  for (const key of (await store.journal?.before(before)) ?? []) {
    const [tenant = '', object = '', id = ''] = key.split('/');
    const def = model.objects.find((o) => o.name === object);
    const fields = def?.fields.filter((f) => f.type === 'attachment') ?? [];
    let held = true;
    if (def && isUuid(tenant) && isUuid(id)) {
      held = false;
      for (const f of fields) {
        const [row] = await db.query(sql`SELECT 1 AS x FROM ${ident(schema, def.name)}
          WHERE tenant_id = ${tenant} AND position(${id} in ${ident(f.name)}::text) > 0 LIMIT 1`);
        held ||= row !== undefined;
      }
    }
    // An object the app no longer has: its files stay as they are.
    if (held) await store.journal!.settle([key]);
    else {
      await store.delete(key);
      await store.journal!.settle([key]);
      gone++;
    }
  }
  return gone;
}

/** The hourly look; `run` can be called at the start of a server too. */
export function filesJob(
  db: Db,
  model: () => SpecModel,
  store: FileStore,
  onDone?: (n: number) => void,
): SystemJob {
  return {
    name: FILES_JOB,
    cron: '23 * * * *',
    async run(now) {
      const n = await sweepFiles(db, model(), store, new Date(now.getTime() - HOUR));
      if (n) onDone?.(n);
    },
  };
}
