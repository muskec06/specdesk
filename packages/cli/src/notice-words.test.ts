// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path';
import {
  applyMigration,
  createAssignments,
  createNotifier,
  createPlatform,
  createRecordService,
  emailChannel,
  inAppChannel,
  sql,
  testDb,
  toPhysical,
} from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { noticeWords } from './notice-words.js';

it('emails say the notices of the platform in the language of the person (faz-29/04)', async () => {
  const app = resolve(import.meta.dirname, '../../../examples/purchasing');
  const loaded = (await loadSpecDir(app)).model!;
  const model = { ...loaded, app: { ...loaded.app, languages: ['tr', 'en'] } };
  const db = await testDb();
  try {
    await applyMigration(db, toPhysical(model));
    const pf = createPlatform(db);
    const t = await pf.createTenant('T');
    const id: Record<string, string> = {};
    for (const [name, lang] of [
      ['bob', null],
      ['ada', 'en'],
      ['abe', 'tr'],
      ['eve', null],
    ] as const) {
      id[name] = (await pf.createUser({ email: `${name}@x.io` })).id;
      await pf.addMember(t.id, id[name], ['buyer']);
      if (lang) await pf.setUserLang(id[name], lang);
    }
    const bob = { tenantId: t.id, roles: ['buyer'], userId: id['bob']! };
    const notifier = createNotifier([inAppChannel, emailChannel(noticeWords(model))]);
    const sup = await createRecordService(db, model).insert(bob, 'supplier', {
      supplier_name: 'Acme',
    });
    const work = createAssignments(db, model, { notifier });
    for (const who of ['ada', 'abe', 'eve'])
      await work.assign(bob, 'supplier', sup.id, { user: `${who}@x.io`, due_date: '2027-03-04' });
    const mails = await db.query(
      sql`SELECT recipient, subject, lang FROM sd_core.outbox ORDER BY recipient`,
    );
    expect(mails).toEqual([
      { recipient: 'abe@x.io', lang: 'tr', subject: expect.stringMatching(/4 Mar 2027/) },
      {
        recipient: 'ada@x.io',
        lang: 'en',
        subject: expect.stringMatching(/^bob@x\.io assigned Acme to you \(due Mar 4, 2027\)$/),
      },
      // Who chose no language reads the first one of the app.
      { recipient: 'eve@x.io', lang: 'tr', subject: mails[0]!['subject'] },
    ]);
    // The bell keeps the plain title: the screen says it in the language it is in.
    const [bell] = await db.query(sql`SELECT DISTINCT title FROM sd_core.notifications`);
    expect(bell!['title']).toBe('bob@x.io assigned Acme to you (due 2027-03-04)');
  } finally {
    await db.close();
  }
}, 30_000);
