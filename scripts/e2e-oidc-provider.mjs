// SPDX-License-Identifier: AGPL-3.0-or-later
// Mock OpenID Connect provider for the replicas e2e (faz-13/06). Signs everyone in as
// OIDC_EMAIL without a form: /authorize redirects straight back with a code; /token checks
// the client, redirect_uri and PKCE verifier and returns an RS256 id_token. Not for real use.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import { URL, URLSearchParams } from 'node:url';

const issuer = process.env.OIDC_ISSUER ?? 'http://mock-oidc:9000';
const clientId = process.env.OIDC_CLIENT_ID ?? 'specdesk';
const secret = process.env.OIDC_CLIENT_SECRET ?? '';
const email = process.env.OIDC_EMAIL ?? 'e2e@example.test';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'e2e-1', use: 'sig', alg: 'RS256' };
const codes = new Map();
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
let tokens = 0;

function idToken(claims) {
  const head = `${b64({ alg: 'RS256', kid: jwk.kid, typ: 'JWT' })}.${b64(claims)}`;
  return `${head}.${sign('sha256', Buffer.from(head), privateKey).toString('base64url')}`;
}

const json = (res, status, body) =>
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = new URL(req.url ?? '/', issuer);
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        id_token_signing_alg_values_supported: ['RS256'],
      });
    }
    if (url.pathname === '/jwks') return json(res, 200, { keys: [jwk] });
    if (url.pathname === '/stats') return json(res, 200, { tokens });
    if (url.pathname === '/authorize') {
      const q = url.searchParams;
      if (q.get('client_id') !== clientId || q.get('code_challenge_method') !== 'S256')
        return json(res, 400, { error: 'invalid_request' });
      const code = randomBytes(16).toString('hex');
      codes.set(code, {
        nonce: q.get('nonce'),
        challenge: q.get('code_challenge'),
        redirect: q.get('redirect_uri'),
      });
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('code', code);
      back.searchParams.set('state', q.get('state') ?? '');
      return res.writeHead(302, { location: back.toString() }).end();
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const f = new URLSearchParams(body);
      const auth = req.headers.authorization ?? '';
      const basic = auth.startsWith('Basic ')
        ? Buffer.from(auth.slice(6), 'base64').toString('utf8')
        : `${f.get('client_id') ?? ''}:`;
      const c = codes.get(f.get('code') ?? '');
      codes.delete(f.get('code') ?? '');
      const verifier = f.get('code_verifier') ?? '';
      if (
        basic !== `${clientId}:${secret}` ||
        !c ||
        c.redirect !== f.get('redirect_uri') ||
        createHash('sha256').update(verifier).digest('base64url') !== c.challenge
      )
        return json(res, 400, { error: 'invalid_grant' });
      tokens++;
      const now = Math.floor(Date.now() / 1000);
      return json(res, 200, {
        token_type: 'Bearer',
        access_token: randomBytes(16).toString('hex'),
        id_token: idToken({
          iss: issuer,
          aud: clientId,
          sub: 'e2e-user',
          email,
          email_verified: true,
          name: 'E2E User',
          nonce: c.nonce,
          iat: now,
          exp: now + 300,
        }),
      });
    }
    json(res, 404, { error: 'not_found' });
  });
}).listen(9000, '0.0.0.0');
