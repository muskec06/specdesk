# Public demo

Put an app online for people to try, without accounts and without keeping their data.
The recipe in `deploy/demo/` runs `specdesk serve <app> --demo` (see
[Demo mode](deploy.md#demo-mode)) on one small machine with Docker.

## What visitors see

The sign-in page shows one button per role of the app ("Try the demo — sign in as
Requester / Buyer / Approver"). One click signs in as that role's demo user. A banner
above every page says that the data is sample data and when it resets. Email and
password sign-in stays available below the buttons.

Sample records have the `sample` values of their fields, drawn at random, and plausible ones where there are none. Fields that are `readonly`
or `hidden` stay empty unless required, and hooks do not run while they are made; what visitors save runs them.

[Signals](signals.md) with `sample` get values that move, as if a source sent them; those without stay empty.

## Run it

From a checkout of the repository:

```bash
docker compose -f deploy/demo/docker-compose.yml up -d --build
```

The demo answers on `http://<machine>:8080`. Settings, all optional:

| Variable             | Default                  | Meaning                               |
| -------------------- | ------------------------ | ------------------------------------- |
| `DEMO_APP`           | `../../examples/purchasing` | app folder, mounted read-only      |
| `DEMO_RESET_MINUTES` | `60`                     | fresh copy every N minutes; 0 = never |
| `DEMO_PORT`          | `8080`                   | host port of the HTTP service         |
| `DEMO_DOMAIN`        | `localhost`              | public name for the HTTPS profile     |

The container is read-only, holds no secrets and uses at most 1 GB of memory (about 360 MB at rest). The
database lives in memory, so a restart is also a reset.

## HTTPS

The `https` profile adds Caddy in front, which gets a certificate for `DEMO_DOMAIN`
from Let's Encrypt. Point the domain's DNS at the machine and open ports 80 and 443:

```bash
DEMO_DOMAIN=demo.example.com TRUST_PROXY=1 PUBLIC_URL=https://demo.example.com \
  docker compose -f deploy/demo/docker-compose.yml --profile https up -d --build
```

`TRUST_PROXY=1` makes the write limit count each visitor's own address instead of the
proxy's; `PUBLIC_URL` with `https` marks the session cookie Secure.

## Checks

`scripts/demo-check.sh` starts the recipe, signs in with one click over HTTP, reads the
sample data, checks that API keys are refused and stops it again. CI runs it on every
push.
