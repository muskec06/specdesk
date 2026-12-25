// SPDX-License-Identifier: AGPL-3.0-or-later
import { access, hiddenFields, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { createNotifier, type Notifier } from '../notify/notify.js';
import { PlatformError } from '../platform/service.js';
import { covers } from './linked.js';
import { DataError } from './errors.js';
import { checkLimits } from './permissions.js';
import {
  announce,
  memberWhoCanRead,
  readableRecord,
  recordTitle,
  userName,
} from './record-access.js';
import type { Ctx } from './records.js';
import { isUuid, uuidv7 } from './uuid.js';

export interface Comment {
  id: string;
  object: string;
  record_id: string;
  /** Null when the author's account was removed. */
  author: { id: string; email: string; name: string | null } | null;
  body: string;
  /** Emails of the members it mentions. */
  mentions: string[];
  created_at: string;
  edited_at: string | null;
  /** Written by the caller (only those can be edited). */
  mine: boolean;
}

export const COMMENT_MAX = 5000;

/** `@name@example.com` mentions in a comment body, lower case, in order, once each. */
export function mentionsIn(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/(?:^|[^\w@])@([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g)) {
    const email = m[1]!.toLowerCase();
    if (!out.includes(email)) out.push(email);
  }
  return out;
}

type Row = {
  id: string;
  object: string;
  record_id: string;
  author_id: string | null;
  email: string | null;
  full_name: string | null;
  body: string;
  mention_emails: string[] | null;
  created_at: string | Date;
  edited_at: string | Date | null;
};

const iso = (v: string | Date) => (v instanceof Date ? v : new Date(v)).toISOString();

/**
 * Comments on records (faz-15/01a): whoever may read a record reads and writes its
 * comments (a key with object limits needs write); the author edits and deletes, a role that may delete the record deletes any.
 * `@email` mentions notify members who may read the record; others are refused (PL017).
 * Expects ensurePlatformSchema to have run.
 */
export function createComments(db: Db, model: SpecModel, opts: { notifier?: Notifier } = {}) {
  const app = model.app.name;
  const notifier = opts.notifier ?? createNotifier();

  const objectOf = (name: string): ObjectDef => {
    const def = model.objects.find((o) => o.name === name);
    if (!def) throw new DataError(name, 'DA001', `unknown object '${name}'`);
    if (def.comments === false)
      throw new PlatformError(`${name}.comments`, 'PL018', `${name} has comments: false`);
    return def;
  };
  const readable = (tx: Db, ctx: Ctx, def: ObjectDef, id: string) =>
    readableRecord(tx, model, ctx, def, id);
  const cleanBody = (body: unknown): string => {
    const text = typeof body === 'string' ? body.trim() : '';
    if (!text || text.length > COMMENT_MAX)
      throw new PlatformError('comment.body', 'PL008', `body must be 1–${COMMENT_MAX} characters`);
    return text;
  };
  const select = (where: ReturnType<typeof sql>) => sql`SELECT c.id, c.object, c.record_id,
      c.author_id, u.email, u.full_name, c.body, c.created_at, c.edited_at,
      (SELECT array_agg(m.email ORDER BY m.email) FROM sd_core.users m
        WHERE m.id = ANY(c.mentions)) AS mention_emails
    FROM sd_core.comments c LEFT JOIN sd_core.users u ON u.id = c.author_id
    WHERE ${where}`;
  const toComment = (ctx: Ctx, r: Row): Comment => ({
    id: r.id,
    object: r.object,
    record_id: r.record_id,
    author: r.author_id ? { id: r.author_id, email: r.email!, name: r.full_name } : null,
    body: r.body,
    mentions: r.mention_emails ?? [],
    created_at: iso(r.created_at),
    edited_at: r.edited_at ? iso(r.edited_at) : null,
    mine: !!ctx.userId && r.author_id === ctx.userId,
  });

  /** Resolves mentions to members who may read the record; refuses the others. */
  async function mentioned(tx: Db, ctx: Ctx, def: ObjectDef, id: string, body: string) {
    const emails = mentionsIn(body);
    if (!emails.length) return [];
    const ids: string[] = [];
    for (const email of emails) {
      const u = await memberWhoCanRead(tx, model, ctx, def, id, { email });
      if (!u)
        throw new PlatformError('comment.body', 'PL017', `@${email} cannot read this ${def.name}`);
      ids.push(u.id);
    }
    return ids;
  }

  async function notifyMentions(tx: Db, ctx: Ctx, def: ObjectDef, id: string, ids: string[]) {
    if (!ids.length) return;
    const doc = await readable(tx, ctx, def, id);
    const name = recordTitle(def, doc, id);
    const who = await userName(tx, ctx.userId);
    await notifier.notify(
      tx,
      {
        tenantId: ctx.tenantId,
        userIds: ids,
        app,
        object: def.name,
        recordId: id,
        title: `${who ?? 'Someone'} mentioned you on ${name}`,
        link: `/${def.name}/${id}`,
      },
      ctx.userId,
    );
  }

  async function own(tx: Db, ctx: Ctx, def: ObjectDef, id: string, commentId: string) {
    const [r] = isUuid(commentId)
      ? await tx.query<Row>(
          select(sql`c.id = ${commentId} AND c.tenant_id = ${ctx.tenantId} AND c.app = ${app}
            AND c.object = ${def.name} AND c.record_id = ${id} AND c.deleted_at IS NULL`),
        )
      : [];
    if (!r) throw new PlatformError('comment', 'PL015', `comment ${commentId} not found`);
    return r;
  }

  /** Whether the caller may delete this record; `where` rules may name fields they cannot read. */
  async function mayDelete(ctx: Ctx, def: ObjectDef, id: string, doc: Record<string, unknown>) {
    const full = hiddenFields(def, ctx.roles).length
      ? await readable(db, { tenantId: ctx.tenantId }, def, id)
      : doc;
    return covers(db, def, access(def, ctx.roles, 'delete'), full, { userId: ctx.userId });
  }

  return {
    async list(ctx: Ctx, object: string, id: string): Promise<Comment[]> {
      const def = objectOf(object);
      await readable(db, ctx, def, id);
      const rows = await db.query<Row>(
        select(sql`c.tenant_id = ${ctx.tenantId} AND c.app = ${app} AND c.object = ${def.name}
          AND c.record_id = ${id} AND c.deleted_at IS NULL ORDER BY c.created_at, c.id`),
      );
      return rows.map((r) => toComment(ctx, r));
    },

    async add(ctx: Ctx, object: string, id: string, body: unknown): Promise<Comment> {
      const def = objectOf(object);
      checkLimits(ctx, def.name, 'update');
      const text = cleanBody(body);
      return db.transaction(async (tx) => {
        const doc = await readable(tx, ctx, def, id);
        const ids = await mentioned(tx, ctx, def, id, text);
        const cid = uuidv7();
        await tx.query(sql`INSERT INTO sd_core.comments
          (id, tenant_id, app, object, record_id, author_id, body, mentions)
          VALUES (${cid}, ${ctx.tenantId}, ${app}, ${def.name}, ${id}, ${ctx.userId ?? null},
            ${text}, ${ids}::uuid[])`);
        await notifyMentions(tx, ctx, def, id, ids);
        await announce(tx, model, ctx, def, doc, id, 'comment', 'add');
        return toComment(ctx, (await tx.query<Row>(select(sql`c.id = ${cid}`)))[0]!);
      });
    },

    /** Only the author edits; newly mentioned members are notified. */
    async edit(ctx: Ctx, object: string, id: string, commentId: string, body: unknown) {
      const def = objectOf(object);
      checkLimits(ctx, def.name, 'update');
      const text = cleanBody(body);
      return db.transaction(async (tx) => {
        const doc = await readable(tx, ctx, def, id);
        const r = await own(tx, ctx, def, id, commentId);
        if (!ctx.userId || r.author_id !== ctx.userId)
          throw new PlatformError('comment', 'PL016', 'only the author edits a comment');
        const ids = await mentioned(tx, ctx, def, id, text);
        const [before] = await tx.query<{ mentions: string[] }>(
          sql`SELECT mentions FROM sd_core.comments WHERE id = ${r.id}`,
        );
        await tx.query(sql`UPDATE sd_core.comments SET body = ${text}, mentions = ${ids}::uuid[],
          edited_at = clock_timestamp() WHERE id = ${r.id}`);
        const fresh = ids.filter((u) => !(before?.mentions ?? []).includes(u));
        await notifyMentions(tx, ctx, def, id, fresh);
        await announce(tx, model, ctx, def, doc, id, 'comment', 'edit');
        return toComment(ctx, (await tx.query<Row>(select(sql`c.id = ${r.id}`)))[0]!);
      });
    },

    /** The author, or a role that may delete the record, deletes (kept, marked deleted). */
    async remove(ctx: Ctx, object: string, id: string, commentId: string): Promise<void> {
      const def = objectOf(object);
      checkLimits(ctx, def.name, 'update');
      const doc = await readable(db, ctx, def, id);
      const r = await own(db, ctx, def, id, commentId);
      const author = !!ctx.userId && r.author_id === ctx.userId;
      if (!author && !(await mayDelete(ctx, def, id, doc)))
        throw new PlatformError(
          'comment',
          'PL016',
          `only its author or who may delete this ${def.name} deletes a comment`,
        );
      await db.transaction(async (tx) => {
        await tx.query(
          sql`UPDATE sd_core.comments SET deleted_at = clock_timestamp() WHERE id = ${r.id}`,
        );
        await announce(tx, model, ctx, def, doc, id, 'comment', 'remove');
      });
    },
  };
}
export type Comments = ReturnType<typeof createComments>;
