// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The second step of a password sign-in (faz-26/01, D-266): time codes of an authenticator app
 * (RFC 6238) and one-time recovery codes. The secret is kept encrypted with a key from the
 * environment, so that a copy of the database alone gives no codes; recovery codes are hashes.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { writeAudit } from '../data/audit.js';
import { isUuid } from '../data/uuid.js';
import { ORGANISATION_AUDIT } from './organisation.js';
import { PEOPLE_AUDIT, type Actor } from './people.js';
import { PlatformError } from './service.js';

/** Seconds a code is shown for, and how many neighbours are taken for a clock that is off. */
export const CODE_SECONDS = 30;
const CODE_DRIFT = 1;
export const RECOVERY_CODES = 10;
/** The least a SECRET_KEY has: 32 characters. */
export const SECRET_KEY_LENGTH = 32;
/** In `roles` of the policy: everybody. */
export const EVERYBODY = '*';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(data: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of data) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(value >> bits) & 31];
    }
  }
  return bits ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

/** The six digits of a secret at a step of 30 seconds (RFC 4226 with SHA-1, as the apps do). */
export function codeAt(secret: Uint8Array, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Letters and digits nobody mixes up when reading them from paper. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const recoveryCode = (): string => {
  const five = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return `${five()}-${five()}`;
};
const plain = (code: string) => code.toLowerCase().replace(/[\s-]/g, '');
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(a), Buffer.from(b));

export interface SecondStepOptions {
  /** SECRET_KEY; without it nobody can turn the second step on. */
  key?: string | undefined;
  /** Name of the app, shown in the authenticator app. */
  issuer: string;
  /** `app` of the audit rows about people. */
  app?: string;
  now?: () => number;
}

export interface SecondStepState {
  on: boolean;
  since: string | null;
  /** Recovery codes not used yet. */
  recovery_codes: number;
}

/** What came of a code: `unreadable` when SECRET_KEY is not the one the secret was kept with. */
export type CodeResult = 'app' | 'recovery' | 'wrong' | 'unreadable';

