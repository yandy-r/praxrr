# Endpoint Reference (`/api/v1`)

This page is a reader-oriented companion to `docs/api/v1/openapi.yaml`.

## Conventions

- Base path: `/api/v1`
- Content type: JSON (`application/json`) unless noted
- Authentication: required for all endpoints except `GET /health`. Examples send
  an API token (`prx_…`) in the `X-Api-Key` header; each token needs the scope
  its request requires (see `docs/api/authentication.md`)
- Error payloads: typically `{ "error": "..." }` (see `docs/api/errors.md`)

## Endpoint index

| Method | Path                                                     | Purpose                                  |
| ------ | -------------------------------------------------------- | ---------------------------------------- |
| GET    | `/health`                                                | Service/component health check           |
| GET    | `/openapi.json`                                          | Runtime OpenAPI JSON                     |
| GET    | `/events`                                                | Live event stream (SSE)                  |
| HEAD   | `/events`                                                | Event stream availability probe          |
| GET    | `/ui-preferences`                                        | Read per-user section disclosure mode    |
| PATCH  | `/ui-preferences`                                        | Save per-user section disclosure mode    |
| GET    | `/ui-preferences/command-palette-recents`                | Read per-user command palette recents    |
| PUT    | `/ui-preferences/command-palette-recents`                | Replace per-user command palette recents |
| GET    | `/search`                                                | Cross-entity quick search (palette)      |
| GET    | `/complexity-tiers`                                      | Read per-user section complexity tier    |
| PATCH  | `/complexity-tiers`                                      | Save per-user section complexity tier    |
| GET    | `/plugins`                                               | List redacted durable plugin state       |
| POST   | `/plugins/reload`                                        | Reconcile the plugin registry            |
| GET    | `/plugins/{apiVersion}/{id}`                             | Read one durable plugin record           |
| POST   | `/plugins/{apiVersion}/{id}/enable`                      | Save enabled plugin intent               |
| POST   | `/plugins/{apiVersion}/{id}/disable`                     | Save disabled plugin intent              |
| POST   | `/entity-testing/evaluate`                               | Parse titles and evaluate CF matches     |
| GET    | `/arr/library`                                           | Paginated arr app library view           |
| DELETE | `/arr/library`                                           | Invalidate Arr library cache             |
| GET    | `/arr/library/episodes`                                  | Sonarr-only series episode details       |
| GET    | `/arr/releases`                                          | Interactive release search               |
| POST   | `/arr/cleanup`                                           | Scan/execute stale config cleanup        |
| POST   | `/arr/adopt`                                             | List/adopt pre-ledger Arr entities       |
| GET    | `/pcd`                                                   | List linked PCD databases                |
| GET    | `/pcd/export`                                            | Export portable entity or bundle         |
| POST   | `/pcd/import`                                            | Import portable entity or bundle         |
| GET    | `/pcd/{databaseId}/lidarr-metadata-profiles`             | List metadata profiles                   |
| POST   | `/pcd/{databaseId}/lidarr-metadata-profiles`             | Create metadata profile                  |
| GET    | `/pcd/{databaseId}/lidarr-metadata-profiles/{id}`        | Read metadata profile                    |
| PUT    | `/pcd/{databaseId}/lidarr-metadata-profiles/{id}`        | Update metadata profile                  |
| DELETE | `/pcd/{databaseId}/lidarr-metadata-profiles/{id}`        | Delete metadata profile                  |
| GET    | `/pcd/{databaseId}/changes`                              | Local and incoming Git changes           |
| GET    | `/pcd/{databaseId}/commits`                              | Recent commits of the database clone     |
| POST   | `/pcd/{databaseId}/commit-message`                       | Generate a commit message with AI        |
| GET    | `/pcd/{databaseId}/overrides`                            | List local overrides and latest action   |
| POST   | `/pcd/{databaseId}/overrides/{entityType}/{name}/revert` | Revert an entity's local operations      |
| POST   | `/pcd/{databaseId}/overrides/undo`                       | Undo the latest local action             |
| GET    | `/trash-guide/sources`                                   | List all configured TRaSH sources        |
| POST   | `/trash-guide/sources`                                   | Create a new TRaSH source                |
| GET    | `/trash-guide/sources/:id`                               | Get a specific TRaSH source              |
| PUT    | `/trash-guide/sources/:id`                               | Update a TRaSH source                    |
| DELETE | `/trash-guide/sources/:id`                               | Delete a TRaSH source                    |
| POST   | `/trash-guide/sources/:id/sync`                          | Trigger manual sync for a source         |
| GET    | `/trash-guide/sources/:id/entities`                      | List cached entities for a source        |

## System

### `GET /health`

Parameters:

- `verbose` (query, optional boolean): include additional component details

Example:

```bash
curl -sS 'http://localhost:5173/api/v1/health?verbose=true' | jq
```

```json
{
  "status": "healthy",
  "timestamp": "2026-02-20T12:34:56.000Z",
  "version": "1.0.0",
  "uptime": 4212,
  "components": {
    "sqlite": { "status": "healthy", "responseTimeMs": 1.2, "migration": 63 },
    "repos": {
      "status": "healthy",
      "total": 1,
      "enabled": 1,
      "cached": 1,
      "disabled": 0
    },
    "jobs": { "status": "healthy" },
    "backups": { "status": "healthy", "enabled": true },
    "logs": { "status": "healthy" }
  }
}
```

Semantics:

- Returns `200` for `healthy` or `degraded`
- Returns `503` for `unhealthy`

### `GET /openapi.json`

Returns the parsed OpenAPI document served by the app.

```bash
curl -sS -H 'X-Api-Key: <token>' http://localhost:5173/api/v1/openapi.json | jq '.info'
```

## Live events

### `GET /events`

Streams job and sync lifecycle events as Server-Sent Events
(`Content-Type: text/event-stream`). The stream carries notifications only;
clients re-read the matching REST or page data when an event arrives.

Authentication:

- Browser: the session cookie (`EventSource` sends it automatically on the same
  origin).
- API clients: `X-Api-Key: prx_…` with the `read` scope. `?apikey=prx_…` also
  works, but the token then appears in proxy and access logs; prefer the header.
- An unauthenticated request returns `401` before a stream opens; a token
  without the `read` scope returns `403`.

Framing: the stream starts with `retry: 5000`, then a `hello` event, then any
replayed events (or a `resync`), then live events. Each event is one `data:`
line of JSON with a `type` discriminator. Domain events also carry an `id:` of
the form `<bootId>-<seq>`.

```text
retry: 5000

data: {"type":"hello","bootId":"k3x9","headId":"k3x9-41","serverTime":"2026-10-20T12:00:00.000Z","heartbeatMs":20000}

id: k3x9-42
data: {"type":"job.finished","jobId":118,"jobType":"arr.sync","source":"manual","displayName":"Arr Sync - Radarr","instanceId":1,"arrType":"radarr","databaseId":null,"status":"success","runStatus":"success","rescheduled":false,"handedBack":false,"nextRunAt":null,"runId":907,"failureCode":null,"durationMs":1840,"finishedAt":"2026-10-20T12:00:03.000Z"}

: ping
```

