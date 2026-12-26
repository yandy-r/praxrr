# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Project Overview

Praxrr manages quality profiles, custom formats, and release profiles for Radarr/Sonarr. It syncs curated configuration databases (PCDs) into Arr instances. V2 is under active development (not production-ready).

## Tech Stack

- **Runtime:** Deno 2.x. The `FROM denoland/deno:X.Y.Z AS builder` tag in `Dockerfile` is the only place the
  version is pinned; workflows install it through `.github/actions/setup-deno` (`scripts/deno-version.sh`).
- **Web framework:** SvelteKit 3 (Vite + `@sveltejs/adapter-node`, compiled into one binary with
  `deno compile`), Svelte 5
- **Database:** SQLite (app DB via Kysely) + in-memory SQLite (PCD cache)
- **UI:** Tailwind CSS v4
- **Parser:** Go microservice (Go 1.26.12 toolchain, optional for CF/profile testing)
- **SCM:** Git (PCD repos + export flow)

## Commands

### Development

```bash
deno task dev              # Run parser + Vite dev server (port 6969)
deno task dev:noauth       # Dev server with AUTH=off
deno task dev:server       # Vite dev server only (no parser)
deno task dev:parser       # Parser service only (Go, port 5000)
```

### Build

```bash
deno task build            # Vite build + Deno compile (Linux x86_64)
deno task build:windows    # Vite build + Deno compile (Windows)
deno task preview          # Run built binary (port 6869)
```

### Lint & Type Check

```bash
deno task lint             # Prettier check + ESLint
deno task format           # Prettier write
deno task check            # Type check both server (deno check) and client (svelte-check)
deno task check:server     # Deno type check server code only
deno task check:client     # svelte-check client code only
```

### Tests

```bash
deno task test             # Run all unit tests
deno task test filters     # Run specific test by alias
deno task test upgrades    # Run test directory by alias
deno task test:watch       # Watch mode
deno task test:coverage    # All unit tests with coverage (dist/coverage/raw)
deno task coverage:check   # LCOV report + per-directory floors (scripts/coverage-floors.json)
deno task test:e2e         # Playwright e2e tests (requires running server)
deno task test:e2e:headed  # E2e with browser visible
deno task test:e2e:reset   # Reset e2e test state
```

`deno task test <target>` looks `<target>` up in the alias table in `scripts/test.ts` (for example `filters`,
`upgrades`, `jobs`, `resolvedConfig`, `security-posture`); the table is the source of truth. An unknown target is
used as a file or directory path, so `deno task test packages/praxrr-app/src/tests/pcd/graph` also works. Add an
alias only for a cross-directory group you run often.

CI runs `test:coverage` then `coverage:check`, which fails when a path drops below its line-coverage floor in
`scripts/coverage-floors.json`. Floors only ratchet upward: after raising coverage, run
`deno task coverage:check --update` and commit the new floors; never lower a floor to make CI pass.
`src/tests/db/migrationHarness.test.ts` applies every migration from zero (empty and seeded) and checks schema
invariants, so a new migration must be registered in `loadMigrations()` with a version matching its filename.

Shared test helpers live in `packages/praxrr-app/src/tests/helpers/` (in-memory PCD cache fixture, no-op logger, linkedom DOM for client utilities,
Arr instance and job records) and Playwright helpers in `packages/praxrr-app/src/tests/e2e/helpers/` (auth, quality
profiles, conflicts, entities). Import these instead of copying helpers into a test file.

### Docker

```bash
deno task docker:dev:build     # Build dev images (no cache)
deno task docker:dev:up        # Start parser (no watch) + build and run app with watch (watches app only)
deno task docker:dev:down      # Stop dev containers
deno task docker:arr:up        # Start local Radarr/Sonarr/Lidarr for testing
deno task docker:arr:down      # Stop local Arr containers
deno task docker:dev:up:with-arr   # Dev stack plus Arr profile
```

### Code Generation

```bash
deno task generate:api-types   # OpenAPI -> TypeScript types (packages/praxrr-app/src/lib/api/v1.d.ts)
deno task generate:pcd-types   # PCD schema -> TypeScript types (packages/praxrr-app/src/lib/shared/pcd/types.ts)
```

## Architecture

### Path Aliases

