# Praxrr Schema

The **base SQLite schema** for all [Praxrr Compliant Databases (PCDs)](https://github.com/yandy-r/praxrr) is maintained in the monorepo at
`praxrr/packages/praxrr-schema`. This repository defines the structural foundation -- tables, constraints,
indexes, and seed data -- that every PCD builds upon.
It supports multiple Arr media management applications including **Radarr**, **Sonarr**, and **Lidarr**.

## Distribution and release workflow

This is a distribution mirror of the main Praxrr monorepo:
[`https://github.com/yandy-r/praxrr`](https://github.com/yandy-r/praxrr).

Source-of-truth locations for this package:

- Package source: `praxrr/packages/praxrr-schema`
- Mirror publish workflow: `praxrr/.github/workflows/publish-schema.yml`

Do not edit this repository directly. Changes must be made in the monorepo and are published automatically
via the workflow above using `git subtree split`.

PCDs describe a database as a sequence of SQL operations, not as final data. The stored artifact is
**how to build the state**, not the state itself. This schema is the first layer in that sequence:
it creates the DDL (tables and constraints), then seeds canonical data (languages and qualities)
that downstream PCDs depend on. Every PCD must declare `schema` as a dependency in its manifest.

---

## Table of Contents

- [Distribution and release workflow](#distribution-and-release-workflow)
- [What Is a PCD?](#what-is-a-pcd)
- [How It Works](#how-it-works)
- [Quick Start](#quick-start)
- [Schema Overview](#schema-overview)
- [Table Groups](#table-groups)
- [Condition Type System](#condition-type-system)
- [Quality Profile Pipeline](#quality-profile-pipeline)
- [Key Concepts](#key-concepts)
- [Repository Structure](#repository-structure)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Changelog](#changelog)
- [License](#license)

---

## What Is a PCD?

A **Praxrr Compliant Database (PCD)** is a SQLite database described entirely as a sequence of SQL
operations rather than as a final data snapshot. The stored artifact is **how to build the state**,
not **the state itself**. This operational approach means any PCD can be rebuilt from scratch at any
time by replaying its operations in order, producing a deterministic, identical result.

PCDs solve a fundamental problem in media automation: managing complex, interrelated configurations
for Arr applications like Radarr, Sonarr, and Lidarr in a way that is **versionable**, **composable**,
**auditable**, and **conflict-aware**.

The following diagram shows how PCDs are layered and composed. The **Schema PCD** (this repository)
is the foundation. **Base PCDs** build on it with profiles and custom formats. **Tweaks** optionally
adjust Base PCD behavior. **User Ops** add personal customizations. Together, these layers produce a
complete database that Praxrr syncs to Arr applications.

```mermaid
graph TD
    subgraph schema_layer["Layer 1: Schema PCD (this repo)"]
        DDL["DDL: 42 tables, indexes, constraints"]
        SEED["Seed Data: 63 languages, 68 qualities"]
    end

    subgraph base_layer["Layer 3: Base PCD"]
        PROFILES["Quality profiles"]
        FORMATS["Custom formats + conditions"]
        SCORES["Scoring assignments"]
    end

    subgraph tweaks_layer["Layer 4: Tweaks"]
        TWEAK1["allow-DV-no-fallback.sql"]
        TWEAK2["boost-atmos.sql"]
    end

    subgraph user_layer["Layer 5: User Ops"]
        USER1["my-score-change.sql"]
        USER2["add-language.sql"]
    end

    DDL --> SEED
    SEED --> PROFILES
    SEED --> FORMATS
    PROFILES --> SCORES
    FORMATS --> SCORES
    SCORES --> TWEAK1
    SCORES --> TWEAK2
    TWEAK1 --> USER1
    TWEAK2 --> USER2

    style schema_layer fill:#1a2a3a,stroke:#2d4a6f,color:#d0e8f7
    style base_layer fill:#1a3a2a,stroke:#2d6a4f,color:#d8f3dc
    style tweaks_layer fill:#3a3a1a,stroke:#6f6a2d,color:#f7f3d0
    style user_layer fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
```

The Praxrr application orchestrates this entire pipeline: it fetches PCDs, replays their operations
in layer order into a SQLite database, and then syncs the resulting configuration to running arr
instances via their APIs.

```mermaid
flowchart LR
    SCHEMA["Schema PCD"]
    BASE["Base PCD"]
    PRAXRR["Praxrr App"]
    DB[("SQLite\nDatabase")]
    RADARR["Radarr"]
    SONARR["Sonarr"]
    LIDARR["Lidarr"]

    SCHEMA -->|"Layer 1"| PRAXRR
    BASE -->|"Layers 3-5"| PRAXRR
    PRAXRR -->|"replay OSQL"| DB
    DB -->|"sync via API"| RADARR
    DB -->|"sync via API"| SONARR
    DB -->|"sync via API"| LIDARR

    style SCHEMA fill:#1a2a3a,stroke:#2d4a6f,color:#d0e8f7
    style BASE fill:#1a3a2a,stroke:#2d6a4f,color:#d8f3dc
    style PRAXRR fill:#2a1a3a,stroke:#4a2d6f,color:#e8d0f7
    style DB fill:#3a2a1a,stroke:#6f4a2d,color:#f7e8d0
    style RADARR fill:#1a3a3a,stroke:#2d6a6a,color:#d0f7f7
    style SONARR fill:#1a3a3a,stroke:#2d6a6a,color:#d0f7f7
    style LIDARR fill:#1a3a3a,stroke:#2d6a6a,color:#d0f7f7
```

For a complete treatment of PCD architecture, OSQL, CDD, and Layers, see
[docs/structure.md](docs/structure.md).

---

## How It Works

The PCD build pipeline transforms ordered SQL operation files into a complete, usable SQLite
database through a process called **OSQL replay**. Each ops file executes in numeric order against a
fresh SQLite instance. The result is deterministic: the same operations always produce the same
database.

```mermaid
flowchart TD
    A["Start: Empty SQLite file"] --> B["ops/0.schema.sql"]
    B --> B_detail["CREATE TABLE x 42\nIndexes, constraints, CHECK rules"]
    B_detail --> C["ops/1.languages.sql"]
    C --> C_detail["INSERT 63 languages\n(English, French, Japanese, ...)"]
    C_detail --> D["ops/2.qualities.sql"]
    D --> D_detail["INSERT 68 qualities\n(31 video + 37 audio)\nINSERT API mappings\n(Radarr, Sonarr, Lidarr)"]
    D_detail --> E["Schema PCD complete"]
    E --> F["Base PCD ops replay\n(profiles, formats, scores)"]
    F --> G["Tweaks replay\n(optional adjustments)"]
    G --> H["User Ops replay\n(personal customizations)"]
    H --> I["Result: Complete PCD Database"]

    style A fill:#2a2a2a,stroke:#555,color:#ddd
    style E fill:#1a3a2a,stroke:#2d6a4f,color:#d8f3dc
    style I fill:#1a2a3a,stroke:#2d4a6f,color:#d0e8f7
```

**Key properties of OSQL replay:**

1. **Append-only.** Operations are never edited or deleted. To change behavior, a new operation is
   appended that overrides the effect of the earlier one.
2. **Ordered.** File names encode execution order (`0.schema.sql`, `1.languages.sql`,
   `2.qualities.sql`). Within a file, statements execute top-to-bottom.
3. **Replayable.** Anyone can rebuild the database by replaying all operations against a fresh
   SQLite file. The result is deterministic.
4. **Relational.** Standard constraints (foreign keys, CHECK, UNIQUE) are enforced throughout
   replay. Invalid operations fail loudly.

For the complete OSQL and CDD specification, see
[docs/structure.md -- Operational SQL](docs/structure.md#2-operational-sql-osql) and
[docs/structure.md -- Change-Driven Development](docs/structure.md#3-change-driven-development-cdd).

---

## Quick Start

### Replay the Schema Locally

The schema can be replayed into an in-memory SQLite database to verify correctness or explore the
table structure. This requires only the `sqlite3` command-line tool.

```bash
# Replay all three ops files into an in-memory database
cat ops/0.schema.sql ops/1.languages.sql ops/2.qualities.sql | sqlite3 :memory:
```

If this command exits with status 0 and no output, the schema is valid. Any constraint violations,
missing foreign keys, or syntax errors will produce error messages and a non-zero exit code.

### Replay to a File for Inspection

```bash
# Create a persistent database file
cat ops/0.schema.sql ops/1.languages.sql ops/2.qualities.sql | sqlite3 praxrr.db

# Explore the schema
sqlite3 praxrr.db ".tables"
sqlite3 praxrr.db ".schema qualities"
sqlite3 praxrr.db "SELECT COUNT(*) FROM languages;"  -- Returns 63
sqlite3 praxrr.db "SELECT COUNT(*) FROM qualities;"   -- Returns 68
```

### Query Seed Data

After replay, the database contains 63 languages and 68 qualities with their arr-specific API
mappings. These can be queried to understand what the schema provides.

```sql
-- List all seeded qualities with their arr API mappings
SELECT q.name, m.arr_type, m.api_name
FROM qualities q
LEFT JOIN quality_api_mappings m ON q.name = m.quality_name
ORDER BY q.name, m.arr_type;

-- Show qualities unique to a specific arr type
SELECT quality_name, api_name
FROM quality_api_mappings
WHERE arr_type = 'lidarr'
ORDER BY quality_name;

-- Show where Sonarr uses a different API name than the canonical name
SELECT quality_name, api_name
FROM quality_api_mappings
WHERE arr_type = 'sonarr' AND quality_name != api_name;
-- Returns: Remux-1080p -> Bluray-1080p Remux
--          Remux-2160p -> Bluray-2160p Remux
```

---

## Schema Overview

The schema contains **42 tables** organized into 7 logical groups. Each group serves a distinct role
in the PCD architecture and has defined dependency relationships with the other groups.

```mermaid
graph TD
    subgraph CE["Core Entities (6 tables)"]
        tags["tags"]
        languages["languages"]
        regex["regular_expressions"]
        qualities["qualities"]
        api_map["quality_api_mappings"]
        cf["custom_formats"]
    end

    subgraph DE["Dependent Entities (3 tables)"]
        qp["quality_profiles"]
        qg["quality_groups"]
        cfc["custom_format_conditions"]
    end

    subgraph JT["Junction Tables (7 tables)"]
        jt_tags["*_tags (3)"]
        jt_lang["qp_languages"]
        jt_members["qg_members"]
        jt_qual["qp_qualities"]
        jt_score["qp_custom_formats"]
    end

    subgraph CT["Condition Types (9 tables)"]
        ct_pat["condition_patterns"]
        ct_lang["condition_languages"]
        ct_other["7 more condition tables"]
    end

    subgraph TT["Testing (3 tables)"]
        cf_tests["custom_format_tests"]
        test_ent["test_entities"]
        test_rel["test_releases"]
    end

    subgraph MM["Media Management (13 tables)"]
        qd["*_quality_definitions (3)"]
        naming["*_naming (3)"]
        settings["*_media_settings (3)"]
        meta["lidarr_metadata_profiles + 3 child tables"]
    end

    subgraph OT["Other (1 table)"]
        dp["delay_profiles"]
    end

    CE -- "names referenced by" --> DE
    CE -- "names joined through" --> JT
    DE -- "names joined through" --> JT
    DE -- "type dispatches to" --> CT
    CE -- "names referenced by" --> CT
    CE -- "quality sizes in" --> MM
    CE -- "tested by" --> TT
    DE -- "tested by" --> TT
```

**Core Entities** are the foundation. They define the atomic data types -- tags, languages, regex
patterns, qualities, and custom formats -- that every other group references by name. These tables
have no foreign key dependencies and can be populated in any order. The schema seeds 63 languages
and 68 qualities into this layer.

**Dependent Entities** reference Core Entities through foreign keys. Quality profiles define media
acquisition strategies. Quality groups organize equivalent qualities within a profile. Custom format
conditions define the matching logic for custom formats and dispatch to type-specific child tables.

**Junction Tables** implement many-to-many relationships using composite name-based primary keys.
They connect profiles to languages, profiles to qualities (with ordering and upgrade semantics),
profiles to custom formats (with per-arr scoring), and various entities to tags.

**Condition Types** store the typed data for custom format conditions. The parent table
(`custom_format_conditions`) dispatches to one of nine child tables based on the `type` column. Each
child table stores only the columns relevant to that condition type, maintaining full relational
integrity.

**Testing Tables** store test cases for validating custom format matching and quality profile
behavior. They reference real TMDB movie and series data to enable realistic end-to-end testing.

**Media Management Tables** hold arr-specific configuration: quality size limits, file naming
formats, and general media settings. Each table is prefixed with its arr type (`radarr_`, `sonarr_`,
`lidarr_`) and supports multiple named configurations.

**Delay Profiles** control download timing preferences and protocol selection. They are standalone
configuration entities with CHECK constraints enforcing valid protocol/delay combinations.

---

## Table Groups

The full per-table inventory is kept in one place only: the canonical table-group reference in
[Schema Architecture](docs/structure.md#6-schema-architecture) in `docs/structure.md`. It lists
all 42 tables and their relationships; column lists there are partial, so see [`ops/0.schema.sql`](ops/0.schema.sql) for complete column definitions. This README keeps only the group summary
below so the two documents cannot drift apart.

| Group              | Tables | Contents                                                                                                                          |
| ------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Core Entities      | 6      | `tags`, `languages`, `regular_expressions`, `qualities`, `quality_api_mappings`, `custom_formats`                                 |
| Dependent Entities | 3      | `quality_profiles`, `quality_groups`, `custom_format_conditions`                                                                  |
| Junction Tables    | 7      | `*_tags` (3), `quality_profile_languages`, `quality_group_members`, `quality_profile_qualities`, `quality_profile_custom_formats` |
| Condition Types    | 9      | `condition_*` type-specific child tables                                                                                          |
| Testing            | 3      | `custom_format_tests`, `test_entities`, `test_releases`                                                                           |
| Media Management   | 13     | `*_quality_definitions` (3), `*_naming` (3), `*_media_settings` (3), `lidarr_metadata_profiles` + 3 child tables                  |
| Other              | 1      | `delay_profiles`                                                                                                                  |

---

## Condition Type System

The condition type system implements a **type-dispatched** pattern where the parent table
(`custom_format_conditions`) dispatches to one of nine child tables based on the value of the `type`
column. This avoids a single sparse table with columns for every condition type, and avoids the
downsides of an Entity-Attribute-Value pattern. Each condition type has a dedicated table with
exactly the columns it needs, and all standard relational constraints apply.

```mermaid
flowchart TD
    CF["custom_formats\n(name UNIQUE)"]
    CFC["custom_format_conditions\n(custom_format_name, name) UNIQUE\ntype | arr_type | negate | required"]

    CF -->|"has many"| CFC

    CFC -->|"type = pattern"| CP["condition_patterns\nregular_expression_name FK"]
    CFC -->|"type = language"| CL["condition_languages\nlanguage_name FK, except_language"]
    CFC -->|"type = indexer_flag"| CI["condition_indexer_flags\nflag"]
    CFC -->|"type = source"| CS["condition_sources\nsource"]
    CFC -->|"type = resolution"| CR["condition_resolutions\nresolution"]
    CFC -->|"type = quality_modifier"| CQ["condition_quality_modifiers\nquality_modifier"]
    CFC -->|"type = size"| CSZ["condition_sizes\nmin_bytes, max_bytes"]
    CFC -->|"type = release_type"| CRT["condition_release_types\nrelease_type"]
    CFC -->|"type = year"| CY["condition_years\nmin_year, max_year"]

    CP -.->|"references"| RE["regular_expressions"]
    CL -.->|"references"| LN["languages"]

    style CF fill:#1a3a2a,stroke:#2d6a4f,color:#d8f3dc
    style CFC fill:#1a2a3a,stroke:#2d4a6f,color:#d0e8f7
    style CP fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CL fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CI fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CS fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CR fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CQ fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CSZ fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CRT fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style CY fill:#3a1a2a,stroke:#6f2d4a,color:#f7d0e8
    style RE fill:#2a2a2a,stroke:#555,color:#ddd
    style LN fill:#2a2a2a,stroke:#555,color:#ddd
```

**Invariant:** A condition row in `custom_format_conditions` must have exactly one corresponding row
in exactly one child table. The `type` column determines which child table holds the data. This
invariant is enforced by application logic during recompose, not by a database constraint (SQLite
does not support cross-table CHECK constraints).

**Example:** A custom format named "Dolby Vision (no fallback)" with two pattern conditions:

```sql
-- Parent condition: check for Dolby Vision
INSERT INTO custom_format_conditions (custom_format_name, name, type)
VALUES ('Dolby Vision (no fallback)', 'Has DV', 'pattern');

-- Child: pattern condition referencing a regex
INSERT INTO condition_patterns (custom_format_name, condition_name, regular_expression_name)
VALUES ('Dolby Vision (no fallback)', 'Has DV', 'DV Regex');

-- Parent condition: negated check for HDR10 fallback
INSERT INTO custom_format_conditions (custom_format_name, name, type, negate)
VALUES ('Dolby Vision (no fallback)', 'No HDR10 Fallback', 'pattern', 1);

-- Child: negated pattern condition
INSERT INTO condition_patterns (custom_format_name, condition_name, regular_expression_name)
VALUES ('Dolby Vision (no fallback)', 'No HDR10 Fallback', 'HDR10 Regex');
```

For the complete condition type specification, see
[docs/structure.md -- Condition Type System](docs/structure.md#7-condition-type-system).

---

## Quality Profile Pipeline

Quality profiles are the central configuration object that ties qualities, custom formats, and
scoring together. The following diagram shows how data flows from individual definitions through the
profile system and ultimately to arr application sync.

```mermaid
flowchart TD
    subgraph definitions["Definitions"]
        Q["qualities\n(68 seeded)"]
        CF["custom_formats"]
        L["languages\n(63 seeded)"]
    end

    subgraph profile_config["Profile Configuration"]
        QP["quality_profiles\n(name, upgrades_allowed,\nupgrade_until_score)"]
        QG["quality_groups\n(profile-scoped grouping)"]
        QPQ["quality_profile_qualities\n(position, enabled, upgrade_until)"]
        QPL["quality_profile_languages\n(type: must/only/not/simple)"]
        QPCF["quality_profile_custom_formats\n(arr_type, score)"]
    end

    subgraph media_config["Media Management"]
        QD["*_quality_definitions\n(min_size, max_size, preferred_size)"]
        NM["*_naming\n(file + folder formats)"]
        MS["*_media_settings\n(propers, media_info)"]
    end

    subgraph sync["Arr Sync"]
        RADARR["Radarr API"]
        SONARR["Sonarr API"]
        LIDARR["Lidarr API"]
    end

    Q --> QG
    Q --> QPQ
    QG --> QPQ
    L --> QPL
    CF --> QPCF

    QP --> QPQ
    QP --> QPL
    QP --> QPCF

    Q --> QD

    QPQ --> RADARR
    QPL --> RADARR
    QPCF --> RADARR
    QD --> RADARR
    NM --> RADARR
    MS --> RADARR

    QPQ --> SONARR
    QPL --> SONARR
    QPCF --> SONARR
    QD --> SONARR
    NM --> SONARR
    MS --> SONARR

    QPQ --> LIDARR
    QPCF --> LIDARR
    QD --> LIDARR

    style definitions fill:#1a3a2a,stroke:#2d6a4f,color:#d8f3dc
    style profile_config fill:#1a2a3a,stroke:#2d4a6f,color:#d0e8f7
    style media_config fill:#3a3a1a,stroke:#6f6a2d,color:#f7f3d0
    style sync fill:#2a1a3a,stroke:#4a2d6f,color:#e8d0f7
```

A single quality profile can serve all three arr types. Scoring in `quality_profile_custom_formats`
uses the `arr_type` column (`radarr`, `sonarr`, or `all`) to allow per-application overrides while
keeping the profile definition unified. During sync, Praxrr resolves the `all` scores as defaults
and applies arr-specific overrides where they exist.

---

## Key Concepts

These concepts are covered in depth in [docs/structure.md](docs/structure.md).

### Operational SQL (OSQL)

Operations are append-only, ordered, and replayable. The database is rebuilt by replaying ops in
sequence. History is immutable; results are mutable because new operations can always be appended.

**Example:** A Base PCD inserts a score. A Tweak overrides it without editing the original.

```sql
-- Base PCD: ops/1.create-profiles.sql (Layer 3)
INSERT INTO quality_profile_custom_formats
    (quality_profile_name, custom_format_name, arr_type, score)
VALUES ('1080p Quality HDR', 'Dolby Atmos', 'all', 400);

-- Tweak: tweaks/boost-atmos.sql (Layer 4) -- overrides without editing the original
UPDATE quality_profile_custom_formats
SET score = 1200
WHERE quality_profile_name = '1080p Quality HDR'
  AND custom_format_name = 'Dolby Atmos'
  AND arr_type = 'all';
```

See [docs/structure.md -- Operational SQL](docs/structure.md#2-operational-sql-osql).

### Change-Driven Development (CDD)

Every change starts from a concrete need, gets expressed as a single SQL operation, and is appended
to the appropriate layer. Value guards in WHERE clauses make conflicts explicit when upstream data
changes.

**Example:** A user op with a value guard that detects upstream changes.

```sql
-- User Op: If upstream changed score from 400, this UPDATE affects 0 rows
-- and the recompose tool flags it as a conflict.
UPDATE quality_profile_custom_formats
SET score = 600
WHERE quality_profile_name = '1080p Quality HDR'
  AND custom_format_name = 'Dolby Atmos'
  AND score = 400;  -- Value guard: expected previous value
```

See
[docs/structure.md -- Change-Driven Development](docs/structure.md#3-change-driven-development-cdd).

### Layers

PCDs execute in layers: Schema (Layer 1), Dependencies (Layer 2, reserved), Base (Layer 3), Tweaks
(Layer 4), User Ops (Layer 5). Each layer is append-only, but later layers can override the effects
of earlier ones.

See [docs/structure.md -- Layers](docs/structure.md#4-layers).

### Name-Based Foreign Keys

All foreign keys reference `UNIQUE` name columns (or composite name keys) instead of autoincrement
IDs. This ensures data remains correctly linked after a database recompile from ops, because name
references are stable regardless of insertion order.

**Example:** Stable name-based FK vs. unstable ID-based FK.

```sql
-- Stable: works regardless of insertion order
FOREIGN KEY (quality_profile_name) REFERENCES quality_profiles(name)
    ON DELETE CASCADE ON UPDATE CASCADE

-- Unstable: breaks if a new INSERT shifts IDs (NOT used in this schema)
-- FOREIGN KEY (quality_profile_id) REFERENCES quality_profiles(id)
```

See [docs/structure.md -- Name-Based Foreign Keys](docs/structure.md#8-key-design-decisions).

### Arr-Type Differentiation

Conditions and scores can vary per arr application (`radarr`, `sonarr`, `lidarr`). A single schema
supports all three. The `arr_type` column appears in `custom_format_conditions` (scope a condition
to one arr), `quality_profile_custom_formats` (different scores per arr), and `quality_api_mappings`
(different API names per arr).

### CHECK Constraints

Enum-like columns are validated at the schema level using CHECK constraints, enabling downstream
type generation. For example, `delay_profiles.preferred_protocol` is constrained to exactly four
values: `prefer_usenet`, `prefer_torrent`, `only_usenet`, `only_torrent`. Invalid data fails at
replay time, not at runtime.

---

## Repository Structure

```mermaid
graph LR
    subgraph root["praxrr-schema/"]
        pcd["pcd.json\n(manifest)"]
        readme["README.md"]
        contrib["CONTRIBUTING.md"]
        changelog["CHANGELOG.md"]
        license["LICENSE.txt"]

        subgraph ops["ops/"]
            schema["0.schema.sql\n(42 tables)"]
            langs["1.languages.sql\n(63 languages)"]
            quals["2.qualities.sql\n(68 qualities + mappings)"]
        end

        subgraph docs["docs/"]
            structure["structure.md\n(PCD architecture)"]
            manifest["manifest.md\n(pcd.json spec)"]
        end
    end

    style ops fill:#1a3a2a,stroke:#2d6a4f,color:#d8f3dc
    style docs fill:#1a2a3a,stroke:#2d4a6f,color:#d0e8f7
```

| Path                                         | Description                                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [`pcd.json`](pcd.json)                       | PCD manifest -- name (`schema`), version (`1.0.0`), arr_types, metadata. See [docs/manifest.md](docs/manifest.md) for the full spec. |
| [`ops/0.schema.sql`](ops/0.schema.sql)       | DDL -- all 42 table definitions, indexes, CHECK constraints, foreign keys                                                            |
| [`ops/1.languages.sql`](ops/1.languages.sql) | Seed data -- 63 languages sourced from Radarr/Sonarr upstream                                                                        |
| [`ops/2.qualities.sql`](ops/2.qualities.sql) | Seed data -- 68 qualities (31 video + 37 audio) + arr-specific API mappings                                                          |
| [`docs/structure.md`](docs/structure.md)     | PCD architecture reference: OSQL, CDD, Layers, repository layout, condition type system, design decisions                            |
| [`docs/manifest.md`](docs/manifest.md)       | `pcd.json` specification: required/optional fields, validation rules, versioning guidance                                            |

---

## Documentation

| Document                                   | Description                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| [PCD Architecture](docs/structure.md)      | OSQL, CDD, Layers, repository layout, condition type system, design decisions, dependencies |
| [Manifest Specification](docs/manifest.md) | Required and optional `pcd.json` fields, validation rules, versioning guidance, examples    |
| [Contributing](CONTRIBUTING.md)            | Contribution process, proposal requirements, change categories, commit format               |
| [Changelog](CHANGELOG.md)                  | Version history: initial schema, FK stability overhaul, media management, testing tables    |

---

## Contributing

**All contributions must be discussed before submitting a pull request.** The schema affects every
PCD and Praxrr installation, so changes have far-reaching consequences.

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for full details on proposal requirements, the
contribution workflow, and development conventions.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for a complete list of schema changes, including the major
name-based FK stability overhaul and multi-config media management support.

---

## License

This project is licensed under the [MIT License](LICENSE.txt).
