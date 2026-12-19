import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { Store } from '@blocksuite/store';

import {
  addProperty,
  updateCells,
  updateProperty,
} from '../../utils/block-utils.js';
import {
  getColumn,
  getDatabase,
  getDatabases,
  readStoredCell,
} from '../../utils/database-lookup.js';
import {
  ensureReverseProperty,
  RELATION_TYPE,
  type RelationPropertyData,
  removeReverseProperty,
  REVERSE_RELATION_TYPE,
  type ReverseRelationPropertyData,
} from './resolve.js';
import { reverseRelationPropertyModelConfig } from './reverse-define.js';

/**
 * Writes behind the relation's property menu and the reverse cell's picker.
 * Each one is a single transaction behind a `captureSync`, so one undo puts
 * back everything it changed.
 */

const storedIds = (
  db: DatabaseBlockModel,
  rowId: string,
  propertyId: string
): string[] => {
  const value = readStoredCell(db, rowId, propertyId);
  return Array.isArray(value) ? (value as string[]) : [];
};

const targetIdOf = (db: DatabaseBlockModel, propertyId: string) => {
  const column = getColumn(db, propertyId);
  if (column?.type !== RELATION_TYPE) return undefined;
  return (column.data as Partial<RelationPropertyData>).targetDatabaseId || '';
};

const addReverseColumn = (
  db: DatabaseBlockModel,
  name: string,
  data: ReverseRelationPropertyData
) => {
  addProperty(db, 'end', reverseRelationPropertyModelConfig.create(name, data));
};

export type RelationCandidate = {
  id: string;
  title: string;
  selected: boolean;
};

/** The databases a relation can point at: every other one on the page. */
export const relationCandidates = (
  store: Store,
  db: DatabaseBlockModel,
  propertyId: string
): RelationCandidate[] => {
  const current = targetIdOf(db, propertyId);
  return getDatabases(store)
    .filter(candidate => candidate.id !== db.id)
    .map(candidate => ({
      id: candidate.id,
      title: candidate.props.title$.value.toString(),
      selected: candidate.id === current,
    }));
};

/** How many links retargeting the relation would remove. */
export const countRelationLinks = (
  db: DatabaseBlockModel,
  propertyId: string
): number =>
  db.children.reduce(
    (sum, row) => sum + storedIds(db, row.id, propertyId).length,
    0
  );

/** The reverse property paired with a relation, and the database it is on. */
export const findReverseProperty = (
  store: Store,
  db: DatabaseBlockModel,
  propertyId: string
) => {
  const target = getDatabase(store, targetIdOf(db, propertyId));
  if (!target) return undefined;
  const column = target.props.columns$.value.find(c => {
    if (c.type !== REVERSE_RELATION_TYPE) return false;
    const data = c.data as Partial<ReverseRelationPropertyData>;
    return (
      data.sourceDatabaseId === db.id && data.sourcePropertyId === propertyId
    );
  });
  return column ? { db: target, column } : undefined;
};

/**
 * Points the relation at another database. Links to the old one mean nothing
 * there, so every cell is cleared. Two-way display follows along: it stays
 * off if it was switched off, and is on for a relation getting its first
 * target.
 */
export const retargetRelation = (
  store: Store,
  db: DatabaseBlockModel,
  propertyId: string,
  targetDatabaseId: string
): void => {
  const previousId = targetIdOf(db, propertyId);
  if (previousId === undefined || previousId === targetDatabaseId) return;
  const previous = getDatabase(store, previousId);
  const twoWay = !previous || !!findReverseProperty(store, db, propertyId);

  store.captureSync();
  store.transact(() => {
    updateProperty(db, propertyId, column => ({
      data: { ...column.data, targetDatabaseId },
    }));

    const stale = Object.fromEntries(
      db.children
        .filter(row => storedIds(db, row.id, propertyId).length > 0)
        .map(row => [row.id, []])
    );
    updateCells(db, propertyId, stale);

    if (previous) removeReverseProperty(db, propertyId, previous);
    const target = getDatabase(store, targetDatabaseId);
    if (target && twoWay) {
      ensureReverseProperty(db, propertyId, target, addReverseColumn);
    }
  });
};

/** Shows or hides the relation on its target database (the reverse property). */
export const setRelationTwoWay = (
  store: Store,
  db: DatabaseBlockModel,
  propertyId: string,
  on: boolean
): void => {
  const target = getDatabase(store, targetIdOf(db, propertyId));
  if (!target) return;
  store.captureSync();
  store.transact(() => {
    if (on) ensureReverseProperty(db, propertyId, target, addReverseColumn);
    else removeReverseProperty(db, propertyId, target);
  });
};

/**
 * Makes `nextSourceRowIds` the rows of `source` that link to `targetRowId`,
 * by adding or removing `targetRowId` in each affected source cell. This is
 * the write path of a reverse cell: nothing is stored on the reverse side.
 */
export const setReverseLinks = (
  store: Store,
  source: DatabaseBlockModel,
  sourcePropertyId: string,
  targetRowId: string,
  nextSourceRowIds: string[]
): void => {
  const target = getDatabase(store, targetIdOf(source, sourcePropertyId));
  if (!target) return;
  const live = new Set(target.children.map(row => row.id));
  const next = new Set(nextSourceRowIds);

  const changes: Record<string, string[]> = {};
  for (const row of source.children) {
    const ids = storedIds(source, row.id, sourcePropertyId);
    const has = ids.includes(targetRowId);
    const wants = next.has(row.id);
    if (has === wants) continue;
    // Writing is the moment to drop ids whose row was deleted.
    const kept = ids.filter(id => id !== targetRowId && live.has(id));
    changes[row.id] = wants ? [...kept, targetRowId] : kept;
  }
  if (Object.keys(changes).length === 0) return;

  store.captureSync();
  store.transact(() => {
    updateCells(source, sourcePropertyId, changes);
  });
};

/**
 * Toggles one link from the reverse side: row `sourceRowId` of the source
 * database starts or stops linking to row `rowId` of `db`.
 */
export const toggleReverseLink = (
  store: Store,
  db: DatabaseBlockModel,
  reversePropertyId: string,
  rowId: string,
  sourceRowId: string
): void => {
  const column = getColumn(db, reversePropertyId);
  if (column?.type !== REVERSE_RELATION_TYPE) return;
  const data = column.data as Partial<ReverseRelationPropertyData>;
  const source = getDatabase(store, data.sourceDatabaseId);
  const sourcePropertyId = data.sourcePropertyId;
  if (!source || !sourcePropertyId) return;
  if (targetIdOf(source, sourcePropertyId) !== db.id) return;
  const current = source.children
    .filter(row => storedIds(source, row.id, sourcePropertyId).includes(rowId))
    .map(row => row.id);
  setReverseLinks(
    store,
    source,
    sourcePropertyId,
    rowId,
    current.includes(sourceRowId)
      ? current.filter(id => id !== sourceRowId)
      : [...current, sourceRowId]
  );
};
