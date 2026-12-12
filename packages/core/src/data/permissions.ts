// SPDX-License-Identifier: AGPL-3.0-or-later
import { access, type Access, type ObjectDef, type Operation } from '@specdesk/spec';
import { DataError } from './errors.js';

export { access, can, type Access } from '@specdesk/spec';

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
