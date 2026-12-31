# Manifest Specification (`pcd.json`)

This document describes what the Praxrr app actually does with a `pcd.json`
manifest today. It is not a design for a future manifest system: where the app
does not implement a behaviour, this document says so instead of describing it
as current behaviour.

The implementation is `validateManifest`, `readManifest` and `loadManifest` in
`packages/praxrr-app/src/lib/server/pcd/manifest/manifest.ts`, plus dependency
handling in `packages/praxrr-app/src/lib/server/pcd/git/dependencies.ts`.
Repo-level checks for the two manifests in this monorepo live in
`scripts/compat-check.ts` and are separate from app runtime validation.

## When the manifest is read

- Linking a database clones the repository, then calls `loadManifest`
  (read + `validateManifest`). An invalid manifest fails the link.
- Dependency processing and startup validation call `loadManifest` again
  for the database and validate installed dependencies as described under
  [What dependency processing does](#what-dependency-processing-does). Sync
  is narrower: an installed dependency already at its required ref is
  skipped without re-validating its manifest.
- The database config page reads the manifest with `readManifest`, which only
  parses JSON and does not validate, and validates on save via
  `validateManifest` before writing.
- `readManifest` fails with `pcd.json not found in repository` when the file
  is missing and `pcd.json contains invalid JSON` when it does not parse.

Manifest validation runs before dependency cloning for that database. It does
not gate a Praxrr-version check, semver parsing, or arr-type filtering: none
of those exist in the app runtime (see below).

## Field reference

| Field                    | Type              | Required by `validateManifest` | App validation today                                                                   |
| ------------------------ | ----------------- | ------------------------------ | -------------------------------------------------------------------------------------- |
| `name`                   | `string`          | Yes                            | Non-empty string only. No format, length, uniqueness or reserved-name check.           |
| `version`                | `string`          | Yes                            | Non-empty string only. No semver parsing; `v1.0.0` and `1.0` are accepted.             |
| `description`            | `string`          | Yes                            | Non-empty string only. A whitespace-only string is accepted.                           |
| `dependencies`           | `object`          | No                             | Optional for every PCD. See [Dependencies](#dependencies).                             |
| `praxrr`                 | `object`          | Yes                            | Must be an object with a non-empty string `minimum_version`.                           |
| `praxrr.minimum_version` | `string`          | Yes                            | Non-empty string only. The app does not compare it with the running Praxrr version.    |
| `arr_types`              | `array of string` | No                             | If present, each entry must be one of the six values listed below. Nothing else.       |
| `authors`                | `array of object` | No                             | If present, each author must be an object with a non-empty string `name`.              |
| `license`                | `string`          | No                             | Not validated. Any value, or none, is accepted.                                        |
| `repository`             | `string`          | No                             | Not validated. Any value, or none, is accepted.                                        |
| `tags`                   | `array of string` | No                             | If present, each tag must be a string. No case, duplicate or count check.              |
| `links`                  | `object`          | No                             | Not validated. `homepage`, `documentation` and `issues` are the typed keys, unchecked. |

Unknown top-level fields and unknown `praxrr` sub-fields are ignored. There
are no defaults applied by validation: an omitted optional field stays absent.

Two real manifests show the accepted range of values:

- `packages/praxrr-schema/pcd.json` uses `"name": "schema"`.
- `packages/praxrr-db/pcd.json` uses `"name": "Praxrr Database"`, with spaces
  and capitals. That manifest passes `validateManifest`, which is why this
  document does not claim a lowercase-hyphen name format.

## Required fields in detail

### `name`, `version`, `description`

Each must be a string and non-empty (`typeof` check plus truthiness). The
error is `Manifest missing required field: <field>`. No other constraint is
enforced, so authors should still pick a stable, descriptive `name` and a
semver-shaped `version` for their own release hygiene, but the app will not
reject a manifest that does not.

`version` is used as an opaque string in the app. One exception is dependency
state detection for a legacy dependency without its own `.git`: the installed
`pcd.json` `version` string is compared for equality with the required git
ref. That is a string comparison, not semver resolution.

### `praxrr.minimum_version`

Must be present and a non-empty string, or validation fails with
`Manifest missing required field: praxrr.minimum_version` (a missing or
non-object `praxrr` fails as `Manifest missing required field: praxrr`).

The app runtime never compares `minimum_version` with the running Praxrr
version, so a manifest with `"minimum_version": "999.0.0"` still passes
`validateManifest`. The only comparison in this repo is in
`scripts/compat-check.ts`, which fails when the `praxrr-schema` or `praxrr-db`
manifest in this monorepo declares a `minimum_version` above the app version
in the root `package.json`. That is a repo CI check on two known manifests,
not a load-time gate for arbitrary PCDs.

### `arr_types`

If present, `arr_types` must be an array and every entry must be one of
`radarr`, `sonarr`, `readarr`, `lidarr`, `prowlarr`, `whisparr`. Anything
else fails with `Invalid arr_type: <value>. Must be one of: ...`. Matching is
case-sensitive, so `"Radarr"` is rejected.

Validation does nothing else with the field:

- An empty array `[]` is accepted. No warning is produced.
- Duplicate entries are accepted and are not deduplicated.
- Omitting the field is accepted.

The app does not use a PCD manifest's `arr_types` to filter which PCDs are
composed or applied to an arr instance. Arr-type handling in the app works on
entities, profiles and the target instance, not on this manifest field.
Authors may still declare it as descriptive metadata, and the schema
manifest does, but no composition or sync behaviour follows from it today.

### `authors`, `tags`, `license`, `repository`, `links`

- `authors`: if present, must be an array; each entry must be an object with
  a non-empty string `name`. `email` is optional and unchecked.
- `tags`: if present, must be an array of strings. Lowercase, uniqueness and
  count are author conventions, not validation rules.
- `license`, `repository` and `links` are not validated at all: SPDX format,
  HTTPS URLs and URL shape are not checked. Use a real SPDX identifier and
  real HTTPS URLs anyway, because humans and external tooling read them.

## Dependencies

`dependencies` is optional. It may be omitted or be an empty object `{}` for
any PCD, including non-schema PCDs; `validateManifest` accepts both, and the
dependency functions then do no cloning. The schema PCD in this repo omits it.

When `dependencies` is present it must be an object. When it is non-empty,
every entry is checked and the map must include the schema dependency:

- **Key:** an `https` repository URL whose last path segment is a plain
  repository name matching `^[A-Za-z0-9_][A-Za-z0-9._-]*$` and not ending in
  `.`. A `.git` suffix is stripped when deriving the name. Non-URL keys such
  as `"schema"` and non-https URLs are rejected with
  `Invalid dependency "<key>": it must be an https repository URL` or
  `it must end in a plain repository name`.
- **Value:** a git ref (tag or branch name) as a string. It must be non-empty
  after trimming and must not start with `-`, or validation fails with
  `Invalid ref for dependency "<key>"`. The value is not parsed as a semver
  range: `"^1.0.0"` is accepted as a ref string and will simply fail later if
  no such git ref exists.
- **Directory names must be unique.** The clone directory is
  `deps/<last path segment>`, compared case-insensitively. Two keys that map
  to the same directory name are rejected.
- **A schema dependency is required.** Entry checks run first, and two
  schema-like GitHub URLs both derive the `praxrr-schema` directory name, so
  that case fails as a duplicate directory name before schema resolution.
  Otherwise `resolveSchemaDependencyUrl` returns the exact key
  `https://github.com/yandy-r/praxrr-schema` when present, otherwise the
  single key that normalises to a `*/praxrr-schema` GitHub URL. More than one
  schema-like key reaching that function fails with
  `SCHEMA_DEPENDENCY_RESOLUTION_ERROR`, and none fails with
  `Manifest dependencies must include schema repository`.

The real example, from `packages/praxrr-db/pcd.json`:

```json
"dependencies": {
  "https://github.com/yandy-r/praxrr-schema": "v0.7.1"
}
```

There is no name-to-semver dependency shape. Keys are never matched against a
dependency manifest's `name` field.

### What dependency processing does

`processDependencies` (on link), `syncDependencies` and
`validateDependencies` in `dependencies.ts` all start from `loadManifest`
and, when there are no dependencies, return without doing anything.

For each entry, in manifest order:

1. The target directory `deps/<repository name>` is resolved up front for
   every entry, before any cloning. `deps/` must not be a symlink or a
   non-directory, and an existing dependency directory must not be a symlink;
   otherwise the whole operation fails before any mutation.
2. The schema dependency may be redirected by environment overrides (below).
   Every other dependency is cloned from its URL and checked out at its ref.
   After cloning, everything except `.git`, `ops/` and `pcd.json` is deleted
   from the dependency directory, and the dependency's own manifest is loaded
   and validated.
3. On sync, an installed dependency already at its required ref is left as
   is: sync returns for that entry without loading or validating its
   manifest. One that is not at the required ref is fetched and checked out
   at that ref, or re-cloned when it has no `.git`, and its manifest is then
   loaded and validated. Whether it is at the ref is decided by branch name,
   or by comparing the commit `HEAD` points at with the commit the ref
   resolves to, or, for a legacy install without `.git`, by the installed
   manifest `version` string.
4. `validateDependencies` separately loads each installed dependency's
   manifest, reports missing or wrong-ref dependencies, and then runs a sync
   to fix them.

Overrides that apply only to the schema dependency:

- `PRAXRR_SCHEMA_REF` replaces the manifest ref for the schema dependency.
- `PRAXRR_SCHEMA_LOCAL_PATH` copies `ops/` and `pcd.json` from a local
  directory instead of cloning. That directory must contain both, and the
  copied manifest is validated.

Replay is intended to use only the schema dependency's operations, but the
loader does not select that directory from the resolved schema URL: the
cache compiler picks the first directory under `deps/` whose name contains
`schema` (falling back to `deps/schema/ops`) and loads its `ops/` as the
schema layer, then base ops, tweaks and user ops. A non-schema dependency
whose repository name contains `schema` (for example `custom-schema`) could
therefore be picked instead of `praxrr-schema`. Operations from any other
cloned dependency are not replayed.

### What dependency processing does not do

- No semver range parsing, intersection or highest-satisfying-version choice.
- No fetching of a dependency's own dependencies (no transitive resolution).
- No topological ordering; entries are processed in manifest order.
- No circular-dependency or self-dependency detection.
- No resolution against a registry of published PCD versions.

A dependency that cannot be cloned, or whose ref does not exist, fails with
the underlying git error at link or sync time, not with a validation error.

## Validation summary

`validateManifest` performs exactly these checks, in this order:

1. The manifest is an object.
2. `name`, `version` and `description` are non-empty strings.
3. If `dependencies` is present it is an object; if it is non-empty, every
   key/value passes the dependency-entry checks and a schema dependency can
   be resolved.
4. `praxrr` is an object and `praxrr.minimum_version` is a non-empty string.
5. If `arr_types` is present it is an array of the six known values.
6. If `authors` is present it is an array of objects with non-empty `name`s.
7. If `tags` is present it is an array of strings.

Anything not on that list is not checked. In particular there is no name
format check, no semver check, no running-version comparison, no SPDX or URL
check, and no warning path: validation either throws
`ManifestValidationError` or passes.

### Common validation errors

| Error message (prefix)                                                                                       | Cause                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pcd.json not found in repository`                                                                           | No `pcd.json` at the PCD root (from `readManifest`).                                                                                                                                        |
| `pcd.json contains invalid JSON`                                                                             | The file does not parse as JSON (from `readManifest`).                                                                                                                                      |
| `Manifest must be an object`                                                                                 | The parsed JSON is not an object.                                                                                                                                                           |
| `Manifest missing required field: name` (also `version`, `description`, `praxrr`, `praxrr.minimum_version`)  | Field absent, wrong type, or empty string.                                                                                                                                                  |
| `Manifest field dependencies must be an object`                                                              | `dependencies` is present but not an object.                                                                                                                                                |
| `Invalid dependency "<key>": ...`                                                                            | Key is not an https URL ending in a plain repository name.                                                                                                                                  |
| `Invalid ref for dependency "<key>"`                                                                         | Ref is not a string, is empty after trimming, or starts with `-`.                                                                                                                           |
| `Dependency "<key>" shares its directory name with another dependency`                                       | Two keys map to the same `deps/` directory name.                                                                                                                                            |
| `SCHEMA_DEPENDENCY_RESOLUTION_ERROR: ...`                                                                    | More than one schema-like key reaching schema resolution. Two schema-like GitHub URLs share the `praxrr-schema` directory name, so they are rejected earlier as a duplicate directory name. |
| `Manifest dependencies must include schema repository`                                                       | Non-empty `dependencies` with no schema dependency key.                                                                                                                                     |
| `Manifest field arr_types must be an array` / `Invalid arr_type: ...`                                        | `arr_types` is not an array, or holds a value outside the six known types.                                                                                                                  |
| `Manifest field authors must be an array` / `Each author must be an object` / `Each author must have a name` | Malformed `authors`.                                                                                                                                                                        |
| `Manifest field tags must be an array` / `Each tag must be a string`                                         | Malformed `tags`.                                                                                                                                                                           |

Git failures while cloning a dependency, and a ref that does not exist in the
cloned repository, are dependency errors from the git layer, not manifest
validation errors.

## Versioning

This section is author guidance, not app behaviour. The app treats `version`
as an opaque string, so nothing in the app rewards or punishes a bump choice.
This repo's own release tooling is stricter: `scripts/compat-check.ts`
requires the `version` in `packages/praxrr-schema/pcd.json` to equal the
version in `packages/praxrr-schema/deno.json` and
`.release-please-manifest.json`, requires `packages/praxrr-db/pcd.json` to pin
the schema dependency to `v<schema version>`, and requires both manifests'
`minimum_version` to be at or below the app version. Those checks run on this
monorepo's manifests only.

For published PCDs, semantic versioning is still the sensible convention:
bump major for breaking content changes, minor for backwards-compatible
additions, patch for fixes, and update the version at release time rather
than on every commit. Dependents pin git refs, not ranges, so a new schema
release only reaches a dependent PCD when that PCD updates the ref pinned in
its own `dependencies`.

## Examples

### Minimal manifest (accepted by the app)

```json
{
  "name": "my-pcd",
  "version": "1.0.0",
  "description": "A minimal Praxrr Compliant Database",
  "praxrr": {
    "minimum_version": "0.1.0"
  }
}
```

No `dependencies` are required for this to validate. Add the schema
dependency when the database should install the schema into `deps/`:

```json
{
  "name": "my-pcd",
  "version": "1.0.0",
  "description": "A Praxrr Compliant Database that installs the schema",
  "dependencies": {
    "https://github.com/yandy-r/praxrr-schema": "v0.7.1"
  },
  "praxrr": {
    "minimum_version": "0.1.0"
  }
}
```

### Schema manifest (this repository)

The current `packages/praxrr-schema/pcd.json`:

```json
{
  "name": "schema",
  "version": "0.7.1",
  "description": "Base schema for all Praxrr Compliant Databases - defines the structural foundation that all PCDs build upon",
  "arr_types": ["radarr", "sonarr", "lidarr"],
  "authors": [
    {
      "name": "yandy-r"
    }
  ],
  "license": "MIT",
  "repository": "https://github.com/yandy-r/praxrr-schema",
  "tags": ["schema", "foundation", "base"],
  "links": {
    "homepage": "https://github.com/yandy-r/praxrr-schema",
    "issues": "https://github.com/yandy-r/praxrr-schema/issues"
  },
  "praxrr": {
    "minimum_version": "0.1.0"
  }
}
```

It omits `dependencies`, which the app accepts for any PCD.

## Related documentation

| Document                                    | Relevance to manifests                                         |
| ------------------------------------------- | -------------------------------------------------------------- |
| [PCD Architecture](structure.md)            | OSQL, layers and how the schema dependency's ops are replayed. |
| [Dependencies](structure.md#9-dependencies) | Dependency behaviour in the layer model.                       |
| [Contributing](../CONTRIBUTING.md)          | Change process, proposal requirements, commit conventions.     |
| [Changelog](../CHANGELOG.md)                | Version history and schema evolution.                          |
| [Project README](../README.md)              | Project overview and repository structure.                     |
