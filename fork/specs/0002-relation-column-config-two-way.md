# 0002: Column-level relation config and two-way relations

Status: agreed
Stage: 1b (between stage 1 same-doc and stage 2 cross-doc)

## Goal

A relation property is bound to one target database once, in the property's own menu, and its cells only pick rows. The relation can be edited from both sides: on the target database the paired property is a normal relation cell with a row picker, and both sides always show the same links.

## Background: behaviour after stage 1

Findings from testing 0001 against the code on `fork/main` (7a8276d):

1. The target database is already stored per property (`column.data.targetDatabaseId`), not per cell. But the only place to choose it is the "Linked database" select at the top of every cell's picker (`properties/relation/cell-renderer.ts`, `renderHeader`). So every cell looks as if it needed its own target, and changing the select in any cell silently retargets the whole property and clears every cell of it. Rollup and filtered relation are configured the same way, inside the cell.
2. Choosing a target adds a `relation-reverse` property to the target database (`ensureReverseProperty`). Its cell is read-only by design (`ReverseRelationCell` renders chips only), and `relation-reverse` is never offered in the "add property" menu. So links can only be made from the owning side. This is a limitation of the upstream stack, not a regression.

## Non-goals

- Relations to a database in another doc (stage 2). The design below must not block it; see "Fit with stage 2".
- Self-relations (a database relating to itself). Possible later; the candidate list keeps excluding the own database for now.
- Relation limits ("one row only"), Notion import, lookup columns.
- Changing the stored data model of 0001.

## Acceptance criteria

Column-level config

- [x] AC1: Given a `relation` property, when the user opens its property menu (table header, virtual table header, mobile header, and the field menu of the row detail panel, which is how kanban cards are edited), then it offers "Linked database" with the databases on the page except the own one, the current one marked.
- [x] AC2: When a user changes the type of a property to `relation` or adds a new `relation` property, then the "Linked database" menu opens right away, so a new relation is bound before its first cell is edited.
- [x] AC3: The cell picker no longer contains a database select. A cell of a relation without a target shows a short hint that the linked database is set in the property menu.
- [x] AC4: Retargeting a relation that has stored links asks for confirmation ("N links will be removed") before it clears the cells. Retargeting stays one undo step, as in 0001.
- [x] AC5: Rollup (relation property, target property, calculation) and filtered relation (relation property, target property, condition, threshold) are configured in their property menus as well, not inside cells.

Two-way relation

- [x] AC6: The relation's property menu has a switch "Show on <target database>" (on by default for new relations). On adds the paired `relation-reverse` property to the target database, off removes it. Existing relations from stage 1 keep their reverse property.
- [x] AC7: A cell of a `relation-reverse` property opens the same row picker as a relation cell, listing the rows of the source database. Checking row X of the source in the cell of row Y adds Y's id to X's stored relation cell; unchecking removes it. The reverse value stays derived, nothing is stored on the reverse side.
- [x] AC8: After any edit on either side, the relation cell on A and the reverse cell on B describe the same set of links (property-based test over random edit sequences on both sides, plus row deletion).
- [x] AC9: An edit from the reverse side is one transaction and one undo step, even when it changes the cells of several source rows.
- [x] AC10: Deleting the reverse property only removes the two-way display (same as switching AC6 off); the relation and its links stay. Deleting the relation removes its reverse property, as in 0001.
- [x] AC11: The reverse property can be renamed and hidden like any other property; filters, sorts, rollups and filtered relations keep working on it (they already resolve both directions in 0001).
- [x] AC12: With the flag `enable_database_relation` off, existing relation and reverse cells still render their links; editing them from both sides keeps working (0001 already keeps values visible with the flag off; the flag only gates the "add property" menu).

Kanban

- [x] AC13: On a kanban card, relation and reverse cells open the same row picker as in the table (same cell renderer), and the property config of AC1, AC5 and AC6 is reachable from the field menu of the card's detail panel.

Languages

