@AGENTS.md

## Claude-spezifisch

- Features nach dem Ablauf des Skills `feature-zyklus`: Spec, Plan, Tests zuerst, Umsetzung, Belege, Review.
- Nach jeder Dateiänderung läuft ein Hook (`.claude/settings.json`), der die geänderte Datei formatiert und lintet. Meldet er Fehler, zuerst diese beheben.
- Große Suchen im Monorepo (über 1.000 Pakete) gezielt auf `blocksuite/affine/` und `packages/frontend/core/src/` eingrenzen.
