# praxrr Documentation

Welcome to the praxrr documentation for Arr-family workflows and implementation details.

## Quick Links

- [Architecture Overview](architecture/overview.md)
- [API Reference](api/README.md)
- [Feature Guides](features/README.md)
- [Plugin Management](features/plugin-management.md)

## Documentation Map

A hand-maintained index of the `docs/` tree. Update it when you add, move or
delete a top-level doc or folder.

### Start here

- [Praxrr Architecture](ARCHITECTURE.md): high-level system overview.
- [Development](DEVELOPMENT.md): local setup, tasks and tooling.
- [Contributing to Praxrr](CONTRIBUTING.md): workflow and conventions.

### Reference

- [api/](api/README.md): API v1 docs.
  - [API Reference (`/api/v1`)](https://docs.praxrr.dev/api/) (rendered from `api/v1/openapi.yaml`)
  - [Authentication](api/authentication.md)
  - [Error Semantics](api/errors.md)
  - `api/v1/`: OpenAPI source (`openapi.yaml`, `paths/`, `schemas/`).
- [architecture/](architecture/overview.md): system design.
  - [Overview](architecture/overview.md)
  - [Components](architecture/components.md)
  - [Data Flow](architecture/data-flow.md)
  - [Plugin System](architecture/plugins.md)
- [features/](features/README.md): feature guides.
  - [Command Palette](features/command-palette.md)
  - [Entity Testing](features/entity-testing.md)
  - [Link, Bridge, Sync](features/link-bridge-sync.md)
  - [Local Overrides](features/local-overrides.md)
  - [Plugin Management](features/plugin-management.md)
  - [Portable Import/Export](features/portable-import-export.md)
  - [Progressive Disclosure](features/progressive-disclosure.md)
  - [TRaSH Guide Sync](features/trash-guide-sync.md)

### Docs site

- `site/`: source for the published documentation site (Astro). User-facing
  pages live in `site/src/content/docs/`.

### Internal and historical

- `internal/`: design notes, plans and investigation write-ups for in-progress
  or recent work.
- [internal/archive/](internal/archive/README.md): plans for shipped features,
  kept for history and not maintained.
- `ideas/`: early ideas that are not planned yet, such as
  [Adaptive Backoff](ideas/adaptive-backoff.md).
