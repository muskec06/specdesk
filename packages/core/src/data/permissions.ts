// SPDX-License-Identifier: AGPL-3.0-or-later
import { access, allows, type Access, type ObjectDef, type Operation } from '@specdesk/spec';
import { DataError } from './errors.js';

export { hiddenFields, mayReadField, mayWriteField, modelFor } from '@specdesk/spec';
export { access, allows, can, type Access, type RowRule } from '@specdesk/spec';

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

/** An integration key's object limits (faz-11/03a): write objects may also be read. */
export function checkLimits(
  ctx: { limits?: { read?: string[]; write?: string[] }; agent?: boolean },
  object: string,
  op: Operation,
): void {
  if (ctx.agent && op !== 'read')
    throw new DataError(object, 'PE003', `an agent key may not ${op} ${object}`);
  const l = ctx.limits;
  if (!l) return;
  const write = l.write ?? [];
  const ok =
    op === 'read'
      ? write.includes(object) || (l.read ?? []).includes(object)
      : write.includes(object);
  if (!ok) {
    const allowed = op === 'read' ? [...new Set([...(l.read ?? []), ...write])] : write;
    throw new DataError(object, 'PE002', `this key may not ${op} ${object}`, {
      hint: allowed.length
        ? `the key may ${op === 'read' ? 'read' : 'write'}: ${allowed.join(', ')}`
        : `the key may not ${op === 'read' ? 'read' : 'write'} any object`,
    });
  }
}

/**
 * Whether the caller sees how a record came to be (D-195). Someone who reads it only through a
 * `where` rule (published articles) and may not change it sees the record as it is: its older
 * values and proposals may come from a time outside the rule.
 */
export function seesHistory(
  def: ObjectDef,
  ctx: { roles?: readonly string[] | undefined; userId?: string | undefined },
  doc: Readonly<Record<string, unknown>>,
): boolean {
  return historyAccess(def, ctx.roles).some((a) => allows(def, a, doc, { userId: ctx.userId }));
}

/** The access levels that show history: reading without a `where` rule, or updating. */
export function historyAccess(def: ObjectDef, roles: readonly string[] | undefined): Access[] {
  const read = access(def, roles, 'read');
  if (read === 'all') return ['all'];
  const plain = read === 'none' ? [] : read.filter((r) => r.where === undefined);
  return [plain.length ? plain : 'none', access(def, roles, 'update')];
}
