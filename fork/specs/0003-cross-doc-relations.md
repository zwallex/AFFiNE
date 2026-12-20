# 0003: Relations to databases in other docs

Status: agreed
Stage: 2 (cross-doc)

## Goal

A relation property can point at a database in any doc of the workspace, not only at one on the same page. Everything that works for a same-doc relation after 0002 (row picker, two-way editing, rollup, filtered relation, kanban, filters and sorts) works the same way across docs, with the target database found by searching in the property menu.

## Background: what is same-doc only today

On `fork/main` (c12129a) every lookup goes through `utils/database-lookup.ts`: `getDatabase(store, id)` and `getDatabases(store)` only see blocks of the editor's own store. That function is called in 22 places across `data-source.ts`, `properties/relation/*`, `properties/rollup/compute.ts` and `properties/relation-filter/compute.ts`. The "Linked database" menu (0002, AC1) lists `getDatabases(store)` minus the own database.

What the app already has for other docs:

- The workspace indexer stores every database block as a `block` document with `flavour = 'affine:database'`, `docId`, `blockId` and `additional.databaseName` (`packages/common/reader/src/reader.ts`). Rows are indexed as blocks with `parentFlavour = 'affine:database'`. So databases of all docs, also docs never opened in this session, can be searched without loading them.
- `DocDatabaseBacklinksService` (`packages/frontend/core/src/modules/doc-info/services/doc-database-backlinks.ts`) shows how to load another doc for database access: `docsService.open(docId)`, `blockSuiteDoc.load()`, `addPriorityLoad`, `waitForSyncReady()`, then `getBlock(databaseBlockId)`.
- `collection.getDoc(id)?.getStore({ id })` returns the cached store of a doc; the app uses the same call in `modules/doc/services/docs.ts`. Its block signals are reactive like the own store's.

## Non-goals

- Relations across workspaces.
- Lookup properties (stage 3).
- Opening a linked row from its chip (navigation to the other doc). Useful, but a separate small spec once cross-doc works.
- Self-relations (a database relating to itself), as in 0002.
- Relation limits, Notion import.
- Translating the upstream database UI, as in 0002.

## Acceptance criteria

Choosing a database in another doc

- [ ] AC1: The "Linked database" submenu (0002, AC1) has a search field. Without a query it lists the databases on this page first, then databases of other docs, most recently updated docs first, limited to 20. With a query it lists matches on database name or doc title from the whole workspace. An entry of another doc shows "<database name>" with "<doc title>" beside it; the current target is marked.
- [ ] AC2: Docs in the trash and the own database are never listed. When the indexer is not ready yet, the list shows the databases of docs that are already loaded and a hint "Search is still indexing".
- [ ] AC3: Choosing a database of another doc stores its doc id with the target (see Data model). Retargeting between docs behaves as in 0002, AC4: confirmation when links would be removed, one undo step on this doc.

Reading across docs

- [ ] AC4: A relation cell whose target doc is not loaded yet starts loading it in the background and shows a neutral placeholder instead of chips until it is loaded; then the chips appear without user action. The same holds for the reverse cell when the source doc is not loaded.
- [ ] AC5: Rollups and filtered relations over a cross-doc relation compute from the other doc once it is loaded, through the same `cellValueGet` as in 0001, so filters, sorts, footers and kanban grouping see the same value as the cell. While the other doc is loading they are empty, and they update on their own when it arrives.
- [ ] AC6: Edits in the other doc (row titles, deleted rows, changed values used by a rollup) show up in this doc's cells while both are open, without a reload.
- [ ] AC7: If the target database or its doc is deleted or moved to the trash, the relation's cells show the hint "Linked database not available" instead of chips. Stored links are kept, so restoring the doc from the trash brings them back. The property menu still offers choosing another database.

Writing across docs

- [ ] AC8: Two-way works across docs: the switch "Show on <target database>" (0002, AC6) adds or removes the `relation-reverse` property in the target database in the other doc, on by default for new relations.
- [ ] AC9: A reverse cell in doc B edits the stored relation cells of the source database in doc A, as in 0002, AC7. Nothing is stored on B's side. After any edit sequence on either side, the relation cells in A and the reverse cells in B describe the same set of links (the property test of 0002, AC8, run with A and B in different docs).
- [ ] AC10: If the other doc cannot be written (read-only share, no edit permission), the switch of AC8 is disabled with a hint, and a reverse cell shows its links without the picker.
- [ ] AC11: Deleting a cross-doc relation removes its reverse property from the other doc, as in 0001. Deleting the reverse property only switches two-way off, as in 0002, AC10.

