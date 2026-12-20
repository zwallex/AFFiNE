# Upstream quality checklist

What a change must meet so that it could go upstream to `toeverything/AFFiNE` without being closed for code quality. Every item names its source. Items marked _(fork heuristic)_ are our own conclusions, not stated by the maintainers.

Read this before you write code, not only before the PR. The gate in [gate.md](gate.md) checks a diff against it.

## Why this exists

- Upstream closes PRs that miss its bar without discussion. On 2026-11-23 the maintainer account CommaBot closed nine open community PRs with the same message: "This pull request does not meet our code quality requirements, so we have decided to close it." Among them: the relation/rollup stack our fork builds on ([#15630](https://github.com/toeverything/AFFiNE/pull/15630) to [#15633](https://github.com/toeverything/AFFiNE/pull/15633)) and the formula property ([#15646](https://github.com/toeverything/AFFiNE/pull/15646)).
- Every PR author ticks: "I agree that maintainers may close the PR without discussion if they consider the code quality to be too low", and for AI-assisted code: "I have carefully reviewed it to ensure that the scope of the PR is consistent with what is claimed in the title and description, and that there are no redundant or invalid implementations." Source: [.github/PULL_REQUEST_TEMPLATE.md](../../.github/PULL_REQUEST_TEMPLATE.md).
- Maintainers rarely write line comments. The detailed review on community PRs comes from CodeRabbit; maintainers approve, rename or close. Examples: [#12671](https://github.com/toeverything/AFFiNE/pull/12671) (maintainer only asked for the CLA, merged), [#12679](https://github.com/toeverything/AFFiNE/pull/12679) (maintainer only fixed the title scope, merged), [#15631](https://github.com/toeverything/AFFiNE/pull/15631) (only CodeRabbit findings, then closed). So: treat every CodeRabbit-style finding of severity minor or higher as blocking _(fork heuristic)_.
- What does get merged in the database area: since 2026-08 every merged change under `blocksuite/affine/blocks/database` and `blocksuite/affine/data-view` is a focused fix of 1 to 5 files (e.g. [#16090](https://github.com/toeverything/AFFiNE/pull/16090), [#15900](https://github.com/toeverything/AFFiNE/pull/15900), [#15807](https://github.com/toeverything/AFFiNE/pull/15807)); no community feature of comparable size to ours was merged there (`git log origin/canary --since=2026-08-01 -- blocksuite/affine/blocks/database blocksuite/affine/data-view`).

## A. Hard gates (CI and process)

1. **PR title**: Conventional Commits with a scope from the allowed list. BlockSuite and database work uses `editor`, never `database` or `data-view` (those are rejected). Source: [tools/commitlint/.commitlintrc.json](../../tools/commitlint/.commitlintrc.json) `scope-enum`, checked by [pr-title-lint.yml](../../.github/workflows/pr-title-lint.yml); a maintainer renamed `feat(group-by)` to `feat(editor)` on [#12679](https://github.com/toeverything/AFFiNE/pull/12679).
2. **CLA** signed, every commit author email linked to a GitHub account. Source: [docs/CONTRIBUTING.md](../../docs/CONTRIBUTING.md); [#12671](https://github.com/toeverything/AFFiNE/pull/12671) was held up only by this.
3. **Lint**: `yarn lint:ox` (oxlint `--deny-warnings`, type-aware) and `yarn lint:format` (oxfmt). Source: `lint` job in [build-test.yml](../../.github/workflows/build-test.yml).
4. **Typecheck and generated files**: `yarn affine @affine/i18n build` leaves no diff, `yarn typecheck` is green, and `yarn affine bs-docs build` leaves no diff (public BlockSuite API changes regenerate the API docs). Source: `typecheck` job in build-test.yml.
5. **Dependencies**: `yarn dedupe --check` is clean; no new packages without a reason. Source: `lint` job in build-test.yml.
6. **Tests**: unit tests (`yarn test`), BlockSuite Playwright (`@affine-test/blocksuite`) and app E2E run in CI with `--forbid-only`. Add tests where it makes sense. Source: build-test.yml, CONTRIBUTING.md.
7. **Agreement first**: for bigger changes open a Discussion or talk to the maintainers before the PR; do not start on issues still in triage. Source: CONTRIBUTING.md, step 1. CommaBot's close message also points to "open an issue to describe your request" ([#15646](https://github.com/toeverything/AFFiNE/pull/15646)).

## B. Review findings that sank comparable PRs

Taken from CodeRabbit reviews on the closed database PRs. Check each against the diff.

1. **Derived data is never stored or written.** Computed columns (reverse relation, rollup, filtered relation) only compute; no write path reaches them. ([#15631](https://github.com/toeverything/AFFiNE/pull/15631))
2. **Paired changes in one transaction.** Creating, duplicating, retyping or deleting a property that owns another (relation and its reverse) handles the partner in the same transaction; no orphan that resolves to nothing. ([#15631](https://github.com/toeverything/AFFiNE/pull/15631))
3. **Complexity is bounded.** No O(source × target) recomputation per render; build a reactive index (`computed`) once. No unbounded expansion of nested values. ([#15631](https://github.com/toeverything/AFFiNE/pull/15631), [#15646](https://github.com/toeverything/AFFiNE/pull/15646))
4. **Consistent results across views.** Grouped, filtered and ungrouped views and statistics read values the same way (serialized value, not raw arrays). ([#15646](https://github.com/toeverything/AFFiNE/pull/15646))
5. **Accessibility.** Clickable things are native buttons or handle Enter and Space; no click-only `div`. ([#15631](https://github.com/toeverything/AFFiNE/pull/15631))
6. **Type safety at runtime.** No `as` casts on unknown data, no `any`; use type guards or zod parsing. Defensive handling of `undefined` in event handlers. ([#12619](https://github.com/toeverything/AFFiNE/pull/12619))
7. **No duplication.** No copy of logic that already exists in data-view or affine-shared; no duplicated imports; shared defaults in one helper. ([#12619](https://github.com/toeverything/AFFiNE/pull/12619))
8. **Styles in CSS modules.** Styles live in `*-css.ts` (vanilla-extract); no inline style strings, no arbitrary `z-index` values. ([#12619](https://github.com/toeverything/AFFiNE/pull/12619))
9. **No hard-coded locale assumptions** (week start, number and date formats). ([#12619](https://github.com/toeverything/AFFiNE/pull/12619))
10. **Reuse the existing abstractions.** A maintainer's one comment on [#12619](https://github.com/toeverything/AFFiNE/pull/12619) (zzj3720) was to add a type to the data-view type system (`t.relativeDate`) instead of special-casing it. Extend `propertyType`, `t.*`, filters and statistics rather than building parallel ones.
11. **Doc comments on exported API.** CodeRabbit's pre-merge check failed [#15646](https://github.com/toeverything/AFFiNE/pull/15646) on docstring coverage (0 % against its 80 % default). Exported functions, classes and types get a short JSDoc that says why, not what.

## C. Codebase conventions

Derived from the existing code; follow the nearest upstream example (`properties/link`, `data-view/src/property-presets/*`).

1. Property types: `define.ts` (`propertyType(...).modelConfig` with zod schemas), `cell-renderer.ts`, `cell-renderer-css.ts`, registered in `properties/index.ts`.
2. State with `@preact/signals-core` (`signal`, `computed`); no side effects inside `computed`.
3. BlockSuite never imports from `packages/frontend/core`; cross-layer access goes through a service in `@blocksuite/affine-shared/services`, implemented in core.
4. Minimal footprint in upstream files: new behaviour in new files; changes to existing files are small, generic hooks that make sense without our feature.
5. No dead code, no commented-out code, no `TODO` without an issue, no debug logging.
6. Names say what a thing is in domain terms; comments explain why.
7. New user-facing strings: BlockSuite has no i18n today, so any bridge we add is a design decision to raise with the maintainers before an upstream PR _(fork heuristic)_.

## D. Size and scope _(fork heuristic)_

1. One concern per PR. Title and description match the diff exactly.
2. Aim for under about 400 changed lines excluding tests and generated files; split larger work into a stack where each PR builds, passes and makes sense on its own.
3. Fork-only files (`fork/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, `fork-*.yml`) never go upstream.
4. Feature flag: new behaviour behind `enable_database_relation`, and the flag check lives in one place.