Event types:

| `type`            | `id:` | Meaning                                                                               |
| ----------------- | ----- | ------------------------------------------------------------------------------------- |
| `hello`           | no    | Stream opened; carries `bootId`, `headId`, `serverTime`, heartbeat                    |
| `resync`          | no    | Replay impossible (`reason`: `boot` or `gap`); re-read all data                       |
| `job.queued`      | yes   | A job was enqueued (`jobId`, `jobType`, `source`, `runAt`)                            |
| `job.running`     | yes   | A job started (`startedAt`)                                                           |
| `job.finished`    | yes   | A job run ended (`status`, `runStatus`, `failureCode`, `durationMs`)                  |
| `sync.recorded`   | yes   | A sync history entry was written (`syncHistoryId`, `status`)                          |
| `sync.section`    | yes   | A queued Arr sync section was claimed or finished (`instanceId`, `section`, `status`) |
| `canary.updated`  | yes   | A canary rollout changed state (`rolloutId`, `status`)                                |
| `drift.updated`   | yes   | A drift check result was saved (`instanceId`, `status`, counts)                       |
| `session.expired` | no    | The credential is no longer valid; the server closes the stream                       |

Job events share `jobId`, `jobType`, `source`, `displayName`, `instanceId`,
`arrType` and `databaseId`. The full payload schemas live in
`docs/api/v1/schemas/events.yaml`.

Replay:

- Reconnect with the `Last-Event-ID` header (browsers send it automatically) or
  the `lastEventId` query parameter. The server replays newer events from a
  256-event buffer, at most 61 events per connection.
- If the id is from a previous process, or is malformed or over-long, the server
  sends `resync` with `reason: "boot"`. If the id is older than the buffer, or
  more than 61 events were missed, it sends `resync` with `reason: "gap"`.
  Either way, re-read everything you display.

Lifetime:

- Every 20 s the server sends a `: ping` comment and re-checks the session or
  token. If it is no longer valid, the server sends `session.expired` and closes
  the stream. Heartbeats never extend a session.
- Each stream closes after 60 minutes; clients reconnect with `Last-Event-ID`.
- A consumer that stops reading is disconnected rather than buffered without
  limit.

Connection caps:

| Status | Cause                                              | Recovery                                 |
| ------ | -------------------------------------------------- | ---------------------------------------- |
| `429`  | More than 8 open streams for one session or token  | Close other streams; honor `Retry-After` |
| `503`  | More than 100 open streams across the whole server | Honor `Retry-After` (30 s) and retry     |

Existing streams are never evicted to make room for a new one.

```bash
curl -N -H 'X-Api-Key: prx_…' http://localhost:6868/api/v1/events
```

### `HEAD /events`

Checks authentication and capacity without opening a stream. Returns `204` when
a stream would be accepted, otherwise the same `401`, `403`, `429` or `503` as
`GET` (with `Retry-After` on `429` and `503`). It accepts the same `X-Api-Key`
header or `apikey` query parameter.

## User Interface Preferences

The UI persistence endpoints store **end-user display state** for media app
setup workflows. They are intentionally scoped to section visibility (`basic` vs
`advanced`) and are not part of developer configuration or API auth token
administration.

### `GET /ui-preferences`

Query params:

- `section_key` (required string): deterministic section key, e.g.
  `media-management:media-settings:naming`
  - must match `^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$`
  - max length 96
- `strict` (optional boolean, default `false`): when `true`, missing saved state
  returns `404`

Response shape:

```json
{
  "section_key": "media-management:media-settings:naming",
  "mode": "basic",
  "updated_at": null,
  "persisted": false
}
```

Semantics:

- Missing row (default path) returns `mode: "basic"`, `persisted: false`, and
  `updated_at: null`.
- Unknown or malformed `section_key` returns `400`.
- `strict=true` and missing row returns `404`.

```bash
curl -sS \
  'http://localhost:5173/api/v1/ui-preferences?section_key=media-management%3Amedia-settings%3Anaming' |
  jq
```

### `PATCH /ui-preferences`

Request body:

- `section_key` (required): deterministic section key
  - must match `^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$`
  - max length 96
- `mode` (required): `basic` or `advanced`
- `expected_updated_at` (optional): timestamp for optimistic concurrency

```json
{
  "section_key": "media-management:media-settings:naming",
  "mode": "advanced",
  "expected_updated_at": "2026-02-27T10:00:00.000Z"
}
```

```bash
curl -sS -X PATCH \
  -H 'X-Api-Key: <token>' \
  -H 'Content-Type: application/json' \
  -d '{ "section_key": "media-management:media-settings:naming", "mode": "advanced" }' \
  http://localhost:5173/api/v1/ui-preferences | jq
```

Semantics:

- Only authenticated sessions can read/write (unauthenticated sessions receive
  `401`).
- Unknown/invalid keys return `400` before persistence.
- Persisted values are per-user and per-section.
- Unknown `mode` returns `400`.
- Stale `expected_updated_at` values return `409`.
- Rapid successive updates are rate-limited: more than 8 updates per section
  within 30s returns `429`.
- Returns the same payload shape as `GET`.

Response shape on success:

```json
{
  "section_key": "media-management:media-settings:naming",
  "mode": "advanced",
  "updated_at": "2026-02-27T10:00:00.000Z",
  "persisted": true
}
```

### `GET /ui-preferences/command-palette-recents`

Returns the signed-in user's command palette recents, most recent first, and
the `updatedAt` optimistic concurrency token (`null` when nothing is stored).

```json
{
  "recents": [
    {
      "key": "pcd:1:custom_format:12",
      "label": "HDR10+",
      "href": "/custom-formats/1/12",
      "kind": "custom_format",
      "usedAt": "2026-11-02T10:00:00.000Z"
    }
  ],
  "updatedAt": "2026-11-02T10:00:00.400Z"
}
```

Semantics:

- Requires a real user session. Unauthenticated requests (no valid session, or
  a missing, invalid, revoked, or expired API token), auth-bypass sessions
  (`AUTH=off`, local bypass) and valid API tokens (synthetic user id `0`)
  receive `401`. The palette does not call this endpoint for auth-bypass
  sessions (no user id); it keeps their recents in `localStorage` under
  `praxrr:command-palette:recents`. For a signed-in user a `401` means the
  session expired.
- An API token without the `read` scope receives `403` before that check.
- Nothing stored returns `{ "recents": [], "updatedAt": null }`. Stored data that is malformed or
  fails validation degrades to the valid subset (possibly `[]`) instead of
  erroring.

### `PUT /ui-preferences/command-palette-recents`

Request body: `{ "recents": CommandPaletteRecent[], "expectedUpdatedAt"?: string | null }`,
a full replacement list.

- At most 10 entries, each with a unique `key`.
- `key` and `label` 1–200 characters, `kind` 1–40 characters, no control
  characters.
