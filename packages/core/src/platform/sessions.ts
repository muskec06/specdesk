// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Where a person is signed in and what happened at their sign-ins (faz-26/02, D-267). A device is
 * its browser and system in words; no address and no full user agent is kept.
 */
import { createHash, randomBytes } from 'node:crypto';
import { wallClock } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { uuidv7 } from '../data/uuid.js';
import { writeAudit } from '../data/audit.js';
import { hashPassword } from './password.js';
import { ORGANISATION_AUDIT } from './organisation.js';
import { PEOPLE_AUDIT, checkPasswordText, type Actor } from './people.js';

/** Newest sign-ins kept per person, and as many refused ones: a flood of tries ends the older tries only. */
export const SIGN_INS_KEPT = 50;
/** Events a list shows. */
const SHOWN = 50;

export type SignInKind = 'in' | 'password' | 'code';

export interface OwnSession {
  id: string;
  device: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  /** Set when it is a session in another organisation. */
  tenant?: string;
  /** Opened with the identity provider. */
  sso?: true;
  /** The one that asks. */
  current?: true;
}

/** One line of the history of an account. */
export interface AccountEvent {
  at: string;
  what:
    | 'signed_in'
    | 'refused_password'
    | 'refused_code'
    | 'password'
    | 'second_step_on'
    | 'second_step_off'
    | 'second_step_codes';
  device?: string;
  /** Done by somebody else, an admin. */
  other?: true;
}

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\/|\bOpera\b/, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/(?:Chrome|CriOS|Chromium)\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b|\bMacintosh\b/, 'Mac'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bLinux\b/, 'Linux'],
];

/** `Firefox · Windows` of a user agent; the first word of a program; null when there is none. */
export function deviceOf(header: string | undefined): string | null {
  // Anybody can send it: a long one would keep the patterns busy.
  const userAgent = header?.slice(0, 300);
  if (!userAgent) return null;
  const of = (list: [RegExp, string][]) => list.find(([re]) => re.test(userAgent))?.[1];
  const known = [of(BROWSERS), of(SYSTEMS)].filter(Boolean).join(' · ');
  return known || (/^[\w.-]{1,40}/.exec(userAgent)?.[0] ?? null);
}

/** The value of the cookie that knows a browser again; it opens nothing. */
export const newBrowserId = (): string => randomBytes(24).toString('base64url');
const BROWSER_ID = /^[\w-]{32}$/;

const MAIL = {
  en: {
    subject: (app: string) => `New sign-in to ${app}`,
    body: (app: string, device: string, at: string) =>
      `Your account in ${app} was signed in to from a browser it was not used in before: ${device}, ${at}.\n\nIf it was you, there is nothing to do. If not, change your password and end the other sessions under My account.`,
    unknown: 'unknown device',
  },
  tr: {
    subject: (app: string) => `${app}: yeni giriş`,
    body: (app: string, device: string, at: string) =>
      `${app} hesabınıza daha önce kullanılmadığı bir tarayıcıdan girildi: ${device}, ${at}.\n\nGiren sizseniz yapacak bir şey yok. Değilseniz Hesabım sayfasında şifrenizi değiştirin ve diğer oturumları kapatın.`,
    unknown: 'bilinmeyen cihaz',
  },
};

export interface SessionsOptions {
  /** App name of the audit rows about people. */
  app: string;
  label: (lang: string) => string;
  /** Language of an email to somebody who chose none. */
  lang?: string;
  /** Emails with links go out. */
  mail?: boolean;
  /** Times in emails are on this clock (the app's); without it UTC. */
  timezone?: string;
}

