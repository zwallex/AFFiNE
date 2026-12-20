import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { Store } from '@blocksuite/store';

import {
  addProperty,
  getCell,
  updateCells,
  updateProperty,
} from '../../utils/block-utils.js';
import {
  getColumn,
  getDatabase,
  getDatabases,
} from '../../utils/database-lookup.js';
import {
  parseLinkIds,
  relationTargetId,
  type ReverseRelationPropertyData,
  reverseRelationSource,
} from './data.js';
import { relationLinks$ } from './links.js';
import {
  ensureReverseProperty,
  findReverseProperty,
  removeReverseProperty,
} from './resolve.js';
import { reverseRelationPropertyModelConfig } from './reverse-define.js';

/**
 * Writes behind the relation's property menu and the reverse cell's picker.
 * Each one is a single transaction behind a `captureSync`, so one undo puts
 * back everything it changed.
 */

const targetIdOf = (db: DatabaseBlockModel, propertyId: string) =>
  relationTargetId(getColumn(db, propertyId));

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
): number => {
  const links = relationLinks$(db, propertyId).value;
  if (!links) return 0;
  let count = 0;
  for (const ids of links.forward.values()) count += ids.length;
  return count;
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
  const twoWay = !previous || !!findReverseProperty(db, propertyId);

  store.captureSync();
  store.transact(() => {
    updateProperty(db, propertyId, column => ({
      data: { ...column.data, targetDatabaseId },
    }));

    const stale = Object.fromEntries(
      db.children
        .filter(
          row => parseLinkIds(getCell(db, row.id, propertyId)?.value).length > 0
        )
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
  const links = relationLinks$(source, sourcePropertyId).value;
  if (!links) return;
  const next = new Set(nextSourceRowIds);

  const changes: Record<string, string[]> = {};
  for (const row of source.children) {
    // The index only holds live ids, so writing drops deleted rows as well.
    const ids = links.forward.get(row.id) ?? [];
    const has = ids.includes(targetRowId);
    const wants = next.has(row.id);
    if (has === wants) continue;
    const kept = ids.filter(id => id !== targetRowId);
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
  const pairing = reverseRelationSource(getColumn(db, reversePropertyId));
  const source = getDatabase(store, pairing?.sourceDatabaseId);
  if (!pairing || !source) return;
  const links = relationLinks$(source, pairing.sourcePropertyId).value;
  if (links?.target !== db) return;
  const current = links.backward.get(rowId) ?? [];
  setReverseLinks(
    store,
    source,
    pairing.sourcePropertyId,
    rowId,
    current.includes(sourceRowId)
      ? current.filter(id => id !== sourceRowId)
      : [...current, sourceRowId]
  );
};
