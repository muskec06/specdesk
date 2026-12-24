// SPDX-License-Identifier: AGPL-3.0-or-later
/** Approval by several people (D-254): who has approved a transition and who is still needed. */
import type { Approvals } from './model.js';

/** `have` of `need` approvals; `missing` are the roles still needed when each one approves. */
export interface ApprovalCount {
  need: number;
  have: number;
  missing: string[];
}

/**
 * Counts approvals given by people with the roles in `given`, one entry per person. With `each`
 * a person stands for one role only, whichever helps most.
 */
export function countApprovals(
  need: Approvals['need'],
  roles: readonly string[],
  given: readonly (readonly string[])[],
): ApprovalCount {
  if (need !== 'each') return { need, have: Math.min(need, given.length), missing: [] };
  /** role → the person who stands for it (a matching, found by augmenting paths). */
  const by = new Map<string, number>();
  const place = (person: number, seen: Set<string>): boolean =>
    given[person]!.some((r) => {
      if (!roles.includes(r) || seen.has(r)) return false;
      seen.add(r);
      const other = by.get(r);
      if (other !== undefined && !place(other, seen)) return false;
      by.set(r, person);
      return true;
    });
  given.forEach((_, person) => place(person, new Set()));
  return { need: roles.length, have: by.size, missing: roles.filter((r) => !by.has(r)) };
}

/** Whether somebody with `mine` brings the count further. */
export const helps = (
  need: Approvals['need'],
  roles: readonly string[],
  given: readonly (readonly string[])[],
  mine: readonly string[],
): boolean =>
  countApprovals(need, roles, [...given, mine]).have > countApprovals(need, roles, given).have;
