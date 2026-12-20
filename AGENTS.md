# AFFiNE fork (zwallex/AFFiNE)

Fork of [toeverything/AFFiNE](https://github.com/toeverything/AFFiNE). Goal: Notion-style database relations, rollups and lookups. Branch model, upstream sync and upstream PRs: [fork/README.md](fork/README.md).

## Commands

Node 22 (`.nvmrc`), Yarn 4 from `.yarn/releases` (where Corepack is unavailable, use `node .yarn/releases/yarn-4.18.0.cjs` instead of `yarn`).

- Setup: `yarn install` (about 1.5 min), then once `yarn affine @affine/i18n build`
- Web dev server: `yarn dev -p @affine/web`
- Unit tests database/data-view: `yarn vitest --run --project '*data-view*'` (about 10 s)
- Single test file: `yarn vitest --run <path>`
- Lint single files: `yarn oxlint --deny-warnings <files>` and `yarn oxfmt --check <files>`
- Lint everything: `yarn lint` (about 2 min)
- Typecheck everything: `yarn typecheck`
- BlockSuite E2E (Playwright): `yarn workspace @blocksuite/playground build && yarn workspace @affine-test/blocksuite test <filter>`

## Definition of done

1. A spec exists in `fork/specs/` and its acceptance criteria are met.
2. New logic has unit tests that were red before the implementation.
3. `oxlint`, `oxfmt --check` and the affected tests are green, `yarn typecheck` is green.
4. The output of the check commands is in the PR (evidence, not claims).
5. New behaviour sits behind the feature flag `enable_database_relation` until it is stable.
6. The pre-PR quality gate in [fork/quality/gate.md](fork/quality/gate.md) ran (independent review against [fork/quality/checklist.md](fork/quality/checklist.md), simplify pass) and its result is in the PR. Read the checklist before writing code: upstream closes PRs below its quality bar without discussion.

## Architecture in brief

- Database block: model in `blocksuite/affine/model/src/blocks/database/` (`columns`, `cells`, `views` in the doc's Y.Doc). Rows are child blocks in the same doc.
- Property types: `blocksuite/affine/blocks/database/src/properties/<type>/` (`define.ts` with zod schema, `cell-renderer.ts`), registered in `properties/index.ts`. Generic types live in `blocksuite/affine/data-view/src/property-presets/`.
- Computed values: `spacialProperties` in `blocksuite/affine/blocks/database/src/data-source.ts`. Derived columns (reverse relation, rollup, lookup) belong here and are never stored.
- BlockSuite must not depend on `packages/frontend/core`. Cross-doc access goes through a service interface in `@blocksuite/affine-shared/services`, implemented in `packages/frontend/core`.
- Feature flags: `blocksuite/affine/shared/src/services/feature-flag-service.ts`.

## Conventions

- Everything in the repo is in English: code, comments, commits, PRs, specs, docs.
- Commits and PR titles: Conventional Commits with a scope from `tools/commitlint/.commitlintrc.json`; BlockSuite and database work uses `editor`, e.g. `feat(editor): ...` (`database` and `data-view` are rejected by upstream CI).
- Keep our features encapsulated: new files and new property types rather than rewrites of upstream code. Every change to an upstream file costs merge effort later.
- Fork-only files live in `fork/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/workflows/fork-*.yml`.

## Forbidden

- No direct commits to `canary` (pure upstream mirror) or `fork/main` (PRs only).
- No changes in `packages/backend/` (Enterprise licence) without explicit agreement.
- No secrets, `.env` files or real personal data in the repo, tests or specs.
- Never disable tests or commit `skip`/`only` to get green.

## Pitfalls

- The database block itself has no unit tests; put tests for new types next to the code in `__tests__/` and add a `vitest.config.ts` modelled on `blocksuite/affine/data-view/`.
- Two Yjs instances break tests: `yjs` is pinned to `node_modules/yjs` in `vitest.config.ts`, do not work around it.
- Upstream `.gitignore` ignores `/*.md` at the root: add new root Markdown files with `git add -f`.
- Upstream workflows (`build-test.yml`, `release*.yml`) are not useful in the fork; `fork-ci.yml` is what counts.
