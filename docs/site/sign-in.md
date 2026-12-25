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

## The second step

With `SECRET_KEY` set, a person can protect their password sign-in with the six digits of an
authenticator app (time codes, RFC 6238). They pick their name in the side menu (`/_account`),
confirm their password, scan the picture with the app and type a first code; then they get ten
recovery codes, shown once, and their other sessions end. The picture is drawn in the browser: no
other service sees the secret. From then on the sign-in page asks for a code after the password;
`POST /api/v1/_auth/login` answers `AU015` until `code` is sent too: the digits, or a recovery code.

- A code works once, for the half minute it is shown and the one before and after. After a few
  wrong ones the person waits up to 15 minutes, wherever the tries came from (`AU004`).
- An admin says who must have it with **Second step** on the people screen, or `PUT /api/v1/_admin/second-step` with `{"roles": ["admin"]}`, or
  `["*"]` for everybody. It counts at once: who has none yet can only set it up (`AU017`). API keys go
  on; whoever comes through the identity provider has that provider's second step.
- Somebody who lost phone and codes asks an admin (**Turn off second step** in the person's menu, or
  `DELETE /api/v1/_admin/people/<id>/second-step`).
  That is refused for an account another tenant uses too. When no admin can sign in, the
  operator runs `specdesk admin reset-second-step <email>`.
- Turning it on, off and resetting it are in the person's history.

The secrets are stored encrypted with `SECRET_KEY`: a copy of the database gives no codes, so keep
the key apart from the backups. After a changed or lost key the app codes do not work, but recovery
codes do; people then turn the second step off and on again.

## My account

Everybody finds their own account by their name at the foot of the side menu (`/_account`):

- **Where you are signed in**: browser and system, since when and when last used. End one, or all
  others; the other browser is out with its next request (`DELETE /api/v1/_auth/sessions/<id>`).
- **Change password** asks for the old one; the other sessions end.
- **Recent sign-ins** lists sign-ins, wrong passwords and codes, and changes of the password and the
  second step. An admin sees the sign-ins of a person under **Sign-ins** on the people screen.

After a sign-in with a password from a browser that was not used before (it has no `sd_browser` cookie)
the person gets an email, at most one a day for the same kind of device. It needs the
[email sender](email.md); **Sign-in rules** on the people screen turns it off. specdesk keeps the
newest 50 sign-ins and 50 refused tries of a person, with browser and system only: no network
address and no location.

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