- `href` 1–500 characters and a same-origin relative path: it must start with
  `/`, must not start with `//`, and must not contain `\` or control
  characters.
- `usedAt` is an ISO 8601 timestamp.
- `expectedUpdatedAt` (optional) is the `updatedAt` token from the last `GET`
  or `PUT`. A string applies the write only while the stored token still
  matches; `null` applies it only while nothing is stored; omitted writes
  unconditionally.

Semantics:

- Same `401` rules as `GET`; an API token without the `admin` scope receives
  `403` first.
- A declared `Content-Length` or actual body over 64 KiB returns `400` before
  parsing.
- Any invalid entry rejects the whole body with `400` (nothing is stored).
- More than 8 writes per user within 30s returns `429`.
- A stale `expectedUpdatedAt` (another tab or session wrote since, or the token
  belongs to another user's list) returns `409` with `{ "error": "..." }` and
  stores nothing. The palette then re-reads, merges its own unsaved activations
  ahead of the stored list, and saves once more.
- Success returns `{ "recents": [...], "updatedAt": "..." }` with the stored
  list and its new token.

## Search

### `GET /search`

Cross-entity quick search used by the global command palette. Searches entity
names across every linked PCD database (custom formats, quality profiles,
regular expressions, delay profiles, metadata profiles), cached TRaSH Guide
custom formats, quality profiles, quality sizes and naming entries, Arr
instances, and linked databases. Regular expressions also match on their
pattern text. Unauthenticated requests (no valid session, or a missing, invalid, revoked, or
expired API token) receive `401`; API tokens need the `read` scope (else `403`).
Responses are sent with `Cache-Control: no-store`.

Query params:

- `q` (required string): trimmed; 1–100 characters after trimming. Matching is
  case-insensitive and literal (`%`, `_` and regex metacharacters are ordinary
  characters).
- `types` (optional, comma list): any of `custom_format`, `quality_profile`,
  `regular_expression`, `delay_profile`, `metadata_profile`, `quality_size`,
  `naming`, `arr_instance`, `database`. Default: all. `quality_size` and
  `naming` are TRaSH-only and link to
  `/databases/trash/{sourceId}/quality-sizes/{trashId}/` and
  `/databases/trash/{sourceId}/naming/{trashId}/`.
- `arrType` (optional): `all` (default), `radarr`, `sonarr`, `lidarr`.
  - Quality profiles are filtered by Arr compatibility of their qualities
    (the same rule as the sync selection UI).
  - Metadata profiles are returned only for `lidarr` or `all`.
  - TRaSH sources and Arr instances of other Arr types are excluded.
- `databaseId` (optional positive integer): restrict PCD entity results to one
  linked database. TRaSH entities are excluded when set; Arr instances and
  databases are unaffected.
- `limit` (optional integer 1–50, default 20).

Ranking: exact match, then prefix, then word-prefix (match starts after a
non-alphanumeric character), then substring. Regular expressions whose name
does not match but whose pattern contains `q` rank after every name match.
Ties are ordered by name (case-insensitive, numeric-aware).

Capping: at most `limit` results. Each requested type first gets up to
`max(3, ceil(limit / requestedTypeCount))` slots in rank order
(`requestedTypeCount` is the number of `types`, or 9 when omitted), then the
remaining slots are backfilled in rank order; results stay in rank order. With
the defaults (20 results, 9 types) the cap is 3 per type during the first
pass, so 30 matching custom formats take at most 3 slots before other types
are considered. For example, when only custom formats and one Arr instance
match, the Arr instance is always returned. The cap is not a guarantee: all
types together still share the overall `limit`, so enough higher-ranked
matches from other types can still fill it. `truncated` is
`true` iff any match was omitted.

```bash
curl -sS -H 'X-Api-Key: <token>' \
  'http://localhost:5173/api/v1/search?q=hdr&types=custom_format,quality_profile&arrType=radarr' | jq
```

```json
{
  "query": "hdr",
  "results": [
    {
      "type": "custom_format",
      "id": "pcd:1:custom_format:12",
      "name": "HDR",
      "href": "/custom-formats/1/12",
      "source": { "type": "pcd", "id": 1, "name": "Praxrr-DB" }
    },
    {
      "type": "custom_format",
      "id": "trash:2:custom_format:e23edd2482476e595fb990b12e7c609c",
      "name": "HDR10+",
      "href": "/databases/trash/2/custom-formats/e23edd2482476e595fb990b12e7c609c/",
      "source": {
        "type": "trash",
        "id": 2,
        "name": "TRaSH Radarr",
        "arrType": "radarr"
      },
      "arrType": "radarr"
    }
  ],
  "truncated": false
}
```

Result `href` formats:

| Type                    | `href`                                                       |
| ----------------------- | ------------------------------------------------------------ |
| Custom format (PCD)     | `/custom-formats/{databaseId}/{id}`                          |
| Custom format (TRaSH)   | `/databases/trash/{sourceId}/custom-formats/{trashId}/`      |
| Quality profile (PCD)   | `/quality-profiles/{databaseId}/{id}/general`                |
| Quality profile (TRaSH) | `/databases/trash/{sourceId}/quality-profiles/{trashId}/`    |
| Regular expression      | `/regular-expressions/{databaseId}/{id}`                     |
| Delay profile           | `/delay-profiles/{databaseId}/{encodeURIComponent(name)}`    |
| Metadata profile        | `/metadata-profiles/{databaseId}/{encodeURIComponent(name)}` |
| Arr instance            | `/arr/{id}`                                                  |
| Database                | `/databases/{id}`                                            |

Semantics:

- Arr instance results carry only `id`, `name`, `type`; URLs and API keys are
  never returned. `source` is `null` for Arr instances and databases.
- Databases whose in-memory cache is not loaded, or whose cache fails
  mid-query (for example during a concurrent rebuild), are skipped; the failure
  is logged and the rest of the search still returns `200`.
- Invalid parameters return `400 { "error": "..." }`; unexpected failures
  return `500 { "error": "Failed to search" }`.

## Complexity Tiers

Complexity tier endpoints store a per-user, per-section tier used to choose the
default disclosure mode for progressive complexity. The saved disclosure mode
from `/ui-preferences` still wins after a user manually toggles a section.

### `GET /complexity-tiers`

Query params:

- `section_key` (required string): deterministic section key
  - must match `^[a-z0-9-]+:[a-z0-9-]+:[a-z0-9-]+$`
  - max length 96
- `strict` (optional boolean, default `false`): when `true`, missing saved state
  returns `404`

Response shape:

```json
{
  "section_key": "custom-formats:general:conditions",
  "tier": "beginner",
  "interaction_count": 0,
  "advanced_toggle_count": 0,
  "last_suggested_tier": null,
  "suggestion_dismissed_at": null,
  "updated_at": null,
  "persisted": false
}
```

### `PATCH /complexity-tiers`

Request body:

- `section_key` (required): deterministic section key
- `tier` (required): `beginner`, `intermediate`, or `advanced`
- `expected_updated_at` (optional): timestamp for optimistic concurrency
- `interaction_delta` (optional): bounded counter increment
- `advanced_toggle_delta` (optional): bounded counter increment
- `last_suggested_tier` (optional): `null` or a valid tier
- `suggestion_dismissed_at` (optional): `null` or datetime string

```json
{
  "section_key": "custom-formats:general:conditions",
  "tier": "advanced",
  "expected_updated_at": "2026-07-06T10:00:00.000Z"
}
```

Semantics:

- Only authenticated sessions can read/write (unauthenticated sessions receive
  `401`).
- API-token synthetic user id `0` returns default state and performs no DB
  write.
- Values are per-user and per-section.
- Unknown `tier` or malformed `section_key` returns `400`.
- Stale `expected_updated_at` values return `409`.
- Rapid successive updates are rate-limited: more than 8 updates per section
  within 30s returns `429`.
- Internal SQL/error details are not included in `500` responses.

## Plugin Management

The auth-gated plugin route family exposes validated, redacted durable registry
state. It does not expose local source directories, raw manifests, runtime
availability, or execution telemetry.

| Method | Path                                 | Behavior                                    |
| ------ | ------------------------------------ | ------------------------------------------- |
| GET    | `/plugins`                           | List discovered and retained plugin records |
| POST   | `/plugins/reload`                    | Run serialized scan and reconciliation      |
| GET    | `/plugins/{apiVersion}/{id}`         | Read one namespace-qualified durable record |
| POST   | `/plugins/{apiVersion}/{id}/enable`  | Persist enabled administrator intent        |
| POST   | `/plugins/{apiVersion}/{id}/disable` | Persist disabled administrator intent       |

Feature-off behavior is explicit: list returns `200` with `pluginsEnabled:false`
and no items; reload returns a `200` no-op summary with zero counters; detail
and enable/disable return `409`. None of those paths scans or changes durable
state while `PLUGINS_ENABLED` is off.

Browser enable, disable, and reload requests must be exact same-origin.
Malformed, foreign, or explicit cross-site browser requests receive an empty
`403` before identity validation, scanning, or mutation. Authenticated
non-browser clients may omit `Origin`; this does not bypass authentication or
add CORS support. Read routes do not apply the mutation Origin guard.

See the [generated OpenAPI source](./v1/openapi.yaml) for response schemas, the
[Plugin Management guide](../features/plugin-management.md) for operator
workflows, and the [Plugin System Architecture](../architecture/plugins.md) for
registry and security boundaries.

## Entity Testing

### `POST /entity-testing/evaluate`

Request fields:

- `databaseId` (optional integer): required only for CF evaluation
- `releases` (required array): `{ id, title, type }`
- `type` is `movie` (Radarr titles) or `series` (Sonarr titles)

```bash
curl -sS \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{
    "databaseId": 1,
    "releases": [
      { "id": 101, "title": "Movie.Title.2024.2160p.WEB-DL", "type": "movie" }
    ]
  }' \
  http://localhost:5173/api/v1/entity-testing/evaluate | jq
