# Sign-in

Users sign in with an email and password by default. A company that runs an identity
provider (Keycloak, Microsoft Entra ID, Google Workspace, Okta, Authentik, …) can let its
users sign in there instead, with OpenID Connect.

## Setting up

Register specdesk at the provider as a web application (an OpenID Connect client using the
authorization code flow) with this redirect URI:

```text
https://erp.example.com/api/v1/_auth/oidc/callback
```

Then start the server with the provider's issuer URL and the client's id and secret:

```bash
PUBLIC_URL=https://erp.example.com \
OIDC_ISSUER=https://id.example.com/realms/acme \
OIDC_CLIENT_ID=specdesk \
OIDC_CLIENT_SECRET=... \
OIDC_NAME=Keycloak \
specdesk serve my-app
```

`specdesk serve` prints `sign-in: Keycloak (https://id.example.com/realms/acme)` and the
login page shows **Sign in with Keycloak** above the password form. Keep the secret in the
environment or a secret store, never in the app folder.

### Example: Keycloak

1. In your realm, **Clients → Create client**: type OpenID Connect, client id `specdesk`.
2. Turn **Client authentication** on (a confidential client) and keep **Standard flow**.
3. **Valid redirect URIs:** `https://erp.example.com/api/v1/_auth/oidc/callback`.
4. Copy the secret from **Credentials** into `OIDC_CLIENT_SECRET`.
5. `OIDC_ISSUER` is `https://<keycloak host>/realms/<realm>`.

Each night a test signs in through Keycloak 26 in a browser with this setup (realm export in
`deploy/e2e/keycloak-realm.json`). Other providers work the same way: their issuer URL is the address that serves
`/.well-known/openid-configuration`.

## Who may sign in

The provider must say the user's email is verified (`email_verified: true`). specdesk then
looks for a user with that email (case ignored):

- **Known user:** signed in with a normal session, in the first workspace they belong to.
- **Unknown user:** refused with "no access to this app", unless `OIDC_AUTO_CREATE` names a
  role. Then, on a server with one tenant, the user is created there with that role and
  without a password.
- **Deactivated user:** refused.

Add users and roles as before ([People](people.md) or `specdesk admin`); the provider only proves
who they are.

## Password sign-in

Set `PASSWORD_LOGIN=false` to allow only the provider: the login page hides the password
form and `POST /api/v1/_auth/login` answers `AU008`. API keys keep working, so scripts and
integrations are not affected. Leave passwords on until provider sign-in works for an admin.

## What is checked

The sign-in uses the authorization code flow with PKCE. specdesk keeps the state, nonce and
code verifier in a short-lived cookie, trades the code at the token endpoint and checks the
ID token itself: the signature with the provider's published keys (RS256 or ES256), the
issuer, the audience (`OIDC_CLIENT_ID`), the expiry and the nonce. When a check fails the
browser returns to the login page with "Sign-in with the identity provider failed" and the
server log names the check (`oidc: id_token is for another client (aud)`).

Not supported yet: SAML, SCIM provisioning and roles from provider groups.

## Sessions and other sites

The browser session is an `HttpOnly`, `SameSite=Lax` cookie (`Secure` behind HTTPS). A write
(POST, PUT, PATCH, DELETE) signed by that cookie is refused with `AU011` when the browser says
it came from another site (`Sec-Fetch-Site`, or an `Origin` that is not this server's host), so
a page on another site cannot act as a signed-in user. Scripts and integrations send their key
as `Authorization: Bearer` and are not affected.

Pages of the app are served with a Content-Security-Policy (scripts, requests and fonts from
this server only; no framing) and every answer with `X-Content-Type-Options: nosniff` and
`Referrer-Policy: same-origin`. App components are served from the same server, so they fit
the policy; code that loads scripts from elsewhere is blocked.
