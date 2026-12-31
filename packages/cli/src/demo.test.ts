// SPDX-License-Identifier: AGPL-3.0-or-later
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { serveCommand } from './serve.js';

const EXAMPLE = relative(
  process.cwd(),
  fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
);

// Response bodies are checked by shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

function client(base: string) {
  return async (method: string, path: string, opts: { token?: string; body?: unknown } = {}) => {
    const headers: Record<string, string> = {};
    // A reset can take longer than an idle connection lives: none is used again.
    headers['connection'] = 'close';
    if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(`${base}/api/v1${path}`, {
      method,
      headers,
      ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
    });
    const text = await r.text();
    return { status: r.status, body: (text ? JSON.parse(text) : null) as Json };
  };
}

describe('serve --demo (D-123)', () => {
  it('serves sample data with one-click sign-in per role and guardrails', async () => {
    const s = await serveCommand([EXAMPLE, '--demo', '--port', '0', '--api-only'], {
      DEMO_RESET_MINUTES: '0',
    });
    try {
      const lines = s.result.stdout.split('\n');
      expect(lines[0]).toMatch(/^demo of purchasing .* \(in-memory data\)$/);
      expect(lines[1]).toBe(
        'demo users: requester, buyer, approver; sign in with POST /api/v1/_demo/login {"role": "<role>"}',
      );
      const call = client(lines[0]!.split(' on ')[1]!.replace(/\/api\/v1.*$/, ''));

      const info = await call('GET', '/_demo');
      expect(info.body.data).toEqual({
        roles: ['requester', 'buyer', 'approver'],
        role_labels: expect.objectContaining({ buyer: { en: 'Buyer', tr: 'Satın almacı' } }),
        resets_at: null,
      });

      const login = await call('POST', '/_demo/login', { body: { role: 'buyer' } });
      expect(login.status).toBe(200);
      expect(login.body.data).toMatchObject({
        user: { email: 'buyer@demo.example', full_name: 'Demo Buyer' },
        roles: ['buyer'],
      });
      const token = login.body.data.token as string;
      const list = await call('GET', '/supplier', { token });
      expect(list.body.data).toHaveLength(12);

      const base = lines[0]!.split(' on ')[1]!.replace(/\/api\/v1.*$/, '');
      for (const [format, start] of [
        ['pdf', '%PDF'],
        ['xlsx', 'PK'],
      ]) {
        const file = await fetch(
          `${base}/api/v1/_reports/purchase_order/spend?format=${format}&lang=tr`,
          { headers: { authorization: `Bearer ${token}` } },
        );
        expect(file.status).toBe(200);
        expect((await file.text()).startsWith(start!)).toBe(true);
      }

      const bad = await call('POST', '/_demo/login', { body: { role: 'root' } });
      expect(bad.status).toBe(400);
      expect(bad.body.errors[0].message).toBe(
        "no demo user for role 'root'; roles: requester, buyer, approver",
      );
      const key = await call('POST', '/_auth/keys', { token, body: { name: 'x' } });
      expect(key.status).toBe(403);
      expect(key.body.errors[0].code).toBe('AP005');
    } finally {
      await s.close!(100);
    }
  }, 60_000);

  it('resets to fresh data and tells when the next reset is', async () => {
    const s = await serveCommand([EXAMPLE, '--demo', '--port', '0', '--api-only'], {
      DEMO_RESET_MINUTES: '30',
    });
    try {
      const first = s.result.stdout.split('\n')[0]!;
      const call = client(first.split(' on ')[1]!.replace(/\/api\/v1.*$/, ''));
      const info = (await call('GET', '/_demo')).body.data;
      const at = Date.parse(info.resets_at as string) - Date.now();
      expect(at).toBeGreaterThan(29 * 60_000);
      expect(at).toBeLessThanOrEqual(30 * 60_000);

      const token = (await call('POST', '/_demo/login', { body: { role: 'buyer' } })).body.data
        .token as string;
      const made = await call('POST', '/supplier', {
        token,
        body: { supplier_name: 'Visitor Co' },
      });
      expect(made.status).toBe(201);
      expect((await call('GET', '/supplier', { token })).body.data).toHaveLength(13);

      await s.reset!();
      // The old session belonged to the old data.
      expect((await call('GET', '/supplier', { token })).status).toBe(401);
      const again = (await call('POST', '/_demo/login', { body: { role: 'buyer' } })).body.data
        .token as string;
      expect((await call('GET', '/supplier', { token: again })).body.data).toHaveLength(12);
    } finally {
      await s.close!(100);
    }
  }, 60_000);

  it('refuses the studio and a bad reset interval', async () => {
    expect((await serveCommand([EXAMPLE, '--demo', '--studio'], {})).result.stderr).toMatch(
      /^cli the studio is off in demo mode/,
    );
    expect(
      (await serveCommand([EXAMPLE, '--demo'], { DEMO_RESET_MINUTES: 'soon' })).result.stderr,
    ).toMatch(/^cli invalid DEMO_RESET_MINUTES 'soon'/);
  });
});