```

```json
{
  "parserAvailable": true,
  "evaluations": [
    {
      "releaseId": 101,
      "title": "Movie.Title.2024.2160p.WEB-DL",
      "parsed": {
        "source": "webdl",
        "resolution": "2160p",
        "modifier": "none",
        "languages": ["english"],
        "year": 2024
      },
      "cfMatches": {
        "UHD": true,
        "WEB": true
      }
    }
  ]
}
```

Semantics:

- Missing/empty `releases` returns `400`
- If parser service is unavailable, returns `200` with `parserAvailable: false`
- If `databaseId` is omitted, endpoint does parse-only (empty `cfMatches`)

## Arr

### `GET /arr/library`

- Behavior applies to the selected arr app instance (`instanceId`), unless an
  endpoint/parameter explicitly notes Sonarr-only constraints.

Parameters:

- `instanceId` (required integer)
- `page` (optional integer, default `1`)
- `pageSize` (optional integer, default `100`, max `250`)
- `sortKey` (optional string, validated per Arr type)
- `sortDirection` (optional `asc` or `desc`, default `asc`)
- `query` (optional string, case-insensitive filter)

Sort keys by app type:

- `radarr`: `id`, `title`, `year`, `qualityProfileName`, `qualityName`,
  `qualityScore`, `customFormatScore`, `progress`, `popularity`, `dateAdded`
- `sonarr`: `id`, `title`, `year`, `qualityProfileName`, `status`,
  `percentOfEpisodes`, `episodeCount`, `seasonCount`, `dateAdded`
- `lidarr`: `id`, `title`, `artistName`, `year`, `qualityProfileName`, `status`,
  `percentOfTracks`, `trackCount`, `dateAdded`

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  'http://localhost:5173/api/v1/arr/library?instanceId=1&page=1&pageSize=2&sortKey=title&sortDirection=asc' | jq
```

```json
{
  "type": "radarr",
  "items": [{ "id": 1, "title": "A Movie", "qualityProfileName": "Default" }],
  "profilesByDatabase": [
    { "databaseId": 1, "databaseName": "Praxrr-DB", "profiles": ["Default"] }
  ],
  "page": 1,
  "pageSize": 2,
  "totalRecords": 245,
  "totalPages": 123,
  "hasNext": true
}
```

### `DELETE /arr/library`

Parameters:

- `instanceId` (required integer)

```bash
curl -sS -X DELETE \
  -H 'X-Api-Key: <token>' \
  'http://localhost:5173/api/v1/arr/library?instanceId=1' | jq
```

```json
{ "success": true }
```

### `GET /arr/library/episodes`

Parameters:

- `instanceId` (required integer, must be a Sonarr instance)
- `seriesId` (required integer, Sonarr series ID)

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  'http://localhost:5173/api/v1/arr/library/episodes?instanceId=2&seriesId=123' | jq
```

```json
{
  "episodes": [
    {
      "id": 1001,
      "seasonNumber": 1,
      "episodeNumber": 1,
      "title": "Pilot",
      "hasFile": true,
      "customFormatScore": 1200,
      "cutoffMet": true
    }
  ]
}
```

### `GET /arr/releases`

Parameters:

- `instanceId` (required integer)
- `itemId` (required integer)
- `season` (optional integer, Sonarr only, defaults to `1`; invalid values fall
  back to `1`)

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  'http://localhost:5173/api/v1/arr/releases?instanceId=1&itemId=12345' | jq
```

```json
{
  "type": "radarr",
  "rawCount": 18,
  "releases": [
    {
      "title": "Movie.Title.2024.2160p.WEB-DL",
      "size": 12934823984,
      "languages": ["english"],
      "indexers": ["IndexerA", "IndexerB"],
      "flags": ["freeleech"]
    }
  ]
}
```

### `POST /arr/adopt`

Adds entities that Praxrr created before the ownership ledger existed to the
ledger. It never writes to the Arr instance.

- Scan: `{ "instanceId": 1, "action": "scan" }` returns `candidates`, each with
  its `sourceKind`, `databaseId`, and `sourceName`.
- Execute: `{ "instanceId": 1, "action": "execute", "items": [{ "entityType": "customFormat", "id": 14, "name": "..." }] }`
  returns `adopted` and `skipped`.

Send each `name` exactly as the scan returned it: it ends in invisible namespace
characters. Execute scans the instance again and adopts an item only when its
`entityType`, `id`, and `name` still match a candidate. API tokens need the
`admin` scope.

