// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSpecDir } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import { PLATFORM_SCHEMA_VERSION, platformSchemaVersion } from '../platform/schema.js';
import { createPlatform } from '../platform/service.js';
import { toPhysical } from '../schema/physical.js';
import { planText } from './diff.js';
import { applyMigration, planMigration } from './store.js';

// A real database written by the Phase 8 release (platform schema 1); every
// PLATFORM_SCHEMA_VERSION bump must keep this upgrade working (faz-13/05).
const FIXTURE = new URL('../../fixtures/release-faz8-platform-v1.sql', import.meta.url);

describe('upgrade from an older release', () => {
  it('upgrades the Phase 8 database to the current platform and app schema', async () => {
    const { model } = await loadSpecDir(
      fileURLToPath(new URL('../../../../examples/purchasing', import.meta.url)),
    );
    const db = await testDb();
    await db.exec(readFileSync(FIXTURE, 'utf8'));
    expect(await platformSchemaVersion(db)).toBe(1);

    const physical = toPhysical(model!);
    const plan = await planMigration(db, physical);
    expect(plan.refused).toEqual([]);
    expect(planText(plan)).toEqual([
      '+ table contact',
      '+ column purchase_order.amends uuid',
      '+ column purchase_order.replaced_by uuid',
      '+ index item (created_at, id)',
      '+ index purchase_order (created_at, id)',
      '+ index purchase_request (created_at, id)',
      '+ index supplier (created_at, id)',
    ]);

    await applyMigration(db, physical, { model: model! });
    expect(await platformSchemaVersion(db)).toBe(PLATFORM_SCHEMA_VERSION);
    expect(planText(await planMigration(db, physical))).toEqual([]);

    // Old data survives and still works.
    const pf = createPlatform(db);
    const user = await pf.checkPassword('old@example.test', 'old-password-1');
    expect(user).toMatchObject({ full_name: 'Old User' });
    expect(await pf.checkPassword('old@example.test', 'wrong')).toBeUndefined();
    const [m] = await db.query<{ roles: string[] }>(
      sql`SELECT roles FROM sd_core.memberships WHERE user_id = ${user!.id}`,
    );
    expect(m!.roles).toEqual(expect.arrayContaining(['buyer', 'approver']));
    const orders = await db.query<{ status: string; grand_total: string }>(
      sql`SELECT p.status, p.grand_total::text AS grand_total FROM app_purchasing.purchase_order p ORDER BY p.grand_total`,
    );
    expect(orders.map((o) => [o.status, Number(o.grand_total)])).toEqual([
      [expect.any(String), 7.2],
      ['pending_approval', 150],
    ]);
    const [a] = await db.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM sd_core.audit`);
    expect(a!.n).toBe(7);
    await db.close();
  }, 30_000);
});
