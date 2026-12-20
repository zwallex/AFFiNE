# 0003: Relations to databases in other docs

Status: agreed (revision 2 approved 2026-12-20)
Stage: 2 (cross-doc)

## Goal

A relation property can point at a database in any doc of the workspace, not only at one on the same page. Everything that works for a same-doc relation after 0002 (row picker, two-way editing, rollup, filtered relation, kanban, filters and sorts) works the same way across docs, with the target database found by searching in the property menu.

## Background: what is same-doc only today

On `fork/main` (1fc7034, after the 0004 rework) every database lookup still goes through `utils/database-lookup.ts`: `getDatabase(store, id)` and `getDatabases(store)` only see blocks of the given store. After the rework those calls are concentrated in `properties/relation/`:

- `links.ts`: `buildLinks` (the target of a relation index) and `databaseInDoc` (value conversions).
- `resolve.ts`: `resolveLinkedRows` (source of a reverse cell), `findReverseProperty`, `linkedDatabaseOf`.
- `edit.ts`: `relationCandidates`, `retargetRelation`, `setRelationTwoWay`, `toggleReverseLink`.
- `lifecycle.ts`: `addReverseColumn` (name of the source relation), `propertyDependants` (scan of all databases of the doc).

Rollups and filtered relations no longer look databases up themselves: they walk `resolveLinkedRows` and `linkedDatabaseOf` and read the target through `DataSourceOf` (`databaseDataSourceOf(model, host)`, one data source per block model). `data-source.ts` only calls `resolveLinkedRows` and `detachReverse`. So the resolver change lands in four fork-owned files, and rollups, filtered relations, kanban, filters and sorts follow without changes of their own.

Two places compare database models by identity: the pairing check in `resolveLinkedRows` (`sourceLinks.target !== db`) and `propertyDependants` (`linkedDatabaseOf(other, ...) === db`). Across docs that is not reliable, because a doc can be open in more than one store (`getStore({ id })` for the editor, `getStore({ readonly: true })` for a read-only view), each with its own models.

What the app already has for other docs:

- The workspace indexer stores every database block as a `block` document with `flavour = 'affine:database'`, `docId` and `blockId`. Its `content` is an array: the database title first, then the column names and select options (`packages/common/reader/src/reader.ts`). `additional.databaseName` exists only on row blocks, and `additional` is not searchable (`index: false` in `nbstore/src/storage/indexer/schema.ts`). So databases of all docs, also docs never opened in this session, can be searched by `content` without loading them; the name to show is `content[0]`.
- `DocDatabaseBacklinksService` (`packages/frontend/core/src/modules/doc-info/services/doc-database-backlinks.ts`) shows how to load another doc for database access: `docsService.open(docId)`, `blockSuiteDoc.load()`, `addPriorityLoad`, `waitForSyncReady()`, then `getBlock(databaseBlockId)`, then `release()`.
- `collection.getDoc(id)?.getStore({ id })` returns the cached store of a doc; the app uses the same call in `modules/doc/services/docs.ts` and `stores/docs.ts`. `store.getBlock$` is reactive, so a block that arrives later through sync shows up in any computed that asked for it. `Doc.loaded` and `Doc.ready` are plain getters, not signals.
- The generic `TranslationService` from 0004 PR 8 (`affine-shared/src/services/translation-service.ts`, `TranslationProvider`, `TranslationExtension`, app side `editor-view/translation.ts` patched in `editor-view.tsx`) is the pattern for an app-provided service.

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
- [ ] AC14: Every new user-facing string (search placeholder, indexing hint, placeholder while loading, "not available" hint, read-only hint, the doc title label) exists in English and German: keys in `DATABASE_I18N_KEYS` (`blocks/database/src/i18n.ts`), texts only in `en.json` and `de.json`, as in 0004 PR 8.

## Design

### One resolver instead of `getDatabase(store, id)`

A database is addressed by a reference instead of a bare block id:

