import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { DataSource } from '@blocksuite/data-view';
import type { BlockModel } from '@blocksuite/store';
import { computed, type ReadonlySignal } from '@preact/signals-core';

import { DatabaseBlockModelKey } from '../../context/database-model.js';
import { EditorHostKey } from '../../context/host-context.js';
import { getCell } from '../../utils/block-utils.js';
import { getColumn } from '../../utils/database-lookup.js';
import { getTextWithResolvedReferences } from '../../utils/title-doc.js';
import { parseLinkIds, relationTargetRef } from './data.js';
import { findDatabase } from './database-ref.js';

/** All links of one relation property, indexed in both directions. */
export type RelationLinks = {
  /** The database the relation points at. */
  target: DatabaseBlockModel;
  /** Per source row: the target rows it links to that still exist. */
  forward: ReadonlyMap<string, readonly string[]>;
  /** Per target row: the source rows linking to it, in source row order. */
  backward: ReadonlyMap<string, readonly string[]>;
};

const buildLinks = (
  db: DatabaseBlockModel,
  propertyId: string
): RelationLinks | undefined => {
  const target = findDatabase(
    db.store,
    relationTargetRef(getColumn(db, propertyId), db.store.id)
  );
  if (!target) return undefined;
  const live = new Set(target.children.map(row => row.id));
  const forward = new Map<string, string[]>();
  const backward = new Map<string, string[]>();
  for (const row of db.children) {
    const ids = [
      ...new Set(parseLinkIds(getCell(db, row.id, propertyId)?.value)),
    ].filter(id => live.has(id));
    forward.set(row.id, ids);
    for (const id of ids) {
      const sources = backward.get(id);
      if (sources) sources.push(row.id);
      else backward.set(id, [row.id]);
    }
  }
  return { target, forward, backward };
};

// Memo tables: the signals are created on first use (possibly while another
// computed is being evaluated) and live as long as their database model.
const cache = new WeakMap<
  DatabaseBlockModel,
  Map<string, ReadonlySignal<RelationLinks | undefined>>
>();

/**
 * The links of a relation property as a signal. It is built once per change
 * of the source cells, the source rows, the target rows or the column, in
 * time linear in rows plus links, and shared by every cell that reads it, so
 * rendering a table never scans the other database per cell. `undefined`
 * when the property is not a relation or its target cannot be read: it does
 * not exist, or its doc is still loading (then the signal updates once the
 * doc arrives).
 */
export const relationLinks$ = (
  db: DatabaseBlockModel,
  propertyId: string
): ReadonlySignal<RelationLinks | undefined> => {
  let byProperty = cache.get(db);
  if (!byProperty) {
    byProperty = new Map();
    cache.set(db, byProperty);
  }
  let links = byProperty.get(propertyId);
  if (!links) {
    links = computed(() => buildLinks(db, propertyId));
    byProperty.set(propertyId, links);
  }
  return links;
};

/**
 * The plain-text title of a row as the title column reads it: a linked doc
 * by its title where `dataSource` reaches an editor, by the doc's mark (a
 * space, trimmed away) otherwise. Read through signals, so anything derived
 * from it follows edits of the title and renames of a linked doc.
 */
export const rowTitle = (row: BlockModel, dataSource?: DataSource): string => {
  const text = row.text;
  if (!text) return '';
  const resolved = dataSource?.serviceGet(EditorHostKey)
    ? getTextWithResolvedReferences(text, dataSource)
    : text.deltas$.value.map(delta => delta.insert).join('');
  return resolved.trim();
};

/** A row of `db` by id, or `undefined` if it is not (or no longer) a row. */
export const rowById = (
  db: DatabaseBlockModel,
  rowId: string
): BlockModel | undefined => {
  const index = db.childMap.value.get(rowId);
  if (index === undefined) return undefined;
  const row = db.children[index];
  // `children` skips rows whose block is not loaded yet, which shifts the
  // indexes of `childMap`; only then fall back to a search.
  return row?.id === rowId
    ? row
    : db.children.find(child => child.id === rowId);
};

/** Row titles of one database that name exactly one row each. */
type RowNames = {
  /** Per row id: its title, when that title alone identifies the row. */
  nameOf: ReadonlyMap<string, string>;
  /** Per unique title: the row it names. */
  rowOf: ReadonlyMap<string, string>;
};

/** Per database, the names as read with each editor (or none). */
const namesCache = new WeakMap<
  DatabaseBlockModel,
  Map<unknown, ReadonlySignal<RowNames>>
>();

/**
 * A title can stand for a row in text only if it is non-empty, unique in its
 * database, free of the `,` that separates names and not itself a row id. Built once per change of
 * the rows or their titles, so converting many cells stays linear.
 */
const rowNames$ = (
  db: DatabaseBlockModel,
  dataSource: DataSource | undefined
): ReadonlySignal<RowNames> => {
  let byHost = namesCache.get(db);
  if (!byHost) {
    byHost = new Map();
    namesCache.set(db, byHost);
  }
  const host = dataSource?.serviceGet(EditorHostKey);
  let names = byHost.get(host);
  if (!names) {
    names = computed(() => {
      const idsByTitle = new Map<string, string[]>();
      for (const row of db.children) {
        const title = rowTitle(row, dataSource);
        if (!title || title.includes(',') || db.childMap.value.has(title)) {
          continue;
        }
        idsByTitle.set(title, [...(idsByTitle.get(title) ?? []), row.id]);
      }
      const nameOf = new Map<string, string>();
      const rowOf = new Map<string, string>();
      for (const [title, [id, ...others]] of idsByTitle) {
        if (!id || others.length > 0) continue;
        nameOf.set(id, title);
        rowOf.set(title, id);
      }
      return { nameOf, rowOf };
    });
    byHost.set(host, names);
  }
  return names;
};

/**
 * How linked rows read as text (copy, export, filters): each row by its
 * title, or by its id where the title would not lead back to it (empty,
 * shared with another row, or containing `,`). Rows that are gone and
 * repeated ids are left out, matching what the cell shows. The result maps
 * back to the same rows through `rowIdsFromNames`.
 */
export const rowNames = (
  db: DatabaseBlockModel,
  rowIds: readonly string[],
  dataSource?: DataSource
): string[] => {
  const { nameOf } = rowNames$(db, dataSource).value;
  return [...new Set(rowIds)]
    .filter(id => db.childMap.value.has(id))
    .map(id => nameOf.get(id) ?? id);
};

/**
 * Maps names back to rows of `db`: each name is a row id or a title that
 * names exactly one row. Names that match no row are dropped rather than
 * stored as ids of rows that do not exist.
 */
export const rowIdsFromNames = (
  db: DatabaseBlockModel,
  names: readonly string[],
  dataSource?: DataSource
): string[] => {
  const { rowOf } = rowNames$(db, dataSource).value;
  const result = new Set<string>();
  for (const name of names) {
    const token = name.trim();
    const id = db.childMap.value.has(token) ? token : rowOf.get(token);
    if (id) result.add(id);
  }
  return [...result];
};

/**
 * A database by id, in doc `docId` or, without one, in the data source's
 * doc. Value conversions only get the data source, so this is how they
 * reach the rows a value refers to.
 */
export const databaseInDoc = (
  dataSource: DataSource | undefined,
  databaseId: string,
  docId?: string
): DatabaseBlockModel | undefined => {
  const store = dataSource?.serviceGet(DatabaseBlockModelKey)?.store;
  return store && findDatabase(store, { docId: docId ?? store.id, databaseId });
};
