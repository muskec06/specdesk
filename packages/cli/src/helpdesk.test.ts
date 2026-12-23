// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The third reference app (faz-17/02): examples/helpdesk, built by an agent through MCP. The
 * eval's acceptance checks passed while two of its hooks were broken, so the hooks run here.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from '@specdesk/server';
import {
  applyMigration,
  createPgliteDb,
  createPlatform,
  createRecordService,
  formatQueryIssue,
  loadHooks,
  memoryStore,
  parseQuery,
  runReport,
  testDb,
  toPhysical,
  uuidv7,
} from '@specdesk/core';
import { loadSpecDir, type ReportViewDef } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/helpdesk');

describe('examples/helpdesk', () => {
  it('takes a ticket from somebody without an account', async () => {
    const model = (await loadSpecDir(APP)).model!;
    const db = await testDb();
    const app = await createServer({
      model,
      db,
      files: memoryStore(),
      hooks: await loadHooks(APP, model),
    });
    try {
      await applyMigration(db, toPhysical(model));
      const tenantId = (await createPlatform(db).createTenant('Desk')).id;
      const svc = createRecordService(db, model);
      const ctx = { tenantId, roles: ['lead'] };
      const acme = await svc.insert(ctx, 'customer', { name: 'Acme' });
      const ann = { name: 'Ann', email: 'ann@acme.example', customer: acme.id };
      const contact = await svc.insert(ctx, 'contact', ann);
      const send = async (from_email: string) => {
        const form = new FormData();
        form.append('_values', JSON.stringify({ subject: 'Help', description: 'x', from_email }));
        form.append('attachments', new File(['png'], 'screen.png', { type: 'image/png' }));
        const r = new Response(form);
        const answer = await app.inject({
          method: 'POST',
          url: '/api/v1/_forms/contact',
          headers: { 'content-type': r.headers.get('content-type')! },
          payload: Buffer.from(await r.arrayBuffer()),
        });
        const { rows } = await svc.list(ctx, 'ticket', { filter: { from_email } });
        return { answer: [answer.statusCode, answer.body], ticket: rows[0]! };
      };
      const known = await send('ann@acme.example');
      expect(known.ticket).toMatchObject({
        customer: acme.id,
        contact: contact.id,
        channel: 'web',
      });
      expect(known.ticket['attachments']).toMatchObject([{ name: 'screen.png' }]);
      const stranger = await send('who@else.example');
      expect(stranger.ticket).toMatchObject({ customer: null, contact: null, status: 'new' });
      // The answer does not tell which of the two is a customer.
      expect(stranger.answer).toEqual([201, '{"data":{"sent":true}}']);
      expect(known.answer).toEqual(stranger.answer);
      const staff = createRecordService(db, model, { hooks: await loadHooks(APP, model) });
      await expect(staff.insert(ctx, 'ticket', { subject: 'S' })).rejects.toThrow(
        'ticket.customer HD001 choose the customer',
      );
    } finally {
      await app.close();
      await db.close();
    }
  }, 60_000);

  it('checks clean', async () => {
    expect((await run(['check', APP])).stdout).toMatch(/^ok helpdesk: 5 objects, /);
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
      const pf = createPlatform(pg);
      const user = (await pf.createUser({ email: 'lee@desk.example', password: 'secret-pass-1' }))
        .id;
      await pf.addMember(tenant, user, ['agent', 'lead']);
      const ctx = { tenantId: tenant, userId: user, roles: ['agent', 'lead'] };
      const acme = await svc.insert(ctx, 'customer', { name: 'Acme' });
      const other = await svc.insert(ctx, 'customer', { name: 'Other' });
      const ann = await svc.insert(ctx, 'contact', {
        name: 'Ann',
        email: 'ann@acme.example',
        customer: acme.id,
      });
      await expect(
        svc.insert(ctx, 'ticket', { subject: 'S', customer: other.id, contact: ann.id }),
      ).rejects.toThrow(/ticket\.contact DV013/);

      const HOUR = 3_600_000;
      const start = Date.now();
      const input = { subject: 'S', customer: acme.id, contact: ann.id, priority: 'urgent' };
      let t = await svc.insert(ctx, 'ticket', input);
      const due = new Date(t['due_at'] as string).getTime();
      expect(Math.abs(due - start - 4 * HOUR)).toBeLessThan(60_000);

      // The link filter follows the ticket's customer (gap 1): on insert, and when it changes.
      const both = { version: t.version, customer: other.id };
      await expect(svc.update(ctx, 'ticket', t.id, both)).rejects.toThrow(
        /ticket\.contact DV013 contact Ann does not match customer=Other/,
      );
      t = await svc.update(ctx, 'ticket', t.id, { ...both, contact: null });
      t = await svc.update(ctx, 'ticket', t.id, {
        version: t.version,
        customer: acme.id,
        contact: ann.id,
        assigned_to: user,
      });

      // Overdue and "mine" are filters now (gap 2): no flag, no job.
      const def = model.objects.find((o) => o.name === 'ticket')!;
      const count = async (view: string, userId: string, now: Date) => {
        const v = model.views!.find((x) => x.object === 'ticket' && x.name === view)!;
        const filter = v.type === 'list' ? v.filter! : '';
        const q = parseQuery(def, new URLSearchParams(filter), { userId, now });
        if (Array.isArray(q)) throw new Error(q.map(formatQueryIssue).join());
        return (await svc.list(ctx, 'ticket', q)).total;
      };
      expect(await count('overdue', user, new Date())).toBe(0);
      expect(await count('overdue', user, new Date(due + 1000))).toBe(1);
      expect(await count('mine', user, new Date())).toBe(1);
      expect(await count('mine', uuidv7(), new Date())).toBe(0);

      t = await svc.transition(ctx, 'ticket', t.id, 'open', t.version);
      await expect(svc.transition(ctx, 'ticket', t.id, 'resolve', t.version)).rejects.toThrow(
        /DV017/,
      );
      t = await svc.update(ctx, 'ticket', t.id, { version: t.version, resolution: 'Done' });
      const now = new Date(due + HOUR);
      t = await svc.transition(ctx, 'ticket', t.id, 'resolve', t.version, { now });
      expect(t).toMatchObject({ status: 'resolved', in_time: false });
      expect(Number(t['resolve_hours'])).toBeGreaterThan(0);
      // The monthly report counts a share and hours without a hook that stores them (gap 14).
      const ontime = { subject: 'Quick', customer: acme.id, category: t['category'] };
      let q = await svc.insert(ctx, 'ticket', { ...ontime, resolution: 'Done' });
      q = await svc.transition(ctx, 'ticket', q.id, 'open', q.version);
      q = await svc.transition(ctx, 'ticket', q.id, 'resolve', q.version);
      const open = await svc.insert(ctx, 'ticket', ontime);
      const monthly = model.views!.find((x) => x.name === 'monthly') as ReportViewDef;
      const report = await runReport(svc, ctx, def, monthly);
      if (Array.isArray(report)) throw new Error(report.map(formatQueryIssue).join());
      expect(report.totals!.slice(0, 2)).toEqual([3, '50.0']);
      q = await svc.transition(ctx, 'ticket', q.id, 'reopen', q.version);
      expect(q).toMatchObject({ in_time: null, resolve_hours: null });
      for (const x of [q, open]) await svc.remove(ctx, 'ticket', x.id);

      // Requesters read published articles only, by the row rule (gap 3).
      const reader = { ...ctx, roles: ['requester'] };
      const titles = async () => (await svc.list(reader, 'article')).rows.map((r) => r['title']);
      const draft = await svc.insert(ctx, 'article', { title: 'Draft' });
      expect(await titles()).toEqual([]);
      const change = (version: number, v: object) =>
        svc.update(ctx, 'article', draft.id, { version, ...v });
      await change(1, { status: 'published', title: 'Shown' });
      expect(await titles()).toEqual(['Shown']);
      expect(JSON.stringify(await svc.history(reader, 'article', draft.id))).not.toContain('Draft');
      await change(2, { status: 'draft' });
      expect(await titles()).toEqual([]);
      // Notes are a field requesters do not see; priority and assignee they cannot set.
      t = await svc.update(ctx, 'ticket', t.id, { version: t.version, internal_notes: 'Rude' });
      const own = await svc.insert(reader, 'ticket', { subject: 'Mine', customer: acme.id });
      expect(own).toMatchObject({ priority: 'normal' });
      expect(own).not.toHaveProperty('internal_notes');
      expect(own['due_at']).toBeTruthy();
      await expect(
        svc.insert(reader, 'ticket', { subject: 'M', customer: acme.id, priority: 'urgent' }),
      ).rejects.toThrow(/ticket\.priority DV009/);
      expect(JSON.stringify(await svc.get(reader, 'ticket', t.id))).not.toContain('Rude');
      await svc.remove(ctx, 'ticket', own.id);
      const past = new Date(Date.now() - HOUR).toISOString();
      const late = { subject: 'Late', customer: acme.id, assigned_to: user, due_at: past };
      await svc.insert(ctx, 'ticket', late);
      await svc.insert(ctx, 'ticket', { subject: 'Free', customer: acme.id });
    } finally {
      await pg.close();
    }

    // The screens resolve the same values: my tickets, and the customer's other tickets.
    const screen = async (route: string) =>
      (await run(['render', '--text', APP, route, '--pglite', data, '--user', 'lee@desk.example']))
        .stdout;
    for (const view of ['mine', 'overdue']) {
      const text = await screen(`/ticket/views/${view}`);
      expect(text).toMatch(/^\[list ticket\] 1 of 1 /);
      expect(text).toContain('Late');
    }
    expect(await screen('/ticket/@1')).toMatch(/Free[^]*Late/);
  }, 60_000);
});