### `POST /arr/cleanup`

Request variants:

- Scan: `{ "instanceId": 1, "action": "scan" }`
- Execute: `{ "instanceId": 1, "action": "execute", "scanResult": { ... } }`

Execute scans the instance again. It deletes a requested custom format or
quality profile only when its `id` and `name` still match a stale item of the
same kind. Requested items missing from that fresh stale list stay on the
instance. Custom formats are reported in `failedCustomFormats`, and quality
profiles in `skippedQualityProfiles`, with reason
`No longer stale; not deleted`.

```bash
curl -sS \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{ "instanceId": 1, "action": "scan" }' \
  http://localhost:5173/api/v1/arr/cleanup | jq
```

```json
{
  "staleCustomFormats": [
    { "id": 14, "name": "My CF [ns]", "strippedName": "My CF" }
  ],
  "staleQualityProfiles": []
}
```

## PCD Portable Import/Export

For the UI workflow and full semantics, see
[Portable Import/Export](../features/portable-import-export.md).

### `GET /pcd/export`

Requires a session or a token with `read` scope.

Parameters:

- `databaseId` (required integer)
- `entityType` (required enum from OpenAPI `EntityType`)
- `name` (required string, repeatable: `?name=A&name=B` exports several entities of one type)
- `includeDependencies` (optional `true`/`false`, default `false`): also export the custom formats a
  quality profile scores and the regular expressions a custom format uses, transitively
- `format` (optional `json` or `bundle`, default `json`): `bundle` forces the bundle shape

The legacy shape `{entityType, data, migration}` is returned only for exactly one `name`,
no `includeDependencies=true`, and `format=json`. Every other request returns
`{bundle: {version: 1, entities: [{entityType, data}]}, missingReferences?}`. Entities are ordered
regular expressions, custom formats, quality profiles, then everything else. `missingReferences`
(`fromType`, `fromName`, `toType`, `toName`) lists dependencies absent from the source database and
is omitted when empty.

```bash
curl -sS -G -H 'X-Api-Key: <token>' 'http://localhost:5173/api/v1/pcd/export' \
  --data-urlencode 'databaseId=1' --data-urlencode 'entityType=quality_profile' \
  --data-urlencode 'name=Default' --data-urlencode 'includeDependencies=true' | jq
```

```json
{
  "bundle": {
    "version": 1,
    "entities": [
      {
        "entityType": "regular_expression",
        "data": { "name": "x265", "pattern": "x265" }
      },
      {
        "entityType": "custom_format",
        "data": { "name": "x265 (HD)", "conditions": [] }
      },
      {
        "entityType": "quality_profile",
        "data": { "name": "Default", "customFormatScores": [] }
      }
    ]
  }
}
```

Errors: `400` invalid parameters, more than 1000 entities (`Bundle would contain N entities; the
maximum is 1000`), or a dependency walk that reaches 1000 entities (`Bundle export truncated: ...`);
`404` a named entity does not exist; `500` database cache not available.

### `POST /pcd/import`

Requires a session or a token with `admin` scope, including for dry runs. The JSON body is limited to
5 MiB (`400` otherwise). A body with a `bundle` key is a bundle import; any other body is a
single-entity import.

Single-entity request fields:

- `databaseId` (required integer)
- `layer` (required: `user` or `base`)
- `entityType` (required enum from OpenAPI `EntityType`)
- `data` (required object matching the portable schema for `entityType`)
- `migration` (optional `{format, version, source}`)

Returns `{ "success": true }`. A name that already exists (case-insensitive) returns `400`.

```bash
curl -sS \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{
    "databaseId": 1,
    "layer": "user",
    "entityType": "regular_expression",
    "data": {
      "name": "x265",
      "pattern": "x265",
      "tags": [],
      "description": null,
      "regex101Id": null
    }
  }' \
  http://localhost:5173/api/v1/pcd/import | jq
```

Bundle request fields:

- `databaseId` (required integer), `layer` (required `user` or `base`; every entity goes to this one
  layer as a single undo unit)
- `bundle` (required): `version: 1`, 1–1000 entities, no duplicate `entityType` + name
  (case-insensitive); each `data` passes the same portable validation as a single import
- `dryRun` (optional boolean, default `false`): run the plan against a throwaway cache; nothing is
  written to `pcd_ops` or `pcd_op_history`
- `collisions` (optional, default `{default: "skip"}`): `{default, perEntity}` where `perEntity` is
  keyed `"<entityType>:<name>"` (name case-insensitive) and overrides `default`
  - `skip`: keep the existing entity; bundle references resolve to it
  - `rename`: import as `<name> (2)`, `<name> (3)`, … and rewrite bundle references to the new name
  - `overwrite`: update the existing entity in place with value-guarded updates (no delete + create)
- `expectedPlanDigest` (optional string): the dry run's `planDigest`; reject the apply if it no longer
  matches

Quality profile scores must name a custom format, and custom format patterns must name a regular
expression, found in the bundle or the target database. Entries that are skipped are not checked.

Dry run, then apply the same plan:

```bash
curl -sS -X POST -H 'X-Api-Key: <token>' -H 'Content-Type: application/json' \
  -d '{"databaseId":2,"layer":"user","dryRun":true,"collisions":{"default":"rename"},
       "bundle":{"version":1,"entities":[{"entityType":"regular_expression",
       "data":{"name":"x265","pattern":"x265","tags":[],"description":null,"regex101Id":null}}]}}' \
  http://localhost:5173/api/v1/pcd/import | jq

curl -sS -X POST -H 'X-Api-Key: <token>' -H 'Content-Type: application/json' \
  -d '{"databaseId":2,"layer":"user","collisions":{"default":"rename"},
       "expectedPlanDigest":"<planDigest from the dry run>",
       "bundle":{"version":1,"entities":[{"entityType":"regular_expression",
       "data":{"name":"x265","pattern":"x265","tags":[],"description":null,"regex101Id":null}}]}}' \
  http://localhost:5173/api/v1/pcd/import | jq
```

```json
{
  "planDigest": "3f9c1a7be04d5e21",
  "dryRun": true,
  "applied": false,
  "outcomes": [
    {
      "entityType": "regular_expression",
      "name": "x265",
      "finalName": "x265 (2)",
      "action": "rename"
    }
  ],
  "missingReferences": [],
  "errors": []
}
```

Bundle responses:

| Status | Body                                 | Cause                                                                                       |
| ------ | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| 200    | report                               | Dry run (errors and missing references included), or apply succeeded (`applied: true`)      |
| 400    | `{error}`                            | Invalid fields, bundle structure, caps, 5 MiB body, or an entry failing portable validation |
| 400    | `{error, report, missingReferences}` | Apply refused: unresolved references or entity errors in the preflight; nothing written     |
| 403    | `{error}`                            | `layer: "base"` without a personal access token, or with local ops enabled                  |
| 409    | `{error, report}`                    | `expectedPlanDigest` no longer matches the database; run a new dry run                      |
| 500    | `{error, report, rolledBack}`        | Apply failed midway; all ops the import created were removed and superseded ops restored    |

