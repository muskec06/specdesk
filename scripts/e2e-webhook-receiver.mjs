// SPDX-License-Identifier: AGPL-3.0-or-later
// Webhook receiver for the integrations e2e (faz-11/05): POST /hook stores the delivery and
// whether its signature matches WEBHOOK_SECRET; GET /received lists them as JSON.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';

const secret = process.env.WEBHOOK_SECRET ?? '';
const received = [];
const valid = (ts, body, sig) => {
  const want = Buffer.from(
    `sha256=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}`,
  );
  const got = Buffer.from(sig ?? '');
  return want.length === got.length && timingSafeEqual(want, got);
};
createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/hook') {
      const h = req.headers;
      received.push({
        event: h['x-specdesk-event'],
        delivery: h['x-specdesk-delivery'],
        signed: valid(h['x-specdesk-timestamp'], body, h['x-specdesk-signature']),
        body: JSON.parse(body || 'null'),
      });
      res.writeHead(204).end();
    } else if (req.method === 'GET' && req.url === '/received') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(received));
    } else res.writeHead(404).end();
  });
}).listen(9090, '0.0.0.0');
