// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Ctx } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { hashPassword, verifyPassword, nobodysHash } from './password.js';

/** Role that manages people and integrations in the app; `admin init` gives it. */
export const ADMIN_ROLE = 'admin';

export type TokenKind = 'session' | 'api_key';

export type Tenant = {
  id: string;
  name: string;
};

// A type alias (not an interface) so it fits the Row constraint of db.query.
export type User = {
  id: string;
  email: string;
  full_name: string | null;
  active: boolean;
};

export type KeyInfo = {
  id: string;
  name: string | null;
  /** null = all roles of the member. */
  roles: string[] | null;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
  /** Its writes become proposals (faz-15/05a). */
  agent: boolean;
};

export interface IssuedToken {
  id: string;
  /** The secret; shown once, only its hash is stored. */
  token: string;
  expires_at: string | null;
}

export interface IssueOptions {
  kind: TokenKind;
  /** Subset of the member's roles (API keys); omitted = all member roles. */
  roles?: string[];
  name?: string;
  /** Lifetime in seconds; omitted = no expiry. */
  ttlSeconds?: number;
  /** Objects the key may read and write, narrower than its roles (integrations). */
  objects?: ObjectLimits;
  /** Requests per minute the key may make; omitted = no limit. */
  rateLimit?: number;
  /** An agent key (faz-15/05a): it reads, and its writes become proposals. */
  agent?: boolean;
  /** A session the identity provider opened; the second step is the provider's (faz-26/01). */
  sso?: boolean;
  /** Browser and system of a session, in words (`deviceOf`). */
  device?: string | null;
}

/** Object limits of a key: `write` objects may also be read. */
export interface ObjectLimits {
  read?: string[];
  write?: string[];
}

