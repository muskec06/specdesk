// SPDX-License-Identifier: AGPL-3.0-or-later
import { applyMigration, createPlatform, sql, testDb, toPhysical, type Db } from '@specdesk/core';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';

const PASSWORD = 'a long password';
const model: SpecModel = loadSpec([
  { path: 'app.yaml', text: 'app: sure\nroles: [clerk]\n' },
  {
    path: 'objects/note.yaml',
    text: 'object: note\nfields:\n  name: { type: text }\npermissions: { clerk: all }\n',
  },
]).model!;

/** What somebody finds an admin's screen open can not do (faz-26/05b). */
describe('confirming that it is you', () => {
  let db: Db & { close(): Promise<void> };
  let app: FastifyInstance;
  let session: string;
  let key: string;
  const ids: Record<string, string> = {};
  const call = async (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: object,
    token = session,
  ) => {
    const r = await app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${token}` },
      ...(body ? { payload: body } : {}),
    });
    const e = r.body ? (r.json() as { errors?: { code: string }[] }).errors?.[0] : undefined;
    return e ? `${r.statusCode} ${e.code}` : r.statusCode;
  };
  const age = () =>
    db.query(sql`UPDATE sd_core.tokens SET created_at = now() - interval '11 minutes',
      confirmed_at = confirmed_at - interval '11 minutes'`);

  beforeAll(async () => {
    db = await testDb();
    await applyMigration(db, toPhysical(model), { model });
    const pf = createPlatform(db);
    const tenant = (await pf.createTenant('T')).id;
    for (const [name, role] of [
      ['olga', 'admin'],
      ['ann', 'clerk'],
    ] as const) {
      const u = await pf.createUser({ email: `${name}@example.com`, password: PASSWORD });
      ids[name] = u.id;
      await pf.addMember(tenant, u.id, [role]);
    }
    session = (await pf.issueToken(tenant, ids['olga']!, { kind: 'session' })).token;
    key = (await pf.issueToken(tenant, ids['olga']!, { kind: 'api_key' })).token;
    app = await createServer({ db, model, secretKey: 'a key for this test only, 32 characters' });
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
  });

  it('asks an older session before anybody gets access', async () => {
    const guarded = () =>
      [
        ['POST', '/_admin/people', { email: 'new@example.com', roles: ['admin'] }],
        ['PATCH', `/_admin/people/${ids['ann']}`, { roles: ['admin'] }],
        ['POST', `/_admin/people/${ids['ann']}/link`, undefined],
        ['DELETE', `/_admin/people/${ids['ann']}/second-step`, undefined],
        ['PUT', '/_admin/second-step', { roles: [] }],
        ['PUT', '/_admin/sign-in', { new_device_mail: false }],
        ['POST', '/_auth/keys', { name: 'k' }],
        ['POST', '/_admin/integrations/x/rotate', undefined],
      ] as const;
    await age();
    for (const [m, url, b] of guarded()) expect(await call(m, url, b), url).toBe('403 AU018');
    expect(await call('GET', '/_admin/people')).toBe(200);
    // A key is refused as before.
    expect(await call('POST', '/_admin/people', {}, key)).toBe('403 AU014');

    expect(await call('POST', '/_auth/confirm', { password: 'wrong' })).toBe('400 AP001');
    expect(await call('PUT', '/_admin/second-step', { roles: [] })).toBe('403 AU018');
    expect(await call('POST', '/_auth/confirm', { password: PASSWORD })).toBe(204);
    for (const [m, url, b] of guarded()) expect(await call(m, url, b), url).not.toBe('403 AU018');
    await age();
    expect(await call('PUT', '/_admin/second-step', { roles: [] })).toBe('403 AU018');
    expect(await call('POST', '/_auth/confirm', { password: PASSWORD }, key)).toBe('403 AU014');
  });

  it('gives nobody a way around their own password and code', async () => {
    await call('POST', '/_auth/confirm', { password: PASSWORD });
    expect(await call('POST', `/_admin/people/${ids['olga']}/link`)).toBe('409 PL049');
    expect(await call('DELETE', `/_admin/people/${ids['olga']}/second-step`)).toBe('409 PL049');
  });

  it('looks at no more than five passwords, also at the same time', async () => {
    const tries = await Promise.all(
      Array.from({ length: 20 }, () => call('POST', '/_auth/confirm', { password: 'wrong' })),
    );
    expect(tries.filter((t) => t === '400 AP001').length).toBeLessThanOrEqual(5);
    expect(tries).toContain('429 AU004');
    const logins = await Promise.all(
      Array.from({ length: 20 }, () =>
        call('POST', '/_auth/login', { email: 'ann@example.com', password: 'wrong' }),
      ),
    );
    expect(logins.filter((t) => t === '401 AU002').length).toBeLessThanOrEqual(5);
  });
});
