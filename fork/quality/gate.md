# Pre-PR quality gate

Run this before opening any PR that contains code, into `fork/main` or upstream. Tests show that the code works; the gate checks that it looks like code the AFFiNE maintainers would merge. Criteria: [checklist.md](checklist.md). In Claude Code: `/quality-gate`.

## Steps

1. **Automatic checks green.** Run and keep the output for the PR:

   ```sh
   yarn affine @affine/i18n build && git status --porcelain   # no diff
   yarn lint:ox
   yarn lint:format
   yarn typecheck
   yarn affine bs-docs build && git status --porcelain       # no diff, only if BlockSuite exports changed
   yarn dedupe --check
   yarn vitest --run --project '*data-view*' --project '*database*'
   ```

   Plus the Playwright or manual evidence the spec's acceptance criteria ask for.

2. **Independent review.** A fresh reviewer (a subagent, not the session that wrote the code) gets only the diff and the checklist, never the spec rationale or our explanations, so it judges the code as a maintainer would. Use the prompt below. Diff: `git diff origin/fork/main...HEAD -- . ':!fork' ':!*.gen.ts' ':!**/i18n-completenesses.json'`.

3. **Simplify pass.** Remove duplication, reuse existing data-view and affine-shared utilities, delete dead code, shrink changes to upstream files. In Claude Code: `/simplify`.

4. **Fix findings.** Every finding of severity `major` or `minor` is fixed, or explicitly accepted with a reason. `nit` findings are optional. Re-run step 1 for the files touched.

5. **Document in the PR.** Add a `## Quality gate` section (template below).

6. **Before an upstream PR only:** a Discussion or issue with the maintainers agreed on direction and architecture (checklist A7), the branch is cut from `canary` without fork-only files, the title uses an allowed scope (A1).

## Reviewer prompt

```text
You review a pull request for the AFFiNE repository (toeverything/AFFiNE) as a
strict maintainer would. The maintainers close community PRs without
discussion if code quality is too low.

Input: the diff below and the checklist in fork/quality/checklist.md. You may
read any file in the repository to compare with existing patterns. You do not
get the author's reasoning; judge only the code.

Report findings, each with:
- severity: major (bug, data loss, broken invariant, would block merge),
  minor (would be flagged in review: checklist violation, pattern deviation,
  missing test, unbounded cost), nit (style, naming)
- file:line
- checklist item (e.g. B2) or "bug"
- what is wrong and the smallest fix

Look in particular for: bugs and edge cases, writes to derived data,
non-transactional paired changes, O(n*m) work per render, unsafe casts,
duplicated logic that data-view or affine-shared already offers, inline
styles, click-only elements, missing JSDoc on exports, dead code, changes to
upstream files larger than needed, and anything the PR title would not lead a
reader to expect.

Do not report what the linter or typechecker already enforces. Do not praise.
End with a verdict: "ready", "ready after minor fixes" or "not ready".
```

## PR section template

```markdown
## Quality gate

- Checks: lint, format, typecheck, i18n codegen, unit tests green (output below)
- Independent review: N findings (major X, minor Y, nit Z); fixed: ...; accepted with reason: ...
- Simplify pass: what changed
- Upstream files touched: list, lines changed in each
```