Compatibility

- [ ] AC12: Relations stored by 0001 and 0002 (no doc id) keep working unchanged, without a migration. Same-doc relations do not load or index anything new.
- [ ] AC13: With the flag `enable_database_relation` off, cross-doc relation and reverse cells still render and edit as in 0002, AC12.
- [ ] AC14: Every new user-facing string (search placeholder, indexing hint, placeholder while loading, "not available" hint, read-only hint, the doc title label) exists in English and German, as in 0002, AC14.

## Design

### One resolver instead of `getDatabase(store, id)`

A database is addressed by a reference instead of a bare block id:

```ts
// blocks/database/src/utils/database-ref.ts (new, fork-owned)
export type DatabaseRef = { docId: string; databaseId: string };

export type ResolvedDatabase =
  | { status: 'ready'; db: DatabaseBlockModel; store: Store }
  | { status: 'loading' }
  | { status: 'missing' };

export const resolveDatabase = (
  from: Store,
  ref: DatabaseRef
): ResolvedDatabase;
```

- `ref.docId === from.id` (or no doc id stored): the same lookup as today, synchronous, no service involved. This keeps AC12.
- Another doc: `workspace.getDoc(docId)?.getStore({ id: docId })`. If the doc is not loaded, ask the docs service to load it and return `loading`. A signal per doc id (`loaded$`) is read inside `resolveDatabase`, so any computed that called it (cell value, rollup, filter) re-runs once the doc is ready. That is what makes AC4 to AC6 work without extra wiring.
- `missing`: no such doc, doc in trash, or no database block with that id.

All 22 call sites move from `getDatabase` to `resolveDatabase`. Functions that write (`edit.ts`, `retargetRelation`, `setReverseLinks`, `ensureReverseProperty`, `removeReverseProperty`) take the resolved `store` of the doc they write to, instead of the editor's store.

### Service in `affine-shared`, implemented by the app

BlockSuite cannot search the indexer or drive doc loading on its own, so the relation feature asks a service, the same pattern as `DatabaseRelationI18nService` from 0002:

```ts
// blocksuite/affine/shared/src/services/database-relation-docs-service.ts (new)
export interface DatabaseRelationDocsService {
  /** Databases of other docs matching `query` (empty: recent ones). */
  searchDatabases(
    query: string,
    signal: AbortSignal
  ): Promise<
    {
      docId: string;
      databaseId: string;
      databaseName: string;
      docTitle: string;
    }[]
  >;
  /** Starts loading a doc; resolves once its blocks can be read. */
  loadDoc(docId: string): Promise<void>;
  /** Whether this user may write to the doc (AC10). */
  canEdit(docId: string): boolean;
  /** Whether the doc is in the trash (AC2, AC7). */
  isTrashed(docId: string): boolean;
  /** True while the indexer has not caught up (AC2). */
  indexing$: ReadonlySignal<boolean>;
}
```

- App side (`packages/frontend/core`): `patchDatabaseRelationDocs(framework)` next to `patchDatabaseRelationI18n()` in `editor-view.tsx`. `searchDatabases` queries the indexer for `flavour = 'affine:database'` blocks (database name match) and doc titles (title match), like `linked-row-search.ts`. `loadDoc` follows `ensureDocLoaded` of `DocDatabaseBacklinksService`, but keeps the doc reference open while the editor that asked for it is open and releases it on dispose, so the other doc stays live for AC6. `canEdit` and `isTrashed` read the doc's meta and the workspace permission.
- BlockSuite fallback (tests, playground): searches only docs already in `workspace.docs`, `loadDoc` calls `doc.load()`, `canEdit` is `!store.readonly`.

### Undo across docs

Each doc has its own undo history. A write that lands in the other doc cannot become part of this doc's undo step. So:

- Edits that only change this doc (relation cells, retargeting, deleting a relation) stay one undo step here, as before.
- Writes into the other doc (reverse property added or removed there, AC8, AC11; source cells changed from a reverse cell, AC9) are one transaction in that doc and undoable there, not with Ctrl+Z here.
- Retargeting or deleting a relation that has a reverse property in another doc therefore writes two docs: one undo step in each. If the second write fails, the leftover reverse property shows nothing (the pairing check in `resolveLinkedRows` already handles that) and the user can delete it.

