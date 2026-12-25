// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Sign-in with an OpenID Connect provider (faz-13/01, D-158): authorization code flow
 * with PKCE. The ID token is checked here (JWKS signature, issuer, audience, expiry,
 * nonce); the user is matched by verified email and gets a normal specdesk session.
 */
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from 'node:crypto';
import { SESSION_TTL_SECONDS, deviceOf, type Platform, type Sessions } from '@specdesk/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { API_PREFIX } from './constants.js';

export interface OidcOptions {
  /** Issuer URL; discovery is read from `<issuer>/.well-known/openid-configuration`. */
  issuer: string;
  clientId: string;
  /** Confidential clients send it with HTTP Basic; public clients leave it out. */
  clientSecret?: string;
  /** Public address of the server; the callback is `<publicUrl>/api/v1/_auth/oidc/callback`. */
  publicUrl: string;
  /** Button label: "Sign in with <name>". */
  name?: string;
  /** Unknown users with a verified email join the only tenant with this role; refused when unset. */
  autoCreateRole?: string;
  /** Network access (tests pass a mock provider). */
  fetch?: typeof fetch;
  /** Clock in ms (tests). */
  now?: () => number;
}

export const OIDC_START = '/_auth/oidc/start';
export const OIDC_CALLBACK = '/_auth/oidc/callback';
const FLOW_COOKIE = 'sd_oidc';
/** Accepted clock difference with the provider. */
const SKEW_S = 60;
const FLOW_TTL_S = 600;

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

/** What the start route keeps in a short-lived cookie for the callback. */
interface Flow {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  tenant?: string;
}

export class OidcError extends Error {
  constructor(
    readonly code: 'AU009' | 'AU010',
    message: string,
  ) {
    super(message);
  }
}

const b64url = (b: Buffer): string => b.toString('base64url');
const random = (): string => b64url(randomBytes(32));

/** Only same-site paths, so the flow cannot send the browser elsewhere. */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !/^\/(?![/\\])[\x21-\x7e]*$/.test(next)) return '/';
  // Browsers drop tabs and line breaks from an address; ask the parser they share.
  const here = 'http://here.invalid';
  return URL.canParse(next, here) && new URL(next, here).origin === here ? next : '/';
}

/** Discovery and keys, cached; keys are fetched again when a token names an unknown kid. */
export class OidcClient {
  private discovery: Promise<Discovery> | undefined;
  private keys?: { at: number; keys: JsonWebKey[] };
  private readonly fetch: typeof fetch;
  readonly now: () => number;

  constructor(readonly opts: OidcOptions) {
    this.fetch = opts.fetch ?? fetch;
    this.now = opts.now ?? Date.now;
  }

  get redirectUri(): string {
    return `${this.opts.publicUrl.replace(/\/+$/, '')}${API_PREFIX}${OIDC_CALLBACK}`;
  }