`rolledBack` is `false` when the rollback itself failed (`error` contains `rollback was incomplete`);
if the ops could not be restored or the cache could not be rebuilt, the database is also disabled.

## PCD Lidarr Metadata Profiles

### `GET /pcd/{databaseId}/lidarr-metadata-profiles`

Path params:

- `databaseId` (required integer)

Returns list items with counts and `updated_at`.

### `POST /pcd/{databaseId}/lidarr-metadata-profiles`

Path params:

- `databaseId` (required integer)

Request fields:

- `layer` (optional `user` or `base`, defaults to `user`)
- `name` (required, non-empty, case-insensitive unique, cannot be `None`)
- `description` (optional string or `null`)
- `primaryTypes`, `secondaryTypes`, `releaseStatuses` (required arrays of
  `{ id, name, allowed }`)
- Each section must contain at least one `allowed: true`

```bash
curl -sS \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{
    "layer": "user",
    "name": "Albums + EPs",
    "description": "Preferred profile",
    "primaryTypes": [{ "id": 1, "name": "Album", "allowed": true }],
    "secondaryTypes": [{ "id": 2, "name": "EP", "allowed": true }],
    "releaseStatuses": [{ "id": 1, "name": "Official", "allowed": true }]
  }' \
  http://localhost:5173/api/v1/pcd/1/lidarr-metadata-profiles | jq
```

```json
{ "success": true }
```

### `GET /pcd/{databaseId}/lidarr-metadata-profiles/{id}`

Path params:

- `databaseId` (required integer)
- `id` (required integer)

Returns detail payload including `primaryTypes`, `secondaryTypes`, and
`releaseStatuses`.

### `PUT /pcd/{databaseId}/lidarr-metadata-profiles/{id}`

Path params:

- `databaseId` (required integer)
- `id` (required integer)

Request fields:

- `layer` (optional `user` or `base`, defaults to `user`)
- Any mutable subset of `name`, `description`, `primaryTypes`, `secondaryTypes`,
  `releaseStatuses`
- At least one mutable field must be provided
- Final merged profile must still have at least one allowed entry per section

```bash
curl -sS -X PUT \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{ "description": "Updated description" }' \
  http://localhost:5173/api/v1/pcd/1/lidarr-metadata-profiles/12 | jq
```

```json
{ "success": true }
```

### `DELETE /pcd/{databaseId}/lidarr-metadata-profiles/{id}`

Path params:

- `databaseId` (required integer)
- `id` (required integer)

Request fields:

- `layer` (optional `user` or `base`, defaults to `user`)
- `name` (required, must match current row name for value-guard safety)

```bash
curl -sS -X DELETE \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{ "name": "Albums + EPs" }' \
  http://localhost:5173/api/v1/pcd/1/lidarr-metadata-profiles/12 | jq
```

```json
{ "success": true }
```

## PCD Incoming Preview

### `GET /pcd/{databaseId}/incoming/preview`

Requires a session or a token with `read` scope. Read-only preview of what
pulling the upstream branch would change per entity and which published local
user ops would conflict (or be auto-aligned) under the database's conflict
strategy. It fetches only `origin/<branch>` (never HEAD, the index, the working
tree, or tags), builds the incoming state in a temporary directory, and never
writes `pcd_ops` or `pcd_op_history`. Accepts no ref or URL parameter.

Returns
`{databaseId, available, unavailableReason, branch, hasUpdates, commitsBehind,
commitsAhead, commits, conflictStrategy, sections, summary, predictedConflicts, predictedErrors,
currentStateHash, currentHead, incomingHead}`.
`sections`/`summary` have the rollback-preview shape (`current` = today's base
state, `desired` = base state after the pull; user ops are excluded).
`predictedConflicts` match the conflicts the pull's cache build records:
`kind: "conflict"` with `predictedStatus` `conflicted` (`override`/`align`) or
`conflicted_pending` (`ask`), or `kind: "aligned"` / `dropped` when the local op
is redundant or force-aligned. SQL-error conflicts (`duplicate_key`,
`missing_target`) are never auto-aligned: they are `conflicted`
(`conflicted_pending` under `ask`), and under `override` the pull auto-overrides
them after the build. `autoResolvable` is `true` only when that automatic
override will actually resolve the entry (strategy `override`, status
`conflicted`, enabled database, and an override handler for the op's entity or a
delete); otherwise the conflict needs a user decision. When a force-align drop
leaves partial writes, the prediction follows the pull's single rebuild pass.
Local-path sources return `available: false`
(`unavailableReason: "local_source"`). When `commitsAhead > 0` the pull may not
fast-forward.

Errors: `400` invalid id, `404` unknown database, `409` with `code`
`sync_in_progress` or `preview_stale` (local state changed mid-build; re-run),
`502` with `code` `fetch_failed` or `incoming_unavailable` (fetch, archive,
dependency, or entity-file failure — no partial preview).

## PCD Databases

### `GET /pcd`

Requires a session or a token with `read` scope. Lists every linked database,
ordered by name. Credentials, the local clone path, and the Git identity are
never returned; `hasPersonalAccessToken` only says whether a token is stored.

```bash
curl -sS -H 'X-Api-Key: <token>' http://localhost:5173/api/v1/pcd | jq
```

```json
{
  "databases": [
    {
      "id": 1,
      "uuid": "5d1c…",
      "name": "Praxrr-DB",
      "repositoryUrl": "https://github.com/yandy-r/praxrr-db",
      "enabled": true,
      "isPrivate": false,
      "localOpsEnabled": false,
      "hasPersonalAccessToken": false,
      "lastSyncedAt": "2026-12-15T12:00:00Z"
    }
  ]
}
```

### `GET /pcd/{databaseId}/changes`

Requires a session or a token with `admin` scope, because it starts a remote
Git fetch with the stored repository credential. Returns the clone's
working-tree `status`, `incomingChanges` from upstream, `branches`, and
`repoInfo` from the Git host. `draftChanges` lists draft ops and modified or
untracked files (excluding `deps/` and `ops/`) only when a personal access token
is stored; otherwise it is `null`. Untracked entries are capped at 200:
`untrackedTotal` and `untrackedOverflow` report the full counts.

A local-path source that is not a Git repository root returns `200` with
`gitUnavailable: true` and empty Git fields. A failed remote fetch sets
`fetchError` (`kind` is `auth`, `network`, or `unknown`) and incoming changes
fall back to the last fetched ref.

Errors: `400` invalid `databaseId`, `404` unknown database.

### `GET /pcd/{databaseId}/commits`

Requires a session or a token with `admin` scope, because it starts a remote
Git fetch with the stored repository credential. Returns up to `limit` recent
commits (default 50, capped at 200), with `branch`, `repositoryUrl`,
`gitUnavailable`, and `fetchError` as for `changes`. When the local branch is
behind and has no unpushed commits, the remote branch is listed.

```bash
curl -sS -H 'X-Api-Key: <token>' 'http://localhost:5173/api/v1/pcd/1/commits?limit=10' | jq
```

Errors: `400` invalid `databaseId` or a `limit` that is not a positive integer,
`404` unknown database.

