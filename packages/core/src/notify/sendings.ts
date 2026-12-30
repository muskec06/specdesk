// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Sending a record to somebody outside (faz-25/05, D-264): its print as a PDF with a message a
 * person has read. The email goes through the outbox; `sd_core.sendings` keeps who sent what to
 * whom for the activity of the record.
 */
import { modelFor, SEND_TO_MAX, type SpecModel } from '@specdesk/spec';
import { DataError } from '../data/errors.js';
import { mayUpdate, readableRecord } from '../data/record-access.js';
import type { Ctx } from '../data/records.js';
import { isUuid, uuidv7 } from '../data/uuid.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { PdfRenderer } from '../hooks/types.js';
import { ADMIN_ROLE, PlatformError } from '../platform/service.js';
import { inAppChannel, membersWithRole } from './notify.js';

/** Messages of one person within 24 hours. */
export const SEND_PER_DAY = 50;
const SUBJECT_MAX = 200;
const TEXT_MAX = 5000;

export interface Message {
  /** Print view with `send`; default: the first one. */
  view?: string | undefined;
  to: string[];
  subject: string;
  text: string;
  lang: 'en' | 'tr';
  /** The version the person saw; a newer one is refused, so nobody sends what they did not see. */
  version: number;
}

const ADDRESS = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\].]{2,}$/;
export const isAddress = (x: string): boolean => x.length <= 200 && ADDRESS.test(x);
const escaped = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The text of a message as HTML. */
export const messageHtml = (text: string): string =>
  `<div style="font:14px system-ui,Segoe UI,Arial,sans-serif;white-space:pre-line">${escaped(text)}</div>`;

const wrong = (key: string, message: string) => new PlatformError(key, 'PL042', message);