  private async json(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
    const res = await this.fetch(url, init);
    if (!res.ok) throw new OidcError('AU009', `${new URL(url).pathname}: HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  config(): Promise<Discovery> {
    this.discovery ??= this.json(
      `${this.opts.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`,
    ).then((d) => {
      for (const k of ['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri'])
        if (typeof d[k] !== 'string') throw new OidcError('AU009', `provider discovery lacks ${k}`);
      return d as unknown as Discovery;
    });
    // A failed discovery is tried again on the next sign-in.
    return this.discovery.catch((e: unknown) => {
      this.discovery = undefined;
      throw e;
    });
  }

  /** The provider's sign-in URL for a new flow. */
  async authorizeUrl(flow: Flow): Promise<string> {
    const d = await this.config();
    const u = new URL(d.authorization_endpoint);
    const challenge = b64url(createHash('sha256').update(flow.verifier).digest());
    for (const [k, v] of Object.entries({
      response_type: 'code',
      client_id: this.opts.clientId,
      redirect_uri: this.redirectUri,
      scope: 'openid email profile',
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }))
      u.searchParams.set(k, v);
    return u.toString();
  }

  /** Trades the code for an ID token and returns its checked claims. */
  async redeem(code: string, flow: Flow): Promise<Record<string, unknown>> {
    const d = await this.config();
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri,
      code_verifier: flow.verifier,
    });
    const headers: Record<string, string> = {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    };
    if (this.opts.clientSecret !== undefined) {
      const id = encodeURIComponent(this.opts.clientId);
      const secret = encodeURIComponent(this.opts.clientSecret);
      headers['authorization'] = `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
    } else form.set('client_id', this.opts.clientId);
    const tokens = await this.json(d.token_endpoint, {
      method: 'POST',
      headers,
      body: form.toString(),
    });
    if (typeof tokens['id_token'] !== 'string')
      throw new OidcError('AU009', 'token response has no id_token');
    return this.verifyIdToken(tokens['id_token'], flow.nonce);
  }

  private async key(kid: string | undefined, alg: string, fresh: boolean): Promise<JsonWebKey> {
    const d = await this.config();
    if (fresh || !this.keys) {
      const set = await this.json(d.jwks_uri);
      this.keys = {
        at: this.now(),
        keys: Array.isArray(set['keys']) ? (set['keys'] as JsonWebKey[]) : [],
      };
    }
    const match = this.keys.keys.filter(
      (k) =>
        (kid === undefined || k['kid'] === kid) &&
        (k['use'] === undefined || k['use'] === 'sig') &&
        (k['alg'] === undefined || k['alg'] === alg),
    );
    if (match.length === 1) return match[0]!;
    // A rotated key: read the set again once, at most every 30 s.
    if (!fresh && this.now() - this.keys.at > 30_000) return this.key(kid, alg, true);
    throw new OidcError('AU009', `no signing key ${kid ?? '(no kid)'} at the provider`);
  }

  /** Checks signature (RS256 or ES256), issuer, audience, expiry and nonce. */
  async verifyIdToken(jwt: string, nonce: string): Promise<Record<string, unknown>> {
    const parts = jwt.split('.');
    if (parts.length !== 3) throw new OidcError('AU009', 'id_token is not a JWT');
    let header: Record<string, unknown>;
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
      claims = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      throw new OidcError('AU009', 'id_token is not a JWT');
    }
    const alg = header['alg'];
    if (alg !== 'RS256' && alg !== 'ES256')
      throw new OidcError('AU009', `id_token algorithm ${String(alg)} is not accepted`);
    const jwk = await this.key(
      typeof header['kid'] === 'string' ? header['kid'] : undefined,
      alg,
      false,
    );
    const ok = verify(
      'sha256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      alg === 'ES256'
        ? { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }
        : createPublicKey({ key: jwk, format: 'jwk' }),
      Buffer.from(parts[2]!, 'base64url'),
    );
    if (!ok) throw new OidcError('AU009', 'id_token signature is invalid');

    const d = await this.config();
    if (claims['iss'] !== d.issuer)
      throw new OidcError('AU009', `id_token issuer ${String(claims['iss'])} is not ${d.issuer}`);
    const aud = claims['aud'];
    const auds = Array.isArray(aud) ? aud : [aud];
    if (!auds.includes(this.opts.clientId))
      throw new OidcError('AU009', 'id_token is for another client (aud)');
    if (auds.length > 1 && claims['azp'] !== undefined && claims['azp'] !== this.opts.clientId)
      throw new OidcError('AU009', 'id_token is for another client (azp)');
    const now = this.now() / 1000;
    if (typeof claims['exp'] !== 'number' || claims['exp'] < now - SKEW_S)
      throw new OidcError('AU009', 'id_token has expired');
    if (typeof claims['iat'] === 'number' && claims['iat'] > now + SKEW_S)
      throw new OidcError('AU009', 'id_token is issued in the future');
    if (claims['nonce'] !== nonce) throw new OidcError('AU009', 'id_token nonce does not match');
    return claims;
  }
}