Package subpath imports (SvelteKit 3 replaced `$lib` and `config.alias` with them). They are
defined in the `imports` field of `packages/praxrr-app/package.json`, mirrored in the repo-root
`package.json` (SvelteKit's generated `proxy+*.server.ts` type files live under repo-root
`dist/.svelte-kit`) and in the `imports` maps of the root and `packages/praxrr-app` `deno.json`.
Keep all four in sync. Imports include the file extension (`#lib/foo.ts`, `#ui/x/Y.svelte`).

| Alias             | Path                                                        |
| ----------------- | ----------------------------------------------------------- |
| `#lib/`           | `packages/praxrr-app/src/lib/`                              |
| `#api/`           | `packages/praxrr-app/src/lib/api/`                          |
| `#config`         | `packages/praxrr-app/src/lib/server/utils/config/config.ts` |
| `#logger/`        | `packages/praxrr-app/src/lib/server/utils/logger/`          |
| `#shared/`        | `packages/praxrr-app/src/lib/shared/`                       |
| `#stores/`        | `packages/praxrr-app/src/lib/client/stores/`                |
| `#ui/`            | `packages/praxrr-app/src/lib/client/ui/`                    |
| `#assets/`        | `packages/praxrr-app/src/lib/client/assets/`                |
| `#alerts/`        | `packages/praxrr-app/src/lib/client/alerts/`                |
| `#server/`        | `packages/praxrr-app/src/lib/server/`                       |
| `#trashguide/`    | `packages/praxrr-app/src/lib/server/trashguide/`            |
| `#db/`            | `packages/praxrr-app/src/lib/server/db/`                    |
| `#pcd/`           | `packages/praxrr-app/src/lib/server/pcd/`                   |
| `#jobs/`          | `packages/praxrr-app/src/lib/server/jobs/`                  |
| `#arr/`           | `packages/praxrr-app/src/lib/server/utils/arr/`             |
| `#sync/`          | `packages/praxrr-app/src/lib/server/sync/`                  |
| `#auth/`          | `packages/praxrr-app/src/lib/server/utils/auth/`            |
| `#notifications/` | `packages/praxrr-app/src/lib/server/notifications/`         |
| `#cache/`         | `packages/praxrr-app/src/lib/server/utils/cache/`           |
| `#http/`          | `packages/praxrr-app/src/lib/server/utils/http/`            |
| `#utils/`         | `packages/praxrr-app/src/lib/server/utils/`                 |

### Server-Side Layout

- `packages/praxrr-app/src/lib/server/pcd/` - PCD system: ops compiler, cache, writer, entity CRUD
- `packages/praxrr-app/src/lib/server/db/` - App DB: schema, migrations, queries
- `packages/praxrr-app/src/lib/server/sync/` - Sync pipeline to Arr instances
- `packages/praxrr-app/src/lib/server/jobs/` - Job queue, dispatcher, handlers
- `packages/praxrr-app/src/lib/server/upgrades/` - Upgrade engine for automated searches
- `packages/praxrr-app/src/lib/server/rename/` - Rename processor
- `packages/praxrr-app/src/lib/server/notifications/` - Notification manager + notifiers
- `packages/praxrr-app/src/lib/server/utils/` - HTTP client, Arr clients, auth, config, logger, git, TMDB

### Client-Side Layout

- `packages/praxrr-app/src/lib/client/ui/` - Reusable Svelte components (buttons, forms, tables, modals, navigation)
- `packages/praxrr-app/src/lib/client/stores/` - Svelte stores
- `packages/praxrr-app/src/lib/client/alerts/` - Global alert system
- `packages/praxrr-app/src/lib/client/utils/` - Client helpers

### Shared

- `packages/praxrr-app/src/lib/shared/` - Types and utilities shared between server and client

### Routes

- `packages/praxrr-app/src/routes/api/v1/**` - API v1 endpoints (all new API work goes here)
- `packages/praxrr-app/src/routes/{feature}/**` - Feature pages (custom-formats, quality-profiles, databases, etc.)
- `packages/praxrr-app/src/routes/auth/**` - Authentication routes
- `packages/praxrr-app/src/routes/settings/**` - Settings pages

### Services

