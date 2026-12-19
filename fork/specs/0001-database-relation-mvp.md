# 0001: Database relations, rollups and filtered relations (same doc)

Status: draft
Stage: 1

## Goal

A user can link rows of one database to rows of another database on the same page, see the link from both sides, aggregate a property of the linked rows (rollup) and list only the linked rows that pass a condition (filtered relation). Everything sits behind the experimental feature `enable_database_relation`, off by default.

## Non-goals

- Relations to a database in another doc (stage 2). The data model below stays open for it.
- Lookup columns that show a linked row's property as text (stage 3).
- Notion import of relations, formulas, relation limits ("one page only").
- A dedicated filter/sort UI for relation values beyond what data-view already offers for arrays and numbers.
- Upstreaming (stage 4).

## Base

Squashed and rebased from the closed, unmerged upstream PR stack by Thanh Ngo (MIT), one commit per PR: toeverything/AFFiNE#15630 (row icon), #15631 (relation and reverse relation), #15632 (rollup), #15633 (filtered relation). Original merge base `8cef09e`, head `391f6b3`. The patches applied to `fork/main` without conflicts.

## Acceptance criteria

- [ ] AC1 Relation: Given databases A and B on one page and a `relation` property on A targeting B, when a row of A stores row ids of B, then the cell resolves to exactly those rows of B that still exist; ids of deleted rows are dropped.
- [ ] AC2 Reverse relation: When the reverse half is added for a relation from A to B, then B gets exactly one `relation-reverse` property (adding it again does nothing), and its cell on a row of B lists the rows of A that link to that row. The reverse value is derived, never stored, and writing to it changes nothing.
- [ ] AC3 Pairing: If the relation on A is deleted, then its reverse property on B is deleted with it. If the relation is retargeted to another database, then the reverse cells on B resolve to nothing.
- [ ] AC4 Rollup: A `rollup` property over a relation (either direction) computes `count`, `countChecked`, `percentChecked`, `sum`, `avg`, `min` and `max` of a property of the linked rows, through the same `cellValueGet` that filters, sorts and footers use. A rollup of a rollup works across two levels, and a cycle of rollups terminates with an empty value instead of hanging.
- [ ] AC5 Filtered relation: A `relation-filter` property lists the linked rows whose target property passes `checked`, `unchecked`, `notEmpty`, `empty`, `gte` or `lt` (with threshold). The target property may be a rollup.
- [ ] AC6 Feature flag off (default): The "add property" menu offers none of `relation`, `relation-reverse`, `rollup`, `relation-filter`, `icon`. Databases that already have such properties still show their values.
- [ ] AC7 Feature flag on: The menu offers `relation`, `rollup`, `relation-filter` and `icon`. `relation-reverse` is never offered, because it only exists as the other half of a relation.
- [ ] AC8 The flag `enable_database_relation` is listed under Settings > Experimental features, off by default, and switchable in every build of the fork (not only canary).

## Data model

All new data lives in the database block's existing `columns` and `cells` (Y.Doc). No migration.

| Type               | `column.data`                                                    | Stored cell value                   | Computed                               |
| ------------------ | ---------------------------------------------------------------- | ----------------------------------- | -------------------------------------- |
| `relation`         | `{ targetDatabaseId }`                                           | `string[]` of row ids in the target | live rows only                         |
| `relation-reverse` | `{ sourceDatabaseId, sourcePropertyId }`                         | none                                | rows of the source pointing here       |
| `rollup`           | `{ relationPropertyId, targetPropertyId, calc, display }`        | none                                | `number \| undefined`                  |
| `relation-filter`  | `{ relationPropertyId, targetPropertyId, condition, threshold }` | none                                | `string[]` row ids                     |
| `icon`             | `{}`                                                             | emoji or icon value                 | shown in title cell and relation chips |

Derived types are resolved in `spacialProperties` of `data-source.ts`. Recursion is capped at `MAX_RELATION_DEPTH = 8` plus a visited set; a walk memoises rows that are reached along several paths.

Stage 2 extension: `relation` gets an optional `targetDocId` and `relation-reverse` an optional `sourceDocId`. Absent means "same doc", so every value stored by this stage stays valid without a migration. Cross-doc lookup then goes through a service in `@blocksuite/affine-shared/services`, implemented in `packages/frontend/core`.

## Affected files

New (fork-owned): `blocksuite/affine/blocks/database/src/properties/{icon,relation,rollup,relation-filter}/`, `src/utils/database-lookup.ts`, tests in `blocksuite/affine/all/src/__tests__/database/relation.unit.spec.ts`.

Upstream files touched (merge cost on every sync):

- `blocks/database/src/data-source.ts`: spacial properties, reverse cleanup on delete, flag filter in `propertyMetas$`
- `blocks/database/src/effects.ts`, `properties/index.ts`: registration and exports
- `blocks/database/src/properties/title/{text.ts,cell-renderer-css.ts}`: row icon in the title cell
- `shared/src/services/feature-flag-service.ts`, `packages/frontend/core/src/modules/feature-flag/constant.ts`, i18n `en.json`: the flag

## Tests

| AC       | Test type | File                                                                 |
| -------- | --------- | -------------------------------------------------------------------- |
| AC1-AC5  | Unit      | `blocksuite/affine/all/src/__tests__/database/relation.unit.spec.ts` |
| AC6, AC7 | Unit      | same file, `propertyMetas$` with flag off/on                         |
| AC8      | Manual    | Settings > Experimental features in `yarn dev -p @affine/web`        |

The UI flows (picking a target database, toggling linked rows, configuring a rollup) are not covered by automated tests in this stage; see open questions.

## Open questions

- Row icon (#15630) is not a relation feature, but relation chips use it. It is kept and put behind the same flag. Alternative: drop it and show chips without icons.
- Playwright E2E for the relation picker and rollup config: in this stage or later?
- Deployment target for testing (self-hosted Hetzner or desktop) is still open.

## Decisions

| Date       | Decision                                                                    | Rationale                                                            |
| ---------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 2026-12-19 | Start same-doc; data model stays open for cross-doc                         | Alex, stage plan                                                     |
| 2026-12-19 | Take the upstream stack as is, one squashed commit per PR, author preserved | Mature code with review fixes; minimal own changes on upstream files |
| 2026-12-19 | One flag for relation, rollup, filtered relation and icon                   | They only make sense together                                        |
