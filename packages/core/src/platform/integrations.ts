// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Integrations (faz-11/03a): an outside system is a user of its own (integration = true,
 * no password) with one live API key at a time, its roles and optional object limits.
 */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError, createPlatform, type IssuedToken, type ObjectLimits } from './service.js';

export const INTEGRATION_NAME = /^[a-z][a-z0-9_-]{0,39}$/;

export interface IntegrationOptions {
  roles: string[];
  objects?: ObjectLimits;
  /** Key lifetime in days; omitted = no expiry. */
  days?: number;
  /** Requests per minute; omitted = no limit. */
  rate?: number;
}

export type IntegrationInfo = {
  name: string;
  roles: string[];
  objects: ObjectLimits | null;
  rate_limit: number | null;
  key_id: string | null;
  expires_at: string | null;
  last_used_at: string | null;
  use_count: number;
  created_at: string | null;
};

const emailOf = (tenantId: string, name: string) =>
  `${name}@${tenantId.slice(0, 8)}.integration.invalid`;

function checkName(name: string): void {
  if (!INTEGRATION_NAME.test(name))
    throw new PlatformError('integration.name', 'PL011', `invalid integration name '${name}'`);
}

async function userOf(db: Db, tenantId: string, name: string): Promise<string> {
  checkName(name);
  const [u] = await db.query<{ id: string }>(sql`SELECT u.id FROM sd_core.users u
    JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${tenantId}
    WHERE u.integration AND u.full_name = ${name}`);
  if (!u) throw new PlatformError('integration.name', 'PL012', `no integration '${name}'`);
  return u.id;
}

/** The newest key, a revoked one included: a new key keeps its roles and limits. */
async function lastKey(db: Db, userId: string, tenantId: string) {
  const [k] = await db.query<{
    id: string;
    roles: string[] | null;
    objects: ObjectLimits | null;
    rate_limit: number | null;
  }>(
    sql`SELECT id, roles, objects, rate_limit FROM sd_core.tokens
      WHERE user_id = ${userId} AND tenant_id = ${tenantId} AND kind = 'api_key'
      ORDER BY created_at DESC, id DESC LIMIT 1`,
  );
  return k;
}

export function createIntegrations(db: Db) {
  const pf = createPlatform(db);
  const issue = (tenantId: string, userId: string, name: string, o: IntegrationOptions) =>
    pf.issueToken(tenantId, userId, {
      kind: 'api_key',
      name,
      roles: o.roles,
      ...(o.objects ? { objects: o.objects } : {}),
      ...(o.days === undefined ? {} : { ttlSeconds: Math.round(o.days * 86400) }),
      ...(o.rate ? { rateLimit: o.rate } : {}),
    });

  return {
    /** Creates the integration user, its membership and its first key. */
    async add(tenantId: string, name: string, o: IntegrationOptions): Promise<IssuedToken> {
      checkName(name);
      if (o.rate !== undefined && !(Number.isInteger(o.rate) && o.rate > 0))
        throw new PlatformError('integration.rate', 'PL014', 'rate must be a whole number > 0');
      if (!o.roles.length)
        throw new PlatformError('integration.roles', 'PL003', 'an integration needs roles');
      const [dup] = await db.query(sql`SELECT 1 FROM sd_core.users u
        JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${tenantId}
        WHERE u.integration AND u.full_name = ${name}`);
      if (dup) throw new PlatformError('integration.name', 'PL013', `integration '${name}' exists`);
      const u = await pf.createUser({ email: emailOf(tenantId, name), full_name: name });
      await db.query(sql`UPDATE sd_core.users SET integration = true WHERE id = ${u.id}`);
      await pf.addMember(tenantId, u.id, o.roles);
      return issue(tenantId, u.id, name, o);
    },

    /** Integrations of a tenant with their live key; never the secret. */
    async list(tenantId: string): Promise<IntegrationInfo[]> {
      return db.query<IntegrationInfo>(sql`SELECT u.full_name AS name, m.roles,
          k.objects, k.rate_limit, k.id AS key_id, k.expires_at, k.last_used_at,
          coalesce(k.use_count, 0)::int AS use_count, k.created_at
        FROM sd_core.users u
        JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${tenantId}
        LEFT JOIN LATERAL (SELECT * FROM sd_core.tokens t
          WHERE t.user_id = u.id AND t.tenant_id = ${tenantId} AND t.kind = 'api_key'
            AND t.revoked_at IS NULL ORDER BY t.created_at DESC LIMIT 1) k ON true
        WHERE u.integration ORDER BY u.full_name`);
    },

    /** A new key with the same roles and limits; the old one stops at once. */
    async rotate(tenantId: string, name: string, days?: number): Promise<IssuedToken> {
      const userId = await userOf(db, tenantId, name);
      const old = await lastKey(db, userId, tenantId);
      const [m] = await db.query<{ roles: string[] }>(
        sql`SELECT roles FROM sd_core.memberships WHERE tenant_id = ${tenantId} AND user_id = ${userId}`,
      );
      const next = await issue(tenantId, userId, name, {
        roles: old?.roles ?? m!.roles,
        ...(old?.objects ? { objects: old.objects } : {}),
        ...(old?.rate_limit ? { rate: old.rate_limit } : {}),
        ...(days === undefined ? {} : { days }),
      });
      if (old) await pf.revokeToken(old.id);
      return next;
    },

    /** Revokes every key of the integration; returns how many were live. */
    async revoke(tenantId: string, name: string): Promise<number> {
      const userId = await userOf(db, tenantId, name);
      const rows = await db.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
        WHERE user_id = ${userId} AND tenant_id = ${tenantId} AND revoked_at IS NULL RETURNING id`);
      return rows.length;
    },
  };
}

export type Integrations = ReturnType<typeof createIntegrations>;
