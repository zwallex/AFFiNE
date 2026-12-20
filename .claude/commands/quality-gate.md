---
description: Run the pre-PR quality gate (checks, independent review, simplify) on the current branch
---

Run the pre-PR quality gate in `fork/quality/gate.md` on the current branch against `origin/fork/main` (or `$ARGUMENTS` as the base, if given).

1. Run the checks of step 1 and keep their output.
2. Start one reviewer subagent with the reviewer prompt from `fork/quality/gate.md`. Give it only the diff and `fork/quality/checklist.md`, not the spec or your reasoning.
3. Run `/simplify` on the changed files.
4. Fix every major and minor finding, or note why it is accepted. Re-run the checks for the touched files.
5. Print the `## Quality gate` section for the PR description.
