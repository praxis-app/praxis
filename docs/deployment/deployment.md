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
invite, and asks them to choose a username. Everyone the provider lets log in to
Praxis gets an account, so limit who can use it at the provider. Keycloak and
Authentik let all their users in by default:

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

Never run `docker compose down --volumes`; PostgreSQL, Redis, and uploads use
named volumes.

See the root [DEPLOY.md](../../DEPLOY.md) for the shortest deployment reference.
