// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Email sending for `specdesk serve` (faz-11/01): SMTP_URL and MAIL_FROM configure a
 * nodemailer transport; a loop drains sd_core.outbox every few seconds. startLoop also
 * runs the webhook sender (faz-11/02).
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTransport } from 'nodemailer';
import { drainOutbox, type Db, type DrainOptions, type SendMail } from '@specdesk/core';
import type { MailConfig } from './config.js';

/** `file:<folder>` of SMTP_URL: emails are kept as files, to be read before a mail server is set up. */
export const mailFolder = (url: string): string | undefined =>
  /^file:/i.test(url) ? resolve(url.slice(5).replace(/^\/\/(?=\/)/, '')) : undefined;

/** Writes each email as an .eml file, which mail programs open; only the owner reads it. */
function fileSender(c: MailConfig, folder: string): SendMail & { close(): void } {
  const transport = createTransport({ streamTransport: true, buffer: true });
  const send: SendMail = async (m) => {
    const { message } = await transport.sendMail({ from: c.from, ...m });
    mkdirSync(folder, { recursive: true });
    const at = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '');
    const to = String(m.to)
      .replace(/[^\w.@-]+/g, '_')
      .slice(0, 60);
    const name = `${at}-${to}-${randomBytes(3).toString('hex')}.eml`;
    writeFileSync(join(folder, name), message as Buffer, { mode: 0o600 });
  };
  return Object.assign(send, { close: () => transport.close() });
}

/** A sender over SMTP, or into a folder. */
export function smtpSender(c: MailConfig): SendMail & { close(): void } {
  const folder = mailFolder(c.url);
  if (folder !== undefined) return fileSender(c, folder);
  const transport = createTransport(c.url);
  const send: SendMail = async (m) => {
    await transport.sendMail({ from: c.from, ...m });
  };
  return Object.assign(send, { close: () => transport.close() });
}

export interface Mailer {
  /** One pass now (tests and shutdown). */
  drain(): Promise<void>;
  stop(): Promise<void>;
}

/** Runs `pass` every `intervalMs` (default 10 s), never twice at once, until stopped. */
export function startLoop(
  pass: () => Promise<unknown>,
  opts: { intervalMs?: number; onError?: (e: unknown) => void } = {},
): Mailer {
  let running: Promise<void> | undefined;
  let stopped = false;
  const drain = () => {
    running ??= pass()
      .then(() => undefined)
      .catch((e: unknown) => opts.onError?.(e))
      .finally(() => {
        running = undefined;
      });
    return running;
  };
  const timer = setInterval(() => {
    if (!stopped) void drain();
  }, opts.intervalMs ?? 10_000);
  timer.unref();
  return {
    drain,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}

/** Drains the email outbox in a loop. */
export function startMailer(
  db: Db,
  send: SendMail,
  opts: DrainOptions & {
    intervalMs?: number;
    onError?: (e: unknown) => void;
    /** Before each pass: writes the emails that are due (faz-28/01). */
    before?: () => Promise<unknown>;
  } = {},
): Mailer {
  return startLoop(async () => {
    // What cannot be written now must not hold up what is ready.
    await opts.before?.().catch((e: unknown) => opts.onError?.(e));
    await drainOutbox(db, send, opts);
  }, opts);
}
