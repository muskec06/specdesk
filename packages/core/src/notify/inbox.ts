// SPDX-License-Identifier: AGPL-3.0-or-later
/** A user's notifications (D-076): newest first, unread ones before read ones. */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { DataError } from '../data/errors.js';
import { isUuid } from '../data/uuid.js';
import type { TitleWords } from './title.js';

export type Notification = {
  id: string;
  app: string;
  object: string;
  record_id: string | null;
  title: string;
  /** Of a title the app gives: says it in the language of who reads it. */
  words: TitleWords | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
};

export const INBOX_LIMIT = { default: 20, max: 100 } as const;

/** Who is reading: notifications belong to one user in one tenant. */
export interface InboxCtx {
  tenantId: string;
  userId?: string;
}

export interface Inbox {
  list(ctx: InboxCtx, opts?: { limit?: number; unread?: boolean }): Promise<Notification[]>;
  unread(ctx: InboxCtx): Promise<number>;
  /** Marks one read; DA003 when it is not the caller's. */
  markRead(ctx: InboxCtx, id: string): Promise<void>;
  /** Marks all read; returns how many changed. */
  markAllRead(ctx: InboxCtx): Promise<number>;
}

export function createInbox(db: Db): Inbox {
  const who = (ctx: InboxCtx) => {
    if (!ctx.userId) throw new DataError('notification', 'PE001', 'notifications need a user');
    return sql`tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId}`;
  };
  return {
    list(ctx, opts = {}) {
      const limit = Math.min(
        Math.max(1, Math.trunc(opts.limit ?? INBOX_LIMIT.default)),
        INBOX_LIMIT.max,
      );
      const unread = opts.unread ? sql` AND read_at IS NULL` : sql``;
      return db.query<Notification>(sql`SELECT id, app, object, record_id, title, words, link,
          created_at, read_at FROM sd_core.notifications WHERE ${who(ctx)}${unread}
        ORDER BY (read_at IS NULL) DESC, created_at DESC, id DESC LIMIT ${limit}`);
    },
    async unread(ctx) {
      const [r] = await db.query<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM sd_core.notifications WHERE ${who(ctx)} AND read_at IS NULL`,
      );
      return r?.n ?? 0;
    },
    async markRead(ctx, id) {
      const scope = who(ctx);
      if (!isUuid(id)) throw new DataError('notification', 'DA006', `'${id}' is not a valid id`);
      const rows = await db.query(sql`UPDATE sd_core.notifications
        SET read_at = coalesce(read_at, now()) WHERE id = ${id} AND ${scope} RETURNING id`);
      if (!rows.length)
        throw new DataError('notification', 'DA003', `notification ${id} not found`);
    },
    async markAllRead(ctx) {
      const rows = await db.query(sql`UPDATE sd_core.notifications SET read_at = now()
        WHERE ${who(ctx)} AND read_at IS NULL RETURNING id`);
      return rows.length;
    },
  };
}
