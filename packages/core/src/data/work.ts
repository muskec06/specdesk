// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Assignments, MyAssignment } from './assignments.js';
import type { Proposal, Proposals } from './proposals.js';
import type { Ctx } from './records.js';

/** Entries of each kind at most; `more` tells when there are others. */
export const WORK_LIMIT = 200;

export interface Work {
  /** The caller's open assignments, earliest due date first (so overdue ones lead). */
  assignments: MyAssignment[];
  /** Open proposals the caller may decide, newest first. */
  proposals: Proposal[];
  more: boolean;
}

/** What waits for the caller, across objects (faz-17/03). */
export async function myWork(
  ctx: Ctx,
  services: { assignments: Assignments; proposals: Proposals },
): Promise<Work> {
  const [a, p] = await Promise.all([
    services.assignments.mine(ctx, WORK_LIMIT + 1),
    services.proposals.list(ctx, { decidable: true, limit: WORK_LIMIT }),
  ]);
  return {
    assignments: a.slice(0, WORK_LIMIT),
    proposals: p,
    more: a.length > WORK_LIMIT || p.length === WORK_LIMIT,
  };
}