## PCD Commit Message

### `POST /pcd/{databaseId}/commit-message`

Requires a session or a token with `admin` scope, and AI enabled in Settings >
General. Drafts a commit message for the selected changes; it never commits or
changes anything. The description of the selected draft ops and the Git diff of
the selected files are sent to the configured AI provider.

Request fields (at least one list must be non-empty):

- `opIds` (optional array of draft op IDs)
- `files` (optional array of file paths relative to the database's clone)

```bash
curl -sS -X POST \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{ "opIds": [12, 13] }' \
  http://localhost:5173/api/v1/pcd/1/commit-message | jq
```

```json
{ "message": "create(custom-format): HDR" }
```

Errors: `400` invalid id or body, nothing to describe, or `files` on a non-Git
source, `404` unknown database, `502` with `code` `ai_request_failed` (provider
error bodies are never returned), `503` with `code` `ai_not_configured`.

## PCD Local Overrides

Review and remove published user-layer operations without changing upstream base
data. Revert and undo soft-drop operation records and recompile the PCD. Each
successful call keeps an automatic PCD snapshot, taken before the first write,
with trigger `override_revert`. For the UI workflow and limitations, see
[Local Overrides](../features/local-overrides.md).

### `GET /pcd/{databaseId}/overrides`

Requires a session or a token with `read` scope. `databaseId` is a positive
integer.

Optional query parameters:

- `entityType`: `delayProfile`, `regularExpression`, `customFormat`,
  `qualityProfile`, `naming`, `mediaSettings`, `qualityDefinitions`, or
  `lidarrMetadataProfile`.
- `arrType`: `radarr`, `sonarr`, or `lidarr`. Required with `naming`,
  `mediaSettings`, or `qualityDefinitions`; required and must be `lidarr` with
  `lidarrMetadataProfile`. Rejected when one of the four Arr-agnostic entity
  types is supplied. Without `entityType`, it filters by app.

Returns `{databaseId, entities, lastAction, unmappedOpCount}`. Each entity
includes its current name, Arr scope, `kind` (`modified`, `created`, or
`deleted`), base/resolved presence, field `overrides`, pending-conflict flag,
and published `ops` with IDs and statuses. Net-zero edits remain listed even
with no field differences. `lastAction` is database-wide regardless of filters;
it is `null` when there is nothing to undo. Unmapped operations are counted but
excluded from entity rows.

```bash
curl -sS -H 'X-Api-Key: <token>' \
  'http://localhost:6868/api/v1/pcd/1/overrides?entityType=naming&arrType=radarr' | jq
```

### `POST /pcd/{databaseId}/overrides/{entityType}/{name}/revert`

Requires a session or a token with `admin` scope. Use the same
`entityType`/`arrType` rules as GET. The name is the current resolved name after
a rename, URL-encoded and preserved without trimming. Empty names are rejected;
names containing `/` are supported when the slash is encoded as `%2F`.

Optional JSON body (maximum 8 KB):

- `opIds`: 1–1000 positive integer IDs belonging to this entity. Omit to revert
  all its published user operations. Partial selections must not break
  field/rename dependencies.
- `cascadeGroup`: boolean, default `false`. Explicitly include unselected
  operations in a required operation group, potentially affecting other
  entities.

```bash
curl -sS -X POST -H 'X-Api-Key: <token>' -H 'Content-Type: application/json' \
  -d '{"opIds":[42,43]}' \
  'http://localhost:6868/api/v1/pcd/1/overrides/regularExpression/My%20Pattern/revert' | jq
```

Returns the entity identity and `databaseId`, `revertedOpIds`,
`cascadedEntities`, `remainingOpIds`, and `resolvedMatchesBase`. The latter is
`null` for a partial revert or when absent in both layers. A full revert removes
a locally created entity or restores an upstream entity deleted locally.

### `POST /pcd/{databaseId}/overrides/undo`

Requires a session or a token with `admin` scope. Optional JSON body (maximum 8
KB):

- `expectedActionId`: non-empty identifier from GET's `lastAction.actionId`. A
  mismatch rejects the request instead of undoing a different action.

```bash
curl -sS -X POST -H 'X-Api-Key: <token>' -H 'Content-Type: application/json' \
  -d '{"expectedActionId":"<lastAction.actionId>"}' \
  'http://localhost:6868/api/v1/pcd/1/overrides/undo' | jq
```

Undo covers the latest published user operation's entire `action_id` unit,
including other entities. Every mutating HTTP request is one action; a scheduled
or manual job run is its own action, and each automatic conflict override
applied during recompilation is a separate action. Outside these contexts, a
single writer call falls back to one action. Historical operations fall back to
`group_id`, then one operation; historical save boundaries are not backfilled.
Previously applied edits superseded by the undone action can be reactivated.
Undoing a manual or automatic conflict override reactivates the original
published operation it replaced; its previously pending conflict may return
after the recompile.

Returns
`{databaseId, undoneActionId, revertedOpIds, reactivatedOpIds, entities}`. This
is not redo; reapplying a reverted change requires editing again.

### Local Overrides Error Reference

404/409 responses use `{error, reason, blockingOpIds?, entities?}`. Safety
rejections do not silently drop dependent operations; a failed recompile attempt
restores the planned changes.

| Status | `reason`                | Cause                                                                                |
| ------ | ----------------------- | ------------------------------------------------------------------------------------ |
| 404    | `entity_not_found`      | No overrides map to the requested current entity name                                |
| 404    | `op_not_found`          | Selected operation does not belong to the entity                                     |
| 404    | `nothing_to_undo`       | No published user operations remain                                                  |
| 409    | `group_dependency`      | Selection splits a required group; review entities before using `cascadeGroup: true` |
| 409    | `dependent_ops`         | Remaining operations depend on the selected create or rename                         |
| 409    | `selection_blocked`     | Unsafe partial selection due to overlapping fields, renames, or ordering             |
| 409    | `op_not_revertible`     | Selected operation is no longer published                                            |
| 409    | `conflict_after_revert` | Recompilation would introduce a new conflict on a remaining operation                |
| 409    | `collateral_ops`        | Recompilation would change operations outside the planned set                        |
| 409    | `stale_action`          | `expectedActionId` no longer identifies the latest action                            |

Other errors use `{error}`: 400 for invalid parameters/body, oversized body,
unavailable database, or unbuilt cache; 401 for unauthenticated requests; 403
for insufficient token scope; 500 for unexpected failures. See the
[OpenAPI paths](./v1/paths/pcd-overrides.yaml) and
[schemas](./v1/schemas/pcd-overrides.yaml) for complete request/response
definitions.

## TRaSH Guide Sources

### `GET /trash-guide/sources`

Returns all configured TRaSH guide sources.

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  http://localhost:5173/api/v1/trash-guide/sources | jq
```

```json
{
  "sources": [
    {
      "id": 1,
      "name": "TRaSH Radarr",
      "repositoryUrl": "https://github.com/TRaSH-Guides/Guides",
      "branch": "master",
      "arrType": "radarr",
      "scoreProfile": "default",
      "autoPull": true,
      "enabled": true,
      "syncStrategy": 360,
      "lastSyncedAt": "2026-02-27T10:00:00Z",
      "lastCommitHash": "abc123def456",
      "entityCounts": {
        "customFormats": 150,
        "qualityProfiles": 12,
        "qualitySizes": 3,
        "naming": 2
      }
    }
  ]
}
```

### `POST /trash-guide/sources`

Create a new TRaSH guide source.

Request fields:

- `name` (required string, case-insensitive unique)
- `repositoryUrl` (required string)
- `arrType` (required string: `radarr` or `sonarr`)
- `branch` (optional string, default `master`)
- `scoreProfile` (optional string)
- `autoPull` (optional boolean)
- `enabled` (optional boolean)
- `syncStrategy` (optional integer, sync interval in minutes, `0`–`525600`; `0`
  disables the schedule)

```bash
curl -sS \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{
    "name": "TRaSH Radarr",
    "repositoryUrl": "https://github.com/TRaSH-Guides/Guides",
    "arrType": "radarr",
    "branch": "master",
    "scoreProfile": "default",
    "autoPull": true,
    "enabled": true,
    "syncStrategy": 360
  }' \
  http://localhost:5173/api/v1/trash-guide/sources | jq
```

```json
{
  "source": {
    "id": 1,
    "name": "TRaSH Radarr",
    "repositoryUrl": "https://github.com/TRaSH-Guides/Guides",
    "branch": "master",
    "arrType": "radarr",
    "scoreProfile": "default",
    "autoPull": true,
    "enabled": true,
    "syncStrategy": 360,
    "lastSyncedAt": null,
    "lastCommitHash": null,
    "entityCounts": {
      "customFormats": 0,
      "qualityProfiles": 0,
      "qualitySizes": 0,
      "naming": 0
    }
  }
}
```

Semantics:

- Returns `201` on success
- Returns `409` if a source with the same name or repository URL already exists
- Returns `422` for validation errors (invalid `arrType`, malformed URL)
- Returns `502` for retryable git/network errors during initial clone

### `GET /trash-guide/sources/:id`

Path params:

- `id` (required integer)

Returns the full source object.

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  http://localhost:5173/api/v1/trash-guide/sources/1 | jq
```

```json
{
  "source": {
    "id": 1,
    "name": "TRaSH Radarr",
    "repositoryUrl": "https://github.com/TRaSH-Guides/Guides",
    "branch": "master",
    "arrType": "radarr",
    "scoreProfile": "default",
    "autoPull": true,
    "enabled": true,
    "syncStrategy": 360,
    "lastSyncedAt": "2026-02-27T10:00:00Z",
    "lastCommitHash": "abc123def456",
    "entityCounts": {
      "customFormats": 150,
      "qualityProfiles": 12,
      "qualitySizes": 3,
      "naming": 2
    }
  }
}
```

Semantics:

- Returns `404` if the source does not exist

### `PUT /trash-guide/sources/:id`

Update a TRaSH guide source. At least one mutable field must be provided.

Path params:

- `id` (required integer)

Request fields (all optional, at least one required):

- `name` (string, case-insensitive unique)
- `repositoryUrl` (string)
- `branch` (string)
- `scoreProfile` (string)
- `autoPull` (boolean)
- `enabled` (boolean)
- `syncStrategy` (integer, sync interval in minutes, `0`–`525600`; `0` disables
  the schedule)

Note: `arrType` cannot be changed after creation.

```bash
curl -sS -X PUT \
  -H 'Content-Type: application/json' \
  -H 'X-Api-Key: <token>' \
  -d '{
    "scoreProfile": "anime",
    "syncStrategy": 720
  }' \
  http://localhost:5173/api/v1/trash-guide/sources/1 | jq
```

```json
{
  "source": {
    "id": 1,
    "name": "TRaSH Radarr",
    "repositoryUrl": "https://github.com/TRaSH-Guides/Guides",
    "branch": "master",
    "arrType": "radarr",
    "scoreProfile": "anime",
    "autoPull": true,
    "enabled": true,
    "syncStrategy": 720,
    "lastSyncedAt": "2026-02-27T10:00:00Z",
    "lastCommitHash": "abc123def456",
    "entityCounts": {
      "customFormats": 150,
      "qualityProfiles": 12,
      "qualitySizes": 3,
      "naming": 2
    }
  }
}
```

Semantics:

- Returns `200` on success
- Returns `400` if no mutable fields are provided or `arrType` change is
  attempted
- Returns `404` if the source does not exist
- Returns `409` if updated name or repository URL conflicts with another source
- Returns `422` for validation errors

### `DELETE /trash-guide/sources/:id`

Path params:

- `id` (required integer)

```bash
curl -sS -X DELETE \
  -H 'X-Api-Key: <token>' \
  http://localhost:5173/api/v1/trash-guide/sources/1
```

Semantics:

- Returns `204` with no body on success
- Returns `404` if the source does not exist

### `POST /trash-guide/sources/:id/sync`

Trigger a manual sync for a TRaSH guide source. No request body required.

Path params:

- `id` (required integer)

```bash
curl -sS -X POST \
  -H 'X-Api-Key: <token>' \
  http://localhost:5173/api/v1/trash-guide/sources/1/sync | jq
```

```json
{
  "success": true,
  "queued": true,
  "job": {
    "id": "trash-sync-1-1709035200",
    "type": "trash-guide-sync",
    "sourceId": 1,
    "status": "queued"
  }
}
```

Semantics:

- Returns `200` when sync job is queued
- Returns `404` if the source does not exist
- Returns `409` if a sync is already running for this source

### `GET /trash-guide/sources/:id/entities`

List cached entities imported from a TRaSH guide source.

Path params:

- `id` (required integer)

```bash
curl -sS \
  -H 'X-Api-Key: <token>' \
  http://localhost:5173/api/v1/trash-guide/sources/1/entities | jq
```

```json
{
  "sourceId": 1,
  "entities": {
    "customFormats": [
      { "name": "Repack/Proper", "trashId": "eb725d39...", "score": 5 },
      { "name": "x265 (HD)", "trashId": "dc98083d...", "score": -10000 }
    ],
    "qualityProfiles": [{ "name": "SQP-1 (2160p)", "trashId": "a3d12b45..." }],
    "qualitySizes": [{ "name": "Movie", "trashId": "c7e8f901..." }],
    "naming": [{ "name": "Radarr Recommended", "trashId": "f1a2b3c4..." }]
  }
}
```

Semantics:

- Returns `404` if the source does not exist

### TRaSH Guide Sources Error Reference

| Code | Cause                                                          |
| ---- | -------------------------------------------------------------- |
| 400  | Invalid request body, missing required fields, bad JSON        |
| 404  | Source ID does not exist                                       |
| 409  | Name or repository URL conflicts with existing source          |
| 409  | Sync already running for the requested source (on `/sync`)     |
| 422  | Validation error (invalid `arrType`, transform/schema failure) |
| 502  | Retryable git clone/pull or network error                      |

## Related

- Authentication details: `docs/api/authentication.md`
- Error semantics: `docs/api/errors.md`
