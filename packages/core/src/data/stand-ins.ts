// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stand-ins (faz-24/03c, D-255): somebody who is away names one person who runs transitions for
 * them on some days. What that person does stays theirs, "on behalf of" the one away.
 */
import { localDate, type SpecModel } from '@specdesk/spec';
import { join, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';
import type { Ctx } from './records.js';
import { isUuid } from './uuid.js';

export interface Named {
  id: string;
  email: string;
  name: string | null;
}

/** `user` stands in, or is stood in for, from day to day (both included, on the app's clock). */
export interface StandIn {
  user: Named;
  from: string;
  to: string;
}

export interface StandIns {
  /** Who stands in for the caller, now or later. */
  mine: StandIn | null;
  /** Whom the caller stands in for, now or later. */
  for: StandIn[];
}

/** Somebody the caller stands in for today, with their roles. */
export interface Represented extends Named {
  roles: string[];
}

const LONGEST = 366;

const isDay = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** The active members `userId` stands in for on `today`; `only` asks for one of them. */
export async function representedBy(
  db: Db,
  tenantId: string,
  userId: string | undefined,
  today: string,
  only?: string,
): Promise<Represented[]> {
  if (!userId || (only !== undefined && !isUuid(only))) return [];
  const rows = await db.query<{
    id: string;
    email: string;
    full_name: string | null;
    roles: string[];
  }>(sql`SELECT u.id, u.email, u.full_name, m.roles FROM sd_core.stand_ins s
    JOIN sd_core.users u ON u.id = s.user_id AND u.active
    JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = s.tenant_id AND m.active
    WHERE s.tenant_id = ${tenantId} AND s.stand_in_id = ${userId}
      AND ${today}::date BETWEEN s.from_date AND s.to_date
      ${only === undefined ? sql`` : sql`AND s.user_id = ${only}`}
    ORDER BY coalesce(u.full_name, u.email), u.id`);
  return rows.map((r) => ({ id: r.id, email: r.email, name: r.full_name, roles: r.roles }));
}

/** `users` and whoever stands in for them on `today`. */
export async function withStandIns(
  db: Db,
  tenantId: string,
  users: string[],
  today: string,
): Promise<string[]> {
  const ids = users.filter((x) => isUuid(x));
  if (!ids.length) return users;
  const rows = await db.query<{ id: string }>(sql`SELECT stand_in_id AS id FROM sd_core.stand_ins
    WHERE tenant_id = ${tenantId} AND ${today}::date BETWEEN from_date AND to_date
      AND user_id IN (${join(ids.map((x) => sql`${x}`))})`);
  return [...new Set([...users, ...rows.map((r) => r.id)])];
}

export interface StandInService {
  get(ctx: Ctx): Promise<StandIns>;
  /** Names the caller's stand-in (id or email); one at a time. */
  set(ctx: Ctx, input: { user?: unknown; from?: unknown; to?: unknown }): Promise<StandIns>;
  end(ctx: Ctx): Promise<StandIns>;
}

export function createStandIns(
  db: Db,
  model: SpecModel,
  clock: () => Date = () => new Date(),
): StandInService {
  const today = () => localDate(clock(), model.app.timezone);
  const me = (ctx: Ctx): string => {
    if (!ctx.userId) throw new PlatformError('stand_in', 'PL038', 'only a person has a stand-in');
    return ctx.userId;
  };

  async function get(ctx: Ctx): Promise<StandIns> {
    const id = me(ctx);
    const rows = await db.query<{
      own: boolean;
      id: string;
      email: string;
      full_name: string | null;
      from: string;
      to: string;
    }>(sql`SELECT s.user_id = ${id} AS own, u.id, u.email, u.full_name,
        s.from_date::text AS "from", s.to_date::text AS "to"
      FROM sd_core.stand_ins s
      JOIN sd_core.users u
        ON u.id = CASE WHEN s.user_id = ${id} THEN s.stand_in_id ELSE s.user_id END
      WHERE s.tenant_id = ${ctx.tenantId} AND ${id} IN (s.user_id, s.stand_in_id)
        AND s.to_date >= ${today()}::date
      ORDER BY s.from_date, u.email`);
    const shown = (r: (typeof rows)[number]): StandIn => ({
      user: { id: r.id, email: r.email, name: r.full_name },
      from: r.from,
      to: r.to,
    });
    const own = rows.find((r) => r.own);
    return { mine: own ? shown(own) : null, for: rows.filter((r) => !r.own).map(shown) };
  }

  return {
    get,
    async set(ctx, input) {
      const id = me(ctx);
      const { from, to } = input;
      const bad = (field: string, why: string) =>
        new PlatformError(`stand_in.${field}`, 'PL038', why);
      if (!isDay(from)) throw bad('from', 'give the first day as YYYY-MM-DD');
      if (!isDay(to)) throw bad('to', 'give the last day as YYYY-MM-DD');
      if (to < from) throw bad('to', `${to} is before ${from}`);
      if (to < today()) throw bad('to', `${to} is over`);
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= LONGEST)
        throw bad('to', 'a year at most');
      const who = String(input.user ?? '').trim();
      const [u] = await db.query<{ id: string }>(sql`SELECT u.id FROM sd_core.users u
        JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${ctx.tenantId}
          AND m.active
        WHERE u.active AND NOT u.integration
          AND ${isUuid(who) ? sql`u.id = ${who}` : sql`lower(u.email) = ${String(who).toLowerCase()}`}`);
      if (!u) throw bad('user', who ? `'${who}' is not a member here` : 'name a person');
      if (u.id === id) throw bad('user', 'name somebody else');
      await db.query(sql`INSERT INTO sd_core.stand_ins
          (tenant_id, user_id, stand_in_id, from_date, to_date)
        VALUES (${ctx.tenantId}, ${id}, ${u.id}, ${from}::date, ${to}::date)
        ON CONFLICT (tenant_id, user_id) DO UPDATE SET stand_in_id = excluded.stand_in_id,
          from_date = excluded.from_date, to_date = excluded.to_date, created_at = now()`);
      return get(ctx);
    },
    async end(ctx) {
      await db.query(sql`DELETE FROM sd_core.stand_ins
        WHERE tenant_id = ${ctx.tenantId} AND user_id = ${me(ctx)}`);
      return get(ctx);
    },
  };
}
