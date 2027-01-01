// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Email sending from sd_core.outbox (faz-11/01): a sender claims due rows, sends them
 * through a transport and marks them sent; a failure is retried with backoff and ends as
 * `failed` after the last attempt. The transport (SMTP) lives outside the core.
 */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Trace } from '../db/trace.js';
import { markSending } from './sendings.js';
import { LINK_ROUTE } from '../platform/link-route.js';
import { createOrganisations, type Organisation } from '../platform/organisation.js';

export interface MailMessage {
  to: string;
  /** Where answers go: the person who sent it (faz-25/05). */
  replyTo?: string;
  subject: string;
  text: string;
  /** The same as HTML (reports). */
  html?: string;
  /** With `cid` a picture the HTML shows (`cid:<cid>`). */
  attachments?: { filename: string; content: Buffer; cid?: string }[];
}

/** Sends one message; throws on failure (the row is retried). */
export type SendMail = (m: MailMessage) => Promise<void>;

export type OutboxStatus = 'queued' | 'sent' | 'failed';

export type OutboxRow = {
  id: string;
  tenant_id: string;
  channel: string;
  recipient: string;
  subject: string;
  body: string;
  html: string | null;
  /** An attached file, until it is sent. */
  file: Uint8Array | null;
  file_name: string | null;
  reply_to: string | null;
  link: string | null;
  lang: string | null;
  status: OutboxStatus;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  /** Short response of the last delivery (webhooks: status and body start). */
  response: string | null;
  created_at: string;
  sent_at: string | null;
};

export interface DrainOptions {
  /** Public address put before the record link, e.g. https://erp.example.com. */
  publicUrl?: string;
  /** Attempts before a row is `failed` (default 5). */
  maxAttempts?: number;
  /** Seconds to wait after the n-th failed attempt (default 60 * 2^(n-1), at most 6 h). */
  backoff?: (attempt: number) => number;
  /** Rows per call (default 20). */
  batch?: number;
  /** Wraps each send in a span (faz-14/04b). */
  trace?: Trace;
}

export interface DrainResult {
  sent: number;
  retried: number;
  failed: number;
}

const CHOOSE: Record<string, string> = { en: 'Choose a password', tr: 'Şifre belirle' };
const OPEN: Record<string, string> = { en: 'Open', tr: 'Aç' };

/** The plain-text body: the notice and a link to the record in the user's language. */
export function mailText(row: Pick<OutboxRow, 'body' | 'link' | 'lang'>, publicUrl = ''): string {
  if (!row.link) return row.body;
  const words = row.link.startsWith(LINK_ROUTE) ? CHOOSE : OPEN;
  const open = words[row.lang ?? ''] ?? words['en']!;
  return `${row.body}\n\n${open}: ${publicUrl}${row.link}\n`;
}

/** The HTML form, for the rows that have one, with the same link. */
export function mailHtml(
  row: Pick<OutboxRow, 'html' | 'link' | 'lang'>,
  publicUrl = '',
): string | undefined {
  if (row.html === null) return undefined;
  if (!row.link || !publicUrl) return row.html;
  const href = `${publicUrl}${row.link}`.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `${row.html}<p style="font:14px system-ui,Segoe UI,Arial,sans-serif"><a href="${href}">${OPEN[row.lang ?? ''] ?? OPEN['en']!}</a></p>`;
}

const LOGO_CID = 'organisation-logo';
const mailLines = (o: Organisation): string[] =>
  [[o.phone, o.email, o.website].filter(Boolean).join(' · ')].filter(Boolean);
const escaped = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The logo above a message and the name with the contact below it. */
function withOrganisation(html: string, o: Organisation, logo: boolean): string {
  const picture = logo
    ? `<p><img src="cid:${LOGO_CID}" alt="${escaped(o.name)}" height="40" style="height:40px;width:auto"></p>`
    : '';
  const lines = mailLines(o).map((l) => `<br>${escaped(l)}`);
  return `${picture}${html}<p style="font:12px system-ui,Segoe UI,Arial,sans-serif;color:#666"><b>${escaped(o.name)}</b>${lines.join('')}</p>`;
}

const defaultBackoff = (n: number) => Math.min(60 * 2 ** (n - 1), 6 * 3600);

/** A delivery error that no retry can fix (the row fails at once). */
export class PermanentError extends Error {}

/**
 * Delivers the due rows of one channel once; safe to run in several processes (rows are
 * leased). `deliver` returns a short response text to keep, or throws to retry.
 */
