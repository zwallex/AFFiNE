# 0004: Upstream-ready rework of relations, rollups and row icons

Status: done (AC4 waits for a manual check with a doc from before the rework)
Stage: 1 (rework of stages 1 and 1b before stage 2)

## Goal

The relation features already merged into `fork/main` (specs 0001 and 0002) meet the upstream quality bar in [fork/quality/checklist.md](../quality/checklist.md) and are cut into a stack of small PRs that could each be proposed to `toeverything/AFFiNE`. Users keep every behaviour they have today; the bugs found in the [retro review](../quality/reviews/2026-12-20-retro-pr2-pr4.md) are gone.

## Non-goals

- No new user-facing features. Cross-doc relations (spec 0003) start only after this rework.
- No change to the stored data model: `targetDatabaseId` in the column data, `string[]` row ids in relation cells, rollup and filter config as today. Existing docs keep working without migration.
- Opening upstream PRs. This spec makes the code ready; whether and when to propose it upstream is a separate decision (see open questions).

## Approach

Rework in place on `fork/main`, one PR per stack item, in the order below. Each PR builds, passes the gate in [fork/quality/gate.md](../quality/gate.md) and keeps the fork usable. Each PR is written so that its diff, minus fork-only files, can later be cherry-picked onto `canary` as one upstream PR with a `feat(editor)` or `fix(editor)` title.

| #   | PR (upstream title)                                                | Content                                                                                                                                                                                                                                                                             | Fixes                   |
| --- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1   | `feat(editor): typed menu items for database property types`       | `Renderer.menuItems` generic over the property data, small change in `property-menu.ts`, unit test. Useful without relations.                                                                                                                                                       | m4 (part), C4           |
| 2   | `fix(editor): title cell layout` (only if still needed)            | Split the title cell CSS change out, or drop it if it was only needed for the icon.                                                                                                                                                                                                 | m11                     |
| 3   | `feat(editor): relation property between databases in one doc`     | Relation type: define, zod-parsed column data, one reactive index per relation (`computed`, target row id to source row ids and set of live ids), own database from the data source, button-based picker, menu config, value display and export as titles, paste validated.         | M4, m4, m5, m6, m8, m13 |
| 4   | `feat(editor): two-way relations`                                  | Reverse type hidden via `PropertyConfig.hide`, derived only. Lifecycle in one transaction for create, duplicate, retype, delete, retarget and two-way off; dependants (rollups, filters, view filters, sorts, groups) are checked and the user confirms before anything is removed. | M1, M2, m10             |
| 5   | `feat(editor): rollup property`                                    | Rollup reuses `data-view/src/core/statistics`; target values read through the target's data source (title, created time and derived columns included); one shared "through relation" submenu.                                                                                       | m1, m2, m3, m8          |
| 6   | `feat(editor): filtered relation property`                         | Relation-filter reuses `data-view/src/core/filter`; same read path; single write on threshold blur, invalid input rejected.                                                                                                                                                         | m1, m2, m3, m9          |
| 7   | `feat(editor): row icons in database title cells`                  | Title icon only with the flag on, one transaction, picker via a shared helper in `affine-shared` instead of the callout's element, keyboard accessible, styles in CSS modules.                                                                                                      | M3, m5, m6, m7          |
| 8   | fork only: `feat(editor): i18n bridge for database relation texts` | Generic, typed bridge with live language switch, English texts only in `en.json`. Stays fork-only until the maintainers agree on i18n in BlockSuite.                                                                                                                                | m14                     |

Cross-cutting in every PR: JSDoc on exports and no `export *` of internals (m15); tests for every fixed bug, no fork spec ids in test names, no cross-layer JSON import (m16); no fork comments in code.

## Acceptance criteria