```ts
// blocks/database/src/properties/relation/database-ref.ts (new, fork-owned)
export type DatabaseRef = { docId: string; databaseId: string };

export type ResolvedDatabase =
  | { status: 'ready'; db: DatabaseBlockModel }
  | { status: 'loading' }
  | { status: 'missing' };

/** Where `db` lives, for comparing databases across stores. */
export const refOf = (db: DatabaseBlockModel): DatabaseRef;

export const isSameDatabase = (
  a: DatabaseRef | undefined,
  b: DatabaseRef | undefined
): boolean;

export const resolveDatabase = (
  from: Store,
  ref: DatabaseRef
): ResolvedDatabase;
```

- `ref.docId === from.id` (a store's id is its doc's id): the same lookup as today (`getDatabase(from, id)`), synchronous, nothing loaded. Relations stored without a doc id resolve with `from`'s doc id. This keeps AC12.
- Another doc: `from.workspace.getDoc(docId)?.getStore({ id: docId })`, the store the app's editor uses for that doc. If the doc is not loaded, `resolveDatabase` calls `doc.load()` and the doc service's `loadDoc` (below) and returns `loading`. The block itself is read with `getBlock$`, so a computed that asked for it re-runs once sync delivers it.
- `loading` and `missing` are told apart by a per-doc signal `docReady$(docId)` in `database-ref.ts`: false until the doc service reports the doc synced (or, without the app service, until `doc.loaded`), true afterwards. Not ready and no block: `loading`. Ready and no block, no such doc, or doc in trash: `missing`.
- The resolver needs only the store, not the editor, because `relationLinks$` and the lifecycle helpers run on models without a `std`. The doc service is reached through a module-level registration that the database block's view extension sets from `std` when an editor mounts (one per workspace, last one wins), with the BlockSuite fallback below when none is set.

Call sites: the twelve calls listed in Background switch to the resolver. `relationTargetRef(column, from)` and `reverseRelationSourceRef(column, from)` in `data.ts` turn column data into a `DatabaseRef`. `RelationLinks.target` stays a model; `relationLinks$` returns `undefined` while the target is `loading` or `missing`, and cells read the status separately for their placeholder (AC4, AC7).

Identity checks become reference checks: the pairing check in `resolveLinkedRows`, `isReverseOf` in `resolve.ts` (which compares `sourceDatabaseId` and now also `sourceDocId`) and the `=== db` in `propertyDependants` use `isSameDatabase(refOf(a), refOf(b))`. `derivedValueKey` already keys by `store.id`, which is the doc id, so two stores of one doc share cycle detection without a change.

### Service in `affine-shared`, implemented by the app

BlockSuite cannot search the indexer, keep a doc synced or know permissions and the trash on its own, so the relation feature asks a service, built like `TranslationService` (interface, `createIdentifier`, `...Extension(service)`), so it is not relation-specific and can go upstream:

```ts
// blocksuite/affine/shared/src/services/linked-database-service.ts (new)
export interface LinkedDatabaseService {
  /** Databases of other docs matching `query` (empty: most recently updated docs). */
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
  /**
   * Keeps a doc loaded and synced until the returned function is called.
   * `onReady` runs once its blocks can be read.
   */
  retainDoc(docId: string, onReady: () => void): () => void;
  /** Whether this user may write to the doc (AC10). */
  canEdit$(docId: string): ReadonlySignal<boolean>;
  /** Whether the doc is in the trash (AC2, AC7). */
  isTrashed$(docId: string): ReadonlySignal<boolean>;
  /** True while the indexer has not caught up (AC2). */
  indexing$: ReadonlySignal<boolean>;
}

export const LinkedDatabaseProvider = createIdentifier<LinkedDatabaseService>(
  'AffineLinkedDatabaseService'
);
export function LinkedDatabaseExtension(
  service: LinkedDatabaseService
): ExtensionType;
```

