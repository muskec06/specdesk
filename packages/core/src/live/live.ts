// SPDX-License-Identifier: AGPL-3.0-or-later
/** Live updates (faz-15/04a): writes announce themselves; servers fan them out over SSE. */
import { access, allows, readRuleFields, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { withLinked } from '../data/linked.js';
import { withinLimits } from '../data/permissions.js';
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
  /** record: insert, update, delete, restore or the transition name; others: add, edit, remove… */
  action: string;
  /** User who made the change. */
  by: string | null;
  /** `created_by` of the record, for roles that read only their own rows. */
  owner: string | null;
  /** Before and after: the fields the object's `where` rules read (D-195); never sent out. */
  rows?: Record<string, unknown>[];
}

/** Longest value an event carries for a row rule; a longer one matches no rule. */
const RULE_VALUE_MAX = 200;
/** Most bytes of all of them, so that the event fits into a notice of the database. */
const ROWS_MAX = 6_000;

/** `owner` and `rows` of an event, from the record's states (the newest first). */
export async function rowOf(
  tx: Db,
  def: ObjectDef,
  states: readonly (Readonly<Record<string, unknown>> | undefined)[],
): Promise<Pick<LiveEvent, 'owner' | 'rows'>> {
  const docs = states.filter((d) => d !== undefined);
  const owner = (docs[0]?.['created_by'] as string | undefined) ?? null;
  const rows = await readersOf(tx, def, docs);
  return rows ? { owner, rows } : { owner };
}

/** What the row rules of the object read of each state; undefined when they read nothing. */
async function readersOf(
  tx: Db,
  def: ObjectDef,
  docs: readonly Readonly<Record<string, unknown>>[],
): Promise<Record<string, unknown>[] | undefined> {
  const names = readRuleFields(def);
  if (!names.length) return undefined;
  const all = (await withLinked(tx, def, docs)).map((d) =>
    Object.fromEntries(
      names
        .filter((n) => !(n.includes('.') && !Object.hasOwn(d, n)))
        .filter((n) => !(typeof d[n] === 'string' && d[n].length > RULE_VALUE_MAX))
        // Lists are cut below: never those of the record itself.
        .map((n) => [n, Array.isArray(d[n]) ? [...(d[n] as unknown[])] : (d[n] ?? null)]),
    ),
  );
  // A notice holds 8000 bytes: of longer ones those hear who the shorter lists name.
  const size = () => Buffer.byteLength(JSON.stringify(all));
  while (size() > ROWS_MAX) {
    const lists = all.flatMap((r) => Object.values(r).filter(Array.isArray) as unknown[][]);
    const longest = lists.sort((a, b) => b.length - a.length)[0];
    if (!longest?.length) break;
    longest.splice(Math.floor(longest.length / 2));
  }
  return all;
}

/** Announces a change inside the writing transaction: PostgreSQL sends it on commit. */
export async function publishLive(tx: Db, e: LiveEvent): Promise<void> {
  await tx.query(sql`SELECT pg_notify(${LIVE_CHANNEL}, ${JSON.stringify(e)})`);
}

/** Records of one change that are announced one by one; of more, one for each group of readers. */
export const LIVE_EACH = 50;

/**
 * Announces records that follow a change elsewhere, batch by batch. A list loads again for one
 * event as for ten thousand, so past `LIVE_EACH` only those are told that others may see.
 */
export function publishMany(
  tx: Db,
  model: SpecModel,
  def: ObjectDef,
  e: { tenant: string; action: string },
): (batch: readonly { before: Row; after: Row }[]) => Promise<void> {
  const seen = new Set<string>();
  let told = 0;
  return async (batch) => {
    const events: string[] = [];
    const states = batch.flatMap((c) => [c.after, c.before]);
    const who = await readersOf(tx, def, states);
    for (const [i, { after }] of batch.entries()) {
      const rows = who?.slice(2 * i, 2 * i + 2);
      const owner = (after['created_by'] as string | null | undefined) ?? null;
      const key = JSON.stringify([owner, rows]);
      if (seen.has(key) && told >= LIVE_EACH) continue;
      seen.add(key);
      told++;
      events.push(
        JSON.stringify({
          tenant: e.tenant,
          app: model.app.name,
          object: def.name,
          id: after['id'] as string,
          kind: 'record',
          action: e.action,
          by: null,
          owner,
          ...(rows ? { rows } : {}),
        } satisfies LiveEvent),
      );
    }
    if (events.length)
      await tx.query(sql`SELECT pg_notify(${LIVE_CHANNEL}, x) FROM unnest(${events}::text[]) x`);
  };
}

/** Whether `ctx` may see an event: same tenant and app, read access to the object and row. */
export function maySee(model: SpecModel, ctx: Ctx, e: LiveEvent): boolean {
  if (e.tenant !== ctx.tenantId || e.app !== model.app.name) return false;
  if (!withinLimits(ctx, e.object, 'read')) return false;
  const def = model.objects.find((o) => o.name === e.object);
  if (!def) return false;
  const a = access(def, ctx.roles, 'read');
  // Before or after the change: a record that leaves the caller's rows is news too.
  return (e.rows?.length ? e.rows : [{}]).some((r) =>
    allows(def, a, { ...r, created_by: e.owner }, { userId: ctx.userId }),
  );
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
