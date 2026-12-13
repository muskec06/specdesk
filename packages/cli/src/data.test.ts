// SPDX-License-Identifier: AGPL-3.0-or-later
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPgliteDb, createPlatform, createRecordService } from '@specdesk/core';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { run } from './index.js';

const APP = resolve(import.meta.dirname, '../../../examples/purchasing');

describe('specdesk data export', () => {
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
