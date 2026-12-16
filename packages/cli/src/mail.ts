// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Email sending for `specdesk serve` (faz-11/01): SMTP_URL and MAIL_FROM configure a
 * nodemailer transport; a loop drains sd_core.outbox every few seconds.
 */
import { createTransport } from 'nodemailer';
import { drainOutbox, type Db, type DrainOptions, type SendMail } from '@specdesk/core';
import type { MailConfig } from './config.js';

/** A sender over SMTP. */
export function smtpSender(c: MailConfig): SendMail & { close(): void } {
  const transport = createTransport(c.url);
  const send = async (m: { to: string; subject: string; text: string }) => {
    await transport.sendMail({ from: c.from, to: m.to, subject: m.subject, text: m.text });
  };
  return Object.assign(send, { close: () => transport.close() });
}

export interface Mailer {
  /** One pass now (tests and shutdown). */
  drain(): Promise<void>;
  stop(): Promise<void>;
}

/** Drains the outbox every `intervalMs` (default 10 s) until stopped. */
export function startMailer(
  db: Db,
  send: SendMail,
  opts: DrainOptions & { intervalMs?: number; onError?: (e: unknown) => void } = {},
): Mailer {
  let running: Promise<void> | undefined;
  let stopped = false;
  const drain = () => {
    running ??= drainOutbox(db, send, opts)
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
