# Arbeitsweise im Fork

Dieser Fork erweitert AFFiNE um Datenbank-Relationen (Relation, Rollup, Lookup). Hintergrund und Etappenplan: [Recherche und Umsetzungsplan](https://claude.ai/artifact/WM7xFLwMQTwj5HwEkevYDK).

## Branch-Modell

| Branch             | Zweck                                                                             | Regeln                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `canary`           | Spiegel von `toeverything/AFFiNE:canary`                                          | Nie direkt committen. Aktualisieren mit „Sync fork“ auf GitHub oder `fork/scripts/sync-upstream.sh`.                   |
| `fork/main`        | Integrationsstand: Upstream plus unsere Features. Daraus wird gebaut und deployt. | Nur per PR. Upstream kommt per Merge von `canary` herein (kein Rebase, damit Deploy-Historie stabil bleibt).           |
| `feat/<thema>`     | Ein Feature, z. B. `feat/database-relation`                                       | Von `fork/main` abzweigen, PR nach `fork/main`, Squash oder saubere Commit-Folge.                                      |
| `upstream/<thema>` | Optional: Feature für einen PR an Upstream                                        | Von `canary` abzweigen, nur die Feature-Commits per `cherry-pick`, ohne `fork/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`. |

## Ablauf eines Features

1. Spec in `fork/specs/NNNN-<thema>.md` aus [specs/TEMPLATE.md](specs/TEMPLATE.md) anlegen und abstimmen.
2. Branch `feat/<thema>` von `fork/main`.
3. Tests zuerst, dann Umsetzung, hinter Feature-Flag `enable_database_relation`.
4. PR nach `fork/main` mit Belegen (Ausgabe von Tests, Lint, Typecheck). CI: `.github/workflows/fork-ci.yml`.
5. Nach Merge: Lernpunkte als Regel in `AGENTS.md`, als Test oder als Hook festhalten.

## Upstream-Sync

```bash
fork/scripts/sync-upstream.sh          # holt upstream/canary, aktualisiert canary, merged in fork/main auf Branch sync/<datum>
```

Das Skript pusht nichts nach `fork/main`, sondern legt einen Branch `sync/<datum>` an. Konflikte dort lösen, PR nach `fork/main`, CI abwarten.

## Upstream-PRs

Upstream verlangt eine unterschriebene CLA (<https://cla-assistant.io/toeverything/AFFiNE>), Conventional-Commit-Titel und für größere Features vorher eine Abstimmung per Discussion. Autor-E-Mail jedes Commits muss mit einem GitHub-Konto verknüpft sein, das die CLA unterschrieben hat.

## GitHub Actions im Fork

Die Upstream-Workflows (`build-test.yml`, `release*.yml`, `copilot-*.yml`, `build-images.yml`) brauchen Upstream-Secrets und große Runner. Im Fork unter **Actions** einzeln deaktivieren („Disable workflow“) und nur `Fork CI` aktiv lassen. Die Dateien selbst nicht ändern, sonst gibt es Merge-Konflikte beim Sync.