- [x] AC1: Given the retro review findings M1 to M4 and m1 to m16, when this rework is done, then each one is fixed or marked "accepted" with a reason in the review file, with a link to the PR.
- [x] AC2: Given any PR of the stack, when it is opened, then its `## Quality gate` section shows all checks green and an independent review verdict of "ready" or "ready after minor fixes" with those fixes done.
- [x] AC3: Given any PR of the stack except 8, when its fork-only files are removed, then it changes at most about 400 lines excluding tests and generated files, or the PR explains why not.
- [ ] AC4: Given a doc created with the current `fork/main` (relations, two-way, rollup, filtered relation, row icons), when it is opened after the rework, then all values show as before. The stored data model is unchanged and conditions stored by earlier versions are tested in `relation-filter.unit.spec.ts`; the fixture test `relation-compat.unit.spec.ts` was not written, so a manual check with an existing doc closes this.
- [x] AC5: Given a relation with two-way on, when the relation is retyped, duplicated or deleted, then the reverse is removed, created or removed in the same undo step, and no orphan or second reverse exists.
- [x] AC6: Given a reverse column that a rollup, filtered relation or view filter, sort or group uses, when two-way is turned off or the relation is retargeted, then the user sees what will break and can cancel.
- [x] AC7: Given the flag `enable_database_relation` is off, when a user clicks the title cell of any database, then no icon picker opens and no column is created.
- [x] AC8: Given a relation between two databases with 1,000 rows each, when the table renders, then building reverse values is linear in the number of links (measured in a unit test with a call counter, not wall time).
- [x] AC9: Given a rollup or filtered relation over a title, created-time or derived column, when it computes, then it uses the values the target table shows.

## Data model

Unchanged (see non-goals). Derived columns stay computed in `spacialProperties`.

## Tests

| AC       | Test type      | File                                                                        |
| -------- | -------------- | --------------------------------------------------------------------------- |
| AC4      | Unit (fixture) | `blocksuite/affine/all/src/__tests__/database/relation-compat.unit.spec.ts` |
| AC5, AC6 | Unit           | `.../relation-lifecycle.unit.spec.ts`                                       |
| AC7      | Unit           | `.../row-icon.unit.spec.ts`                                                 |
| AC8      | Unit           | `.../relation-index.unit.spec.ts`                                           |
| AC9      | Unit           | `.../rollup.unit.spec.ts`, `.../relation-filter.unit.spec.ts`               |
| AC2, AC3 | PR evidence    | each PR's quality gate section                                              |

## Open questions

- None open. PR 2 was decided while implementing PR 7 (see decisions).

## Decisions

| Date       | Decision                                                                                                                                                                                                                                                                                                                            | Rationale                                                                                                                                                                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-20 | Full upstream-ready rework before stage 2 (Alex, decision card option B)                                                                                                                                                                                                                                                            | The retro review found bugs and a gap to the maintainers' bar.                                                                                                                                                                                                                                   |
| 2026-12-20 | Ask the maintainers before PR 3: comment on issue [#15157](https://github.com/toeverything/AFFiNE/issues/15157#issuecomment-7885706581) instead of a new Discussion (Alex)                                                                                                                                                          | Discussion [#8881](https://github.com/toeverything/AFFiNE/discussions/8881) was closed by a maintainer: "We will advance and refine this feature in the next major version(0.28)". Asked whether they build it internally or accept community PRs.                                               |
| 2026-12-20 | Row icons go upstream as part of the stack (Alex)                                                                                                                                                                                                                                                                                   | Independent, useful feature; same quality bar.                                                                                                                                                                                                                                                   |
| 2026-12-20 | Lift the wait for the maintainers: implement PR 3 to 8 in the fork now; upstream submission is deferred (Alex)                                                                                                                                                                                                                      | The maintainers have not answered on #15157 and Alex wants to use the feature. Every PR keeps the upstream bar, so it can still be offered later if they accept community PRs.                                                                                                                   |
| 2026-12-20 | PR 2 dropped: PR 7 reverts the title cell CSS to upstream                                                                                                                                                                                                                                                                           | The change centred the title in tall rows and stretched only the title cell, a layout preference unrelated to the icon. Upstream keeps every cell top-aligned and lines up the icon and the text with `marginTop`; a row icon sits in the same box as the block glyph, so it needs nothing more. |
| 2026-12-20 | PR 7: the picker helper lives in the database block, built from `IconPickerService` (affine-shared) and `createPopup` (affine-components)                                                                                                                                                                                           | affine-shared cannot depend on affine-components, which owns the popup layer. Composing the two shared pieces removes the borrowed callout element and the own click-outside logic without touching the callout block.                                                                           |
| 2026-12-20 | PR 8: one generic `TranslationService` in affine-shared instead of a feature-named one; the database block passes typed keys only and shows the key where the app has no text; row icon labels use neutral `com.affine.database.row-icon.*` keys; word-based view filter labels of a filtered relation are translated, symbols stay | English texts live only in the app's `en.json`, so BlockSuite and the app cannot drift. Alex tests in German, so the filter conditions need German texts; data-view itself stays English until the maintainers agree on i18n in BlockSuite.                                                      |
| 2026-12-20 | Spec agreed (Alex)                                                                                                                                                                                                                                                                                                                  |                                                                                                                                                                                                                                                                                                  |
