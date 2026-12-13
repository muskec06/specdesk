// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  applyMigration,
  createPgliteDb,
  createPlatform,
  ensurePlatformSchema,
  toPhysical,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { afterAll, describe, expect, it } from 'vitest';
import { serveCommand } from './serve.js';

const root = mkdtempSync(join(tmpdir(), 'specdesk-apply-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('studio apply on a served app', () => {
  it('adds a field, migrates on request and serves the new model without a restart', async () => {
    const dir = join(root, 'app');
    cpSync(resolve(import.meta.dirname, '../../../examples/purchasing'), dir, {
      recursive: true,
      filter: (src) => !/node_modules|tsconfig\.json$/.test(src),
    });
    const data = join(root, 'pg');
    const db = await createPgliteDb(data);
    await ensurePlatformSchema(db);
    await applyMigration(db, toPhysical((await loadSpecDir(dir)).model!));
    const pf = createPlatform(db);
    const t = await pf.createTenant('Acme');
    const u = await pf.createUser({ email: 'buyer@acme.test' });
    await pf.addMember(t.id, u.id, ['buyer']);
    const token = (await pf.issueToken(t.id, u.id, { kind: 'api_key' })).token;
    await db.close();

    const s = await serveCommand([
      dir,
      '--pglite',
      data,
      '--port',
      '0',
      '--api-only',
      '--studio',
      '--studio-role',
      'buyer',
    ]);
    try {
      expect(s.result.code).toBe(0);
      const base = s.result.stdout.split('\n')[0]!.split(' on ')[1]!;
      const call = async (method: string, url: string, body?: unknown) => {
        const r = await fetch(`${base}${url}`, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const j = (await r.json()) as { data?: Record<string, unknown>; errors?: unknown[] };
        return { status: r.status, data: j.data, errors: j.errors };
      };
      const item = { item_code: 'W-1', item_name: 'Weighed', unit: 'kg', weight: 2.5 };

      expect((await call('GET', '/_studio/plan')).data).toMatchObject({
        ok: true,
        pending: false,
        summary: 'no changes',
      });
      const patch = await call('POST', '/_studio/patch', {
        path: 'objects/item.yaml',
        ops: [{ at: 'fields.weight', set: { type: 'decimal', min: 0 } }],
      });
      expect(patch.data).toMatchObject({ ok: true, written: true });
      const plan = await call('GET', '/_studio/plan');
      expect(plan.data).toMatchObject({ ok: true, pending: true, summary: '1 change planned' });
      expect((plan.data!['lines'] as string[]).join('\n')).toMatch(/weight/);
      // The running app still serves the old model.
      expect((await call('POST', '/item', item)).status).toBe(422);

      const applied = await call('POST', '/_studio/apply', {});
      expect(applied.data).toMatchObject({ ok: true, applied: true, summary: '1 change applied' });
      const made = await call('POST', '/item', item);
      expect(made.status).toBe(201);
      expect(Number(made.data!['weight'])).toBe(2.5);
      expect((await call('GET', '/_studio/plan')).data).toMatchObject({ pending: false });

      // Dropping the field is destructive: refused until confirmed.
      await call('POST', '/_studio/patch', {
        path: 'objects/item.yaml',
        ops: [{ at: 'fields.weight', remove: true }],
      });
      expect((await call('GET', '/_studio/plan')).data).toMatchObject({ ok: false, pending: true });
      const refused = await call('POST', '/_studio/apply', {});
      expect(refused.data).toMatchObject({ ok: false, applied: false, summary: 'nothing applied' });
      const dropped = await call('POST', '/_studio/apply', { allow_destructive: true });
      expect(dropped.data).toMatchObject({ ok: true, applied: true });
      expect((await call('POST', '/item', { ...item, item_code: 'W-2' })).status).toBe(422);
    } finally {
      await s.close?.();
    }
  }, 60_000);
});