export function createSecondStep(db: Db, opts: SecondStepOptions) {
  const now = opts.now ?? Date.now;
  const key = opts.key ? scryptSync(opts.key, 'specdesk second step', 32) : undefined;
  const recoveryHash = (userId: string, code: string) =>
    createHash('sha256')
      .update(`${userId}:${plain(code)}`)
      .digest('hex');

  const seal = (userId: string, secret: Uint8Array): string => {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key!, iv);
    // Bound to its person: a row copied to another one does not open.
    c.setAAD(Buffer.from(userId));
    const data = Buffer.concat([c.update(secret), c.final()]);
    return ['v1', iv, c.getAuthTag(), data]
      .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
      .join('.');
  };
  const open = (userId: string, sealed: string): Buffer | undefined => {
    const [, iv, tag, data] = sealed.split('.').map((p) => Buffer.from(p, 'base64url'));
    if (!key || !iv || !tag || !data) return undefined;
    try {
      const d = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
      d.setAAD(Buffer.from(userId));
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]);
    } catch {
      return undefined;
    }
  };

  type Row = { secret: string; confirmed_at: string | null; last_step: string | number };
  const rowOf = async (q: Db, userId: string): Promise<Row | undefined> =>
    (
      await q.query<Row>(sql`SELECT secret, confirmed_at, last_step FROM sd_core.second_steps
        WHERE user_id = ${userId}`)
    )[0];

  /** Takes a time code once: a step at or before the last one taken does not count again. */
  const takeCode = async (q: Db, userId: string, row: Row, code: string): Promise<CodeResult> => {
    const secret = open(userId, row.secret);
    if (!secret) return 'unreadable';
    const at = Math.floor(now() / 1000 / CODE_SECONDS);
    let hit: number | undefined;
    for (let s = at - CODE_DRIFT; s <= at + CODE_DRIFT; s++)
      if (same(codeAt(secret, s), code)) hit = s;
    if (hit === undefined) return 'wrong';
    const [taken] = await q.query(sql`UPDATE sd_core.second_steps SET last_step = ${hit}
      WHERE user_id = ${userId} AND secret = ${row.secret} AND last_step < ${hit}
      RETURNING user_id`);
    return taken ? 'app' : 'wrong';
  };

  const freshCodes = async (tx: Db, userId: string): Promise<string[]> => {
    const codes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
    await tx.query(sql`DELETE FROM sd_core.recovery_codes WHERE user_id = ${userId}`);
    for (const c of codes)
      await tx.query(sql`INSERT INTO sd_core.recovery_codes (user_id, code_hash)
        VALUES (${userId}, ${recoveryHash(userId, c)})`);
    return codes;
  };

  const log = (
    tx: Db,
    who: Actor,
    id: string,
    was: unknown,
    is: unknown,
    object: string = PEOPLE_AUDIT,
  ) =>
    writeAudit(tx, {
      tenantId: who.tenantId,
      userId: who.userId,
      app: object === PEOPLE_AUDIT ? (opts.app ?? '') : '',
      object,
      recordId: id,
      action: 'update',
      changes: { second_step: [was, is] },
    });

  const isOn = async (userId: string): Promise<boolean> =>
    ((await rowOf(db, userId))?.confirmed_at ?? null) !== null;

  /** Takes a code of either kind. Failures are counted by the caller. */
  const check = async (userId: string, given: string): Promise<CodeResult> => {
    const row = await rowOf(db, userId);
    if (!row?.confirmed_at) return 'wrong';
    const code = plain(given);
    if (/^\d{6}$/.test(code)) return takeCode(db, userId, row, code);
    const [used] = await db.query(sql`UPDATE sd_core.recovery_codes SET used_at = now()
      WHERE user_id = ${userId} AND code_hash = ${recoveryHash(userId, code)} AND used_at IS NULL
      RETURNING user_id`);
    return used ? 'recovery' : 'wrong';
  };

  /** Turns it off, whoever asked; false when it was not on. */
  const clear = async (tx: Db, userId: string): Promise<boolean> => {
    await tx.query(sql`DELETE FROM sd_core.recovery_codes WHERE user_id = ${userId}`);
    const [r] = await tx.query<{ confirmed_at: string | null }>(
      sql`DELETE FROM sd_core.second_steps WHERE user_id = ${userId} RETURNING confirmed_at`,
    );
    return (r?.confirmed_at ?? null) !== null;
  };

  return {
    /** Whether people can turn it on here. */
    available: key !== undefined,
    isOn,
    check,

    async state(userId: string): Promise<SecondStepState> {
      const row = await rowOf(db, userId);
      const [n] = await db.query<{ n: string | number }>(sql`SELECT count(*) AS n
        FROM sd_core.recovery_codes WHERE user_id = ${userId} AND used_at IS NULL`);
      const on = (row?.confirmed_at ?? null) !== null;
      return {
        on,
        since: on ? row!.confirmed_at : null,
        recovery_codes: on ? Number(n!.n) : 0,
      };
    },

    /** A new secret for the authenticator app; it counts once a code of it was given. */
    async begin(user: { id: string; email: string }): Promise<{ secret: string; uri: string }> {
      if (!key)
        throw new PlatformError('second_step', 'PL044', 'this server has no SECRET_KEY for it');
      const secret = randomBytes(20);
      const [set] = await db.query(sql`INSERT INTO sd_core.second_steps (user_id, secret)
        VALUES (${user.id}, ${seal(user.id, secret)})
        ON CONFLICT (user_id) DO UPDATE SET secret = EXCLUDED.secret, last_step = 0
          WHERE second_steps.confirmed_at IS NULL
        RETURNING user_id`);
      if (!set) throw new PlatformError('second_step', 'PL045', 'it is on already');
      const text = base32(secret);
      const name = encodeURIComponent(`${opts.issuer}:${user.email}`);
      const uri = `otpauth://totp/${name}?secret=${text}&issuer=${encodeURIComponent(opts.issuer)}`;
      return { secret: text, uri };
    },

    /**
     * The first code turns it on; returns the recovery codes, which are shown only now. Other
     * sessions of the person end: they were opened with the password alone.
     */
    async confirm(
      who: Actor & { userId: string },
      given: string,
      keepToken: string,
    ): Promise<string[] | undefined> {
      return db.transaction(async (tx) => {
        const row = await rowOf(tx, who.userId);
        if (!row || row.confirmed_at)
          throw new PlatformError('second_step', 'PL045', 'start again: there is no set-up open');
        const code = plain(given);
        if (!/^\d{6}$/.test(code) || (await takeCode(tx, who.userId, row, code)) !== 'app')
          return undefined;
        await tx.query(sql`UPDATE sd_core.second_steps SET confirmed_at = now()
          WHERE user_id = ${who.userId}`);
        await tx.query(sql`UPDATE sd_core.tokens SET revoked_at = now()
          WHERE user_id = ${who.userId} AND kind = 'session' AND NOT sso AND id <> ${keepToken}
            AND revoked_at IS NULL`);
        await log(tx, who, who.userId, 'off', 'on');
        return freshCodes(tx, who.userId);
      });
    },

    /** New recovery codes; the old ones stop working. */
    renewCodes: (who: Actor & { userId: string }): Promise<string[]> =>
      db.transaction(async (tx) => {
        await log(tx, who, who.userId, null, 'new recovery codes');
        return freshCodes(tx, who.userId);
      }),

    /** The person turns their own off. */
    turnOff: (who: Actor & { userId: string }): Promise<void> =>
      db.transaction(async (tx) => {
        if (await clear(tx, who.userId)) await log(tx, who, who.userId, 'on', 'off');
      }),

    /**
     * An admin turns it off for somebody who lost their device. Not for an account that another
     * tenant uses too: its admin would open a door there (as D-215 for password links).
     */
    reset: (who: Actor, id: string): Promise<void> =>
      db.transaction(async (tx) => {
        // It would go around the password and the code that turning it off asks for.
        if (id === who.userId)
          throw new PlatformError('person', 'PL049', 'turn your own second step off yourself');
        const [m] = isUuid(id)
          ? await tx.query<{ elsewhere: boolean }>(sql`SELECT EXISTS (
                SELECT 1 FROM sd_core.memberships o
                WHERE o.user_id = m.user_id AND o.tenant_id <> m.tenant_id) AS elsewhere
              FROM sd_core.memberships m WHERE m.tenant_id = ${who.tenantId} AND m.user_id = ${id}`)
          : [];
        if (!m) throw new PlatformError('person', 'PL027', `no person ${id} in this tenant`);
        if (m.elsewhere)
          throw new PlatformError('person', 'PL029', 'the account is used in another tenant too');
        if (await clear(tx, id)) await log(tx, who, id, 'on', 'off');
      }),

    /** The operator's way out, by the command line, when no admin can sign in any more. */
    resetByEmail: (email: string): Promise<boolean> =>
      db.transaction(async (tx) => {
        const [u] = await tx.query<{ id: string }>(
          sql`SELECT id FROM sd_core.users WHERE lower(email) = lower(${email})`,
        );
        return u !== undefined && clear(tx, u.id);
      }),

    /** Roles that need the second step in a tenant; `*` is everybody. */
    async policy(tenantId: string): Promise<string[]> {
      const [r] = await db.query<{ second_step: string[] }>(
        sql`SELECT second_step FROM sd_core.tenants WHERE id = ${tenantId}`,
      );
      return r?.second_step ?? [];
    },

    setPolicy: (who: Actor, roles: readonly string[]): Promise<string[]> =>
      db.transaction(async (tx) => {
        if (!key && roles.length)
          throw new PlatformError('second_step', 'PL044', 'this server has no SECRET_KEY for it');
        const next = roles.includes(EVERYBODY) ? [EVERYBODY] : [...new Set(roles)].sort();
        const [was] = await tx.query<{ second_step: string[] }>(
          sql`SELECT second_step FROM sd_core.tenants WHERE id = ${who.tenantId} FOR UPDATE`,
        );
        await tx.query(sql`UPDATE sd_core.tenants SET second_step = ${next}::text[]
          WHERE id = ${who.tenantId}`);
        if (was && was.second_step.join() !== next.join())
          await log(tx, who, who.tenantId, was.second_step, next, ORGANISATION_AUDIT);
        return next;
      }),
  };
}
export type SecondStep = ReturnType<typeof createSecondStep>;
