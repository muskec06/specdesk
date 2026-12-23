// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  applyMigration,
  createPlatform,
  testDb,
  toPhysical,
  type Db,
  type Platform,
} from '@specdesk/core';
import { loadSpecDir, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { OidcClient, safeNext, type OidcOptions } from './oidc.js';

const ISSUER = 'https://idp.test/realms/acme';
const CLIENT = 'specdesk';
const SECRET = 's3cret';

/** A tiny identity provider behind a fetch function: discovery, JWKS and the token endpoint. */
function mockIdp() {
  const good = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rogue = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
  const codes = new Map<
    string,
    { challenge: string; claims: Record<string, unknown>; key: KeyObject }
  >();
  const idp = {
    calls: [] as string[],
    /** What the next sign-in at the provider returns: claims to change, or a wrong key. */
    next: {} as { claims?: Record<string, unknown>; key?: 'rogue' },
    email: 'ann@x.test',
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      idp.calls.push(url.pathname);
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      if (url.pathname === '/realms/acme/.well-known/openid-configuration')
        return json({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/auth`,
          token_endpoint: `${ISSUER}/token`,
          jwks_uri: `${ISSUER}/certs`,
        });
      if (url.pathname === '/realms/acme/certs') return json({ keys: [jwk] });
      if (url.pathname === '/realms/acme/token') {
        const form = new URLSearchParams(String(init?.body));
        const auth = (init?.headers as Record<string, string>)['authorization'];
        if (auth !== `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`)
          return json({ error: 'invalid_client' }, 401);
        const c = codes.get(form.get('code') ?? '');
        const verifier = form.get('code_verifier') ?? '';
        if (!c || createHash('sha256').update(verifier).digest('base64url') !== c.challenge)
          return json({ error: 'invalid_grant' }, 400);
        codes.delete(form.get('code')!);
        return json({ id_token: jwt(c.claims, c.key), token_type: 'Bearer' });
      }
      return json({ error: 'not found' }, 404);
    }) as typeof fetch,
    /** The user signs in at the provider; returns the callback query. */
    authorize(location: string): string {
      const u = new URL(location);
      expect(u.origin + u.pathname).toBe(`${ISSUER}/auth`);
      expect(u.searchParams.get('code_challenge_method')).toBe('S256');
      expect(u.searchParams.get('client_id')).toBe(CLIENT);
      const code = `code-${codes.size}-${Math.random()}`;
      const now = Math.floor(Date.now() / 1000);
      codes.set(code, {
        challenge: u.searchParams.get('code_challenge')!,
        key: idp.next.key === 'rogue' ? rogue.privateKey : good.privateKey,
        claims: {
          iss: ISSUER,
          aud: CLIENT,
          sub: 'user-1',
          iat: now,
          exp: now + 300,
          nonce: u.searchParams.get('nonce'),
          email: idp.email,
          email_verified: true,
          name: 'From Provider',
          ...idp.next.claims,
        },
      });
      idp.next = {};
      return `code=${encodeURIComponent(code)}&state=${u.searchParams.get('state')}`;
    },
  };
  return idp;
}

function jwt(claims: Record<string, unknown>, key: KeyObject): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${enc({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${enc(claims)}`;
  return `${head}.${sign('sha256', Buffer.from(head), key).toString('base64url')}`;
}

let db: Db;
let model: SpecModel;
let pf: Platform;
let tenant: string;
const idp = mockIdp();
const servers: FastifyInstance[] = [];

async function server(o: Partial<OidcOptions> = {}, passwordLogin?: boolean) {
  const app = await createServer({
    db,
    model,
    oidc: {
      issuer: ISSUER,
      clientId: CLIENT,
      clientSecret: SECRET,
      publicUrl: 'https://erp.test',
      name: 'Keycloak',
      fetch: idp.fetch,
      ...o,
    },
    ...(passwordLogin === undefined ? {} : { passwordLogin }),
  });
  servers.push(app);
  return app;
}

const cookies = (h: unknown): string[] => (Array.isArray(h) ? h : h ? [String(h)] : []);
const pair = (c: string) => c.split(';')[0]!;

/** Start → provider → callback; returns the callback response. */
async function signIn(app: FastifyInstance, next = '/o/purchase_order') {
  const start = await app.inject({
    url: `/api/v1/_auth/oidc/start?next=${encodeURIComponent(next)}`,
  });
  expect(start.statusCode).toBe(302);
  const flow = cookies(start.headers['set-cookie']).map(pair);
  const back = await app.inject({
    url: `/api/v1/_auth/oidc/callback?${idp.authorize(start.headers.location!)}`,
    headers: { cookie: flow.join('; ') },
  });
  return back;
}

beforeAll(async () => {
  const r = await loadSpecDir(
    fileURLToPath(new URL('../../../examples/purchasing', import.meta.url)),
  );
  model = r.model!;
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  pf = createPlatform(db);
  tenant = (await pf.createTenant('Alpha')).id;
  const ann = await pf.createUser({ email: 'Ann@x.test', password: 'correct horse' });
  await pf.addMember(tenant, ann.id, ['buyer']);
});
afterAll(async () => {
  for (const s of servers) await s.close();
  await db.close();
});

describe('OIDC sign-in', () => {
  it('signs a known user in through the provider and lands on next', async () => {
    const app = await server();
    const res = await signIn(app);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/o/purchase_order');
    const session = cookies(res.headers['set-cookie']).find((c) => c.startsWith('sd_session='))!;
    expect(session).toMatch(/HttpOnly; SameSite=Lax/);
    const me = await app.inject({ url: '/api/v1/_auth/me', headers: { cookie: pair(session) } });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.user.email).toBe('Ann@x.test');
    expect(me.json().data.roles).toEqual(['buyer']);
    expect(me.json().data.token.kind).toBe('session');
  });

  it('sends the code with PKCE and client credentials, reading discovery once', async () => {
    const app = await server();
    idp.calls.length = 0;
    await signIn(app);
    await signIn(app);
    expect(idp.calls.filter((c) => c.endsWith('openid-configuration'))).toHaveLength(1);
    expect(idp.calls.filter((c) => c.endsWith('/token'))).toHaveLength(2);
  });

  it.each([
    ['a bad signature', { key: 'rogue' as const }],
    ['a wrong audience', { claims: { aud: 'another-app' } }],
    ['a wrong issuer', { claims: { iss: 'https://evil.test' } }],
    ['an expired token', { claims: { exp: Math.floor(Date.now() / 1000) - 3600 } }],
    ['a replayed nonce', { claims: { nonce: 'old' } }],
  ])('refuses %s', async (_name, next) => {
    const app = await server();
    idp.next = next;
    const res = await signIn(app);
    expect(res.headers.location).toBe('/?sso_error=AU009');
    expect(cookies(res.headers['set-cookie']).some((c) => c.startsWith('sd_session='))).toBe(false);
  });

  it('refuses an unknown user and an unverified email', async () => {
    const app = await server();
    idp.email = 'nobody@x.test';
    expect((await signIn(app)).headers.location).toBe('/?sso_error=AU010');
    idp.email = 'ann@x.test';
    idp.next = { claims: { email_verified: false } };
    expect((await signIn(app)).headers.location).toBe('/?sso_error=AU010');
    expect(await pf.findUserByEmail('nobody@x.test')).toBeUndefined();
  });

  it('creates an unknown user with OIDC_AUTO_CREATE in the only tenant', async () => {
    const app = await server({ autoCreateRole: 'requester' });
    idp.email = 'new@x.test';
    const res = await signIn(app, '/');
    idp.email = 'ann@x.test';
    expect(res.headers.location).toBe('/');
    const user = (await pf.findUserByEmail('new@x.test'))!;
    expect(user.full_name).toBe('From Provider');
    expect(await pf.tenantsOf(user.id)).toEqual([
      expect.objectContaining({ id: tenant, roles: ['requester'] }),
    ]);
    expect(await pf.checkPassword('new@x.test', '')).toBeUndefined();
  });

  it('refuses a callback whose state is not this browser’s', async () => {
    const app = await server();
    const start = await app.inject({ url: '/api/v1/_auth/oidc/start' });
    const query = idp.authorize(start.headers.location!);
    const res = await app.inject({ url: `/api/v1/_auth/oidc/callback?${query}` });
    expect(res.headers.location).toBe('/?sso_error=AU009');
    const other = await app.inject({ url: '/api/v1/_auth/oidc/start' });
    const crossed = await app.inject({
      url: `/api/v1/_auth/oidc/callback?${query}`,
      headers: { cookie: cookies(other.headers['set-cookie']).map(pair).join('; ') },
    });
    expect(crossed.headers.location).toBe('/?sso_error=AU009');
  });

  it('keeps next on this site', () => {
    expect(safeNext('/o/x?y=1')).toBe('/o/x?y=1');
    expect(safeNext('//evil.test')).toBe('/');
    expect(safeNext('/\\evil.test')).toBe('/');
    expect(safeNext('https://evil.test')).toBe('/');
    expect(safeNext('/\t/evil.test')).toBe('/');
    expect(safeNext('/\n\\evil.test')).toBe('/');
    expect(safeNext(undefined)).toBe('/');
  });

  it('reports an unreachable provider as AU009', async () => {
    const app = await server({ issuer: 'https://down.test' });
    const res = await app.inject({ url: '/api/v1/_auth/oidc/start' });
    expect(res.headers.location).toBe('/?sso_error=AU009');
  });

  it('tells the login page and can turn password sign-in off', async () => {
    const app = await server({}, false);
    const brand = await app.inject({ url: '/api/v1/_brand' });
    expect(brand.json().data).toMatchObject({ sso: { name: 'Keycloak' }, password: false });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/_auth/login',
      payload: { email: 'ann@x.test', password: 'correct horse' },
    });
    expect(login.statusCode).toBe(403);
    expect(login.json().errors[0].code).toBe('AU008');
  });

  it('builds the callback address from the public URL', () => {
    const c = new OidcClient({ issuer: ISSUER, clientId: CLIENT, publicUrl: 'https://erp.test/' });
    expect(c.redirectUri).toBe('https://erp.test/api/v1/_auth/oidc/callback');
  });
});
