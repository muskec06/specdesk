# Phase 13 / 01 — Sign-in with OIDC

**Goal:** A company signs in with its identity provider instead of specdesk passwords.

**Tasks**
- OpenID Connect authorization-code flow with PKCE: `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` from the environment; discovery, state/nonce, ID token checks (signature by JWKS, issuer, audience, expiry).
- Users matched by verified email; unknown users refused unless `OIDC_AUTO_CREATE` names a default role; the session is a normal specdesk session.
- Login page shows "Sign in with <provider>" (i18n TR + EN); password sign-in can be turned off (`PASSWORD_LOGIN=false`).
- Tests against an in-process mock identity provider (keys, discovery, token endpoint); no outside account.

**Done when:** a test signs in through the mock provider, refuses a bad signature, a wrong audience and an unknown user; docs page; push.

**Out of scope:** SAML, SCIM provisioning, group-to-role mapping (later step if asked).
