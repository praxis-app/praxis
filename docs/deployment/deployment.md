# Deploying Praxis

Praxis uses the repository's shared `Dockerfile` and `docker-compose.yml`. The
production image copies the tracked Linux x86_64 (`linux/amd64`) Rust binary
from `deploy/artifacts/linux-x86_64/praxis` and the tracked Vite frontend
build from `deploy/artifacts/frontend-dist`. The VPS never compiles Rust or
runs `npm run build`, which keeps deploys viable on resource-constrained
hosts.

## Initial deployment

Use a Linux x86_64 host with Docker Compose and a TLS reverse proxy:

```bash
git clone git@github.com:praxis-app/praxis.git
cd praxis
cp .env.example .env
```

Replace every development secret in `.env`. In particular,
`CHANNEL_KEY_MASTER` must be a base64-encoded 32-byte key and must be backed up.
Set `DB_MIGRATIONS=true` for the first start:

```bash
docker compose up -d --build
curl --fail http://127.0.0.1:3100/api/health
```

After a successful start, set `DB_MIGRATIONS=false`; enable it again when a
release contains new migrations. Do not reuse a database volume from the legacy
Praxis Chat application because its schema is incompatible.

Proxy the application domain to `http://127.0.0.1:3100` and preserve WebSocket
upgrade headers for `/ws`.

## Optional video calls

To use the bundled LiveKit service:

- set `COMPOSE_PROFILES=livekit`;
- set a browser-reachable `LIVEKIT_URL` using `wss://`;
- proxy that LiveKit hostname to `127.0.0.1:${LIVEKIT_PORT}`; and
- open the configured LiveKit RTC TCP and UDP ports.

## Optional single sign-on

People can log in through an OpenID Connect provider, such as Keycloak or
Authentik, as well as with a password:

- register Praxis at the provider as a confidential client that uses the
  authorization code flow, with the redirect URL
  `https://<your domain>/auth/sso/callback`;
- set `OIDC_ISSUER_URL` to the issuer exactly as the provider's discovery
  document gives it, including any trailing `/`. It must use HTTPS, unless the
  provider is on localhost;
- set `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` to the client's credentials; and
- set `OIDC_REDIRECT_URL` to the redirect URL registered at the provider.

Someone's first login creates their account in the default server, without an
invite. Everyone the provider lets log in to Praxis gets an account, so limit who
can use it at the provider. Keycloak and Authentik let all their users in by
default:

- in Authentik, bind the groups or users that may use Praxis to its application;
- in Keycloak, give the Praxis client its own browser login flow, which denies
  access to users without a role that you choose. Check the role after the login
  steps, not inside them, or people who are already logged in skip the check.

A first login is never linked to an existing account with the same email.

Single sign-on is off until `OIDC_ISSUER_URL` is set. If another setting is
missing or invalid, it stays off and the log says why. The log also has the
reason when Praxis can't reach the provider or rejects its response.

## Updates

```bash
git pull
docker compose up -d --build
curl --fail http://127.0.0.1:3100/api/health
```

After Rust changes, rebuild and commit the tracked backend artifact before
deploying:

```bash
scripts/build-linux-artifact.sh
```

After frontend changes, rebuild and commit the tracked frontend artifact
before deploying:

```bash
scripts/build-frontend-artifact.sh
```

## Log retention

The API writes one log file per day to the `logs` volume and keeps the 14 most
recent files. Older files are deleted at startup and when a new daily file is
created. Logs can include user IDs.

The API also logs to the container's standard output. Docker stores that copy
separately, so configure log rotation in Docker to limit it.

## Push signing keys

Keep `VAPID_PRIVATE_KEY` stable across deployments and server moves. Back it
up in a secret manager and restore the same key on every API instance.
Praxis derives the public key from it.

If rotation is necessary, update all instances together and tell users to
open notification settings on each subscribed device. Devices using the old
key may miss alerts until users turn push notifications back on and save.
Praxis checks the key when settings open or resume and replaces the old
subscription only after the user confirms.

A provider 403 can indicate a signing problem. Check the configured key and
`VAPID_SUBJECT` before rotating. Praxis removes expired subscriptions on 404
or 410 and retains them on 403.

## Push notification limits

When push is enabled, each active registered account can subscribe up to 5
devices. Refreshing an existing subscription does not use another slot.

Each API process accepts up to 256 recipient notifications at a time and sends
to at most 16 devices concurrently. One recipient may have several devices.
If the queue fills, the API logs `push queue full` with the number skipped.
Those alerts are not retried. The notifications remain available in the app.

## Recovering from a broken service worker

If a cached shell or fetch handler prevents Praxis from loading, build the
recovery artifact from a known-good checkout on your build machine.

```bash
npm run build:frontend -- --recovery
scripts/check-frontend-artifact.sh
```

Deploy the resulting frontend artifact as usual. Keep the same origin, scope
and `/sw.js` URL. Purge that URL from any CDN cache. Browsers must be online
and check for an update before recovery takes effect.

The recovery worker activates immediately, deletes only the current scope's
Workbox precache and lets the network handle all requests. Offline launch is
unavailable during recovery. The registration and push handlers stay in place.
The worker never navigates windows. Current Praxis clients reload on controller
change, deferring until an active call ends. Unsaved work in other tabs can
still be lost. If a broken page cannot reload itself, reopen it while online.

After fixing the underlying problem, run `npm run build:frontend` without the
recovery flag and deploy the normal artifact. Verify that an existing installation
can accept the update, launch offline again and receive a test notification.

Reserve unregistration for a last resort on an affected device. Avoid the
plugin's `selfDestroying` option, which clears unrelated caches and forces
navigation. After manual unregistration, close all Praxis windows, reopen online
and check notification settings. If push was lost, enable it again on that
device and verify delivery. Clear no other site data.

Never run `docker compose down --volumes`; PostgreSQL, Redis, and uploads use
named volumes.

See the root [DEPLOY.md](../../DEPLOY.md) for the shortest deployment reference.