- `packages/praxrr-parser/cmd/praxrr-parser/` - Go parser process entry point and lifecycle
- `packages/praxrr-parser/internal/httpserver/` - five-route HTTP adapter (`/health`, `/parse`, `/parse/batch`, `/match`, `/match/batch`)
- `packages/praxrr-parser/internal/contract/` - JSON request/response wire contract
- `packages/praxrr-parser/internal/parser/` - release parsing, .NET-compatible regex matching, limits, and bounded workers
- `packages/praxrr-parser/testdata/golden/` - captured legacy-oracle parity corpus and measured limits

## Key Concepts

### PCD (Praxrr Config Database)

Configuration is stored as append-only **ops** in `pcd_ops`. Base ops are derived from YAML entity
imports during runtime ingestion and compiled to SQL before persistence. Two layers exist:

- **Base ops**: published canonical state (from repo)
- **User ops**: local overrides that persist across syncs
- SQL schema and tweak inputs remain file-based in `deps/schema/ops` and repo `tweaks/`; they are not the
  YAML base-data ingestion path.

Writer pipeline: Kysely query -> SQL compile -> validate against cache -> write to `pcd_ops` -> recompile cache.

Updates/deletes use **value guards** (old-value checks) to detect upstream changes.

### App Database

SQLite file (`praxrr.db`) managed by `DatabaseManager` in `#db/db.ts`. Schema changes are done via migrations in `packages/praxrr-app/src/lib/server/db/migrations/*.ts`. WAL mode, foreign keys enforced.

### Startup Sequence

`packages/praxrr-app/src/hooks.server.ts`: config.init() -> db.initialize() -> runMigrations() -> logSettings.load() -> pcdManager.initialize() -> initializeJobs() -> auth middleware.

## Conventions

- **Svelte 5 without runes.** Components use the legacy API: props via `export let`, reactive statements via `$:`, event handlers via `on:click` directives. Do not add `$state`/`$derived`/`$props`.
- **Alerts for user feedback.** Use `alertStore.add(type, message)`.
- **Dirty tracking.** Use the dirty store to block saves + warn on navigation.
- **Routes over modals.** Only use modals for confirmations or rare one-off forms.
- **API namespace.** All new API work under `/api/v1/*`; legacy routes are migration targets.
- **Contract-first API.** Define OpenAPI spec first, generate types, then implement.
- **Conventional commits.** `feat|fix|docs|refactor|perf|test|build|ci|chore|style(scope): …`. Use `docs(internal): …` for files under `docs/internal` (shipped-feature plans are archived in `docs/internal/archive/plans`).
- **Formatting.** Prettier (`.prettierrc`): 2-space indent, single quotes, semicolons, `trailingComma: es5`, 120-char print width (Markdown: 80). Plugins: prettier-plugin-svelte, prettier-plugin-tailwindcss. `deno task format` writes; `deno task lint` checks.
- **Entity names.** Case-insensitive uniqueness enforced on create/rename for all PCD entities.
- **Parser contract fidelity.** Preserve the five parser routes and their exact JSON/status behavior. User-supplied patterns continue to use .NET-compatible regex syntax through `regexp2`; do not replace them with Go `regexp` or silently narrow accepted syntax.
- **Parser cache safety.** Treat the `/health` version as a behavior version. Parsed-release and pattern-match caches must stay namespaced by it so upgrades and rollbacks cannot reuse incompatible results.
- **Parser parity evidence.** Parser behavior changes require the golden corpus and differential/parity tests under `packages/praxrr-parser/internal/parity/`; keep request, regex, worker, and timeout limits finite.
- **Optional parser degradation.** The main app must remain available when the parser is absent or unhealthy. Parser-dependent entity testing reports `parserAvailable: false` and skips matching rather than failing app startup.
- **Template-required issue/PR creation.** Every `gh issue create` must use a template from `.github/ISSUE_TEMPLATE/`, and every `gh pr create` must use the repository PR template once it exists (or a `--body-file` derived from it). Do not create freeform issues or PR bodies.
- **Missing template handling.** If a matching issue or PR template is missing or unclear, stop and ask for direction before creating it.
- **PR body updates.** Use `gh pr create/edit --body-file <file>` rather than inline `--body`; if `gh pr edit` fails with GraphQL `projectCards` deprecation errors, patch the PR via `gh api -X PATCH repos/<owner>/<repo>/pulls/<number> -f body=...`.
- **PR linking.** Follow `.github/PULL_REQUEST_TEMPLATE.md`, link `Closes #…`, and include an Evidence section (see the PR template) in every PR.
- **Secrets.** Never commit `.env`, `.env.encrypted`, `.env.keys`, secrets, or tokens.
- **TypeScript.** Strict typing; prefer `unknown` over `any`; validate inputs at boundaries and fail fast with typed errors.
- **Modularity.** Small cohesive units, DRY, composition over inheritance, single responsibility. Keep files around 500 lines (soft cap); split meaningful overruns into smaller modules.
- **Worktrees.** Prefer a git worktree for non-trivial changes; the main checkout is fine for one-liners.
- **Tooling.** Run tooling through `deno task …`, not npm.

