// SPDX-License-Identifier: AGPL-3.0-or-later
import { auditMisfits } from '../data/audit-chain.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRecordService, type Ctx } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { createPgDb } from '../db/pg.js';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { memoryStore } from '../files/store.js';
import { applyMigration } from '../migrate/store.js';
import { createPlatform } from '../platform/index.js';
import { toPhysical } from '../schema/physical.js';
import { restoreDb } from './backup.js';
import {
  ORGANISATION_DATA,
  ORGANISATION_LEFT_OUT,
  ORGANISATION_TABLES,
  restoreFolderFiles,
  takeOrganisationOut,
} from './organisation.js';

const model: SpecModel = (() => {
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: leaver\nroles: [clerk]\ntimezone: Asia/Tokyo\n' },
    {
      path: 'objects/firm.yaml',
      text: `object: firm
title_field: name
fields:
  name: { type: text, required: true, unique: true }
  secret: { type: text, hidden: true }
permissions: { clerk: all }
`,
    },
    {
      path: 'objects/bill.yaml',
      text: `object: bill
naming: "B-{####}"
fields:
  firm: { type: link, to: firm }
  owner: { type: link, to: user }
  total: { type: decimal, precision: 18, scale: 4 }
  sent_at: { type: datetime }
  papers: { type: attachment, multiple: true }
  lines: { type: table, fields: { what: { type: text }, qty: { type: decimal } } }
permissions: { clerk: all }
`,
    },
  ]);
  if (!r.model) throw new Error(JSON.stringify(r.diagnostics));
  return r.model;
})();

// The nightly runs this on PostgreSQL too.
const PG_URL = process.env['SPECDESK_TEST_DATABASE_URL'];

