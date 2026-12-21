# Working in this fork

This fork adds database relations (relation, rollup, lookup) to AFFiNE.

## Branch model

| Branch             | Purpose                                                                                | Rules                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `canary`           | Mirror of `toeverything/AFFiNE:canary`                                                 | Never commit directly. Update with "Sync fork" on GitHub or `fork/scripts/sync-upstream.sh`.                        |
| `fork/main`        | Integration branch: upstream plus our features. Builds and deployments come from here. | PRs only. Upstream comes in by merging `canary` (no rebase, so the deployment history stays stable).                |
| `feat/<topic>`     | One feature, e.g. `feat/database-relation`                                             | Branch off `fork/main`, PR into `fork/main`, squash or a clean commit series.                                       |
| `upstream/<topic>` | Optional: a feature prepared as a PR to upstream                                       | Branch off `canary`, `cherry-pick` only the feature commits, without `fork/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`. |

## Feature workflow

1. Write a spec in `fork/specs/NNNN-<topic>.md` from [specs/TEMPLATE.md](specs/TEMPLATE.md) and get it agreed.
2. Create `feat/<topic>` from `fork/main`.
3. Tests first, then the implementation, behind the feature flag `enable_database_relation`.
4. Open a PR into `fork/main` with evidence (output of tests, lint, typecheck). CI: `.github/workflows/fork-ci.yml`.
5. After the merge: turn lessons learned into a rule in `AGENTS.md`, a test or a hook.

## Upstream sync

```bash
fork/scripts/sync-upstream.sh   # fetches upstream/canary, updates canary, merges into fork/main on branch sync/<date>
```

The script never pushes to `fork/main`; it creates a branch `sync/<date>`. Resolve conflicts there, open a PR into `fork/main`, wait for CI.

## Upstream PRs

Before any upstream PR, meet [quality/checklist.md](quality/checklist.md) and run the gate in [quality/gate.md](quality/gate.md). Upstream requires a signed CLA (<https://cla-assistant.io/toeverything/AFFiNE>), Conventional Commit titles and, for larger features, prior agreement in a GitHub Discussion. The author email of every commit must be linked to a GitHub account that has signed the CLA.

## GitHub Actions in the fork

The upstream workflows (`build-test.yml`, `release*.yml`, `copilot-*.yml`, `build-images.yml`) need upstream secrets and large runners. Disable them one by one under **Actions** in the fork ("Disable workflow") and keep only `Fork CI` active. Do not edit the files themselves, or every sync will conflict.

## Server image

`.github/workflows/fork-image.yml` builds `ghcr.io/zwallex/affine` on every push to `fork/main`, tagged `fork` and `fork-<sha>`, for `linux/amd64`.

- Base: the upstream server image (`ghcr.io/toeverything/affine:canary` by default, pinned by digest per run). Only `/app/static` is replaced with the fork's web and mobile builds; the admin panel stays upstream.
- Why not a full build: the server's native module needs upstream license keys at compile time. Without them a self-hosted server allows 0 seats and 0 storage.
- The frontend version is set to the base image's version. The run summary names the base digest.
- The image sets `AFFINE_ENV=dev`, because a canary base gives the frontend a date version (`YYYY.M.D-canary.N`) that the server rejects outside the canary namespace: realtime requests fail, doc sync never finishes and the quota does not load. Side effects: GraphQL errors carry stack traces, phones get the mobile UI, the release channel reads `canary`. The server also rejects a canary client version older than 62 days, so rebuild the image at least every two months.
- Limit: this only works while the fork changes frontend code. A backend change needs a full build again.
- Another base (e.g. a stable tag): run the workflow by hand with `base-image`. Pull requests that touch the image build it without pushing.