### Cross-Arr Semantic Validation Policy

This rule applies to all future enhancements, features, and bug fixes.

- Do not assume Sonarr, Radarr, Lidarr, or other Arr apps share identical domain semantics, even when API shapes look similar.
- Validate behavior per target `arr_type` before reusing handlers, payload parsing, sync logic, or field mappings.
- Keep domain terms, validation rules, and contracts Arr-specific; do not introduce cross-Arr naming shortcuts without parity proof.
- Fail fast on missing, ambiguous, or inferred cross-Arr mappings during implementation, import/export, and migration paths.

Checklist (required for Arr-touching changes):

- [ ] API semantics verified per Arr app involved.
- [ ] Schema/field mappings validated per Arr app involved.
- [ ] Read/write/sync dispatch resolves by explicit `arr_type` (no implicit sibling fallback).
- [ ] Migration/import/export mappings are defined per Arr app and fail-fast on ambiguity.

### Portable Contract Fidelity (Required)

- OpenAPI portable schemas, runtime validators, and entity payload handlers must stay in lockstep.
- Do not document portable fields that current runtime rejects for that `arr_type`.
- Preserve exact config-name identifiers used for sync lookup keys; reject empty values, but do not trim persisted names.
- For scoped rename propagation tests, verify exact `instance_id` targets in addition to update counts.
- For transitional shared-table contracts (for example Sonarr-backed Lidarr entities), define table identifiers once in a shared constants module and reuse across read/create/update/delete paths to prevent silent contract drift between files.

### Arr Cutover Guardrails (Required)

- After promoting an Arr entity family to first-class tables, remove legacy sibling-app fallback paths immediately in route/read/write/sync resolution.
- When introducing built-in PCD base-op migrations, also register them in `packages/praxrr-app/src/lib/server/pcd/ops/seedBuiltInBaseOps.ts` so newly initialized databases receive them without rerunning migrations.
- For Arr-specific default templates, update both runtime form defaults and migration/backfill ops in the same change to avoid mixed legacy/native defaults.
- For Arr-scoped quality profile UI filtering, do not rely on `quality_profile_custom_formats.arr_type` alone because legacy or shared `arr_type='all'` scores can make incompatible profiles appear valid; enforce app compatibility from enabled quality names mapped via `quality_api_mappings` for the target `arr_type`.
- For Arr-scoped quality profile compatibility, do not require `enabled=1` quality rows; profiles with all qualities disabled (or transitional defaults) must still be considered against app-compatible quality names, otherwise valid profiles can disappear from sync selection UI.

### Local-Path Source Guardrails (Required)

- Do not assume a local-path PCD source clone is a Git repository; local-path sources may intentionally contain entities/ops without `.git`.
- Any Git-dependent API surface (for example `/api/v1/pcd/{databaseId}/changes` and `/api/v1/pcd/{databaseId}/commits`) must degrade gracefully for non-Git local-path sources and must not return 500 for this case.
- In `importBaseOps`, refresh `last_seen_in_repo_at` on matching published repo base ops before cache/entity-existence short-circuits; never allow ordering that can orphan all repo base ops on a no-op import pass.

## Verification

Run `deno task test`, `deno task lint`, and `deno task check` before marking work complete.

## Environment Variables

Key variables for development: `APP_BASE_PATH` (default `./dist/dev` in dev), `PORT` (default 6969 in dev, 6868 in prod), `AUTH` (`on`|`local`|`off`|`oidc`), `PARSER_HOST`/`PARSER_PORT` (parser service location), `PRAXRR_COOKIE_SECURE` (`auto`|`on`|`off`, default `auto`).