/** Codes of platform errors (users, tenants, members, saved filters). */
export const PLATFORM_CODES = {
  PL001: { title: 'invalid email', hint: 'give an address like name@example.com' },
  PL002: { title: 'email already registered', hint: 'use the existing user or another email' },
  PL003: {
    title: 'not a member of the tenant',
    hint: 'add the user with specdesk admin add-member',
  },
  PL004: { title: 'no such user', hint: 'create it with specdesk admin create-user' },
  PL005: { title: 'no such tenant', hint: 'list tenants or create one with specdesk admin' },
  PL006: { title: 'saved filter not found', hint: 'list the saved filters of the object' },
  PL007: {
    title: 'may not share',
    hint: 'sharing a saved filter needs a role that may create the object',
  },
  PL008: { title: 'invalid value', hint: 'give a value of the expected form' },
  PL009: {
    title: 'already set up',
    hint: 'admin init runs once on an empty database; use create-tenant and create-user',
  },
  PL010: {
    title: 'database from a newer specdesk',
    hint: 'run the specdesk release that wrote it, or restore a backup made by this one',
  },
  PL011: {
    title: 'invalid integration name',
    hint: 'use lower case letters, digits, _ and -, starting with a letter (erp-sync)',
  },
  PL012: { title: 'no such integration', hint: "list them with 'specdesk admin integration list'" },
  PL013: {
    title: 'integration exists',
    hint: "rotate its key with 'specdesk admin integration rotate'",
  },
  PL014: { title: 'invalid rate limit', hint: 'give requests per minute, e.g. --rate 120' },
  PL015: { title: 'comment not found', hint: 'list the comments of the record' },
  PL016: {
    title: 'may not change the comment',
    hint: 'only its author edits a comment; its author or a role that may delete the record deletes it',
  },
  PL017: {
    title: 'mentioned person cannot read the record',
    hint: 'mention a member who may read it, or write the name without @',
  },
  PL018: { title: 'comments are off', hint: 'the object has comments: false in its spec' },
  PL019: {
    title: 'assignee cannot read the record',
    hint: 'assign a member who may read it (specdesk admin add-member)',
  },
  PL020: { title: 'assignment not found', hint: 'list the assignments of the record' },
  PL021: { title: 'already assigned', hint: 'change the due date of the open assignment instead' },
  PL022: {
    title: 'may not change the assignment',
    hint: 'assigning needs update permission on the record; the assignee may mark it done',
  },
  PL023: {
    title: 'bad timeline cursor',
    hint: 'pass `before` exactly as the previous page returned it in `next`',
  },
  PL024: { title: 'proposal not found', hint: 'list the open proposals (GET /_proposals)' },
  PL025: {
    title: 'proposal already decided',
    hint: 'an approved or rejected proposal stays as it is; propose again',
  },
  PL026: {
    title: 'proposal is stale',
    hint: 'the record changed after it was proposed; reject it and propose again from the current record',
  },
  PL027: { title: 'no such person', hint: 'list the people of the tenant (GET /_admin/people)' },
  PL028: { title: 'invalid roles', hint: 'give one or more roles of the app, or admin' },
  PL029: {
    title: 'account of another tenant',
    hint: 'the operator adds it with specdesk admin add-member; after its owner confirms the account is theirs',
  },
  PL030: {
    title: 'last admin',
    hint: 'give another person who has signed in the admin role first',
  },
  PL031: { title: 'no password links', hint: 'PASSWORD_LOGIN=false: sign in with the provider' },
  PL032: { title: 'link does not work', hint: 'ask an admin for a new one' },
  PL033: { title: 'person is deactivated', hint: 'activate the person first' },
  PL034: { title: 'password refused', hint: 'use a longer one, not your email address' },
  PL035: { title: 'too many report emails', hint: 'remove one you no longer read' },
  PL036: { title: 'report email not found', hint: 'list yours (GET /_report_mails)' },
  PL038: {
    title: 'stand-in refused',
    hint: "name an active member and the days: { user, from, to } as 'YYYY-MM-DD'",
  },
  PL039: { title: 'too many calendar addresses', hint: 'take one back you no longer use' },
  PL040: { title: 'calendar address not found', hint: 'list yours (GET /_calendars)' },
  PL042: { title: 'message not accepted', hint: 'see the message for what fits' },
  PL043: { title: 'too many messages sent', hint: 'go on tomorrow' },
  PL044: {
    title: 'no second step on this server',
    hint: 'the operator sets SECRET_KEY (docs: Sign-in, The second step)',
  },
  PL047: { title: 'one is being made already', hint: 'wait until it is ready' },
  PL048: {
    title: 'no file to fetch',
    hint: 'ask for a new one; a ticket works once, for a minute',
  },
  PL050: {
    title: 'email rule not as expected',
    hint: 'look at GET /_admin/emails again; sending needs SMTP_URL',
  },
  PL051: {
    title: 'silence refused',
    hint: 'hours: 1 to 720; to be told again DELETE, or null for keys of a signal',
  },
  PL052: {
    title: 'nothing to silence',
    hint: 'look at GET /_watches again; who is told (`to` of the watch or alert) may silence it',
  },
  PL049: { title: 'not for yourself', hint: 'use your account page (/_account)' },
  PL046: {
    title: 'keeping time not as expected',
    hint: 'look at GET /_admin/keeping again',
  },
  PL045: { title: 'second step not as expected', hint: 'see GET /_auth/second-step' },
  PL041: { title: 'organisation detail not accepted', hint: 'see the message for what fits' },
  PL037: {
    title: 'cannot repeat like this',
    hint: 'an object allows it with repeat: true; the next day is tomorrow or later',
  },
} as const;
export type PlatformCode = keyof typeof PLATFORM_CODES;

/** Thrown for invalid platform operations; message is `target PLxxx message`. */
export class PlatformError extends Error {
  constructor(
    readonly target: string,
    readonly code: PlatformCode,
    readonly detail: string,
  ) {
    super(`${target} ${code} ${detail}`);
    this.name = 'PlatformError';
  }
}

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

const PREFIX: Record<TokenKind, string> = { session: 'sds_', api_key: 'sdk_' };

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Seconds a live stream ticket is good for (faz-16/04b). */
export const LIVE_TICKET_SECONDS = 60;
const TICKET = /^sdt_([0-9a-f-]{36})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/;
/** Signed with the token's stored hash: every replica checks it, revoking the token ends it. */
const ticketMac = (hash: string, tokenId: string, exp: number) =>
  createHmac('sha256', hash).update(`live:${tokenId}:${exp}`).digest('base64url');

