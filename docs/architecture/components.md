# Architecture Components

## Component Map

```mermaid
flowchart TB
    Startup[Startup / Hooks] --> DB[Database + Migrations]
    Startup --> PCD[PCD Manager]
    Startup --> Jobs[Job Queue]
    Startup --> ParserSpawn[Optional Parser Auto-Spawn]

    API[API Route Handlers] --> PCD
    API --> Sync[Sync Processor + Section Registry]
    API --> Jobs
    API --> ParserClient[Parser Client]
    ParserClient --> ParserCache[Behavior-Versioned SQLite Caches]
    ParserClient --> ParserHTTP[Go HTTP Adapter]
    ParserHTTP --> ParserContract[JSON Contract]
    ParserHTTP --> ParserCore[Domain Parser + Matcher]
    ParserCore --> ParserCorpus[Golden Corpus + Parity Gates]

    PCD --> PCDOps[PCD Ops Loader + Writer]
    PCD --> PCDCompiler[PCD Compiler + Cache]
    PCD --> Git[Git + Dependency Sync]

    Sync --> ArrClient[Arr Instance Client Factory]
    ArrClient --> ArrApps[Arr media-management apps]

    Jobs --> JobHandlers[arr.sync / pcd.sync handlers]
    JobHandlers --> Sync
    JobHandlers --> PCD
```

## 1) Startup and Runtime Wiring

Responsibilities:

- Initialize config, DB, migrations, cache, auth/session middleware, and job scheduling.
- Validate encryption key material before services needing Arr credentials.
- Optionally auto-spawn parser service in standalone runtime mode.
- Continue serving when the optional parser cannot start; parser-dependent
  routes expose an unavailable state instead of failing app startup.

Key references:

- `packages/praxrr-app/src/hooks.server.ts`
- `packages/praxrr-app/src/lib/server/db/db.ts`
- `packages/praxrr-app/src/lib/server/db/migrations.ts`
- `packages/praxrr-app/src/lib/server/jobs/init.ts`
- `packages/praxrr-app/src/lib/server/utils/parser/spawn.ts`

## 2) API Route Layer

Responsibilities:

- Expose `/api/v1` route handlers for Arr library/releases, health checks, PCD import/export, and entity-testing.
- Perform request-level validation and map requests to PCD/sync/parser services.

Key references:

- `packages/praxrr-app/src/routes/api/v1/arr/library/+server.ts`
- `packages/praxrr-app/src/routes/api/v1/arr/releases/+server.ts`
- `packages/praxrr-app/src/routes/api/v1/pcd/import/+server.ts`
- `packages/praxrr-app/src/routes/api/v1/pcd/export/+server.ts`
- `packages/praxrr-app/src/routes/api/v1/entity-testing/evaluate/+server.ts`
- `packages/praxrr-app/src/routes/api/v1/health/+server.ts`

## 3) PCD Lifecycle Components

Responsibilities:

- Link/sync database repositories, import base ops, seed built-in ops, and compile runtime cache.
- Load layered operations in order: schema -> base -> tweaks -> user.
- Write validated operations into DB-first ops storage.

Key references:

- `packages/praxrr-app/src/lib/server/pcd/core/manager.ts`
- `packages/praxrr-app/src/lib/server/pcd/ops/loadOps.ts`
- `packages/praxrr-app/src/lib/server/pcd/ops/writer.ts`
- `packages/praxrr-app/src/lib/server/pcd/database/compiler.ts`
- `packages/praxrr-app/src/lib/shared/pcd/portable.ts`

## 4) Sync Components

Responsibilities:

- Schedule-trigger and event-trigger sync processing.
- Dispatch per-instance section syncs through registry handlers.
- Enforce Arr-specific section support and mapping semantics.

Key references:

- `packages/praxrr-app/src/lib/server/sync/processor.ts`
- `packages/praxrr-app/src/lib/server/sync/mappings.ts`
- `packages/praxrr-app/src/lib/server/sync/registry.ts`
- `packages/praxrr-app/src/lib/server/sync/qualityProfiles/handler.ts`
- `packages/praxrr-app/src/lib/server/sync/metadataProfiles/handler.ts`

## 5) Job Queue Components

Responsibilities:

- Persist, dispatch, and reschedule queued work.
- Execute specific handlers for Arr sync and PCD sync.
- Bridge schedule and event-based work into sync/PCD systems.

Key references:

- `packages/praxrr-app/src/lib/server/jobs/dispatcher.ts`
- `packages/praxrr-app/src/lib/server/jobs/queueService.ts`
- `packages/praxrr-app/src/lib/server/jobs/handlers/arrSync.ts`
- `packages/praxrr-app/src/lib/server/jobs/handlers/pcdSync.ts`

## 6) Arr and Parser Integration Components

Responsibilities:

- Persist Arr API keys encrypted at rest in `arr_instance_credentials` (AES-GCM `ciphertext`,
  12-byte `nonce`, `key_version`, and HMAC `fingerprint`), with `arr_instances.api_key`
  write-blocked by database triggers and `api_key_fingerprint` stored on `arr_instances`.
- Validate master key material fail-fast at startup before DB migrations; decrypt credentials
  just-in-time in memory via `getArrInstanceClient()` / `getArrInstanceReviewClient()`. Plaintext
  keys are never logged and are omitted from standard API/page payloads; the `revealApiKey` form
  action in `packages/praxrr-app/src/routes/arr/[id]/settings/+page.server.ts` returns a decrypted
  key only on explicit user reveal in the Arr instance edit form.