`PRAXRR_COOKIE_SECURE` controls the session cookie `Secure` flag: `auto` (default) marks it `Secure` only when the observed request transport is direct HTTPS or a proxy reporting `X-Forwarded-Proto: https`; `on` always marks it `Secure` (HTTPS-only deployments, including a TLS-terminating proxy that omits `X-Forwarded-Proto`); `off` never marks it `Secure` (plain-http LAN / dev escape hatch). Invalid or empty values fall back to `auto`.

The Phase-1 WASM plugin-system foundation (issue #35) is gated by a DB-backed UI **Enable plugins** control (default **off**, under Apps → Plugins / Settings → Plugins). When off, the plugin host is a hard no-op. Legacy `PLUGINS_ENABLED` is seed-only on upgrade (non-throwing) and is no longer the operator master switch. `PLUGINS_DIR` (default `<APP_BASE_PATH>/plugins`) is the directory scanned for `praxrr.plugin.json` manifests when plugins are enabled; it is never auto-created. The foundation ships the stable plugin contract, capability model, and registry only — no WASM runtime executes yet (the executor seam throws `wasm runtime not yet available`).

### Build artifact location policy

- Keep application runtime/build artifacts under the repo root `dist/` directory.
- `APP_BASE_PATH` is set explicitly by task scripts/dev launcher to `<repo-root>/dist/...` (no `../dist` outputs).
- `/dist` remains gitignored and is treated as ephemeral build output.
- Run `deno task check:dist-paths` if you want a fast guardrail that validates:
  - no sibling `../dist` output.
  - no legacy `../../dist`/`./dist` configuration paths.
  - `dist/dev` and `dist/test` overrides are resolved from repo-root context.

### Monorepo and PCD Contract Notes

Praxrr now runs as a monorepo workspace with app runtime in `packages/praxrr-app/` plus package members:

- `packages/praxrr-api`
- `packages/praxrr-db`
- `packages/praxrr-schema`

Runtime Arr sync and PCD compilation stay in the root app; `praxrr-db`/`praxrr-schema` provide local package artifacts
and mirrored external distribution.

### Default PCD Repository Variables

- `PRAXRR_DEFAULT_DB_URL` configures the default PCD repository used for first-run auto-link.
- `PRAXRR_DEFAULT_DB_URL` also accepts local filesystem paths (or `file://` paths) for development.
- Unset default resolves to `https://github.com/yandy-r/praxrr-db`.
- Explicitly set to empty string to disable default auto-linking.
- `PRAXRR_DEFAULT_DB_BRANCH` defaults to `main`.
- `PRAXRR_DEFAULT_DB_NAME` defaults to `Praxrr-DB`.
- `PRAXRR_SCHEMA_REF` optionally overrides schema dependency ref resolution using either a tag or branch name.
- `PRAXRR_SCHEMA_LOCAL_PATH` optionally overrides schema dependency resolution to use a local folder containing `ops/` + `pcd.json` for development.
- `PRAXRR_DEFAULT_DB_TOKEN`, `PRAXRR_DEFAULT_DB_GIT_USERNAME`, and `PRAXRR_DEFAULT_DB_GIT_EMAIL` remain supported.

### Empty URL Behavior

- `PRAXRR_DEFAULT_DB_URL=""` disables startup auto-link by design.
- Empty value is treated as an intentional opt-out; do not replace with fallback URLs in runtime logic.
- Startup flow should continue to mark setup state without auto-retry as part of existing behavior.

### Schema Source Precedence

- `generate:pcd-types` resolves schema via `scripts/generate-pcd-types.ts` with strict local-first precedence:
  - Explicit `--local=<path>` path first.
  - Default local path `packages/praxrr-schema/ops/0.schema.sql` second.
  - Remote fetch only when `--remote` mode is explicitly requested.
  - Missing local schema should fail hard and block generation.

### Mirror Governance

- `packages/praxrr-db` and `packages/praxrr-schema` are mirrored to their respective repos via subtree publish workflows.
- Cross-repo pushes target `yandy-r/praxrr-db` and `yandy-r/praxrr-schema` only; contributors should treat these as mirrors of monorepo source.
- For package/API/PCD contract changes, update all affected workspace members in the same change set and document schema/operator compatibility implications.
- Run contract compatibility checks and type generation before publish-related follow-ups.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:

- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

## Branching & releases

[`RELEASING.md`](RELEASING.md) is the source of truth for branches and releases. Branch
off `main` and PR back into it; every release is tagged from `main`. Never merge one
long-lived branch into another to sync it.
