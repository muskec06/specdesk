// SPDX-License-Identifier: AGPL-3.0-or-later
/** Live updates (faz-15/04a): writes announce themselves; servers fan them out over SSE. */
import { access, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Ctx } from '../data/records.js';

/** The NOTIFY channel of every specdesk process on one database. */
export const LIVE_CHANNEL = 'specdesk_live';

/** A change, ids only: clients refetch what they show. */
export interface LiveEvent {
  tenant: string;
  app: string;
  object: string;
  /** Record id. */
  id: string;
  kind: 'record' | 'comment' | 'assignment' | 'proposal';
  /** record: insert, update, delete or the transition name; others: add, edit, remove… */
  action: string;
  /** User who made the change. */
  by: string | null;
  /** `created_by` of the record, for roles that read only their own rows. */
  owner: string | null;
}

/** Announces a change inside the writing transaction: PostgreSQL sends it on commit. */
export async function publishLive(tx: Db, e: LiveEvent): Promise<void> {
  await tx.query(sql`SELECT pg_notify(${LIVE_CHANNEL}, ${JSON.stringify(e)})`);
}

/** Whether `ctx` may see an event: same tenant and app, read access to the object and row. */
export function maySee(model: SpecModel, ctx: Ctx, e: LiveEvent): boolean {
  if (e.tenant !== ctx.tenantId || e.app !== model.app.name) return false;
  if (ctx.limits?.read && !ctx.limits.read.includes(e.object)) return false;
  const def = model.objects.find((o) => o.name === e.object);
  if (!def) return false;
  const a = access(def, ctx.roles, 'read');
  return a === 'all' || (a === 'own' && !!ctx.userId && e.owner === ctx.userId);
}

export interface LiveHub {
  /** Whether the database can deliver notifications (PGlite and PostgreSQL can). */
  readonly available: boolean;
  /** Calls `fn` with every event until the returned function is called. */
  subscribe(fn: (e: LiveEvent) => void): Promise<() => void>;
  /** Stops listening (server shutdown). */
  close(): Promise<void>;
}

/** One LISTEN per process, started with the first subscriber, shared by all of them. */
export function createLiveHub(db: Db): LiveHub {
  const subs = new Set<(e: LiveEvent) => void>();
  let stop: Promise<() => Promise<void>> | undefined;
  const deliver = (payload: string): void => {
    let e: LiveEvent;
    try {
      e = JSON.parse(payload) as LiveEvent;
    } catch {
      return;
    }
    for (const fn of subs) fn(e);
  };
  return {
    available: db.listen !== undefined,
    async subscribe(fn) {
      if (!db.listen) return () => undefined;
      stop ??= db.listen(LIVE_CHANNEL, deliver);
      try {
        await stop;
      } catch (e) {
        stop = undefined;
        throw e;
      }
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    async close() {
      subs.clear();
      const s = stop;
      stop = undefined;
      if (s) await (await s)();
    },
  };
}
