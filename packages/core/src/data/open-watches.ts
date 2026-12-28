// SPDX-License-Identifier: AGPL-3.0-or-later
/** What is past its limit now, for people, and silencing one of them for a time (faz-31/07b). */
import {
  watchBlocked,
  type ReportMeasure,
  type ReportViewDef,
  type SpecModel,
  type WatchTone,
} from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';
import type { Ctx } from './records.js';
import type { Named } from './stand-ins.js';
import { isUuid } from './uuid.js';
import { watchName } from './watches.js';

/** Thirty days: what nobody wants to hear of longer should not be watched. */
export const SILENCE_HOURS = 720;
/** Closed ones of a report that are listed. */
const CLOSED = 10;

export interface OpenWatch {
  id: string;
  object: string;
  view: string;
  /** Its place in the measures of the report. */
  measure: number;
  /** One per group of the report. */
  keys: (string | null)[];
  tone: WatchTone;
  /** At the last look. */
  value: string;
  since: string;
  /** When it was well again; null: it is open. */
  closed_at: string | null;
  /** Nobody is told of it until then, unless it gets worse. */
  muted_until: string | null;
  muted_by: Named | null;
  /** The caller has a role that is told, and so may silence it. */
  told: boolean;
}

export interface OpenWatches {
  /** Of one report, for who reads all of it: the open ones, then those over last. */
  list(ctx: Ctx, q: { object: string; view: string }): Promise<OpenWatch[]>;
  /** The open ones the caller is told of, across reports. */
  mine(ctx: Ctx, limit: number): Promise<OpenWatch[]>;
  /** For some hours from now; null: be told again. */
  silence(ctx: Ctx, id: string, hours: number | null): Promise<OpenWatch>;
}

type Row = {
  id: string;
  object: string;
  view: string;
  measure: string;
  key: string;
  tone: WatchTone;
  value: string;
  opened_at: Date | string;
  closed_at: Date | string | null;
  muted_until: Date | string | null;
  by_id: string | null;
  email: string | null;
  full_name: string | null;
};

const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString());

export function createOpenWatches(
  db: Db,
  model: SpecModel,
  clock: () => Date = () => new Date(),
): OpenWatches {
  const app = model.app.name;
  const watched = (model.views ?? []).flatMap((view) =>
    view.type === 'report'
      ? view.measures.flatMap((m, i) =>
          m.watch ? [{ view, m, i, id: `${view.object}/${view.name}/${watchName(m)}` }] : [],
        )
      : [],
  );
  const inReach = (ctx: Ctx, view: ReportViewDef) =>
    !ctx.limits?.read || ctx.limits.read.includes(view.object);
  const isTold = (ctx: Ctx, view: ReportViewDef, m: ReportMeasure) =>
    inReach(ctx, view) && (!ctx.roles || m.watch!.to.some((r) => ctx.roles!.includes(r)));
  const sees = (ctx: Ctx, view: ReportViewDef) =>
    inReach(ctx, view) && (!ctx.roles || ctx.roles.some((r) => !watchBlocked(model, view, r)));

  const read = async (
    ctx: Ctx,
    from: typeof watched,
    o: { id?: string; closed?: boolean; limit: number },
  ): Promise<OpenWatch[]> => {
    if (!from.length) return [];
    const rows = await db.query<Row>(sql`SELECT w.id, w.object, w.view, w.measure, w.key, w.tone,
        w.value, w.opened_at, w.closed_at, w.muted_until, u.id AS by_id, u.email, u.full_name
      FROM sd_core.watches w LEFT JOIN sd_core.users u ON u.id = w.muted_by
      WHERE w.tenant_id = ${ctx.tenantId} AND w.app = ${app} AND w.tone IS NOT NULL
        AND w.object || '/' || w.view || '/' || w.measure = ANY(${from.map((x) => x.id)}::text[])
        AND ${o.closed ? sql`w.closed_at IS NOT NULL` : sql`w.closed_at IS NULL`}
        ${o.id === undefined ? sql`` : sql`AND w.id = ${o.id}`}
      ORDER BY w.closed_at DESC, w.tone = 'danger' DESC, w.opened_at, w.id LIMIT ${o.limit}`);
    const now = clock();
    return rows.map((r) => {
      const at = from.find((x) => x.id === `${r.object}/${r.view}/${r.measure}`)!;
      const silent = !r.closed_at && r.muted_until !== null && new Date(r.muted_until) > now;
      return {
        id: r.id,
        object: r.object,
        view: r.view,
        measure: at.i,
        keys: JSON.parse(r.key) as (string | null)[],
        tone: r.tone,
        value: r.value,
        since: iso(r.opened_at)!,
        closed_at: iso(r.closed_at),
        muted_until: silent ? iso(r.muted_until) : null,
        muted_by: silent && r.by_id ? { id: r.by_id, email: r.email!, name: r.full_name } : null,
        told: isTold(ctx, at.view, at.m),
      };
    });
  };

  return {
    async list(ctx, q) {
      const from = watched.filter(
        ({ view }) => view.object === q.object && view.name === q.view && sees(ctx, view),
      );
      const [open, closed] = await Promise.all([
        read(ctx, from, { limit: 1000 }),
        read(ctx, from, { closed: true, limit: CLOSED }),
      ]);
      return [...open, ...closed];
    },

    async mine(ctx, limit) {
      // What an agent reads does not wait for it.
      if (ctx.agent) return [];
      return read(
        ctx,
        watched.filter((x) => isTold(ctx, x.view, x.m)),
        { limit },
      );
    },

    async silence(ctx, id, hours) {
      if (hours !== null && !(Number.isInteger(hours) && hours >= 1 && hours <= SILENCE_HOURS))
        throw new PlatformError('hours', 'PL051', `hours must be 1 to ${SILENCE_HOURS}`);
      const from = watched.filter((x) => isTold(ctx, x.view, x.m));
      const find = async () => (isUuid(id) ? await read(ctx, from, { id, limit: 1 }) : [])[0];
      const gone = () => new PlatformError('watch', 'PL052', 'it is over, or not yours to silence');
      if (!(await find())) throw gone();
      const until = hours === null ? null : new Date(clock().getTime() + hours * 3_600_000);
      await db.query(sql`UPDATE sd_core.watches SET muted_until = ${until?.toISOString() ?? null},
        muted_by = ${until ? (ctx.userId ?? null) : null}
        WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND closed_at IS NULL`);
      const after = await find();
      if (!after) throw gone();
      return after;
    },
  };
}
