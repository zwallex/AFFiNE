# 0005: Open linked rows from relation chips

Status: implemented (agreed 2026-12-20)
Stage: 2 (follow-up of 0003)

## Goal

Clicking a chip in a relation, reverse relation or filtered relation cell takes the user to that row: the database it lives in scrolls into view and the row opens in its detail panel, whether the row is in the same doc or in another doc of the workspace.

## Background

After 0003 a chip shows the linked row (icon and title) but is plain text. AFFiNE already has everything needed to reach a block:

- A block link is a doc id plus `ReferenceParams` (`mode`, `blockIds`). Blocks emit it through `RefNodeSlotsProvider.docLinkClicked`; the app opens the doc (active view, or a new tab on Ctrl/Cmd click via `isNewTabTrigger`), passes `blockIds` to the editor, and the editor sets a `HighlightSelection` with them. This is how `Copy link to block` links and linked-doc chips work today.
- A database row is a block (a child of the database block), so `blockIds: [rowId]` is a valid link to it. But rows are rendered by data-view, not as block views, so the scroll-anchoring widget finds no view for the row and the link does nothing today.
- `DataViewRootUILogic.openDetailPanel({ view, rowId })` opens a row's detail panel through the `PeekViewProvider` (row detail, or the doc peek for a row that links a doc), the same as clicking the expand icon of a row.

So the feature is two small pieces: chips emit a block link to their row, and the database block answers a highlight of one of its rows by scrolling to itself and opening that row.

## Non-goals

- Highlighting the row inside the table or kanban (data-view has no row highlight; the detail panel is the visible target).
- Fixing the doc peek view, which drops `params` of links clicked inside it (upstream `doc-peek-view.tsx` passes them outside `docRef`). A cross-doc chip clicked inside a peek opens the other doc without opening the row.
- Edgeless mode: links use `mode: 'page'`, as `Copy link to block` does.
- A changed URL format. `blockIds=<rowId>` is the existing block link format.

## Acceptance criteria

- [x] AC1: Given a relation cell whose linked row is in a database of the same doc, when the user clicks its chip, then the target database scrolls into view and the row's detail panel opens. The cell does not enter edit mode.
- [x] AC2: Given a relation cell whose linked row is in a database of another doc, when the user clicks its chip, then that doc opens in the active view, its database scrolls into view and the row's detail panel opens, also if the doc was not loaded before.
- [x] AC3: Given AC2, when the user Ctrl/Cmd-clicks the chip instead, then the doc opens in a new tab (app behaviour for block links), and the row opens there.
- [x] AC4: Reverse relation and filtered relation chips behave like AC1-AC3.
- [x] AC5: Given a linked row whose title links a doc, when its chip is clicked, then the doc peek with the row's properties opens, as clicking that row's expand icon does.
- [x] AC6: Chips are focusable buttons: Enter or Space on a focused chip does what a click does.
- [x] AC7: Given the flag `enable_database_relation` is off, block links to rows behave as upstream (the row link watcher does not listen to highlights). Chips of relations created earlier still work within the doc and open the row's doc otherwise.
- [ ] AC8: Given a read-only doc, chips still navigate.

## Data model

Nothing stored. The link is `{ pageId: <doc of the target database>, params: { mode: 'page', blockIds: [rowId] } }`.

## Design

- `row-link-watcher.ts` (new, database block): a `LifeCycleWatcher` with `openRow(rowId)`, which scrolls the row's database into view and calls `openRowDetail(rowId)`. If the row's model or the database block view is not there yet (doc still syncing, block not rendered), it waits for exactly those two to be added, and stops waiting on the next pointer or key input, so a stale link never pops a panel up later. A newer request or unmount cancels a pending one.
- While the flag is on, the watcher also listens to `selection.slots.changed`: a page-mode `HighlightSelection` whose first block is a row (and that is not a comment jump, `highlight: false`) calls `openRow` one animation frame later. `slots.changed` is used rather than the selection signal, because the scroll-anchoring widget clears the highlight synchronously when it sees it. The frame matters: the app moves focus right after it sets the highlight, which closes a detail panel opened in the same frame (seen in the app).
- `properties/relation/open-row.ts` (new): `openLinkedRow(std, target, rowId, event?)`. Same doc and no new-tab modifier: `std.get(RowOpenerIdentifier).openRow(rowId)` (`RowOpenerIdentifier` in `properties/relation/row-opener.ts`, implemented by the watcher, so cells do not import the block view that renders them), no navigation, no selection change. Otherwise emit `docLinkClicked` with the event, so the app decides active view, new tab or peek as for any block link. `linkedRowOpener` builds the chip handler for both cell types.
- `DatabaseBlockComponent.openRowDetail(rowId)` (new public method, 10 lines with JSDoc): opens the detail panel in the current view through `dataViewRootLogic.openDetailPanel`.
- `chips.ts`: `renderRelationChip` takes an optional `onOpen`; with it the chip is a native `<button>` with a pointer cursor, a hover colour and a focus outline. Relation, reverse and filtered relation cells pass it.
- Behaviour change beyond chips (to name in an upstream PR): with the flag on, any page-mode block link to a row, e.g. `Copy link to block` of a row or a search result, now opens the row too.

## Affected files

- `blocksuite/affine/blocks/database/src/properties/relation/{open-row,row-opener}.ts` (new)
- `blocksuite/affine/blocks/database/src/row-link-watcher.ts` (new)
- `blocksuite/affine/blocks/database/src/properties/relation/{chips,cell-renderer,cell-renderer-css}.ts`
- `blocksuite/affine/blocks/database/src/properties/relation-filter/cell-renderer.ts`
- Upstream files: `database-block.ts` (`openRowDetail`), `view.ts` (register the watcher).

## Tests

| AC           | Test type  | File                                                                                                                                                                                                                                                                             |
| ------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC1-AC3, AC7 | Unit       | `blocksuite/affine/all/src/__tests__/database/relation-open-row.unit.spec.ts`: chip opens in place or emits a block link by doc and modifier; watcher opens, waits, cancels on newer link or user input, ignores comment jumps and non-rows, respects the flag, stops on unmount |
| AC1-AC5      | Playwright | Manual run against `yarn dev`, screenshots in the PR                                                                                                                                                                                                                             |
| AC6-AC8      | Playwright | Manual run, noted in the PR                                                                                                                                                                                                                                                      |

## Decisions

| Date       | Decision                                              | Rationale                                                                                  |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 2026-12-20 | Reuse block links (`blockIds: [rowId]`), no new param | Existing mechanism in BlockSuite and the app; links to rows copied elsewhere work as well. |
| 2026-12-20 | Same-doc clicks do not navigate                       | No history entry or URL change for a jump within the page; works inside peeks as well.     |