- [x] AC14: Every user-facing string added by the relation feature (0001 and this spec: menu items, hints, confirmation, picker texts, chip fallbacks such as "Untitled", the rollup calculation names, the experimental flag's name and description) is translated in English and German and follows the app language. A missing German key falls back to English.

## Design

### Where the config lives

data-view builds the property menu in three places with type-specific branches (`Number Format` in `view-presets/table/pc/header/database-header-column.ts`, `pc-virtual/group/top/header/single-column-header.ts`, `mobile/column-header.ts`). Adding three more `if type === ...` branches per file for relation, rollup and filtered relation would grow the merge cost on every upstream sync.

Instead, add one optional extension point to the property renderer in data-view:

```ts
// core/property/renderer.ts
export interface Renderer<...> {
  type: string;
  icon?: UniComponent;
  cellRenderer: CellRenderer<Data, RawValue, JsonValue>;
  /** Extra items for this property's menu, e.g. what it points at. */
  menuItems?: (property: Property<RawValue, JsonValue, Data>) => MenuConfig[];
}
```

The three header files spread `property.meta$.value?.renderer.menuItems?.(property) ?? []` after the type item. That is one line per upstream file plus the type. Everything relation-specific stays in fork-owned files under `blocks/database/src/properties/`. The hook is generic enough to be upstreamable on its own.

AC2 (open the menu right after choosing the type) uses the existing "type changed" path of the header; if that needs a second upstream hook, it is acceptable to drop AC2 to a follow-up.

### Two-way: derived and editable, not two stored arrays

Two ways to make the relation editable from both sides:

|                      | A: editable derived reverse (proposed)                  | B: paired stored relations (Notion style)                                                    |
| -------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Stored               | only A's relation cells, as in 0001                     | both sides store row id arrays                                                               |
| Edit on B            | rewrites the matching cells on A                        | writes B, then mirrors into A                                                                |
| Drift                | impossible, one source of truth                         | possible if the mirror write fails or two clients edit both sides offline; needs repair code |
| Migration            | none                                                    | stage 1 reverse columns must be converted to stored columns                                  |
| Cross-doc read on B  | needs A's doc loaded to scan (needed for titles anyway) | ids available locally, titles still need A's doc                                             |
| Cross-doc write on B | writes into A's doc                                     | writes into both docs, not atomic                                                            |

A keeps the stage 1 model, needs no migration and cannot drift. B only wins on reading ids without loading the other doc, and that saves nothing because the chips need the other doc's titles anyway. Proposed: A.

Write path for AC7, in `properties/relation/resolve.ts`:

```ts
setReverseLinks(store, source, sourcePropertyId, targetRowId, nextSourceRowIds);
```

computes the added and removed source rows, and in one `store.transact` appends or removes `targetRowId` in each affected source row's stored array (dropping orphan ids on the way, as `toggle` does today). `reverse-define.ts` keeps `setValue` as a no-op, so pastes and generic updates still cannot store anything on the reverse side; the picker calls the write path directly.

### Translations

BlockSuite has no i18n today: the whole upstream database UI ("Hide In View", "Number Format", ...) is hard-coded English, also in a German app. Only the app shell around it is translated through `@affine/i18n`. So German for the relation feature needs a bridge, built the same way as the cross-doc service:

- `blocksuite/affine/shared/src/services/`: a small `DatabaseRelationI18nService` interface (`t(key, params?)`), with an English fallback implementation inside BlockSuite so tests and the playground work without the app.
- `packages/frontend/core`: provides the implementation with `I18n.t`, keys under `com.affine.database.relation.*` in `packages/frontend/i18n/src/resources/en.json` and `de.json`.
- The flag's display name and description in `constant.ts` move from plain text to i18n keys.

Translating the rest of the upstream database UI is out of scope; it would touch many upstream files.

## Fit with stage 2 (cross-doc)

- Column config: the "Linked database" menu later lists databases from other docs (from the doc-database index, pattern `doc-database-backlinks.ts`) and stores the optional `targetDocId` from 0001's stage 2 note. The menu item is the natural place for that search; a select inside every cell would not have been.
- Reverse side: `relation-reverse` gets the optional `sourceDocId`. Reading loads A's doc (already needed for titles), writing runs `setReverseLinks` in A's doc. With A, there is still exactly one stored side, so a cross-doc relation cannot drift either; the only cross-doc risk is that A's doc is not loaded yet, which the stage 2 service handles.
- Creating the reverse property in another doc means writing into that doc's database block when the user switches AC6 on. Stage 2 decides whether that is allowed for read-only docs.

## Data model

Unchanged from 0001. No migration. `relation.data` stays `{ targetDatabaseId }`; whether the reverse is shown is not stored as a flag, it is the existence of the paired `relation-reverse` property.

## Affected files

Fork-owned:

- `blocks/database/src/properties/relation/{cell-renderer.ts,resolve.ts,menu.ts (new)}`
- `blocks/database/src/properties/rollup/{cell-renderer.ts,menu.ts (new)}`
- `blocks/database/src/properties/relation-filter/{cell-renderer.ts,menu.ts (new)}`
- tests in `blocksuite/affine/all/src/__tests__/database/relation.unit.spec.ts`

Upstream files touched:

- `data-view/src/core/property/renderer.ts`: optional `menuItems`
- `data-view/src/view-presets/table/{pc/header/database-header-column.ts, pc-virtual/group/top/header/single-column-header.ts, mobile/column-header.ts}`, `data-view/src/core/detail/field.ts`: one spread each
- `shared/src/services/index.ts`: export of the i18n service interface
- `packages/frontend/core`: provide the i18n service; `modules/feature-flag/constant.ts`: i18n keys for the flag
- `packages/frontend/i18n/src/resources/{en.json,de.json}`: new keys

## Tests

| AC                             | Test type                                               | File                      |
| ------------------------------ | ------------------------------------------------------- | ------------------------- |
| AC1, AC5                       | Unit (menu config built from `menuItems`)               | `relation.unit.spec.ts`   |
| AC4, AC6, AC7, AC9, AC10, AC12 | Unit                                                    | same file                 |
| AC8                            | Unit, property-based over random edit sequences         | same file                 |
| AC14                           | Unit (every key used exists in `en.json` and `de.json`) | same file                 |
| AC2, AC3, AC11, AC13           | Manual, plus Playwright screenshots like stage 1        | `yarn dev -p @affine/web` |

## Open questions

- Grouping a kanban board by a relation property is not covered; later if needed.

## Decisions

| Date       | Decision                                                                                                                                                                         | Rationale                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 2026-12-19 | Spec approved by Alex                                                                                                                                                            |                                                                                          |
| 2026-12-19 | Rollup and filtered relation config move to the property menu as well                                                                                                            | Alex; same hook, otherwise the inconsistency stays                                       |
| 2026-12-19 | Two-way on by default for new relations                                                                                                                                          | Alex; matches stage 1 behaviour                                                          |
| 2026-12-19 | Kanban included via the row detail field menu                                                                                                                                    | Alex; one more upstream line, cell picker already shared                                 |
| 2026-12-19 | Relation strings in English and German via an i18n bridge service                                                                                                                | Alex; BlockSuite itself has no i18n                                                      |
| 2026-12-19 | Implementation: `menuItems` is spread once in `typeConfig` (`core/common/property-menu.ts`) instead of in the four header/detail files                                           | All four menus already use `typeConfig`, so two upstream files change instead of five    |
| 2026-12-19 | Implementation: AC2 keeps the property menu open after choosing a type with `menuItems`, so "Linked database" shows right below the type; it does not open the submenu by itself | Needs no second upstream hook                                                            |
| 2026-12-19 | Implementation: property type names ("Relation", "Rollup", ...) stay English like all upstream type names                                                                        | They come from static model configs; translating them would touch the upstream type menu |
