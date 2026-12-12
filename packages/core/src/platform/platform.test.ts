// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '../db/sql.js';
import { testDb } from '../db/testing.js';
import type { Db } from '../db/types.js';
import { createRecordService } from '../data/records.js';
import { uuidv7 } from '../data/uuid.js';
import { applyMigration } from '../migrate/store.js';
import { toPhysical } from '../schema/physical.js';
import { hashPassword, verifyPassword } from './password.js';
import { ensurePlatformSchema } from './schema.js';
import { PlatformError, createPlatform, type Platform } from './service.js';

let db: Db;
let pf: Platform;
beforeAll(async () => {
  db = await testDb();
  await ensurePlatformSchema(db);
  pf = createPlatform(db);
});
afterAll(() => db.close());

describe('passwords', () => {
  it('hashes with a salt and verifies', async () => {
    const a = await hashPassword('correct horse');
    expect(a).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(a).not.toBe(await hashPassword('correct horse'));
    expect(await verifyPassword('correct horse', a)).toBe(true);
    expect(await verifyPassword('wrong', a)).toBe(false);
    expect(await verifyPassword('x', 'md5$abc')).toBe(false);
  });
});

describe('platform service', () => {
  it('creates tenants, users and memberships and checks passwords', async () => {
    const t = await pf.createTenant('Acme');
    const u = await pf.createUser({
      email: 'Ada@Example.com',
      password: 'pw-123456',
      full_name: 'Ada',
    });
    await pf.addMember(t.id, u.id, ['buyer']);
    expect((await pf.checkPassword('ada@example.com', 'pw-123456'))?.id).toBe(u.id);
    expect(await pf.checkPassword('ada@example.com', 'nope')).toBeUndefined();
    await expect(pf.createUser({ email: 'ADA@example.com' })).rejects.toThrow(PlatformError);
    await expect(pf.createUser({ email: 'not-an-email' })).rejects.toThrow(/PL001/);
    await pf.setActive(u.id, false);
    expect(await pf.checkPassword('ada@example.com', 'pw-123456')).toBeUndefined();
  });

  it('issues tokens that resolve to a context and can expire or be revoked', async () => {
    const t = await pf.createTenant('Beta');
    const u = await pf.createUser({ email: 'bob@example.com' });
    await pf.addMember(t.id, u.id, ['buyer', 'approver']);

    const session = await pf.issueToken(t.id, u.id, { kind: 'session' });
    expect(session.token).toMatch(/^sds_/);
    expect(await pf.resolveToken(session.token)).toMatchObject({
      tenantId: t.id,
      userId: u.id,
      roles: ['buyer', 'approver'],
    });

    const key = await pf.issueToken(t.id, u.id, {
      kind: 'api_key',
      roles: ['buyer'],
      name: 'agent',
    });
    expect(key.token).toMatch(/^sdk_/);
    expect((await pf.resolveToken(key.token))?.roles).toEqual(['buyer']);
    // Losing the role in the membership removes it from the key too.
    await pf.addMember(t.id, u.id, ['approver']);
    expect((await pf.resolveToken(key.token))?.roles).toEqual([]);

    await pf.revokeToken(session.id);
    expect(await pf.resolveToken(session.token)).toBeUndefined();

    const short = await pf.issueToken(t.id, u.id, { kind: 'session', ttlSeconds: 60 });
    await db.query(
      sql`UPDATE sd_core.tokens SET expires_at = now() - interval '1 second' WHERE id = ${short.id}`,
    );
    expect(await pf.resolveToken(short.token)).toBeUndefined();

    expect(await pf.resolveToken('sds_unknown')).toBeUndefined();
    await expect(pf.issueToken(t.id, u.id, { kind: 'api_key', roles: ['admin'] })).rejects.toThrow(
      /PL003/,
    );
    const stranger = await pf.createUser({ email: 'eve@example.com' });
    await expect(pf.issueToken(t.id, stranger.id, { kind: 'session' })).rejects.toThrow(
      /not a member/,
    );
  });

  it('stores only token hashes', async () => {
    const t = await pf.createTenant('Gamma');
    const u = await pf.createUser({ email: 'cy@example.com' });
    await pf.addMember(t.id, u.id, []);
    const { token } = await pf.issueToken(t.id, u.id, { kind: 'api_key' });
    const rows = await db.query<{ token_hash: string }>(sql`SELECT token_hash FROM sd_core.tokens`);
    expect(rows.some((r) => r.token_hash.includes(token) || token.includes(r.token_hash))).toBe(
      false,
    );
  });
});

describe('links to platform users', () => {
  it('accepts members of the tenant only', async () => {
    const model = loadSpec([
      { path: 'app.yaml', text: 'app: tasks\n' },
      {
        path: 'objects/task.yaml',
        text: 'object: task\nfields:\n  title: text\n  owner: { type: link, to: user }\n',
      },
    ]).model!;
    await applyMigration(db, toPhysical(model));
    const svc = createRecordService(db, model);
    const t = await pf.createTenant('Tasks');
    const member = await pf.createUser({ email: 'm@example.com' });
    const outsider = await pf.createUser({ email: 'o@example.com' });
    await pf.addMember(t.id, member.id, []);
    const ctx = { tenantId: t.id };
    expect((await svc.insert(ctx, 'task', { title: 'a', owner: member.id }))['owner']).toBe(
      member.id,
    );
    await expect(svc.insert(ctx, 'task', { title: 'b', owner: outsider.id })).rejects.toThrow(
      `task.owner DV010 user ${outsider.id} not found`,
    );
    await expect(svc.insert(ctx, 'task', { title: 'c', owner: uuidv7() })).rejects.toThrow(/DV010/);
  });
});