/** The message as it goes out; PL042 when something in it does not fit. */
export function checkMessage(
  model: SpecModel,
  object: string,
  m: Pick<Message, 'view' | 'to' | 'subject' | 'text'>,
): { view: string; to: string[]; subject: string; text: string } {
  const view = model.views?.find(
    (v) =>
      v.type === 'print' &&
      v.object === object &&
      v.send !== undefined &&
      (m.view === undefined || v.name === m.view),
  );
  if (!view) throw wrong('view', `${m.view ?? object} is not a print view with 'send'`);
  const to = [...new Set(m.to.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (!to.length) throw wrong('to', 'give an email address');
  if (to.length > SEND_TO_MAX) throw wrong('to', `${SEND_TO_MAX} addresses at most`);
  const bad = to.find((x) => !isAddress(x));
  if (bad !== undefined) throw wrong('to', `'${bad.slice(0, 80)}' is not an email address`);
  const subject = m.subject.trim();
  const text = m.text.replace(/\r\n?/g, '\n').trim();
  if (!subject) throw wrong('subject', 'a message needs a subject');
  // eslint-disable-next-line no-control-regex -- control characters are what it refuses
  if (subject.length > SUBJECT_MAX || /[\u0000-\u001f]/.test(subject))
    throw wrong('subject', `one line of ${SUBJECT_MAX} characters at most`);
  if (text.length > TEXT_MAX) throw wrong('text', `${TEXT_MAX} characters at most`);
  return { view: view.name, to, subject, text };
}

/** The message in the values of a proposal (`operation: send`). */
export function proposedMessage(
  model: SpecModel,
  object: string,
  values: Record<string, unknown>,
): Omit<Message, 'version'> & { view: string } {
  const { view, to, subject, text = '', lang = 'en', ...rest } = values;
  const extra = Object.keys(rest)[0];
  if (extra !== undefined) throw wrong(extra, 'a message has view, to, subject, text and lang');
  const list = typeof to === 'string' ? to.split(',') : to;
  if (!Array.isArray(list) || list.length > 50 || !list.every((x) => typeof x === 'string'))
    throw wrong('to', 'give a list of email addresses');
  if (typeof subject !== 'string' || typeof text !== 'string')
    throw wrong('subject', 'subject and text are texts');
  if (view !== undefined && typeof view !== 'string') throw wrong('view', 'name a print view');
  if (lang !== 'en' && lang !== 'tr') throw wrong('lang', 'en or tr');
  return { ...checkMessage(model, object, { view, to: list as string[], subject, text }), lang };
}

export function createSendings(
  db: Db,
  model: SpecModel,
  pdf: PdfRenderer,
  perDay: number = SEND_PER_DAY,
) {
  const app = model.app.name;
  return {
    async send(ctx: Ctx, object: string, id: string, m: Message): Promise<{ id: string }> {
      const def = model.objects.find((o) => o.name === object);
      if (!def) throw new DataError(object, 'DA001', `object '${object}' is not in the spec`);
      const doc = await readableRecord(db, model, ctx, def, id);
      // What leaves the house needs more than reading: the right to change the record.
      if (!ctx.userId || !(await mayUpdate(db, def, ctx, doc)))
        throw new DataError(object, 'DA002', `no permission to send this ${object}`);

      const { view, to, subject, text } = checkMessage(modelFor(model, ctx.roles), object, m);
      const file = await pdf(db, ctx, object, id, {
        view,
        lang: m.lang,
        paper: model.app.paper ?? 'A4',
      });
      if (!file) throw new DataError(object, 'DA003', `record ${id} not found`);
      const fileName = `${String(doc['record_name'] ?? id)}.pdf`;
      return db.transaction(async (tx) => {
        // One message of a person at a time, or two at once would both pass the limit.
        await tx.query(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`send:${ctx.tenantId}:${ctx.userId!}`}, 0))`,
        );
        const now = await readableRecord(tx, model, ctx, def, id);
        if (now['version'] !== m.version)
          throw new DataError(object, 'DA004', 'the record changed; look at it again and send');
        const [n] = await tx.query<{
          n: number;
        }>(sql`SELECT count(*)::int AS n FROM sd_core.sendings
          WHERE tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId!} AND rule IS NULL
            AND created_at > clock_timestamp() - interval '24 hours'`);
        if (n!.n >= perDay)
          throw new PlatformError('send', 'PL043', `${perDay} in 24 hours at most`);
        const [u] = await tx.query<{ email: string }>(
          sql`SELECT email FROM sd_core.users WHERE id = ${ctx.userId!}`,
        );
        const outbox = uuidv7();
        const sending = uuidv7();
        await tx.query(sql`INSERT INTO sd_core.outbox
          (id, tenant_id, channel, recipient, reply_to, subject, body, html, lang, file, file_name)
          VALUES (${outbox}, ${ctx.tenantId}, 'email', ${to.join(', ')}, ${u!.email}, ${subject},
            ${text}, ${messageHtml(text)},
            ${m.lang}, ${Buffer.from(file)}, ${fileName})`);
        await tx.query(sql`INSERT INTO sd_core.sendings (id, tenant_id, user_id, app, object,
            record_id, view, recipients, subject, body, file_name, outbox_id)
          VALUES (${sending}, ${ctx.tenantId}, ${ctx.userId!}, ${app}, ${object}, ${id},
            ${view}, ${to}, ${subject}, ${text}, ${fileName}, ${outbox})`);
        return { id: sending };
      });
    },
  };
}
export type Sendings = ReturnType<typeof createSendings>;

const FAILED: Record<string, (file: string, to: string) => string> = {
  en: (file, to) => `${file} could not be sent to ${to}`,
  tr: (file, to) => `${file} şu adrese gönderilemedi: ${to}`,
};

/** Whose work made it go may not be allowed to read the address or what the subject says. */
const RULE_FAILED: Record<string, (rule: string) => string> = {
  en: (rule) => `The email "${rule}" could not be sent`,
  tr: (rule) => `"${rule}" e-postası gönderilemedi`,
};

/**
 * Notes what became of the email of a sending. Who sent it, or whose work made it go, is told
 * when it did not leave; without a person the admins are.
 */
export async function markSending(
  db: Db,
  row: { id: string },
  status: 'sent' | 'failed',
): Promise<void> {
  if (!isUuid(row.id)) return;
  const [s] = await db.query<{
    tenant_id: string;
    user_id: string | null;
    app: string;
    object: string;
    record_id: string;
    recipients: string[];
    file_name: string;
    subject: string;
    rule: string | null;
  }>(sql`UPDATE sd_core.sendings SET status = ${status} WHERE outbox_id = ${row.id}
    RETURNING tenant_id, user_id, app, object, record_id, recipients, file_name, subject, rule`);
  if (!s || status !== 'failed') return;
  const ids = s.user_id ? [s.user_id] : await membersWithRole(db, s.tenant_id, ADMIN_ROLE);
  const users = await db.query<{ id: string; lang: string | null }>(
    sql`SELECT id, lang FROM sd_core.users WHERE id = ANY(${ids}::uuid[])`,
  );
  for (const u of users)
    await inAppChannel.deliver(db, {
      tenantId: s.tenant_id,
      userIds: [u.id],
      app: s.app,
      object: s.object,
      recordId: s.record_id,
      title: s.rule
        ? (RULE_FAILED[u.lang ?? ''] ?? RULE_FAILED['en']!)(s.rule)
        : (FAILED[u.lang ?? ''] ?? FAILED['en']!)(s.file_name, s.recipients.join(', ')),
      link: `/${s.object}/${s.record_id}`,
    });
}