- App side (`packages/frontend/core/src/blocksuite/view-extensions/editor-view/linked-database.ts`, new): `patchLinkedDatabase(framework)` next to `patchTranslation` in `editor-view.tsx`.
  - `searchDatabases` queries the indexer for `block` documents with `flavour = 'affine:database'` and `content` matching the query, plus doc titles matching the query (`doc` index, as `linked-row-search.ts`), and maps each hit to `content[0]` as name and the doc title from `DocsService`. Without a query it takes the 20 most recently updated docs that contain a database.
  - `retainDoc` follows `ensureDocLoaded` of `DocDatabaseBacklinksService` but keeps the `docsService.open()` reference until the editor that asked is disposed, so the other doc stays live for AC6. Several retains of one doc share one reference.
  - `canEdit$` and `isTrashed$` read the doc's meta (`trash`) and the workspace permission (`GuardService.can$('Doc_Update', docId)`).
- BlockSuite fallback (unit tests, playground): searches only docs already in `workspace.docs`, `retainDoc` calls `doc.load()` and reports ready at once, `canEdit$` is `!store.readonly`, nothing is ever trashed or indexing.

### Undo across docs

Each doc has its own undo history. A write that lands in the other doc cannot become part of this doc's undo step. So:

- Edits that only change this doc (relation cells, retargeting, deleting a relation) stay one undo step here, as before.
- Writes into the other doc (reverse property added or removed there, AC8, AC11; source cells changed from a reverse cell, AC9) are one transaction in that doc (`target.store.captureSync()` plus `transact`) and undoable there, not with Ctrl+Z here. The edit helpers already write through `db.store` of the database they change (0004 PR 4), so this needs no new parameter.
- Retargeting or deleting a relation that has a reverse property in another doc therefore writes two docs: one undo step in each. `detachReverse`, called by `data-source.ts` inside this doc's transaction when a relation is deleted or retyped, runs its write into the other doc as that doc's own transaction. If the second write fails, the leftover reverse property shows nothing (the pairing check in `resolveLinkedRows` already handles that) and the user can delete it.

This is the main behaviour difference to same-doc relations (decided 2026-12-19, see Decisions).

### Dependants before removing a property

`propertyDependants` (0004 PR 4) scans `getDatabases(db.store)`, so the confirmation before removing a relation or switching two-way off lists dependants in this doc only. Across docs it also scans the doc on the other side of the pairing, which is loaded anyway because the relation resolved. Other docs whose relations point at this database but are not loaded are not scanned: loading every doc of the workspace for a confirmation dialog costs too much, and their rollups only lose their value, which is what happens in the same doc after confirming.

### Candidate list in the menu

The "Linked database" submenu gets a search input (the context menu renderer already has one, `.affine-menu-search` in `components/src/context-menu/menu-renderer.ts`). Results come from `searchDatabases`, debounced, with own-page databases from the store merged in first. The postfix of the closed submenu shows "<database> · <doc title>" for a cross-doc target. Doc titles come from `DocDisplayMetaProvider`, which is already in BlockSuite and follows renames. Texts come from `databaseT(std)`.

### Cost

Opening a doc with cross-doc relations loads each target doc once (shared by all relations to it, released with the editor), as opening a doc with an embedded synced doc does today. Nothing is loaded for same-doc relations. Docs are not loaded for searching; that runs on the index.

### Delivery plan

Each PR passes `fork/quality/gate.md`, stays behind `enable_database_relation` where it adds UI, and is merged only after Alex approves it.

| #   | PR (upstream title)                                             | Content                                                                                                                                                             | ACs                        |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| A   | `feat(editor): resolve database relations across docs`          | `database-ref.ts`, optional `targetDocId`/`sourceDocId` in the zod schemas, call sites and identity checks switched, BlockSuite fallback loader. Read path only.    | AC4, AC5, AC6, AC12, AC13  |
| B   | `feat(editor): edit two-way relations across docs`              | Writes into the other doc (retarget, two-way switch, reverse cell edits, delete and retype via `detachReverse`), per-doc undo, read-only handling, dependants scan. | AC3 (data), AC8 to AC11    |
| C   | `feat(core): linked database service for the editor`            | `LinkedDatabaseService` in `affine-shared`, app implementation (indexer search, retained docs, trash, permission), unit tests for the query mapping.                | AC2, AC7 (trash)           |
| D   | `feat(editor): pick a database from another doc for a relation` | Search field in the "Linked database" submenu, doc title postfix, loading and "not available" placeholders, new i18n keys. First PR Alex can test end to end.       | AC1, AC2 (hint), AC3, AC14 |

