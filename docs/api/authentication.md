# Authentication

This document describes how API requests are authenticated by runtime middleware.

Source files:

- `packages/praxrr-app/src/hooks.server.ts`
- `packages/praxrr-app/src/lib/server/utils/auth/middleware.ts`
- `packages/praxrr-app/src/lib/server/utils/auth/scopePolicy.ts`
- `packages/praxrr-app/src/lib/shared/auth/apiTokenScopes.ts`

## Public vs protected endpoints

- Public (no auth required): `GET /api/v1/health`
- Protected: all other `/api/*` endpoints, including all remaining `/api/v1/*`

When an unauthenticated request hits a protected API route, middleware returns:

```json
{ "error": "Unauthorized" }
```

with status `401`.

## Accepted credentials

## 1. Session cookie

- Cookie name: `session`
- Created by interactive login flow (`/auth/login` or OIDC routes)
- Used across UI and API requests
- The cookie value is an opaque token. `sessions.id` stores only its SHA-256. Do not send the database id.

Example:

```bash
curl -sS \
  -H 'Cookie: session=<cookie-value>' \
  http://localhost:5173/api/v1/openapi.json | jq '.info.version'
```

## 2. API token

Integrations authenticate with a named API token. Tokens look like `prx_…` and are sent in
either:

- Header: `X-Api-Key: <token>`
- Query parameter: `?apikey=<token>`

Recommended:

- Use the `X-Api-Key` header
- Avoid query-parameter auth in shared logs/history

Example (replace `<token>` with the full token value, which already starts with `prx_`):

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  http://localhost:5173/api/v1/arr/library?instanceId=1 | jq
```

Tokens only authenticate `/api/v1/*` requests, excluding session-only endpoints such as
`/api/v1/backups/download/*` (backup archives contain the Praxrr database and session hashes).
Tokens never authenticate pages, form actions, or session-only routes.

### Managing tokens

Create, list and revoke tokens in **Settings → Security**:

- Each token has a name (up to 64 characters), one or more scopes, and an expiry: never, 30,
  90 or 365 days.
- The token value is shown **once**, at creation. Praxrr stores only a SHA-256 hash and a short
  display prefix, so a lost token cannot be recovered. Create a new one instead.
- The token list shows each token's prefix, scopes, creation time, last use, expiry and status.
- Revoking a token takes effect on the next request. Expired and revoked tokens are rejected
  with `401`.

### Scopes

| Scope        | Grants                                                                              |
| ------------ | ----------------------------------------------------------------------------------- |
| `read`       | Read-only access: v1 `GET`/`HEAD`/`OPTIONS` requests and dry-run sync/goal previews |
| `mcp`        | The MCP server at `/api/v1/mcp`                                                     |
| `sync:apply` | Applying reviewed changes and triggering syncs (see below)                          |
| `admin`      | Full API access. Implies every other scope                                          |

Each `/api/v1/*` request needs one scope (tokens are not accepted on other paths). The policy is
checked in this order, and an unmatched mutating request needs `admin`:

- `mcp`: any request to `/api/v1/mcp`.
- `admin`: `GET`/`HEAD` `/api/v1/arr/releases`, which triggers a live indexer search through the
  Arr instance.
- `read`: any other `GET`, `HEAD` or `OPTIONS` request.
- `sync:apply`: these `POST` routes:
  - `/api/v1/sync/preview/{id}/apply`
  - `/api/v1/goals/apply`
  - `/api/v1/pcd/{id}/snapshots/{id}/rollback`
  - `/api/v1/trash-guide/sources/{id}/sync`
  - `/api/v1/canary/rollouts`, `/api/v1/canary/rollouts/{id}/proceed`,
    `/api/v1/canary/rollouts/{id}/abort`
- `read`: these dry-run `POST` routes, which change no Arr, PCD or settings state:
  - `/api/v1/sync/preview`
  - `/api/v1/goals/preview`
- `admin`: every other `POST`, `PUT`, `PATCH` or `DELETE`, including `/api/v1/simulate/score`,
  `/api/v1/simulate/impact` and `/api/v1/entity-testing/evaluate` (they write to the persistent
  parser and pattern caches).

A token without the required scope gets status `403`:

```json
{ "error": "Forbidden", "requiredScope": "sync:apply" }
```

MCP tools also declare a required scope. Every current tool needs `mcp`.

### Legacy API key

Releases before scoped tokens had one global API key. On upgrade, if at least one local
(non-OIDC) user exists, that key becomes an `admin` token named **Legacy API key**. It keeps
working with the same value, but it is deprecated. On installs with no local user (fresh or
OIDC-only installs, where the key could not be used), the old key is discarded instead; create a
new token in Settings → Security.
Settings → Security shows a warning while it is active, and the Security Posture page flags it.
Create scoped tokens for each integration, then revoke the legacy key.

## Auth modes and API behavior

Configured by server `AUTH` mode.

## `AUTH=on` (default)

- Full auth required
- Valid session cookie or valid API token required for protected `/api/v1/*` routes; session-only
  routes (`/api/v1/backups/download/*`) always require a session cookie

## `AUTH=local`

- Local-network IPs bypass auth checks
- Non-local IPs still require a session or API token (session cookie only for
  `/api/v1/backups/download/*`)

## `AUTH=off`

- Middleware bypasses auth checks entirely
- Use only behind trusted external auth/reverse proxy controls

## `AUTH=oidc`

- Uses OIDC-backed user sessions for the UI
- Password login returns 403. `/auth/setup` redirects home. In every other mode the OIDC
  routes return 404.
- New sign-ins must match the allowlist (`OIDC_ALLOWED_SUBJECTS`, `OIDC_ALLOWED_EMAILS`,
  `OIDC_ALLOWED_GROUPS`) or `OIDC_ALLOW_ALL_USERS`. Otherwise the callback returns 403.
- API tokens authenticate `/api/v1/*` requests (excluding session-only routes such as
  `/api/v1/backups/download/*`), so headless clients (Prometheus, MCP clients, scripts) work
  without a browser session

## Setup flow interaction

- Before initial local-user setup is complete, the app redirects to `/auth/setup`, except
  `AUTH=off` and `AUTH=oidc`
- Local usernames cannot start with `oidc:` (case-insensitive)
- API integrations should be configured after setup is complete