/** Tenants, users, memberships and tokens (D-029). Expects ensurePlatformSchema to have run. */
export function createPlatform(db: Db) {
  /** An active token's context (roles cut to the membership); undefined otherwise. */
  async function lookup(where: ReturnType<typeof sql>): Promise<
    | (Ctx & {
        userId: string;
        roles: string[];
        tokenId: string;
        kind: TokenKind;
        rateLimit?: number;
        agent?: boolean;
        /** The organisation wants a second step and the person has none yet (faz-26/01). */
        needsSecondStep?: boolean;
      })
    | undefined
  > {
    const [row] = await db.query<{
      id: string;
      kind: TokenKind;
      user_id: string;
      tenant_id: string;
      roles: string[] | null;
      member_roles: string[];
      objects: ObjectLimits | null;
      rate_limit: number | null;
      agent: boolean;
      needs_second_step: boolean;
      lang: string | null;
    }>(sql`
        SELECT t.id, t.kind, t.user_id, t.tenant_id, t.roles, m.roles AS member_roles, t.objects,
          t.rate_limit, t.agent, u.lang,
          (t.kind = 'session' AND NOT t.sso AND u.password_hash IS NOT NULL
            AND ('*' = ANY(tn.second_step) OR tn.second_step && m.roles)
            AND NOT EXISTS (SELECT 1 FROM sd_core.second_steps s
              WHERE s.user_id = t.user_id AND s.confirmed_at IS NOT NULL)) AS needs_second_step
        FROM sd_core.tokens t
        JOIN sd_core.tenants tn ON tn.id = t.tenant_id
        JOIN sd_core.users u ON u.id = t.user_id AND u.active
        JOIN sd_core.memberships m ON m.tenant_id = t.tenant_id AND m.user_id = t.user_id
          AND m.active
        WHERE ${where} AND t.revoked_at IS NULL
          AND (t.expires_at IS NULL OR t.expires_at > now())`);
    if (!row) return undefined;
    const roles =
      row.roles === null ? row.member_roles : row.roles.filter((r) => row.member_roles.includes(r));
    return {
      tenantId: row.tenant_id,
      userId: row.user_id,
      roles,
      tokenId: row.id,
      kind: row.kind,
      ...(row.lang ? { lang: row.lang } : {}),
      ...(row.objects ? { limits: row.objects } : {}),
      ...(row.rate_limit ? { rateLimit: row.rate_limit } : {}),
      ...(row.agent ? { agent: true } : {}),
      ...(row.needs_second_step ? { needsSecondStep: true } : {}),
    };
  }

  return {
    async createTenant(name: string): Promise<Tenant> {
      const id = uuidv7();
      await db.query(sql`INSERT INTO sd_core.tenants (id, name) VALUES (${id}, ${name})`);
      return { id, name };
    },

    /** Every tenant, oldest first. */
    async listTenants(): Promise<Tenant[]> {
      return db.query<Tenant>(sql`SELECT id, name FROM sd_core.tenants ORDER BY created_at, id`);
    },

    async createUser(input: {
      email: string;
      password?: string;
      full_name?: string;
      /** Of the screens, notices and emails; none: the first of the app until they choose. */
      lang?: string;
    }): Promise<User> {
      const email = input.email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new PlatformError('user.email', 'PL001', `'${email}' is not a valid email`);
      }
      const [dup] = await db.query(
        sql`SELECT 1 FROM sd_core.users WHERE lower(email) = lower(${email})`,
      );
      if (dup) throw new PlatformError('user.email', 'PL002', `'${email}' is already registered`);
      const id = uuidv7();
      const hash = input.password === undefined ? null : await hashPassword(input.password);
      await db.query(sql`INSERT INTO sd_core.users (id, email, full_name, password_hash, lang)
        VALUES (${id}, ${email}, ${input.full_name ?? null}, ${hash}, ${input.lang ?? null})`);
      return { id, email, full_name: input.full_name ?? null, active: true };
    },

    /** The user's chosen UI language (D-116); null when none was saved. */
    async userLang(id: string): Promise<string | null> {
      const [r] = await db.query<{ lang: string | null }>(
        sql`SELECT lang FROM sd_core.users WHERE id = ${id}`,
      );
      return r?.lang ?? null;
    },

    async setUserLang(id: string, lang: string | null): Promise<void> {
      await db.query(sql`UPDATE sd_core.users SET lang = ${lang} WHERE id = ${id}`);
    },

    async getUser(id: string): Promise<User | undefined> {
      const [u] = await db.query<User>(
        sql`SELECT id, email, full_name, active FROM sd_core.users WHERE id = ${id}`,
      );
      return u;
    },

    async findUserByEmail(email: string): Promise<User | undefined> {
      const [u] = await db.query<User>(
        sql`SELECT id, email, full_name, active FROM sd_core.users WHERE lower(email) = lower(${email.trim()})`,
      );
      return u;
    },

    /** Tenants a user belongs to, with the user's roles there (by name). */
    async tenantsOf(
      userId: string,
    ): Promise<(Tenant & { roles: string[]; logo: string | null })[]> {
      return db.query<Tenant & { roles: string[]; logo: string | null }>(sql`
        SELECT t.id, t.name, m.roles, o.logo_tag AS logo FROM sd_core.memberships m
        JOIN sd_core.tenants t ON t.id = m.tenant_id
        LEFT JOIN sd_core.organisations o ON o.tenant_id = t.id
        WHERE m.user_id = ${userId} AND m.active ORDER BY t.name, t.id`);
    },

    /**
     * Active users of a tenant (for user links and pickers); no roles or secrets. With `all`
     * also those deactivated, whose names old records still show.
     */
    async membersOf(tenantId: string, all = false): Promise<User[]> {
      return db.query<User>(sql`
        SELECT u.id, u.email, u.full_name, (u.active AND m.active) AS active FROM sd_core.memberships m
        JOIN sd_core.users u ON u.id = m.user_id
        WHERE m.tenant_id = ${tenantId} AND (${all} OR (u.active AND m.active))
        ORDER BY lower(u.email)`);
    },

    /** Live (not revoked) API keys of a user in a tenant; never the secret. */
    async listKeys(tenantId: string, userId: string): Promise<KeyInfo[]> {
      return db.query<KeyInfo>(sql`
        SELECT id, name, roles, expires_at, last_used_at, created_at, agent FROM sd_core.tokens
        WHERE tenant_id = ${tenantId} AND user_id = ${userId} AND kind = 'api_key'
          AND revoked_at IS NULL
        ORDER BY created_at, id`);
    },

    /**
     * Whether another tenant uses this account and it has a password: that tenant's admin may
     * have made it and know the password (D-215).
     */
    async passwordFromElsewhere(tenantId: string, userId: string): Promise<boolean> {
      const rows = await db.query(sql`SELECT 1 FROM sd_core.users u
        WHERE u.id = ${userId} AND u.password_hash IS NOT NULL
          AND EXISTS (SELECT 1 FROM sd_core.tenants WHERE id = ${tenantId}) AND EXISTS (
          SELECT 1 FROM sd_core.memberships m WHERE m.user_id = u.id AND m.tenant_id <> ${tenantId})`);
      return rows.length > 0;
    },

    async setActive(userId: string, active: boolean): Promise<void> {
      await db.query(sql`UPDATE sd_core.users SET active = ${active} WHERE id = ${userId}`);
    },

    /** Adds or replaces the roles of a user in a tenant; one deactivated there is active again. */
    async addMember(tenantId: string, userId: string, roles: string[]): Promise<void> {
      await db.query(sql`INSERT INTO sd_core.memberships (tenant_id, user_id, roles)
        VALUES (${tenantId}, ${userId}, ${roles}::text[])
        ON CONFLICT (tenant_id, user_id) DO UPDATE SET roles = EXCLUDED.roles, active = true`);
    },

    async removeMember(tenantId: string, userId: string): Promise<void> {
      await db.query(
        sql`DELETE FROM sd_core.memberships WHERE tenant_id = ${tenantId} AND user_id = ${userId}`,
      );
    },

    /** A new password from the operator; sessions and open password links end. */
    async setPassword(userId: string, password: string): Promise<void> {
      const hash = await hashPassword(password);
      await db.transaction(async (tx) => {
        await tx.query(sql`UPDATE sd_core.users SET password_hash = ${hash} WHERE id = ${userId}`);
        await tx.query(sql`UPDATE sd_core.password_links SET revoked_at = now()
          WHERE user_id = ${userId} AND used_at IS NULL AND revoked_at IS NULL`);
        await tx.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
          WHERE user_id = ${userId} AND kind = 'session' AND revoked_at IS NULL`);
      });
    },

    /** The user when email and password match an active account. */
    async checkPassword(email: string, password: string): Promise<User | undefined> {
      const [row] = await db.query<User & { password_hash: string | null }>(
        sql`SELECT id, email, full_name, active, password_hash FROM sd_core.users WHERE lower(email) = lower(${email})`,
      );
      // As much work without an account, so that the time does not tell who has one.
      const ok = await verifyPassword(password, row?.password_hash ?? (await nobodysHash()));
      if (!ok || !row?.password_hash || !row.active) return undefined;
      return { id: row.id, email: row.email, full_name: row.full_name, active: row.active };
    },

    async issueToken(tenantId: string, userId: string, opts: IssueOptions): Promise<IssuedToken> {
      const [member] = await db.query<{ roles: string[] }>(
        sql`SELECT roles FROM sd_core.memberships
          WHERE tenant_id = ${tenantId} AND user_id = ${userId} AND active`,
      );
      if (!member) throw new PlatformError('token', 'PL003', 'user is not a member of the tenant');
      const extra = (opts.roles ?? []).filter((r) => !member.roles.includes(r));
      if (extra.length)
        throw new PlatformError(
          'token.roles',
          'PL003',
          `user does not have role(s) ${extra.join(', ')}`,
        );
      const id = uuidv7();
      const token = PREFIX[opts.kind] + randomBytes(32).toString('base64url');
      const ttl = opts.ttlSeconds ?? (opts.kind === 'session' ? SESSION_TTL_SECONDS : undefined);
      const expires = ttl === undefined ? null : new Date(Date.now() + ttl * 1000).toISOString();
      const objects = opts.objects ? JSON.stringify(opts.objects) : null;
      await db.query(sql`INSERT INTO sd_core.tokens
          (id, token_hash, kind, user_id, tenant_id, roles, name, expires_at, objects, rate_limit,
           agent, sso, device)
        VALUES (${id}, ${tokenHash(token)}, ${opts.kind}, ${userId}, ${tenantId},
                ${opts.roles ?? null}::text[], ${opts.name ?? null}, ${expires}, ${objects}::jsonb,
                ${opts.rateLimit ?? null}::integer, ${opts.agent === true},
                ${opts.sso === true}, ${opts.device ?? null})`);
      return { id, token, expires_at: expires };
    },

    /**
     * The context a token grants, or undefined (unknown, revoked, expired, inactive
     * user or membership gone). Roles = token roles ∩ current membership roles.
     */
    async resolveToken(token: string) {
      const ctx = await lookup(sql`t.token_hash = ${tokenHash(token)}`);
      if (ctx)
        await db.query(
          sql`UPDATE sd_core.tokens SET last_used_at = now(), use_count = use_count + 1 WHERE id = ${ctx.tokenId}`,
        );
      return ctx;
    },

    /** What a token grants now, by its id: an open stream asks again (faz-20/02a). */
    contextOf: (tokenId: string) => lookup(sql`t.id = ${tokenId}`),

    /**
     * A ticket for `GET /_live?ticket=` (faz-16/04b): EventSource cannot send a bearer
     * token. It acts as the token it was made from until it expires or the token is revoked.
     */
    async liveTicket(
      tokenId: string,
      ttlSeconds = LIVE_TICKET_SECONDS,
    ): Promise<string | undefined> {
      const [row] = await db.query<{ token_hash: string }>(
        sql`SELECT token_hash FROM sd_core.tokens WHERE id = ${tokenId}`,
      );
      if (!row) return undefined;
      const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
      return `sdt_${tokenId}.${exp}.${ticketMac(row.token_hash, tokenId, exp)}`;
    },

    /** The token context of a valid, unexpired ticket; undefined otherwise. */
    async resolveTicket(ticket: string, now = Date.now()) {
      const m = TICKET.exec(ticket);
      if (!m || Number(m[2]) * 1000 <= now) return undefined;
      const [, tokenId, exp] = m;
      const [row] = await db.query<{ token_hash: string }>(
        sql`SELECT token_hash FROM sd_core.tokens WHERE id = ${tokenId!}::uuid`,
      );
      if (!row) return undefined;
      const want = Buffer.from(ticketMac(row.token_hash, tokenId!, Number(exp)));
      const got = Buffer.from(m[3]!);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return undefined;
      return lookup(sql`t.id = ${tokenId!}::uuid`);
    },

    /** Revokes a token; with `owner`, only a token of that user in that tenant. */
    async revokeToken(
      tokenId: string,
      owner?: { tenantId: string; userId: string },
    ): Promise<boolean> {
      const mine = owner
        ? sql` AND tenant_id = ${owner.tenantId} AND user_id = ${owner.userId}`
        : sql``;
      const done = await db.query(
        sql`UPDATE sd_core.tokens SET revoked_at = now() WHERE id = ${tokenId} AND revoked_at IS NULL${mine} RETURNING id`,
      );
      return done.length > 0;
    },
  };
}

export type Platform = ReturnType<typeof createPlatform>;