A and B can be tested only through unit tests with two docs in one `TestWorkspace`; D adds the UI to try it in the app.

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

`relationDataSchema` and `reverseRelationDataSchema` in `properties/relation/data.ts` get the optional fields. Older clients of this fork ignore unknown fields in `column.data` and treat such a relation as same-doc with an unknown target (cells empty); upstream AFFiNE does not know the property types at all.

## Affected files

Fork-owned:

- `blocks/database/src/properties/relation/database-ref.ts` (new), `properties/relation/{data,links,resolve,edit,lifecycle,menu,menu-utils,cell-renderer}.ts`
- `blocks/database/src/i18n.ts` (new keys)
- `blocksuite/affine/shared/src/services/linked-database-service.ts` (new)
- `packages/frontend/core/src/blocksuite/view-extensions/editor-view/linked-database.ts` (new)
- tests: new `blocksuite/affine/all/src/__tests__/database/relation-cross-doc.unit.spec.ts`; app side `linked-database.spec.ts`

Upstream files touched:

- `shared/src/services/index.ts`: one export
- `packages/frontend/core/src/blocksuite/view-extensions/editor-view/editor-view.tsx`: one line
- `packages/frontend/i18n/src/resources/{en.json,de.json}`: new keys
- `blocks/database/src/data-source.ts`: no change expected (it only calls `resolveLinkedRows` and `detachReverse`)

## Tests

| AC                       | Test type                                                      | File                              |
| ------------------------ | -------------------------------------------------------------- | --------------------------------- |
| AC3, AC8, AC11, AC12     | Unit, two docs in one `TestWorkspace`                          | `relation-cross-doc.unit.spec.ts` |
| AC4, AC5, AC6            | Unit, target doc loaded late through the fallback service      | same file                         |
| AC7, AC10                | Unit, doc removed / store read-only                            | same file                         |
| AC9                      | Unit, property test of 0002 AC8 with A and B in different docs | same file                         |
| AC1, AC2                 | Unit for the indexer query mapping; manual for the menu        | `linked-database.spec.ts`         |
| AC13, AC14               | Unit, as in 0004                                               | `relation-cross-doc.unit.spec.ts` |
| AC1, AC4, AC8 end-to-end | Manual plus Playwright screenshots, two docs in one workspace  | `yarn dev -p @affine/web`         |

## Open questions

- None open. Chip navigation to the other doc is a follow-up spec.

## Decisions

| Date       | Decision                                                                                                                                                                                                                                                                                           | Rationale                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 2026-12-19 | Spec approved by Alex                                                                                                                                                                                                                                                                              |                                                        |
| 2026-12-19 | Undo: writes into the other doc are undoable only in that doc; reverse cells stay editable across docs                                                                                                                                                                                             | Alex; keeps full two-way editing, documented behaviour |
| 2026-12-19 | Two-way is on by default for cross-doc targets too                                                                                                                                                                                                                                                 | Alex; same behaviour as same-doc relations             |
| 2026-12-19 | Candidate list without a query: databases on this page first, then 20 from recently updated docs                                                                                                                                                                                                   | Alex; useful without typing, search covers the rest    |
| 2026-12-20 | Revision 2 after the 0004 rework: resolver in `properties/relation`, reference checks instead of model identity, service built like `TranslationService` and named `LinkedDatabaseService`, indexer search on `content`, dependants scan covers both sides of a pairing only, delivery in four PRs | Matches the reworked code; approved by Alex            |
