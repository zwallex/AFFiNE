@AGENTS.md

## Claude-specific

- Build features following the `feature-zyklus` skill: spec, plan, tests first, implementation, evidence, review.
- Before opening a PR with code, run `/quality-gate` (`.claude/commands/quality-gate.md`).
- After every file change a hook (`.claude/settings.json`) formats and lints the changed file. If it reports errors, fix those first.
- Scope large searches in the monorepo (over 1,000 packages) to `blocksuite/affine/` and `packages/frontend/core/src/`.