export function createSessions(db: Db, opts: SessionsOptions) {
  /** Keeps the newest of each kind of row, so that nobody fills the table. */
  const prune = (tx: Db, userId: string, ok: boolean) =>
    tx.query(sql`DELETE FROM sd_core.sign_ins WHERE user_id = ${userId} AND (kind = 'in') = ${ok}
      AND id NOT IN (SELECT id FROM sd_core.sign_ins
        WHERE user_id = ${userId} AND (kind = 'in') = ${ok}
        ORDER BY at DESC, id DESC LIMIT ${SIGN_INS_KEPT})`);

  return {
    /** Whether people get an email about a browser not seen before. */
    async mailsNewDevice(tenantId: string): Promise<boolean> {
      const [t] = await db.query<{ sign_in_mail: boolean }>(
        sql`SELECT sign_in_mail FROM sd_core.tenants WHERE id = ${tenantId}`,
      );
      return t?.sign_in_mail ?? false;
    },
    async setMailsNewDevice(who: Actor, on: boolean): Promise<void> {
      const { tenantId, userId } = who;
      await db.transaction(async (tx) => {
        const changed = await tx.query(sql`UPDATE sd_core.tenants SET sign_in_mail = ${on}
          WHERE id = ${tenantId} AND sign_in_mail <> ${on} RETURNING id`);
        if (!changed.length) return;
        await writeAudit(tx, {
          ...{ tenantId, userId, app: '', object: ORGANISATION_AUDIT, recordId: tenantId },
          action: 'update',
          changes: { sign_in_mail: [!on, on] },
        });
      });
    },

    /**
     * Notes a sign-in. The first one from a browser that is not known (its cookie) is emailed to
     * the person, once a day for the same kind of device: a script without cookies must not send
     * one each time. The very first sign-in of an account is no news.
     */
    async signedIn(s: {
      userId: string;
      tenantId: string;
      device: string | null;
      browser?: string;
      sso?: boolean;
    }): Promise<{ mailed: boolean }> {
      const browser =
        s.browser && BROWSER_ID.test(s.browser)
          ? createHash('sha256').update(s.browser).digest('hex')
          : null;
      return db.transaction(async (tx) => {
        const [seen] = await tx.query<{ any: boolean; known: boolean; told: boolean }>(sql`
          SELECT count(*) > 0 AS any,
            coalesce(bool_or(browser = ${browser}), false) AS known,
            coalesce(bool_or(mailed AND device IS NOT DISTINCT FROM ${s.device}::text
              AND at > now() - interval '1 day'), false) AS told
          FROM sd_core.sign_ins WHERE user_id = ${s.userId} AND kind = 'in'`);
        const news =
          opts.mail === true && !s.sso && seen!.any && !seen!.known && !seen!.told
            ? await tx.query<{ email: string; lang: string | null }>(sql`
                SELECT u.email, u.lang FROM sd_core.users u, sd_core.tenants t
                WHERE u.id = ${s.userId} AND t.id = ${s.tenantId} AND t.sign_in_mail`)
            : [];
        const mailed = news.length > 0;
        await tx.query(sql`INSERT INTO sd_core.sign_ins
            (id, user_id, tenant_id, kind, device, browser, mailed)
          VALUES (${uuidv7()}, ${s.userId}, ${s.tenantId}, 'in', ${s.device}, ${browser}, ${mailed})`);
        await prune(tx, s.userId, true);
        if (mailed) {
          const { email, lang: own } = news[0]!;
          const lang = own ?? opts.lang ?? 'en';
          const text = MAIL[lang === 'tr' ? 'tr' : 'en'];
          const app = opts.label(lang);
          const day = wallClock(new Date(), opts.timezone).toISOString().slice(0, 16);
          const at = `${day.replace('T', ' ')} (${opts.timezone ?? 'UTC'})`;
          await tx.query(sql`INSERT INTO sd_core.outbox
              (id, tenant_id, channel, recipient, subject, body, link, lang)
            VALUES (${uuidv7()}, ${s.tenantId}, 'email', ${email}, ${text.subject(app)},
              ${text.body(app, s.device ?? text.unknown, at)}, '/_account', ${lang})`);
        }
        return { mailed };
      });
    },

    /** Notes a refused try at an account; nothing for an address without one. */
    async refused(email: string, kind: 'password' | 'code', device: string | null): Promise<void> {
      const [row] = await db.query<{ user_id: string }>(sql`INSERT INTO sd_core.sign_ins
          (id, user_id, kind, device)
        SELECT ${uuidv7()}::uuid, id, ${kind}, ${device} FROM sd_core.users
        WHERE lower(email) = lower(${email}) AND active
        RETURNING user_id`);
      if (row) await prune(db, row.user_id, false);
    },

    /** Open sessions of a person, the one that asks first, then the last used. */
    async list(userId: string, tenantId: string, current: string): Promise<OwnSession[]> {
      const rows = await db.query<{
        id: string;
        device: string | null;
        created_at: string;
        last_used_at: string | null;
        expires_at: string | null;
        tenant_id: string;
        tenant: string;
        sso: boolean;
      }>(sql`
        SELECT t.id, t.device, t.created_at, t.last_used_at, t.expires_at, t.tenant_id,
          tn.name AS tenant, t.sso
        FROM sd_core.tokens t JOIN sd_core.tenants tn ON tn.id = t.tenant_id
        WHERE t.user_id = ${userId} AND t.kind = 'session' AND t.revoked_at IS NULL
          AND (t.expires_at IS NULL OR t.expires_at > now())
        ORDER BY t.id = ${current} DESC, coalesce(t.last_used_at, t.created_at) DESC, t.id
        LIMIT 100`);
      return rows.map((r) => ({
        id: r.id,
        device: r.device,
        created_at: r.created_at,
        last_used_at: r.last_used_at,
        expires_at: r.expires_at,
        ...(r.tenant_id === tenantId ? {} : { tenant: r.tenant }),
        ...(r.sso ? { sso: true as const } : {}),
        ...(r.id === current ? { current: true as const } : {}),
      }));
    },

    /** Ends one session of the person; false when there is no such open one. */
    async end(userId: string, id: string): Promise<boolean> {
      const done = await db.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
        WHERE id = ${id} AND user_id = ${userId} AND kind = 'session' AND revoked_at IS NULL
        RETURNING id`);
      return done.length > 0;
    },

    /** Ends every session of the person but the one that asks; how many there were. */
    /** Whether the person signed in, or confirmed it, less than so many minutes ago. */
    async isFresh(tokenId: string, minutes: number): Promise<boolean> {
      const rows = await db.query(sql`SELECT 1 FROM sd_core.tokens WHERE id = ${tokenId}
        AND kind = 'session'
        AND greatest(created_at, confirmed_at) > now() - make_interval(mins => ${minutes})`);
      return rows.length > 0;
    },
    /** The person gave the password again. */
    async confirm(tokenId: string): Promise<void> {
      await db.query(sql`UPDATE sd_core.tokens SET confirmed_at = now() WHERE id = ${tokenId}`);
    },

    async endOthers(userId: string, keep: string): Promise<number> {
      const done = await db.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
        WHERE user_id = ${userId} AND kind = 'session' AND id <> ${keep} AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > now())
        RETURNING id`);
      return done.length;
    },

    async hasPassword(userId: string): Promise<boolean> {
      const [u] = await db.query<{ has: boolean }>(
        sql`SELECT password_hash IS NOT NULL AS has FROM sd_core.users WHERE id = ${userId}`,
      );
      return u?.has ?? false;
    },

    /** A new password; the caller has checked the old one. Other sessions and open links end. */
    async changePassword(
      who: { tenantId: string; userId: string; email: string },
      password: string,
      keep: string,
    ): Promise<void> {
      checkPasswordText(password, who.email);
      const hash = await hashPassword(password);
      await db.transaction(async (tx) => {
        await tx.query(
          sql`UPDATE sd_core.users SET password_hash = ${hash} WHERE id = ${who.userId}`,
        );
        await tx.query(sql`UPDATE sd_core.password_links SET revoked_at = now()
          WHERE user_id = ${who.userId} AND used_at IS NULL AND revoked_at IS NULL`);
        await tx.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
          WHERE user_id = ${who.userId} AND kind = 'session' AND id <> ${keep}
            AND revoked_at IS NULL`);
        await writeAudit(tx, {
          tenantId: who.tenantId,
          userId: who.userId,
          app: opts.app,
          object: PEOPLE_AUDIT,
          recordId: who.userId,
          action: 'update',
          changes: { password: [null, 'set'] },
        });
      });
    },

    /**
     * Sign-ins, refused tries, passwords and changes of the second step, newest first. With
     * `tenantId` as an admin of it sees them: what happened there, and refused tries only when the
     * person is in no other organisation.
     */
    async events(userId: string, tenantId?: string): Promise<AccountEvent[]> {
      const signIns = await db.query<{ at: string; kind: SignInKind; device: string | null }>(sql`
        SELECT at, kind, device FROM sd_core.sign_ins s WHERE user_id = ${userId}
          AND (${tenantId ?? null}::uuid IS NULL OR tenant_id = ${tenantId ?? null}::uuid
            OR tenant_id IS NULL AND NOT EXISTS (SELECT 1 FROM sd_core.memberships m
              WHERE m.user_id = s.user_id AND m.tenant_id <> ${tenantId ?? null}::uuid))
        ORDER BY at DESC, id DESC LIMIT ${SHOWN}`);
      const WHAT = { in: 'signed_in', password: 'refused_password', code: 'refused_code' } as const;
      const events: AccountEvent[] = signIns.map((r) => ({
        at: r.at,
        what: WHAT[r.kind],
        ...(r.device ? { device: r.device } : {}),
      }));
      if (tenantId === undefined) {
        const changed = await db.query<{
          at: string;
          user_id: string | null;
          password: boolean;
          step: string | null;
        }>(sql`
          SELECT at, user_id, changes ? 'password' AS password, changes->'second_step'->>1 AS step
          FROM sd_core.audit
          WHERE tenant_id IN (SELECT tenant_id FROM sd_core.memberships WHERE user_id = ${userId})
            AND app = ${opts.app} AND object = ${PEOPLE_AUDIT} AND record_id = ${userId} AND action = 'update'
            AND (changes ? 'password' OR changes ? 'second_step')
          ORDER BY at DESC LIMIT ${SHOWN}`);
        for (const r of changed)
          events.push({
            at: r.at,
            what: r.password
              ? 'password'
              : r.step === 'on'
                ? 'second_step_on'
                : r.step === 'off'
                  ? 'second_step_off'
                  : 'second_step_codes',
            ...(r.user_id === userId ? {} : { other: true as const }),
          });
      }
      return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, SHOWN);
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
