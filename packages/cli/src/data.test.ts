// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPgliteDb, createPlatform, createRecordService } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/purchasing');

describe('specdesk data export and import', () => {
  it('writes the rows a user may read as CSV or JSON', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'specdesk-data-'));
    const data = join(tmp, 'pg');
    const db = ['--pglite', data];
    expect((await run(['db', 'apply', APP, ...db])).code).toBe(0);
    const tenant = (await run(['admin', 'create-tenant', 'Acme', ...db])).stdout.split(' ')[1]!;
    await run(['admin', 'create-user', 'ann@acme.test', ...db]);
    await run(['admin', 'add-member', tenant, 'ann@acme.test', 'buyer', ...db]);

    const pg = await createPgliteDb(data);
    const model = (await loadSpecDir(APP)).model!;
    const user = await createPlatform(pg).findUserByEmail('ann@acme.test');
    const svc = createRecordService(pg, model);
    const ctx = { tenantId: tenant, userId: user!.id, roles: ['buyer'] };
    const sup = await svc.insert(ctx, 'supplier', { supplier_name: 'Bolt & Co' });
    await svc.insert(ctx, 'item', {
      item_code: 'B-10',
      item_name: 'Bolt',
      default_supplier: sup.id,
    });
    await svc.insert(ctx, 'item', { item_code: 'N-8', item_name: 'Nut', unit: 'kg' });
    await pg.close();

    const base = ['data', 'export', APP, 'item', '--user', 'ann@acme.test', ...db];
    const csv = await run([
      ...base,
      '--columns',
      'item_code,default_supplier',
      '--filter',
      'sort=item_code',
    ]);
    expect(csv.code).toBe(0);
    expect(csv.stdout.split('\r\n').map((l) => l.replace(/^[^,]+,/, ''))).toEqual([
      'Code,Default supplier',
      'B-10,Bolt & Co',
      'N-8,',
    ]);
    const json = await run([...base, '--format', 'json', '--filter', 'unit=kg']);
    expect((JSON.parse(json.stdout) as { item_code: string }[]).map((r) => r.item_code)).toEqual([
      'N-8',
    ]);
    const out = join(tmp, 'items.csv');
    const file = await run([...base, '--names', '--columns', 'item_code', '--out', out]);
    expect(file.stdout).toBe(`wrote ${out} (2 row(s))`);
    expect(readFileSync(out, 'utf8').split('\r\n')[0]).toBe('\ufeffrecord_name,item_code');
    // The name goes in front anyway: asking for it is no mistake.
    const named = await run([...base, '--names', '--columns', 'record_name,item_code']);
    expect(named.stdout.split('\r\n')[0]).toBe('record_name,item_code');

    // By its code, though that is not its title (faz-37/03).
    const nut = ['data', 'update', APP, 'item', 'N-8', '--user', 'ann@acme.test', ...db];
    expect((await run([...nut, '--values', '{"unit":"pcs"}'])).stdout).toMatch(/^updated item /);

    const imp = ['data', 'import', APP, 'item'];
    const full = join(tmp, 'all.csv');
    await run([...base, '--out', full]);
    const dry = await run([
      ...imp,
      full,
      '--user',
      'ann@acme.test',
      '--upsert',
      'record_name',
      '--dry-run',
      ...db,
    ]);
    expect(dry.stdout.split('\n')).toEqual([
      'skipped (not writable): last_price, image',
      'dry run ok: 2 row(s), nothing to change: the records are as the file says',
    ]);
    const bad = join(tmp, 'bad.csv');
    writeFileSync(bad, 'Code,Name,Default supplier\nQ-1,Q,Nobody\n');
    const r = await run([...imp, bad, '--user', 'ann@acme.test', ...db]);
    expect(r.code).toBe(1);
    expect(r.stdout.split('\n')[0]).toBe("bad.csv:2 default_supplier IM004 no supplier 'Nobody'");
    writeFileSync(bad, 'Code,Name,Unit\nQ-1,Q,m\n');
    expect((await run([...imp, bad, '--user', 'ann@acme.test', ...db])).stdout).toBe(
      'ok: 1 row(s), 1 inserted, 0 updated',
    );
    expect((await run([...base, '--filter', 'colour=red'])).stderr).toMatch(
      /QL001 unknown field 'colour'/,
    );
    expect((await run(['data', 'export', APP, 'item', ...db])).stderr).toMatch(
      /pass --user <email>/,
    );
    expect(
      (await run([...base.slice(0, 3), 'thing', '--user', 'ann@acme.test', ...db])).stderr,
    ).toMatch(/^thing DA001/);
  }, 60_000);
});
