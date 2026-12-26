// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Notifications (D-076): channels deliver a notice to users inside the writing
 * transaction. In-app writes sd_core.notifications; email queues sd_core.outbox rows that
 * drainOutbox (outbox.ts) sends.
 */
import { decText, placesOf, toDec, type ObjectDef } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { isUuid, uuidv7 } from '../data/uuid.js';

export interface Notice {
  tenantId: string;
  /** Recipients (user ids); non-members and the actor are dropped by `notify`. */
  userIds: string[];
  app: string;
  object: string;
  recordId?: string;
  title: string;
  /** App route of the record, e.g. /purchase_order/<id>. */
  link?: string;
}

export interface Channel {
  name: string;
  deliver(tx: Db, n: Notice): Promise<void>;
}

/** In the app: one notification row per recipient. */
export const inAppChannel: Channel = {
  name: 'in_app',
  async deliver(tx, n) {
    for (const u of n.userIds)
      await tx.query(sql`INSERT INTO sd_core.notifications
        (id, tenant_id, user_id, app, object, record_id, title, link)
        VALUES (${uuidv7()}, ${n.tenantId}, ${u}, ${n.app}, ${n.object}, ${n.recordId ?? null},
          ${n.title}, ${n.link ?? null})`);
  },
};

/** How an email says a title of the platform; in the app the screen itself puts it in words. */
export interface NoticeWords {
  /** Language of somebody who chose none. */
  lang: string | undefined;
  say(title: string, lang: string): string;
}

/** Email: one sd_core.outbox row per recipient, sent later by drainOutbox (faz-11/01). */
export const emailChannel = (words?: NoticeWords): Channel => ({
  name: 'email',
  async deliver(tx, n) {
    if (!n.userIds.length) return;
    const users = await tx.query<{ email: string; lang: string | null }>(
      sql`SELECT email, lang FROM sd_core.users WHERE id = ANY(${n.userIds}::uuid[]) AND active ORDER BY email`,
    );
    for (const u of users) {
      const lang = u.lang ?? words?.lang ?? null;
      const title = words?.say(n.title, lang ?? 'en') ?? n.title;
      await tx.query(sql`INSERT INTO sd_core.outbox
        (id, tenant_id, channel, recipient, subject, body, link, lang)
        VALUES (${uuidv7()}, ${n.tenantId}, 'email', ${u.email}, ${title}, ${title},
          ${n.link ?? null}, ${lang})`);
    }
  },
});
export const emailOutboxChannel = emailChannel();

export interface Notifier {
  /** Delivers to the tenant members among `userIds`, except `actor`. */
  notify(tx: Db, n: Notice, actor?: string): Promise<void>;
}

export function createNotifier(channels: Channel[] = [inAppChannel]): Notifier {
  return {
    async notify(tx, n, actor) {
      const wanted = [...new Set(n.userIds)].filter((u) => isUuid(u) && u !== actor);
      if (!wanted.length) return;
      const rows = await tx.query<{ user_id: string }>(sql`SELECT user_id FROM sd_core.memberships
        WHERE tenant_id = ${n.tenantId} AND user_id = ANY(${wanted}::uuid[]) AND active ORDER BY user_id`);
      const userIds = rows.map((r) => r.user_id);
      if (!userIds.length) return;
      for (const c of channels) await c.deliver(tx, { ...n, userIds });
    },
  };
}

/** Members of a tenant with a role. */
export async function membersWithRole(tx: Db, tenantId: string, role: string): Promise<string[]> {
  const rows = await tx.query<{ user_id: string }>(sql`SELECT user_id FROM sd_core.memberships
    WHERE tenant_id = ${tenantId} AND ${role} = ANY(roles) AND active ORDER BY user_id`);
  return rows.map((r) => r.user_id);
}

/** The users a notice rule names on a record: a role's members, a linked user or `$creator`. */
export async function noticeUsers(
  tx: Db,
  tenantId: string,
  def: ObjectDef,
  doc: Record<string, unknown>,
  to: string,
): Promise<string[]> {
  if (to === '$creator') return [String(doc['created_by'] ?? '')];
  if (def.fields.some((f) => f.name === to)) return [String(doc[to] ?? '')];
  return membersWithRole(tx, tenantId, to);
}

/** `{field}` placeholders filled with the record's values as text (numbers at their places). */
export function fillTitle(title: string, doc: Record<string, unknown>, def?: ObjectDef): string {
  return title.replace(/\{([^}]*)\}/g, (_, name: string) => {
    const v = doc[name];
    if (v === null || v === undefined) return '';
    const f = def?.fields.find((x) => x.name === name);
    const places = f ? placesOf(f) : undefined;
    const d = places === undefined ? undefined : toDec(v);
    return d ? decText(d, places) : String(v);
  });
}
