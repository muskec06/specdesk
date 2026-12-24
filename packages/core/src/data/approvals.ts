// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Approvals of a transition that several people must run (D-254). An approval counts for the
 * version of the record it was given on: whatever changes the record takes it back.
 */
import type { Approvals, Blocker, Transition } from '@specdesk/spec';
import { countApprovals, helps, type ApprovalCount } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Ctx } from './records.js';
import type { Named } from './stand-ins.js';

export interface Approver {
  user: Named;
  /** Who the user stood in for (faz-24/03c). */
  for?: Named;
  at: string;
}

/** Where a transition stands: `missing` are the roles still needed when each one approves. */
export interface ApprovalState extends ApprovalCount {
  given: Approver[];
  /** The caller has approved. */
  mine: boolean;
}

export interface GivenApproval extends Approver {
  transition: string;
  roles: string[];
}

interface At {
  tenantId: string;
  app: string;
  object: string;
  recordId: string;
}

/** The approvals that count on this version of the record, oldest first. */
export async function readApprovals(
  db: Db,
  at: At,
  version: number,
  transition?: string,
): Promise<GivenApproval[]> {
  const rows = await db.query<{
    transition: string;
    roles: string[] | string;
    at: string | Date;
    id: string;
    email: string;
    full_name: string | null;
    b_id: string | null;
    b_email: string | null;
    b_name: string | null;
  }>(sql`SELECT a.transition, a.roles, a.at, u.id, u.email, u.full_name,
      b.id AS b_id, b.email AS b_email, b.full_name AS b_name
    FROM sd_core.approvals a JOIN sd_core.users u ON u.id = a.user_id
    LEFT JOIN sd_core.users b ON b.id = a.behalf_of
    WHERE a.tenant_id = ${at.tenantId} AND a.app = ${at.app} AND a.object = ${at.object}
      AND a.record_id = ${at.recordId} AND a.version = ${version}
      ${transition === undefined ? sql`` : sql`AND a.transition = ${transition}`}
    ORDER BY a.at, u.id`);
  return rows.map((r) => ({
    transition: r.transition,
    roles: typeof r.roles === 'string' ? (JSON.parse(r.roles) as string[]) : r.roles,
    at: new Date(r.at).toISOString(),
    user: { id: r.id, email: r.email, name: r.full_name },
    ...(r.b_id && r.b_email ? { for: { id: r.b_id, email: r.b_email, name: r.b_name } } : {}),
  }));
}

/** The roles somebody approves `t` with. */
const standing = (t: Transition, ctx: Ctx): string[] =>
  t.roles.filter((r) => ctx.roles?.includes(r));

/** Where `t` stands for the caller: what stops them, and whether they are the last one needed. */
export function tally(
  t: Transition,
  need: Approvals['need'],
  given: GivenApproval[],
  ctx: Ctx,
): { state: ApprovalState; last: boolean; blocker?: Blocker } {
  const roles = given.map((g) => g.roles);
  const count = countApprovals(need, t.roles, roles);
  // One person counts once: neither twice themselves, nor beside whoever stands in for them.
  const taken = new Set(given.flatMap((g) => [g.user.id, ...(g.for ? [g.for.id] : [])]));
  const mine = ctx.userId !== undefined && taken.has(ctx.userId);
  const theirs = ctx.behalf !== undefined && taken.has(ctx.behalf);
  const state: ApprovalState = {
    ...count,
    given: given.map((g) => ({ user: g.user, at: g.at, ...(g.for ? { for: g.for } : {}) })),
    mine,
  };
  const wanted = count.missing.length
    ? `role ${count.missing.join(' and ')}`
    : `${count.need - count.have} more`;
  const own = standing(t, ctx);
  const why =
    ctx.userId === undefined
      ? `'${t.name}' needs the approval of a person`
      : theirs && !mine
        ? `'${t.name}' has that person's approval; it waits for ${wanted}`
        : mine
          ? `you approved '${t.name}'; it waits for ${wanted}`
          : !helps(need, t.roles, roles, own)
            ? `'${t.name}' waits for ${wanted}`
            : undefined;
  if (why !== undefined) return { state, last: false, blocker: { kind: 'approval', message: why } };
  const after = countApprovals(need, t.roles, [...roles, own]);
  return { state, last: after.have >= after.need };
}

export async function giveApproval(
  tx: Db,
  at: At,
  version: number,
  t: Transition,
  ctx: Ctx,
): Promise<void> {
  await tx.query(sql`INSERT INTO sd_core.approvals
      (tenant_id, app, object, record_id, transition, user_id, roles, version, behalf_of)
    VALUES (${at.tenantId}, ${at.app}, ${at.object}, ${at.recordId}, ${t.name}, ${ctx.userId!},
      ${JSON.stringify(standing(t, ctx))}::jsonb, ${version}, ${ctx.behalf ?? null})
    ON CONFLICT (tenant_id, app, object, record_id, transition, user_id)
      DO UPDATE SET roles = excluded.roles, version = excluded.version,
        behalf_of = excluded.behalf_of, at = now()`);
}

/** The record moved on: what was given before counts for nothing. */
export async function forgetApprovals(tx: Db, at: At): Promise<void> {
  await tx.query(sql`DELETE FROM sd_core.approvals WHERE tenant_id = ${at.tenantId}
    AND app = ${at.app} AND object = ${at.object} AND record_id = ${at.recordId}`);
}