function readFlow(req: FastifyRequest): Flow | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== FLOW_COOKIE) continue;
    try {
      const f = JSON.parse(Buffer.from(v.join('='), 'base64url').toString('utf8')) as Flow;
      if (typeof f.state === 'string' && typeof f.nonce === 'string') return f;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function flowCookie(value: string, maxAge: number, secure: boolean): string {
  // Lax: the provider sends the browser back with a top-level GET.
  return `${FLOW_COOKIE}=${value}; Path=${API_PREFIX}/_auth/oidc; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

/** The OIDC routes; both are public. Failures send the browser to `/?sso_error=<code>`. */
export function oidcRoutes(
  api: FastifyInstance,
  platform: Platform,
  client: OidcClient,
  sessionCookie: (req: FastifyRequest, token: string, maxAge: number) => string,
  secure: boolean,
  onError: (e: unknown) => void = () => {},
  sessions?: Sessions,
): void {
  const fail = (reply: FastifyReply, code: string): FastifyReply =>
    reply
      .header('set-cookie', flowCookie('', 0, secure))
      .redirect(`/?sso_error=${encodeURIComponent(code)}`);

  api.get<{ Querystring: { next?: string; tenant?: string } }>(OIDC_START, async (req, reply) => {
    const flow: Flow = {
      state: random(),
      nonce: random(),
      verifier: random(),
      next: safeNext(req.query.next),
      ...(typeof req.query.tenant === 'string' ? { tenant: req.query.tenant } : {}),
    };
    let url: string;
    try {
      url = await client.authorizeUrl(flow);
    } catch (e) {
      onError(e);
      return fail(reply, 'AU009');
    }
    const value = b64url(Buffer.from(JSON.stringify(flow)));
    return reply.header('set-cookie', flowCookie(value, FLOW_TTL_S, secure)).redirect(url);
  });

  api.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    OIDC_CALLBACK,
    async (req, reply) => {
      const flow = readFlow(req);
      const { code, state } = req.query;
      if (!flow || !code || state !== flow.state || req.query.error) {
        onError(new OidcError('AU009', req.query.error ?? 'state does not match this browser'));
        return fail(reply, 'AU009');
      }
      try {
        const claims = await client.redeem(code, flow);
        const email = typeof claims['email'] === 'string' ? claims['email'].trim() : '';
        if (!email || claims['email_verified'] !== true)
          throw new OidcError('AU010', 'the provider gave no verified email');
        let user = await platform.findUserByEmail(email);
        if (!user) {
          const role = client.opts.autoCreateRole;
          const tenants = role ? await platform.listTenants() : [];
          if (!role || tenants.length !== 1)
            throw new OidcError('AU010', `no specdesk account for ${email}`);
          const name = typeof claims['name'] === 'string' ? claims['name'] : undefined;
          user = await platform.createUser({ email, ...(name ? { full_name: name } : {}) });
          await platform.addMember(tenants[0]!.id, user.id, [role]);
        }
        if (!user.active) throw new OidcError('AU010', `account ${email} is deactivated`);
        const tenants = await platform.tenantsOf(user.id);
        const tenant = tenants.find((t) => t.id === flow.tenant) ?? tenants[0];
        if (!tenant) throw new OidcError('AU010', `${email} belongs to no tenant`);
        const device = deviceOf(req.headers['user-agent']);
        const issued = await platform.issueToken(tenant.id, user.id, {
          kind: 'session',
          sso: true,
          device,
        });
        await sessions
          ?.signedIn({ userId: user.id, tenantId: tenant.id, device, sso: true })
          .catch(onError);
        return reply
          .header('set-cookie', [
            flowCookie('', 0, secure),
            sessionCookie(req, issued.token, SESSION_TTL_SECONDS),
          ])
          .redirect(flow.next);
      } catch (e) {
        onError(e);
        return fail(reply, e instanceof OidcError ? e.code : 'AU009');
      }
    },
  );
}