describe('taking an organisation out (faz-26/05)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specdesk-out-'));
  const zip = join(dir, 'out.zip');
  const out = join(dir, 'out');
  const store = memoryStore();
  let db: Db;
  let done: () => Promise<void>;
  let ctx: Ctx;
  let other: Ctx;
  let bill: string;
  const file = (name: string) => ({ id: uuidv7(), name, size: 3, type: 'text/plain' });
  const paper = file('../a: "plan".txt');
  const lost = file('lost.txt');
  const read = (path: string) => readFileSync(join(out, path), 'utf8');

  beforeAll(async () => {
    if (PG_URL) {
      const name = `specdesk_takeout_${Date.now()}`;
      const root = createPgDb(PG_URL);
      await root.exec(`CREATE DATABASE ${name}`);
      const pg = createPgDb(PG_URL.replace(/\/[^/]*$/, `/${name}`));
      db = pg;
      done = async () => {
        await pg.close();
        await root.exec(`DROP DATABASE ${name}`);
        await root.close();
      };
    } else {
      const lite = await testDb();
      db = lite;
      done = () => lite.close();
    }
    await applyMigration(db, toPhysical(model), { model });
    const pf = createPlatform(db);
    const member = async (tenantId: string, email: string) => {
      const u = await pf.createUser({ email, password: 'a long password' });
      await pf.addMember(tenantId, u.id, ['clerk']);
      return { tenantId, userId: u.id, roles: ['clerk'] };
    };
    const mine = (await pf.createTenant("O'Hara")).id;
    ctx = await member(mine, 'ann@x.test');
    const left = await member(mine, 'left@x.test');
    other = await member((await pf.createTenant('Rival')).id, 'eve@rival.test');
    const svc = createRecordService(db, model);
    const firm = await svc.insert(ctx, 'firm', { name: '=Nord, "Wind"', secret: 'S3' });
    const b = await svc.insert(
      ctx,
      'bill',
      {
        firm: firm.id,
        owner: ctx.userId,
        total: '12345678901234.5678',
        sent_at: '2026-01-01T20:00:00Z',
        papers: [paper, lost],
        lines: [
          { what: 'Bolt\nM8', qty: '2.5' },
          { what: '-1', qty: '1' },
        ],
      },
      { files: true },
    );
    bill = b.id;
    const gone = await svc.insert(ctx, 'firm', { name: 'Gone' });
    await svc.remove(ctx, 'firm', gone.id);
    for (let i = 0; i < 3; i++) await svc.insert(other, 'firm', { name: `Rival ${i}` });
    await db.query(sql`INSERT INTO sd_core.comments (id, tenant_id, app, object, record_id, author_id, body)
      VALUES (${uuidv7()}, ${mine}, 'leaver', 'bill', ${bill}, ${left.userId}, 'Please, pay'),
        (${uuidv7()}, ${other.tenantId}, 'leaver', 'bill', ${bill}, ${other.userId}, 'rival words')`);
    await pf.removeMember(mine, left.userId);
    await pf.issueToken(mine, ctx.userId!, { kind: 'api_key', name: 'k' });
    await store.put(`${mine}/bill/${paper.id}`, new Uint8Array([1, 2, 255]));
    await store.put(`${other.tenantId}/bill/${uuidv7()}`, new Uint8Array([9]));
  }, 60_000);
  afterAll(async () => {
    await done?.();
    rmSync(dir, { recursive: true, force: true });
  });

  it('knows every platform table', async () => {
    const rows = await db.query<{ t: string }>(sql`SELECT table_name AS t
      FROM information_schema.tables WHERE table_schema = 'sd_core' ORDER BY 1`);
    expect(rows.map((r) => r.t)).toEqual(
      ['tenants', 'users', ...ORGANISATION_TABLES, ...ORGANISATION_LEFT_OUT].sort(),
    );
  });

  it('writes the app, tables for people, attachments and the rows of this organisation', async () => {
    const r = await takeOrganisationOut(db, model, ctx.tenantId, zip, {
      files: store,
      app: () => [{ path: 'app.yaml', data: Buffer.from('app: leaver\n') }],
    });
    expect(r).toMatchObject({ files: 1, missing: 1 });
    execFileSync('unzip', ['-q', zip, '-d', out]);
    expect(readdirSync(out).sort()).toEqual([
      'README.txt',
      'comments.csv',
      ORGANISATION_DATA,
      'files',
      'missing.txt',
      'records',
      'spec',
    ]);
    expect(read('spec/app.yaml')).toBe('app: leaver\n');
    expect(read('README.txt')).toContain("O'Hara: everything stored in leaver");
    expect(readdirSync(join(out, 'records')).sort()).toEqual([
      'bill.csv',
      'bill.lines.csv',
      'firm.csv',
    ]);
    // Hidden fields too, no deleted record, nothing a spreadsheet would run.
    expect(read('records/firm.csv').replace(/^(.).*\r\n[^,]*,[^,]*,/, '$1|')).toBe(
      `\ufeff|"'=Nord, ""Wind""",S3\r\n`,
    );
    const row = read('records/bill.csv');
    expect(row).toContain('"\'=Nord, ""Wind"""');
    expect(row).toContain('12345678901234.5678,2026-01-02T05:00:00+09:00');
    expect(read('records/bill.lines.csv')).toMatch(/B-0001,"Bolt\nM8",2\.5\d*\r\n.*B-0001,'-1,1/);
    expect(read('comments.csv')).toContain('B-0001,left@x.test,"Please, pay"\r\n');
    const [saved] = readdirSync(join(out, 'files/bill', paper.id));
    expect(saved).toBe('__a_ _plan_.txt');
    expect(read('missing.txt')).toContain(lost.id);
    const all = gunzipSync(readFileSync(join(out, ORGANISATION_DATA))).toString();
    expect(all).toContain('left@x.test');
    expect(all).not.toMatch(/rival|scrypt|"password_hash":\s*"/i);
  }, 30_000);

  it('builds the same records in an empty database', async () => {
    const fresh = await testDb();
    const files = memoryStore();
    const r = await restoreDb(fresh, model, join(out, ORGANISATION_DATA), { files });
    expect(r).toMatchObject({ tenants: [ctx.tenantId], dropped: [] });
    expect(await restoreFolderFiles(out, model, ctx.tenantId, files)).toBe(1);
    expect(files.keys()).toEqual([`${ctx.tenantId}/bill/${paper.id}`]);
    expect(await files.get(files.keys()[0]!)).toEqual(new Uint8Array([1, 2, 255]));
    const [was, is] = [createRecordService(db, model), createRecordService(fresh, model)];
    expect(await is.get(ctx, 'bill', bill)).toEqual(await was.get(ctx, 'bill', bill));
    expect(await is.history(ctx, 'bill', bill)).toEqual(await was.history(ctx, 'bill', bill));
    expect((await is.list(ctx, 'firm', { limit: 10, offset: 0 })).total).toBe(1);
    expect(
      await fresh.query(sql`SELECT name, deleted_at IS NOT NULL AS gone FROM app_leaver.firm
        ORDER BY created_at, id`),
    ).toEqual([
      { name: '=Nord, "Wind"', gone: false },
      { name: 'Gone', gone: true },
    ]);
    const next = await is.insert(ctx, 'bill', { total: '1' });
    expect(next.record_name).toBe('B-0002');
    expect(await auditMisfits(fresh)).toEqual([]);
    await fresh.close();
  }, 60_000);

  it('refuses what is not there', async () => {
    await expect(takeOrganisationOut(db, model, uuidv7(), zip)).rejects.toThrow('BK006');
    await expect(takeOrganisationOut(db, model, "x'; --", zip)).rejects.toThrow('BK006');
  });
});