export async function drainChannel(
  db: Db,
  channel: string,
  deliver: (row: OutboxRow) => Promise<string | undefined>,
  opts: DrainOptions = {},
): Promise<DrainResult> {
  const max = opts.maxAttempts ?? 5;
  const backoff = opts.backoff ?? defaultBackoff;
  const batch = opts.batch ?? 20;
  // Lease the rows for 10 minutes so another process does not send them too.
  // One with a file or a report that did not go is kept a week, for whoever tries it again.
  await db.query(sql`DELETE FROM sd_core.outbox
    WHERE status = 'failed' AND next_attempt_at < clock_timestamp() - interval '7 days'
      AND (html IS NOT NULL OR file IS NOT NULL)`);
  const rows = await db.query<OutboxRow>(sql`UPDATE sd_core.outbox
    SET next_attempt_at = clock_timestamp() + interval '10 minutes'
    WHERE id IN (SELECT id FROM sd_core.outbox
      WHERE channel = ${channel} AND status = 'queued' AND next_attempt_at <= clock_timestamp()
      ORDER BY next_attempt_at, id LIMIT ${batch} FOR UPDATE SKIP LOCKED)
    RETURNING *`);
  const out: DrainResult = { sent: 0, retried: 0, failed: 0 };
  // Oldest first, so a receiver sees the events of one record in order.
  const trace: Trace = opts.trace ?? ((_name, _attributes, run) => run());
  for (const r of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    await trace(
      `send ${channel}`,
      {
        'specdesk.outbox.channel': channel,
        'specdesk.outbox.id': r.id,
        'specdesk.outbox.attempt': r.attempts + 1,
      },
      () => send(r),
      (error) => error,
    );
  }
  return out;

  /** Delivers one row and records the outcome; returns the error, if any. */
  async function send(r: OutboxRow): Promise<string | undefined> {
    try {
      const response = (await deliver(r)) ?? null;
      await db.query(sql`UPDATE sd_core.outbox
        SET status = 'sent', sent_at = clock_timestamp(), attempts = attempts + 1,
          last_error = NULL, response = ${response},
          -- The secret of a password link is kept no longer than the email needs it.
          link = CASE WHEN link LIKE ${`${LINK_ROUTE}#%`} THEN NULL ELSE link END,
          -- Nor are the numbers of a report.
          body = CASE WHEN html IS NULL THEN body ELSE '' END, html = NULL, file = NULL
        WHERE id = ${r.id}`);
      if (channel === 'email') await markSending(db, r, 'sent');
      out.sent++;
      return undefined;
    } catch (e) {
      const attempts = r.attempts + 1;
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const done = attempts >= max || e instanceof PermanentError;
      const wait = done ? 0 : backoff(attempts);
      await db.query(sql`UPDATE sd_core.outbox
        SET attempts = ${attempts}, last_error = ${error},
          status = ${done ? 'failed' : 'queued'},
          next_attempt_at = clock_timestamp() + make_interval(secs => ${wait})
        WHERE id = ${r.id}`);
      if (done && channel === 'email') await markSending(db, r, 'failed');
      if (done) out.failed++;
      else out.retried++;
      return error;
    }
  }
}

/** Sends the due email rows once. */
export function drainOutbox(db: Db, send: SendMail, opts: DrainOptions = {}): Promise<DrainResult> {
  return drainChannel(
    db,
    'email',
    async (r) => {
      const orgs = createOrganisations(db);
      const org = await orgs.get(r.tenant_id);
      const from = org.filled ? org : undefined;
      const html = mailHtml(r, opts.publicUrl);
      // A picture only where there is HTML to show it in.
      const logo = from?.logo && html !== undefined ? await orgs.logo(r.tenant_id) : undefined;
      const files = [
        ...(r.file ? [{ filename: r.file_name ?? 'file', content: Buffer.from(r.file) }] : []),
        ...(logo
          ? [
              {
                filename: logo.type === 'image/png' ? 'logo.png' : 'logo.jpg',
                content: logo.data,
                cid: LOGO_CID,
              },
            ]
          : []),
      ];
      const text = mailText(r, opts.publicUrl);
      await send({
        to: r.recipient,
        ...(r.reply_to ? { replyTo: r.reply_to } : {}),
        subject: r.subject,
        text: from ? `${text.trimEnd()}\n\n${[from.name, ...mailLines(from)].join('\n')}\n` : text,
        ...(html === undefined
          ? {}
          : { html: from ? withOrganisation(html, from, logo !== undefined) : html }),
        ...(files.length ? { attachments: files } : {}),
      });
      return undefined;
    },
    opts,
  );
}

/** The newest outbox rows, optionally of one status. */
export async function listOutbox(
  db: Db,
  opts: { status?: OutboxStatus; channel?: string; id?: string; limit?: number } = {},
): Promise<Omit<OutboxRow, 'file' | 'reply_to'>[]> {
  const limit = opts.limit ?? 50;
  return db.query<
    Omit<OutboxRow, 'file' | 'reply_to'>
  >(sql`SELECT id, tenant_id, channel, recipient, subject,
      body, html, file_name, link, lang, status, attempts, next_attempt_at, last_error, response,
      created_at, sent_at FROM sd_core.outbox
    WHERE (${opts.status ?? null}::text IS NULL OR status = ${opts.status ?? null})
      AND (${opts.channel ?? null}::text IS NULL OR channel = ${opts.channel ?? null})
      AND (${opts.id ?? null}::uuid IS NULL OR id = ${opts.id ?? null}::uuid)
    ORDER BY created_at DESC, id DESC LIMIT ${limit}`);
}

/** Automatic emails that wait to be written, oldest first: the outbox has them only after that. */
export async function listDueEmails(
  db: Db,
  limit = 50,
): Promise<
  {
    id: string;
    tenant_id: string;
    app: string;
    object: string;
    record_id: string;
    rule: string;
    created_at: string;
  }[]
> {
  return db.query(sql`SELECT id, tenant_id, app, object, record_id, rule, created_at::text
    FROM sd_core.sendings WHERE status = 'due' ORDER BY created_at, id LIMIT ${limit}`);
}

/** Queues failed rows again (one id, or all failed): attempts start over. Returns the count. */
export async function retryOutbox(db: Db, id?: string): Promise<number> {
  const rows = await db.query<{ id: string }>(sql`UPDATE sd_core.outbox
    SET status = 'queued', attempts = 0, next_attempt_at = clock_timestamp()
    WHERE status = 'failed' AND (${id ?? null}::uuid IS NULL OR id = ${id ?? null}::uuid)
    RETURNING id`);
  return rows.length;
}

/** Counts of queued email rows (start-up warning when no sender is configured). */
export async function queuedEmails(db: Db): Promise<number> {
  const [r] = await db.query<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM sd_core.outbox WHERE channel = 'email' AND status = 'queued'`,
  );
  return r?.n ?? 0;
}
