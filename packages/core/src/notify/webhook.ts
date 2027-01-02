// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Outgoing webhooks (faz-11/02): a record change queues one sd_core.outbox row per matching
 * webhook inside the writing transaction; drainWebhooks POSTs them with an HMAC-SHA256
 * signature and retries failures like emails.
 */
import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { SpecModel, WebhookDef } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { uuidv7 } from '../data/uuid.js';
import {
  PermanentError,
  drainChannel,
  type DrainOptions,
  type DrainResult,
  type OutboxRow,
} from './outbox.js';

export interface WebhookEvent {
  tenantId: string;
  object: string;
  /** insert, update, delete, restore or a transition name. */
  event: string;
  id: string;
  record?: Record<string, unknown>;
}

/** Queues the event for every webhook of the app that listens to it. */
export async function queueWebhooks(tx: Db, model: SpecModel, e: WebhookEvent): Promise<void> {
  const name = `${e.object}.${e.event}`;
  for (const w of model.app.webhooks ?? []) {
    if (!w.on.includes(name)) continue;
    const id = uuidv7();
    const body = JSON.stringify({
      id,
      event: name,
      app: model.app.name,
      tenant: e.tenantId,
      object: e.object,
      record_id: e.id,
      version: e.record?.['version'] ?? null,
      record: e.record ?? null,
    });
    await tx.query(sql`INSERT INTO sd_core.outbox (id, tenant_id, channel, recipient, subject, body)
      VALUES (${id}, ${e.tenantId}, 'webhook', ${w.name}, ${name}, ${body})`);
  }
}

/** `sha256=<hex>` of `<timestamp>.<body>` with the secret. */
export function webhookSignature(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

/** Loopback, private, link-local and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  let v = ip.toLowerCase().replace(/^\[|\]$/g, '');
  // IPv4 inside IPv6 (mapped ::ffff:, NAT64 64:ff9b::), dotted or as two hex groups.
  const m = /^(?:::ffff:|64:ff9b::)(?:0:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
  if (m) {
    const n = (parseInt(m[1]!, 16) << 16) | parseInt(m[2]!, 16);
    v = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  } else v = v.replace(/^(?:::ffff:|64:ff9b::)/, '');
  if (isIP(v) === 4) {
    const [a = 0, b = 0] = v.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b < 128) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}

export interface WebhookOptions extends DrainOptions {
  /** Secrets by environment variable name (default process.env). */
  env?: Record<string, string | undefined>;
  /** Allow private and loopback addresses (tests, internal services). */
  allowPrivate?: boolean;
  /** Seconds before a request is abandoned (default 10). */
  timeoutSeconds?: number;
  fetch?: typeof fetch;
  /** The W3C `traceparent` of the current send span, sent along (faz-14/04b). */
  traceparent?: () => string | undefined;
}

/** Refuses an address that is not public, by name too. */
export async function checkHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  const bad = ips.find(isPrivateAddress);
  if (bad)
    throw new PermanentError(
      `${url.hostname} is a private address (${bad}); set WEBHOOK_ALLOW_PRIVATE=true to allow`,
    );
}

/** POSTs the due webhook rows once. */
export function drainWebhooks(
  db: Db,
  model: SpecModel,
  opts: WebhookOptions = {},
): Promise<DrainResult> {
  const env = opts.env ?? process.env;
  const doFetch = opts.fetch ?? fetch;
  const hooks = new Map<string, WebhookDef>((model.app.webhooks ?? []).map((w) => [w.name, w]));
  return drainChannel(
    db,
    'webhook',
    async (r: OutboxRow) => {
      const w = hooks.get(r.recipient);
      if (!w) throw new PermanentError(`webhook '${r.recipient}' is not in the spec`);
      const missing: string[] = [];
      const raw = w.url.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (_, n: string) => {
        const v = env[n];
        if (!v) missing.push(n);
        return v ?? '';
      });
      if (missing.length)
        throw new PermanentError(`${missing.join(', ')} is not set (webhook ${w.name})`);
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        throw new PermanentError(`webhook ${w.name}: invalid URL`);
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:')
        throw new PermanentError(`webhook ${w.name}: not an http(s) URL`);
      if (!opts.allowPrivate) await checkHost(url);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'user-agent': 'specdesk-webhook',
        'x-specdesk-event': r.subject,
        'x-specdesk-delivery': r.id,
        'x-specdesk-timestamp': timestamp,
      };
      const traceparent = opts.traceparent?.();
      if (traceparent) headers['traceparent'] = traceparent;
      if (w.secretEnv) {
        const secret = env[w.secretEnv];
        if (!secret) throw new PermanentError(`${w.secretEnv} is not set (webhook ${w.name})`);
        headers['x-specdesk-signature'] = webhookSignature(secret, timestamp, r.body);
      }
      const res = await doFetch(url, {
        method: 'POST',
        headers,
        body: r.body,
        redirect: 'manual',
        signal: AbortSignal.timeout((opts.timeoutSeconds ?? 10) * 1000),
      });
      const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
      const response = `${res.status}${text ? ` ${text}` : ''}`;
      if (res.status < 200 || res.status >= 300) throw new Error(response);
      return response;
    },
    opts,
  );
}
