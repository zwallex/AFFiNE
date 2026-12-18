# AFFiNE-Fork (zwallex/AFFiNE)

Fork von [toeverything/AFFiNE](https://github.com/toeverything/AFFiNE). Ziel: Datenbank-Relationen, Rollups und Lookups wie in Notion. Branch-Modell, Upstream-Sync und Upstream-PRs: [fork/README.md](fork/README.md).

## Befehle

Node 22 (`.nvmrc`), Yarn 4 über `.yarn/releases` (in Umgebungen ohne Corepack: `node .yarn/releases/yarn-4.18.0.cjs` statt `yarn`).

- Setup: `yarn install` (dauert ca. 1,5 min), danach einmal `yarn affine @affine/i18n build`
- Dev-Server Web: `yarn dev -p @affine/web`
- Unit-Tests Datenbank/Data-View: `yarn vitest --run --project '*data-view*'` (ca. 10 s)
- Einzelne Testdatei: `yarn vitest --run <pfad>`
- Lint einzelner Dateien: `yarn oxlint --deny-warnings <dateien>` und `yarn oxfmt --check <dateien>`
- Lint gesamt: `yarn lint` (ca. 2 min)
- Typprüfung gesamt: `yarn typecheck`
- E2E BlockSuite (Playwright): `yarn workspace @blocksuite/playground build && yarn workspace @affine-test/blocksuite test <filter>`

## Fertig heißt

1. Spec in `fork/specs/` existiert und ihre Akzeptanzkriterien sind erfüllt.
2. Neue Logik hat Unit-Tests, die vor der Implementierung rot waren.
3. `oxlint`, `oxfmt --check` und die betroffenen Tests sind grün, `yarn typecheck` ist grün.
4. Ausgabe der Prüfbefehle steht im PR (Beleg, nicht Behauptung).
5. Neues Verhalten liegt hinter dem Feature-Flag `enable_database_relation`, solange es nicht stabil ist.

## Architektur in Kürze

- Datenbank-Block: Modell in `blocksuite/affine/model/src/blocks/database/` (`columns`, `cells`, `views` im Y.Doc des Docs). Zeilen sind Kind-Blöcke im selben Doc.
- Property-Typen: `blocksuite/affine/blocks/database/src/properties/<typ>/` (`define.ts` mit zod-Schema, `cell-renderer.ts`), registriert in `properties/index.ts`. Generische Typen in `blocksuite/affine/data-view/src/property-presets/`.
- Berechnete Werte: `spacialProperties` in `blocksuite/affine/blocks/database/src/data-source.ts`. Abgeleitete Spalten (Rückrichtung, Rollup, Lookup) gehören hierhin und werden nie gespeichert.
- BlockSuite darf nicht von `packages/frontend/core` abhängen. Doc-übergreifende Zugriffe laufen über ein Service-Interface in `@blocksuite/affine-shared/services`, implementiert in `packages/frontend/core`.
- Feature-Flags: `blocksuite/affine/shared/src/services/feature-flag-service.ts`.

## Konventionen

- Commits und PR-Titel: Conventional Commits, z. B. `feat(database): ...` (Upstream erzwingt das per CI).
- Code, Kommentare, Commit-Messages auf Englisch. Specs und Fork-Doku auf Deutsch.
- Eigene Features gekapselt halten: neue Dateien und neue Property-Typen statt Umbauten in Upstream-Code. Jede Änderung an Upstream-Dateien kostet später Merge-Aufwand.
- Fork-eigene Dateien nur in `fork/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/workflows/fork-*.yml`.

## Verboten

- Kein Commit direkt auf `canary` (reiner Upstream-Spiegel) oder `fork/main` (nur per PR).
- Keine Änderungen in `packages/backend/` (Enterprise-Lizenz) ohne ausdrückliche Absprache.
- Keine Secrets, `.env`-Dateien oder echten Personendaten in Repo, Tests oder Specs.
- Keine Tests abschalten oder `skip`/`only` committen, um grün zu werden.

## Stolpersteine

- Der Database-Block selbst hat keine Unit-Tests; Tests für neue Typen neben dem Code in `__tests__/` anlegen und eine `vitest.config.ts` analog zu `blocksuite/affine/data-view/` ergänzen.
- Zwei Yjs-Instanzen brechen Tests: `yjs` ist in `vitest.config.ts` auf `node_modules/yjs` gepinnt, nicht umgehen.
- Upstream-Workflows (`build-test.yml`, `release*.yml`) laufen im Fork nicht sinnvoll; im Fork zählt `fork-ci.yml`.
