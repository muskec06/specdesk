// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * People of a tenant, managed by its admins in the app (faz-20/02a, D-215): add with roles,
 * change roles, deactivate, and one-time links to choose a password. A link's secret is stored
 * as a hash only; it leaves here once, to the admin's screen or into an email.
 *
 * An account can belong to several tenants. An admin decides about the membership in their own
 * tenant only, and never gets a link that would open an account another tenant also uses.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { I18nText, SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { readAudit, writeAudit, type AuditEntry, type Changes } from '../data/audit.js';
import { isUuid, uuidv7 } from '../data/uuid.js';
import { LINK_ROUTE } from './link-route.js';
import { hashPassword } from './password.js';
import { ADMIN_ROLE, PlatformError, createPlatform } from './service.js';

export type LinkKind = 'invite' | 'reset';
export type PersonStatus = 'invited' | 'active' | 'deactivated';

/** Seconds a link is good for; `forgot` is a reset the person asked for on the login page. */
export const LINK_SECONDS = { invite: 7 * 86400, reset: 86400, forgot: 3600 } as const;
export const PASSWORD_LENGTH = { min: 10, max: 200 } as const;
/** `object` of the audit rows about people; never the name of an object. */
export const PEOPLE_AUDIT = '_person';

export interface Person {
  id: string;
  email: string;
  full_name: string | null;
  roles: string[];
  /** `invited`: never signed in and no password yet. */
  status: PersonStatus;
  last_seen_at: string | null;
  /** Has a second step at sign-in (faz-26/01). */
  second_step?: boolean;
  /** The live link, without its secret. */
  link: { kind: LinkKind; expires_at: string } | null;
}

/** How a link reaches the person: emailed, or the app route to hand over (shown once). */
export type LinkResult = { expires_at: string } & (
  { sent: true; path?: never } | { sent: false; path: string }
);

export interface PeopleOptions {
  model: SpecModel;
  /** Email goes out (a sender and a public address are set); else links are returned. */
  mail?: boolean;
  /** false: only the identity provider signs people in, so there are no links. */
  passwords?: boolean;
  /** Roles outside the app's own that can be given too (the studio's). */
  extraRoles?: readonly string[];
}

/** Who acts, from the request. */
export interface Actor {
  tenantId: string;
  userId?: string | undefined;
}

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

const MAIL = {
  en: {
    invite: (app: string) => ({
      subject: `Your account in ${app}`,
      body: `You have been added to ${app}. Choose a password to sign in. The link works once, for 7 days.`,
    }),
    reset: (app: string, hours: number) => ({
      subject: `New password for ${app}`,
      body: `Choose a new password for ${app}. The link works once, for ${hours} ${hours === 1 ? 'hour' : 'hours'}. If you did not expect this email, ignore it: your password stays as it is.`,
    }),
  },
  tr: {
    invite: (app: string) => ({
      subject: `${app} hesabınız`,
      body: `${app} uygulamasına eklendiniz. Giriş yapmak için bir şifre belirleyin. Bağlantı bir kez ve 7 gün geçerlidir.`,
    }),
    reset: (app: string, hours: number) => ({
      subject: `${app} için yeni şifre`,
      body: `${app} için yeni bir şifre belirleyin. Bağlantı bir kez ve ${hours} saat geçerlidir. Bu e-postayı beklemiyorsanız yok sayın: şifreniz değişmez.`,
    }),
  },
};

const labelIn = (text: I18nText, lang: string): string =>
  text[lang] ?? text['en'] ?? Object.values(text)[0] ?? '';

type PersonRow = {
  id: string;
  email: string;
  full_name: string | null;
  roles: string[];
  active: boolean;
  has_password: boolean;
  second_step: boolean;
  last_seen_at: string | null;
  link_kind: LinkKind | null;
  link_expires_at: string | null;
};

const toPerson = (r: PersonRow): Person => ({
  id: r.id,
  email: r.email,
  full_name: r.full_name,
  roles: r.roles,
  status: !r.active
    ? 'deactivated'
    : r.has_password || r.last_seen_at !== null
      ? 'active'
      : 'invited',
  last_seen_at: r.last_seen_at,
  ...(r.second_step ? { second_step: true } : {}),
  link: r.link_kind ? { kind: r.link_kind, expires_at: r.link_expires_at! } : null,
});

export function createPeople(db: Db, opts: PeopleOptions) {
  const { model } = opts;
  const app = model.app.name;
  const passwords = opts.passwords ?? true;
  /** Roles an admin can hand out: those of the app, and the one that manages people. */
  const roles = [...new Set([...model.app.roles, ADMIN_ROLE, ...(opts.extraRoles ?? [])])];

  /** One change to the people of a tenant at a time, so two admins cannot remove each other. */
  const change = <T>(tenantId: string, run: (tx: Db) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      await tx.query(sql`SELECT 1 FROM sd_core.tenants WHERE id = ${tenantId} FOR NO KEY UPDATE`);
      return run(tx);
    });

  const select = (tx: Db, tenantId: string, id?: string) =>
    tx.query<PersonRow>(sql`
      SELECT u.id, u.email, u.full_name, m.roles, (u.active AND m.active) AS active,
        u.password_hash IS NOT NULL AS has_password,
        EXISTS (SELECT 1 FROM sd_core.second_steps s
          WHERE s.user_id = u.id AND s.confirmed_at IS NOT NULL) AS second_step,
        (SELECT max(t.last_used_at) FROM sd_core.tokens t
          WHERE t.user_id = u.id AND t.tenant_id = m.tenant_id) AS last_seen_at,
        l.kind AS link_kind, l.expires_at AS link_expires_at
      FROM sd_core.memberships m
      JOIN sd_core.users u ON u.id = m.user_id AND NOT u.integration
      LEFT JOIN LATERAL (SELECT p.kind, p.expires_at FROM sd_core.password_links p
        WHERE p.user_id = u.id AND p.tenant_id = m.tenant_id AND (p.created_by IS NOT NULL OR p.kind = 'invite')
          AND p.used_at IS NULL AND p.revoked_at IS NULL AND p.expires_at > now()
        ORDER BY p.created_at DESC LIMIT 1) l ON true
      WHERE m.tenant_id = ${tenantId}${id === undefined ? sql`` : sql` AND u.id = ${id}`}
      ORDER BY lower(coalesce(u.full_name, u.email)), u.id`);

  const one = async (tx: Db, tenantId: string, id: string): Promise<Person> => {
    const [r] = isUuid(id) ? await select(tx, tenantId, id) : [];
    if (!r) throw new PlatformError('person', 'PL027', `no person ${id} in this tenant`);
    return toPerson(r);
  };

  const checkRoles = (given: readonly string[]): string[] => {
    const list = [...new Set(given)];
    if (!list.length) throw new PlatformError('person.roles', 'PL028', 'give at least one role');
    const unknown = list.filter((r) => !roles.includes(r));
    if (unknown.length)
      throw new PlatformError(
        'person.roles',
        'PL028',
        `no role ${unknown.map((r) => `'${r}'`).join(', ')}; roles: ${roles.join(', ')}`,
      );
    return list;
  };

  const elsewhere = async (tx: Db, tenantId: string, userId: string): Promise<boolean> => {
    const [r] = await tx.query(sql`SELECT 1 FROM sd_core.memberships
      WHERE user_id = ${userId} AND tenant_id <> ${tenantId} LIMIT 1`);
    return r !== undefined;
  };

  /** Somebody other than `userId` can still sign in and manage people. */
  const otherAdmin = async (tx: Db, tenantId: string, userId: string): Promise<boolean> => {
    const [r] = await tx.query(sql`SELECT 1 FROM sd_core.memberships m
      JOIN sd_core.users u ON u.id = m.user_id AND u.active AND NOT u.integration
      WHERE m.tenant_id = ${tenantId} AND m.active AND m.user_id <> ${userId}
        AND ${ADMIN_ROLE} = ANY(m.roles)
        AND ((${passwords} AND u.password_hash IS NOT NULL) OR EXISTS (
          SELECT 1 FROM sd_core.tokens t WHERE t.user_id = u.id AND t.kind = 'session'))
      LIMIT 1`);
    return r !== undefined;
  };

  const audit = (
    tx: Db,
    who: Actor,
    id: string,
    action: 'insert' | 'update',
    changes: Changes,
  ): Promise<void> =>
    writeAudit(tx, {
      tenantId: who.tenantId,
      userId: who.userId,
      app,
      object: PEOPLE_AUDIT,
      recordId: id,
      action,
      changes,
    });

  /** Makes a link; `by` is the admin who asked for it, unset at the command line. */
  async function makeLink(
    tx: Db,
    tenantId: string,
    user: { id: string; email: string },
    kind: LinkKind,
    by: string | undefined,
    /** The person asked for it on the login page. */
    asked = false,
  ): Promise<LinkResult> {
    const token = `sdl_${randomBytes(32).toString('base64url')}`;
    const seconds = asked ? LINK_SECONDS.forgot : LINK_SECONDS[kind];
    const expires = new Date(Date.now() + seconds * 1000).toISOString();
    const path = `${LINK_ROUTE}#${token}`;
    const mail = opts.mail === true;
    // A newer link of an admin replaces the older ones. One anybody can ask for on the login
    // page must not end an invitation.
    if (!asked)
      await tx.query(sql`UPDATE sd_core.password_links SET revoked_at = now()
        WHERE user_id = ${user.id} AND tenant_id = ${tenantId} AND used_at IS NULL
          AND revoked_at IS NULL`);
    await tx.query(sql`INSERT INTO sd_core.password_links
        (id, token_hash, kind, tenant_id, user_id, created_by, shown, expires_at)
      VALUES (${uuidv7()}, ${hashOf(token)}, ${kind}, ${tenantId}, ${user.id}, ${by ?? null},
        ${!mail}, ${expires})`);
    if (!mail) return { sent: false, path, expires_at: expires };
    const [u] = await tx.query<{ lang: string | null }>(
      sql`SELECT lang FROM sd_core.users WHERE id = ${user.id}`,
    );
    const lang = u?.lang ?? model.app.languages?.[0] ?? 'en';
    const text = MAIL[lang === 'tr' ? 'tr' : 'en'][kind](
      labelIn(model.app.label, lang),
      Math.round(seconds / 3600),
    );
    // The sender clears `link` once the email is out (outbox.ts).
    await tx.query(sql`INSERT INTO sd_core.outbox
        (id, tenant_id, channel, recipient, subject, body, link, lang)
      VALUES (${uuidv7()}, ${tenantId}, 'email', ${user.email}, ${text.subject}, ${text.body},
        ${path}, ${lang})`);
    return { sent: true, expires_at: expires };
  }

  /** The live link of a secret with its person; undefined when it must not work any more. */
  async function openLink(tx: Db, token: string) {
    const [r] = await tx.query<{
      id: string;
      kind: LinkKind;
      tenant_id: string;
      user_id: string;
      email: string;
      full_name: string | null;
    }>(sql`
      SELECT l.id, l.kind, l.tenant_id, l.user_id, u.email, u.full_name
      FROM sd_core.password_links l
      JOIN sd_core.users u ON u.id = l.user_id AND u.active AND NOT u.integration
      JOIN sd_core.memberships m ON m.user_id = l.user_id AND m.tenant_id = l.tenant_id
        AND m.active
      WHERE l.token_hash = ${hashOf(token)} AND l.used_at IS NULL AND l.revoked_at IS NULL
        AND l.expires_at > now()
        AND NOT (l.shown AND EXISTS (SELECT 1 FROM sd_core.memberships o
          WHERE o.user_id = l.user_id AND o.tenant_id <> l.tenant_id))`);
    return r;
  }

  const needPasswords = () => {
    if (!passwords)
      throw new PlatformError('person.link', 'PL031', 'people sign in with the identity provider');
  };
  const deadLink = () =>
    new PlatformError('link', 'PL032', 'this link was used, replaced or has expired');

  return {
    roles,

    async list(tenantId: string): Promise<Person[]> {
      return (await select(db, tenantId)).map(toPerson);
    },

    get: (tenantId: string, id: string): Promise<Person> => one(db, tenantId, id),

    /** Adds a person; the link is there when they still have to choose a password. */
    async add(
      who: Actor,
      input: { email: string; full_name?: string; roles: readonly string[]; lang?: string },
    ): Promise<{ person: Person; link?: LinkResult }> {
      const wanted = checkRoles(input.roles);
      const email = input.email.trim();
      const name = input.full_name?.trim() || undefined;
      return change(who.tenantId, async (tx) => {
        const pf = createPlatform(tx);
        let user = await pf.findUserByEmail(email);
        if (user) {
          const [here] = await tx.query(sql`SELECT 1 FROM sd_core.memberships
            WHERE user_id = ${user.id} AND tenant_id = ${who.tenantId}`);
          if (here)
            throw new PlatformError('person.email', 'PL002', `'${email}' is already in the list`);
          // Another company's admin may have made this account and know its password.
          if (await elsewhere(tx, who.tenantId, user.id))
            throw new PlatformError(
              'person.email',
              'PL029',
              `'${email}' has an account in another tenant`,
            );
          if (input.lang && !(await pf.userLang(user.id)))
            await pf.setUserLang(user.id, input.lang);
        } else
          user = await pf.createUser({
            email,
            ...(name ? { full_name: name } : {}),
            ...(input.lang ? { lang: input.lang } : {}),
          });
        await pf.addMember(who.tenantId, user.id, wanted);
        await audit(tx, who, user.id, 'insert', {
          email: [null, user.email],
          roles: [null, wanted],
        });
        const added = await one(tx, who.tenantId, user.id);
        if (!passwords || added.status !== 'invited') return { person: added };
        const link = await makeLink(tx, who.tenantId, user, 'invite', who.userId);
        return { person: await one(tx, who.tenantId, user.id), link };
      });
    },

    /** Changes roles or (de)activates; deactivating ends sessions, keys and links at once. */
    async update(
      who: Actor,
      id: string,
      next: { roles?: readonly string[]; active?: boolean },
    ): Promise<Person> {
      const wanted = next.roles === undefined ? undefined : checkRoles(next.roles);
      return change(who.tenantId, async (tx) => {
        const was = await one(tx, who.tenantId, id);
        const wasActive = was.status !== 'deactivated';
        const active = next.active ?? wasActive;
        const now = wanted ?? was.roles;
        const manages = (on: boolean, list: readonly string[]) => on && list.includes(ADMIN_ROLE);
        if (
          manages(wasActive, was.roles) &&
          !manages(active, now) &&
          !(await otherAdmin(tx, who.tenantId, id))
        )
          throw new PlatformError('person', 'PL030', `${was.email} is the last admin`);
        const changes: Changes = {};
        const same = now.length === was.roles.length && now.every((r) => was.roles.includes(r));
        if (!same) changes['roles'] = [was.roles, now];
        if (active !== wasActive) changes['active'] = [wasActive, active];
        if (!Object.keys(changes).length) return was;
        await tx.query(sql`UPDATE sd_core.memberships SET roles = ${[...now]}::text[],
            active = ${active}
          WHERE tenant_id = ${who.tenantId} AND user_id = ${id}`);
        if (wasActive && !active) {
          await tx.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
            WHERE tenant_id = ${who.tenantId} AND user_id = ${id} AND revoked_at IS NULL`);
          await tx.query(sql`UPDATE sd_core.password_links SET revoked_at = now()
            WHERE tenant_id = ${who.tenantId} AND user_id = ${id} AND used_at IS NULL
              AND revoked_at IS NULL`);
        }
        await audit(tx, who, id, 'update', changes);
        return one(tx, who.tenantId, id);
      });
    },

    /** A new link for a person: the invitation again, or a reset once they have a password. */
    async link(who: Actor, id: string): Promise<LinkResult> {
      needPasswords();
      // It would go around the old password that a new one asks for.
      if (id === who.userId)
        throw new PlatformError('person.link', 'PL049', 'change your own password yourself');
      return change(who.tenantId, async (tx) => {
        const p = await one(tx, who.tenantId, id);
        if (p.status === 'deactivated')
          throw new PlatformError('person', 'PL033', `${p.email} is deactivated`);
        if (!opts.mail && (await elsewhere(tx, who.tenantId, id)))
          throw new PlatformError(
            'person.link',
            'PL029',
            `${p.email} has an account in another tenant`,
          );
        const kind: LinkKind = p.status === 'invited' ? 'invite' : 'reset';
        const link = await makeLink(tx, who.tenantId, p, kind, who.userId);
        await audit(tx, who, id, 'update', { link: [null, kind] });
        return link;
      });
    },

    /** Emails a reset link to an active account; does nothing (and says nothing) otherwise. */
    async forgot(email: string): Promise<void> {
      if (!passwords || !opts.mail) return;
      await db.transaction(async (tx) => {
        const [u] = await tx.query<{ id: string; email: string; tenant_id: string }>(sql`
          SELECT u.id, u.email, m.tenant_id FROM sd_core.users u
          JOIN sd_core.memberships m ON m.user_id = u.id AND m.active
          WHERE lower(u.email) = lower(${email.trim()}) AND u.active AND NOT u.integration
          ORDER BY m.tenant_id LIMIT 1`);
        if (u) await makeLink(tx, u.tenant_id, u, 'reset', undefined, true);
      });
    },

    /** Whom a link is for; throws when it does not work. */
    async openLink(token: string) {
      needPasswords();
      const l = await openLink(db, token);
      if (!l) throw deadLink();
      return { kind: l.kind, email: l.email, full_name: l.full_name };
    },

    /** Uses a link: sets the password, ends the person's sessions and other links. */
    async setPassword(token: string, password: string): Promise<{ email: string }> {
      needPasswords();
      const l = await openLink(db, token);
      if (!l) throw deadLink();
      checkPasswordText(password, l.email);
      const hash = await hashPassword(password);
      return change(l.tenant_id, async (tx) => {
        // Asked again under the lock: only one use, and not after a deactivation meanwhile.
        const [used] = (await openLink(tx, token))
          ? await tx.query(sql`UPDATE sd_core.password_links SET used_at = now()
              WHERE id = ${l.id} AND used_at IS NULL RETURNING id`)
          : [];
        if (!used) throw deadLink();
        await tx.query(
          sql`UPDATE sd_core.users SET password_hash = ${hash} WHERE id = ${l.user_id}`,
        );
        await tx.query(sql`UPDATE sd_core.password_links SET revoked_at = now()
          WHERE user_id = ${l.user_id} AND used_at IS NULL AND revoked_at IS NULL`);
        await tx.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
          WHERE user_id = ${l.user_id} AND kind = 'session' AND revoked_at IS NULL`);
        await audit(tx, { tenantId: l.tenant_id, userId: l.user_id }, l.user_id, 'update', {
          password: [null, 'set'],
        });
        return { email: l.email };
      });
    },

    /** What happened to a person, newest first. */
    async history(tenantId: string, id: string): Promise<AuditEntry[]> {
      await one(db, tenantId, id);
      return readAudit(db, { tenantId, app, object: PEOPLE_AUDIT, recordId: id });
    },
  };
}

/** Throws PL034 for a password that is too short, too long or the email address. */
export function checkPasswordText(password: string, email: string): void {
  const size = [...password].length;
  if (size < PASSWORD_LENGTH.min || size > PASSWORD_LENGTH.max)
    throw new PlatformError(
      'password',
      'PL034',
      `a password has ${PASSWORD_LENGTH.min} to ${PASSWORD_LENGTH.max} characters`,
    );
  if (password.trim().toLowerCase() === email.toLowerCase())
    throw new PlatformError('password', 'PL034', 'the password is the email address');
}

export type People = ReturnType<typeof createPeople>;
