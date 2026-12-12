// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef, Operation } from '@specdesk/spec';
import { DataError } from './errors.js';

/**
 * What a caller may do on an object (D-030).
 * - `none`: no role grants the operation.
 * - `all`: every row of the tenant.
 * - `own`: only rows the caller created (created_by = userId).
 */
export type Access = 'none' | 'all' | 'own';

/**
 * Access of `roles` to `op` on `object`. `roles` undefined means trusted code
 * (hooks, seeds, CLI); the API always passes the roles of the token.
 */
export function access(
  object: ObjectDef,
  roles: readonly string[] | undefined,
  op: Operation,
): Access {
  if (roles === undefined) return 'all';
  let result: Access = 'none';
  for (const role of roles) {
    const p = object.permissions[role];
    if (!p?.ops.includes(op)) continue;
    if (!p.only || op === 'create') return 'all';
    result = 'own';
  }
  return result;
}

/** True when `roles` may do `op` on `object` on at least some rows. */
export function can(
  object: ObjectDef,
  roles: readonly string[] | undefined,
  op: Operation,
): boolean {
  return access(object, roles, op) !== 'none';
}

/** Throws PE001 when no role grants `op`; returns the row access otherwise. */
export function demand(
  object: ObjectDef,
  roles: readonly string[] | undefined,
  op: Operation,
): Exclude<Access, 'none'> {
  const a = access(object, roles, op);
  if (a === 'none') {
    const who = roles?.length ? `role(s) ${roles.join(', ')}` : 'a user without roles';
    const allowed = Object.entries(object.permissions)
      .filter(([, p]) => p.ops.includes(op))
      .map(([r]) => r);
    throw new DataError(object.name, 'PE001', `${who} cannot ${op} ${object.name}`, {
      hint: allowed.length ? `allowed roles: ${allowed.join(', ')}` : `no role may ${op} it`,
    });
  }
  return a;
}