- Parse and pattern-match release titles through the app parser client.
- Namespace SQLite parse/match caches by the parser behavior version.
- Serve the exact five-route contract through the Go HTTP adapter and domain
  parser while retaining .NET-compatible regex syntax with finite limits.
- Prove compatibility through the captured golden corpus and parity gates.

Key references:

- `packages/praxrr-app/src/lib/server/utils/encryption/arr-credentials.ts`
- `packages/praxrr-app/src/lib/server/utils/encryption/keys.ts`
- `packages/praxrr-app/src/lib/server/utils/arr/arrInstanceClients.ts`
- `packages/praxrr-app/src/lib/server/utils/arr/parser/index.ts`
- `packages/praxrr-app/src/lib/server/db/queries/parsedReleaseCache.ts`
- `packages/praxrr-app/src/lib/server/db/queries/patternMatchCache.ts`
- `packages/praxrr-parser/cmd/praxrr-parser/main.go`
- `packages/praxrr-parser/internal/httpserver/handler.go`
- `packages/praxrr-parser/internal/contract/`
- `packages/praxrr-parser/internal/parser/`
- `packages/praxrr-parser/testdata/golden/`

## 7) Rename and Upgrade Processors

Responsibilities:

- **Rename (`arr.rename`):** scan Radarr and Sonarr libraries, exclude items matching the
  configured ignore tag, request rename previews, and in live mode issue rename commands plus
  optional folder renames and refreshes. Folder renames are batched by exact parent folder
  (`rename/folderGroups.ts`) so neither Sonarr nor Radarr relocates items across sibling or
  nested roots; items without a resolvable parent folder are skipped and recorded in errors.
  Settings live in `arr_rename_settings` and run logs in `rename_runs`.
- **Upgrades (`arr.upgrade`):** run scheduled Radarr automated searches against per-instance
  `upgrade_configs`, normalizing library items, evaluating filter rules and backoff gates
  (a round-robin run passes over backed-off filters to the next eligible one),
  applying `praxrr-{filter}` cooldown tags until the pool resets, tracking in-memory dry-run
  exclusions (TTL), and persisting run history in `upgrade_runs`.

Key references:

- `packages/praxrr-app/src/lib/server/rename/processor.ts`
- `packages/praxrr-app/src/lib/server/rename/folderGroups.ts`
- `packages/praxrr-app/src/lib/server/rename/logger.ts`
- `packages/praxrr-app/src/lib/server/upgrades/processor.ts`
- `packages/praxrr-app/src/lib/server/upgrades/cooldown.ts`
- `packages/praxrr-app/src/lib/server/upgrades/normalize.ts`
- `packages/praxrr-app/src/lib/server/db/queries/arrRenameSettings.ts`
- `packages/praxrr-app/src/lib/server/db/queries/renameRuns.ts`
- `packages/praxrr-app/src/lib/server/db/queries/upgradeConfigs.ts`
- `packages/praxrr-app/src/lib/server/db/queries/upgradeRuns.ts`

## 8) Navigation Shell and Shared Utilities

Responsibilities:

- **Navigation shell contract:** `routes/+layout.server.ts` delegates to `resolveRootLayoutData()`
  (`navigation/layoutData.ts`), which builds a single server-resolved `navShell` via
  `resolveNavShell()` and `attachNavBadges()` for authenticated and auth-bypass requests outside
  `/auth/*` (auth pages and unauthenticated requests return `{ version }` only; auth-bypass drops
  `/auth/logout`). `PageNav` (desktop sidebar) and `BottomNav` (mobile bar, preserving
  `always`/`medium`/`low` visibility priorities) consume `data.navShell` directly, with Arr
  capability filtering sourced from `#shared/arr/capabilities.ts`.
- **Sanitized Markdown:** `#shared/markdown/markdown.ts` (`parseMarkdown`,
  `parseMarkdownInline`, `sanitizeHtml`, re-exported by `lib/server/utils/markdown/markdown.ts`)
  is the single module importing `marked` alongside the allowlist `xss` sanitizer for both server
  and client rendering.
- **Shared HTTP & optional AI clients:** `BaseHttpClient` (`utils/http/client.ts`) provides
  timeouts, retries/backoff, and standardized `HttpError` handling extended by Arr, parser, TMDB,
  and the optional settings-gated OpenAI-compatible commit-message client (`utils/ai/client.ts`).

Key references:

- `packages/praxrr-app/src/routes/+layout.server.ts`
- `packages/praxrr-app/src/lib/server/navigation/layoutData.ts`
- `packages/praxrr-app/src/lib/server/navigation/resolver.ts`
- `packages/praxrr-app/src/lib/server/navigation/badges.ts`
- `packages/praxrr-app/src/lib/shared/arr/capabilities.ts`
- `packages/praxrr-app/src/lib/shared/markdown/markdown.ts`
- `packages/praxrr-app/src/lib/server/utils/http/client.ts`
- `packages/praxrr-app/src/lib/server/utils/ai/client.ts`

## 9) Supporting Packages

Responsibilities:

- Publish API contracts as reusable OpenAPI/types package.
- Provide schema/content ops consumed by PCD workflows.

Key references:

- `packages/praxrr-api/mod.ts`
- `packages/praxrr-api/openapi.json`
- `packages/praxrr-schema/ops/0.schema.sql`
- `packages/praxrr-db/entities/`
