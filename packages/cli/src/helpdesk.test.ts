// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The third reference app (faz-17/02): examples/helpdesk, built by an agent through MCP. The
 * eval's acceptance checks passed while two of its hooks were broken, so the hooks run here.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createPgliteDb,
  createRecordService,
  loadHooks,
  loadJobs,
  uuidv7,
  type JobContext,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/helpdesk');

describe('examples/helpdesk', () => {
  it('checks clean', async () => {
    expect((await run(['check', APP])).stdout).toMatch(/^ok helpdesk: 7 objects, /);
  });

  it('runs its rules on a real database', async () => {
    const data = join(mkdtempSync(join(tmpdir(), 'specdesk-helpdesk-')), 'pg');
    expect((await run(['db', 'apply', APP, '--pglite', data])).code).toBe(0);
    const tenant = (await run(['admin', 'create-tenant', 'Desk', '--pglite', data])).stdout.split(
      ' ',
    )[1]!;
    const pg = await createPgliteDb(data);
    try {
      const model = (await loadSpecDir(APP)).model!;
      const svc = createRecordService(pg, model, { hooks: await loadHooks(APP, model) });
      const ctx = { tenantId: tenant, userId: uuidv7(), roles: ['agent', 'lead'] };
      const acme = await svc.insert(ctx, 'customer', { name: 'Acme' });
      const other = await svc.insert(ctx, 'customer', { name: 'Other' });
      const ann = await svc.insert(ctx, 'contact', {
        name: 'Ann',
        email: 'ann@acme.example',
        customer: acme.id,
      });
      await expect(
        svc.insert(ctx, 'ticket', { subject: 'S', customer: other.id, contact: ann.id }),
      ).rejects.toThrow(/ticket\.contact HLP001/);

      const HOUR = 3_600_000;
      const start = Date.now();
      const input = { subject: 'S', customer: acme.id, contact: ann.id, priority: 'urgent' };
      let t = await svc.insert(ctx, 'ticket', input);
      const due = new Date(t['due_at'] as string).getTime();
      expect(Math.abs(due - start - 4 * HOUR)).toBeLessThan(60_000);
      expect(t['overdue']).toBe(false);

      // The job marks it once the due time has passed.
      const job = (await loadJobs(APP, model)).get('mark_overdue')!;
      const jobCtx = (now: Date): JobContext => ({
        tenantId: tenant,
        now,
        job: 'mark_overdue',
        records: {
          get: (o, id) => svc.get(ctx, o, id),
          list: (o, q) => svc.list(ctx, o, q),
          insert: (o, v) => svc.insert(ctx, o, v, { system: true, now }),
          update: (o, id, v) => svc.update(ctx, o, id, v, { system: true, now }),
          remove: (o, id, v) => svc.remove(ctx, o, id, v),
        },
        notify: async () => {},
      });
      await job(jobCtx(new Date()));
      expect((await svc.get(ctx, 'ticket', t.id))!['overdue']).toBe(false);
      // Its save runs before_save, which reads the clock: let a short due time really pass.
      const soon = new Date(Date.now() + 1500).toISOString();
      t = await svc.update(ctx, 'ticket', t.id, { version: t.version, due_at: soon });
      expect(t['overdue']).toBe(false);
      await new Promise((r) => setTimeout(r, 1700));
      await job(jobCtx(new Date()));
      t = (await svc.get(ctx, 'ticket', t.id))!;
      expect(t['overdue']).toBe(true);

      t = await svc.transition(ctx, 'ticket', t.id, 'open', t.version);
      await expect(svc.transition(ctx, 'ticket', t.id, 'resolve', t.version)).rejects.toThrow(
        /DV017/,
      );
      t = await svc.update(ctx, 'ticket', t.id, { version: t.version, resolution: 'Done' });
      const now = new Date(due + HOUR);
      t = await svc.transition(ctx, 'ticket', t.id, 'resolve', t.version, { now });
      expect(t).toMatchObject({ status: 'resolved', resolved_in_time: 0, overdue: false });

      // Requesters read a copy of published articles only.
      const reader = { ...ctx, roles: ['requester'] };
      const titles = async () =>
        (await svc.list(reader, 'published_article')).rows.map((r) => r['title']);
      const draft = await svc.insert(ctx, 'article', { title: 'Draft' });
      expect(await titles()).toEqual([]);
      const shown = await svc.update(ctx, 'article', draft.id, { version: 1, status: 'published' });
      expect(await titles()).toEqual(['Draft']);
      const edited = { version: shown.version, title: 'Edited' };
      const again = await svc.update(ctx, 'article', draft.id, edited);
      expect(await titles()).toEqual(['Edited']);
      await svc.update(ctx, 'article', draft.id, { version: again.version, status: 'draft' });
      expect(await titles()).toEqual([]);
      await expect(svc.list(reader, 'ticket_note')).rejects.toThrow(/PE001/);
    } finally {
      await pg.close();
    }
  }, 60_000);
});
