// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who `--user <email>` is for commands on data: their rights in one organisation. */
import type { Ctx, createPlatform } from '@specdesk/core';

export async function actingUser(
  pf: Pick<ReturnType<typeof createPlatform>, 'findUserByEmail' | 'tenantsOf' | 'userLang'>,
  email: string,
  tenantId: string | undefined,
): Promise<Ctx | string> {
  const user = await pf.findUserByEmail(email);
  const all = user ? await pf.tenantsOf(user.id) : [];
  if (!user || !all.length)
    return `user PL004 no user '${email}' with a tenant\n  hint: create it with specdesk admin`;
  if (!user.active) return `user PL004 user '${email}' is deactivated`;
  // The same number can stand on a record of each.
  if (tenantId === undefined && all.length > 1)
    return `user PL004 '${email}' is in several organisations\n  hint: pass --tenant (${all.map((t) => `${t.id} ${t.name}`).join(', ')})`;
  const tenant = tenantId === undefined ? all[0]! : all.find((t) => t.id === tenantId);
  if (!tenant) return `user PL004 '${email}' is not a member of tenant '${tenantId ?? ''}'`;
  const lang = await pf.userLang(user.id);
  return { tenantId: tenant.id, userId: user.id, roles: tenant.roles, ...(lang ? { lang } : {}) };
}
