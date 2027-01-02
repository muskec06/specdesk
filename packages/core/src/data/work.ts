// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Assignments, MyAssignment } from './assignments.js';
import type { OpenWatch, OpenWatches } from './open-watches.js';
import type { Proposal, Proposals } from './proposals.js';
import { recordTitle } from './record-access.js';
import type { Ctx, RecordService } from './records.js';
import { representedBy, type Named } from './stand-ins.js';
import { access, localDate, type SpecModel } from '@specdesk/spec';
import type { Db } from '../db/types.js';

/** Entries of each kind at most; `more` tells when there are others. */
export const WORK_LIMIT = 200;

/** Records looked at per object for approvals, those waiting longest first. */
const APPROVAL_SCAN = 100;

/** A transition with `approvals` that waits for the caller (D-254, D-255). */
export interface MyApproval {
  object: string;
  record_id: string;
  title: string;
  transition: string;
  /** The version to approve: the record as it was listed. */
  version: number;
  /** People the caller may approve for, when not for themselves. */
  for?: Named[];
  /** The other transitions the caller may run on it now, as "Send back". */
  others?: string[];
}

export interface Work {
  approvals: MyApproval[];
  /** The caller's open assignments, earliest due date first (so overdue ones lead). */
  assignments: MyAssignment[];
  /** Open proposals the caller may decide, newest first. */
  proposals: Proposal[];
  /** Numbers past their limit that the caller is told of, the worse ones first. */
  watches: OpenWatch[];
  more: boolean;
}

/**
 * Transitions with `approvals` the caller may run now, for themselves or for somebody they stand
 * in for. Every record is asked as its form asks, so the two always agree.
 */
export async function myApprovals(
  db: Db,
  model: SpecModel,
  records: RecordService,
  ctx: Ctx,
): Promise<{ list: MyApproval[]; more: boolean }> {
  const list: MyApproval[] = [];
  let more = false;
  if (!ctx.roles || ctx.agent) return { list, more };
  const people = await representedBy(
    db,
    ctx.tenantId,
    ctx.userId,
    localDate(new Date(), model.app.timezone),
  );
  const roles = new Set([...ctx.roles, ...people.flatMap((p) => p.roles)]);
  for (const def of model.objects) {
    const wf = def.workflow;
    const steps = (wf?.transitions ?? []).filter(
      (t) => t.approvals && t.roles.some((r) => roles.has(r)),
    );
    if (!wf || !steps.length || access(def, ctx.roles, 'read') === 'none') continue;
    if (ctx.limits?.read && !ctx.limits.read.includes(def.name)) continue;
    const page = await records.list(ctx, def.name, {
      where: [{ field: wf.field, op: 'in', value: [...new Set(steps.flatMap((t) => t.from))] }],
      sort: [{ field: 'updated_at', dir: 'asc' }],
      limit: APPROVAL_SCAN,
    });
    more ||= page.total > page.rows.length;
    for (const doc of page.rows) {
      const options = await records.transitions(ctx, def.name, doc.id);
      const others = options
        .filter((t) => t.allowed && !steps.some((x) => x.name === t.name))
        .map((t) => t.name);
      for (const t of options) {
        if (!steps.some((x) => x.name === t.name) || (!t.allowed && !t.for)) continue;
        list.push({
          object: def.name,
          record_id: doc.id,
          title: recordTitle(def, doc, doc.id),
          transition: t.name,
          version: doc.version,
          ...(t.allowed ? {} : { for: t.for! }),
          ...(others.length ? { others } : {}),
        });
      }
    }
  }
  return { list, more };
}

/** What waits for the caller, across objects (faz-17/03). */
export async function myWork(
  ctx: Ctx,
  services: {
    assignments: Assignments;
    proposals: Proposals;
    watches: OpenWatches;
    approvals: (ctx: Ctx) => ReturnType<typeof myApprovals>;
  },
): Promise<Work> {
  const [a, p, w, n] = await Promise.all([
    services.assignments.mine(ctx, WORK_LIMIT + 1),
    services.proposals.list(ctx, { decidable: true, limit: WORK_LIMIT }),
    services.approvals(ctx),
    services.watches.mine(ctx, WORK_LIMIT + 1),
  ]);
  return {
    approvals: w.list,
    assignments: a.slice(0, WORK_LIMIT),
    proposals: p,
    watches: n.slice(0, WORK_LIMIT),
    more: a.length > WORK_LIMIT || n.length > WORK_LIMIT || p.length === WORK_LIMIT || w.more,
  };
}