This is the main behaviour difference to same-doc relations (decided 2026-12-19, see Decisions).

### Candidate list in the menu

The "Linked database" submenu gets a search input (the context menu renderer already has one, `.affine-menu-search` in `components/src/context-menu/menu-renderer.ts`). Results come from `searchDatabases`, debounced, with own-page databases from the store merged in first. The postfix of the closed submenu shows "<database> · <doc title>" for a cross-doc target. Doc titles come from `DocDisplayMetaProvider`, which is already in BlockSuite and follows renames.

### Cost

Opening a doc with cross-doc relations loads each target doc once (shared by all relations to it), as opening a doc with an embedded synced doc does today. Nothing is loaded for same-doc relations. Docs are not loaded for searching; that runs on the index.

## Data model

Additive, no migration:

```ts
type RelationPropertyData = {
  targetDatabaseId: string;
  /** Doc of the target database. Absent: same doc as the relation. */
  targetDocId?: string;
};

type ReverseRelationPropertyData = {
  sourceDatabaseId: string;
  sourcePropertyId: string;
  /** Doc of the source database. Absent: same doc as the reverse property. */
  sourceDocId?: string;
};
```

A same-doc target is stored without `targetDocId`, so retargeting back to the own page writes the same shape as 0002. Cell values are unchanged (row ids of the target database). Rollup and filtered relation data are unchanged: they point at a relation property of their own database, and the relation knows the doc.

The zod schema of `relation` and `relation-reverse` gets the optional fields. Older clients of this fork ignore unknown fields in `column.data` and treat such a relation as same-doc with an unknown target (cells empty); upstream AFFiNE does not know the property types at all.

## Affected files

Fork-owned:

- `blocks/database/src/utils/database-ref.ts` (new), `utils/database-lookup.ts`
- `blocks/database/src/properties/relation/{define,reverse-define,resolve,edit,menu,menu-utils,cell-renderer,i18n}.ts`
- `blocks/database/src/properties/rollup/compute.ts`, `properties/relation-filter/compute.ts`
- `blocksuite/affine/shared/src/services/database-relation-docs-service.ts` (new)
- `packages/frontend/core/src/blocksuite/view-extensions/editor-view/database-relation-docs.ts` (new)
- tests: `blocksuite/affine/all/src/__tests__/database/relation.unit.spec.ts`, new `relation-cross-doc.unit.spec.ts`; app side `database-relation-docs.spec.ts`

Upstream files touched:

- `blocks/database/src/data-source.ts`: the existing relation lines switch to the resolver (no new hook)
- `shared/src/services/index.ts`: one export
- `packages/frontend/core/src/blocksuite/view-extensions/editor-view/editor-view.tsx`: one line
- `packages/frontend/i18n/src/resources/{en.json,de.json}`: new keys

## Tests

| AC                       | Test type                                                      | File                              |
| ------------------------ | -------------------------------------------------------------- | --------------------------------- |
| AC3, AC8, AC11, AC12     | Unit, two docs in one `TestWorkspace`                          | `relation-cross-doc.unit.spec.ts` |
| AC4, AC5, AC6            | Unit, target doc loaded late through the fallback service      | same file                         |
| AC7, AC10                | Unit, doc removed / store read-only                            | same file                         |
| AC9                      | Unit, property test of 0002 AC8 with A and B in different docs | same file                         |
| AC1, AC2                 | Unit for the indexer query mapping; manual for the menu        | `database-relation-docs.spec.ts`  |
| AC13, AC14               | Unit, as in 0002                                               | `relation.unit.spec.ts`           |
| AC1, AC4, AC8 end-to-end | Manual plus Playwright screenshots, two docs in one workspace  | `yarn dev -p @affine/web`         |

## Open questions

- None open. Chip navigation to the other doc is a follow-up spec.

## Decisions

| Date       | Decision                                                                                               | Rationale                                              |
| ---------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| 2026-12-19 | Spec approved by Alex                                                                                  |                                                        |
| 2026-12-19 | Undo: writes into the other doc are undoable only in that doc; reverse cells stay editable across docs | Alex; keeps full two-way editing, documented behaviour |
| 2026-12-19 | Two-way is on by default for cross-doc targets too                                                     | Alex; same behaviour as same-doc relations             |
| 2026-12-19 | Candidate list without a query: databases on this page first, then 20 from recently updated docs       | Alex; useful without typing, search covers the rest    |
