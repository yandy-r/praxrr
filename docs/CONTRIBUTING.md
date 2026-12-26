# Contributing to Praxrr

Use this page as the contributor quickstart, then jump to linked guides for deeper details.

## Setup

Prerequisites:

- Git
- Deno 2.x
- Go 1.26.12 (optional, only for parser development; pinned in `mise.toml`)

```bash
git clone https://github.com/yandy-r/praxrr.git
cd praxrr
deno task dev
```

## Usage

- `deno task dev` - run app + parser locally.
- `deno task dev:server` - run app server only.
- `deno task dev:parser` - run only the Go parser on loopback port 5000.
- `deno task lint` - run formatting and lint checks.
- `deno task check` - run type checks (`svelte-check` + server checks).
- `deno task test` - run Deno test suites.
- `deno task test:e2e` - run Playwright end-to-end tests.
- `bash scripts/stats.sh` - optional module-level code stats.

### Parser changes

The optional parser's source of truth is
[`packages/praxrr-parser/README.md`](../packages/praxrr-parser/README.md). It defines the private
five-route contract, .NET-compatible regex semantics, finite limits, logging rules, behavior/cache
versioning, immutable fixtures, deployment, and rollback identifiers.

Install the pinned toolchain and run the focused checks:

```bash
mise install
cd packages/praxrr-parser
gofmt -d .
go mod tidy -diff
go mod verify
go vet ./...
go test ./...
go test -race ./...
```

Before submitting a parser or parser-consumer change, run the repository gate from the root:

```bash
./scripts/check-parser-go.sh
```

The retired C# service is historical compatibility evidence, not a development prerequisite. Its
114 captured responses and exact runtime provenance are immutable. Validate them offline with
`deno run --allow-read scripts/capture-parser-goldens.ts --validate`; never derive expected output
from the Go implementation. See the parser guide before proposing a fixture or behavior-version
change.

### Dependency changes

CI (`lint-lockfile`) fails when `deno.lock` is out of sync with `package.json` or `deno.json`. After
changing a dependency, run `deno install --lockfile-only` and commit `deno.lock`.

Dependabot does not update `deno.lock`, so its npm PRs fail this check at first. To regenerate the
lockfile, mark the PR as draft and then ready for review from your own account:

```bash
gh pr ready <number> --undo && gh pr ready <number>
```

The lint autofix workflow then pushes the synced `deno.lock` to the PR branch. It cannot push from a
run that Dependabot itself triggered, because those runs get no Actions secrets. If the autofix run
fails, for example because `npm ci` cannot install the bump, check out the PR and commit the lockfile
by hand.

## Conventions

- **Svelte 5, no runes.** Use `onclick`, no `$state` / `$derived`.
- **Alerts for feedback.** Use `alertStore.add(type, message)`.
- **Dirty tracking.** Use the dirty store to block saves + warn on navigation.
- **Routes > modals.** Only use modals for confirmations or rare one‑off forms.
- **API:** extend `/api/v1/*` only; legacy routes are migration targets.

## Navigation

- [Project README](../README.md) - product overview and runtime setup.
- [Architecture Overview](architecture/overview.md) - module boundaries, data flow, and PCD context (see also [components](architecture/components.md) and [data flow](architecture/data-flow.md)).
- [Development Guide](DEVELOPMENT.md) - branching, release channels, and versioning.
- [OpenAPI Source](api/v1/openapi.yaml) - canonical `/api/v1` API contract.
- [Archived Plans](internal/archive/plans/) - planning docs for shipped features, kept for history. New internal design docs go in [internal/](internal/).

## PRs

Keep changes focused. Update docs when behavior changes.
