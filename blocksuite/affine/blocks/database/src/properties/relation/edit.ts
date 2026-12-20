import type { DatabaseBlockModel } from '@blocksuite/affine-model';

import {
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
  RELATION_TYPE,
  relationTargetRef,
  reverseRelationSourceRef,
} from './data.js';
import { findDatabase, isSameDatabase, refOf } from './database-ref.js';
import { addReverseColumn } from './lifecycle.js';
import { relationLinks$ } from './links.js';
import {
  ensureReverseProperty,
  findReverseProperty,
  removeReverseProperty,
} from './resolve.js';

/**
 * Writes behind the relation's property menu and the reverse cell's picker.
 * Each one is a single transaction behind a `captureSync`, so one undo puts
 * back everything it changed.
 */

const targetRefOf = (db: DatabaseBlockModel, propertyId: string) =>
  relationTargetRef(getColumn(db, propertyId), db.store.id);

export type RelationCandidate = {
  id: string;
  title: string;
  selected: boolean;
};

/** The databases a relation can point at: every other one on the page. */
export const relationCandidates = (
  db: DatabaseBlockModel,
  propertyId: string
): RelationCandidate[] => {
  const current = targetRefOf(db, propertyId);
  return getDatabases(db.store)
    .filter(candidate => candidate.id !== db.id)
    .map(candidate => ({
      id: candidate.id,
      title: candidate.props.title$.value.toString(),
      selected: isSameDatabase(refOf(candidate), current),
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
 * there, so every cell is cleared. Two-way display follows along: it is on
 * for a relation getting its first target and otherwise stays as it was, so
 * a relation whose previous target was deleted stays one-way.
 */
export const retargetRelation = (
  db: DatabaseBlockModel,
  propertyId: string,
  targetDatabaseId: string
): void => {
  if (getColumn(db, propertyId)?.type !== RELATION_TYPE) return;
  const previousRef = targetRefOf(db, propertyId);
  const store = db.store;
  if (
    isSameDatabase(previousRef, {
      docId: store.id,
      databaseId: targetDatabaseId,
    })
  ) {
    return;
  }
  const previous = findDatabase(store, previousRef);
  const twoWay = !previousRef || !!findReverseProperty(db, propertyId);

  store.captureSync();
  store.transact(() => {
    // The new target is on this page, which a relation stores without a doc.
    updateProperty(db, propertyId, ({ data }) => {
      const { targetDocId: _, ...rest } = data;
      return { data: { ...rest, targetDatabaseId } };
    });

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
  db: DatabaseBlockModel,
  propertyId: string,
  on: boolean
): void => {
  const target = findDatabase(db.store, targetRefOf(db, propertyId));
  if (!target) return;
  db.store.captureSync();
  db.store.transact(() => {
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

  source.store.captureSync();
  source.store.transact(() => {
    updateCells(source, sourcePropertyId, changes);
  });
};

/**
 * Toggles one link from the reverse side: row `sourceRowId` of the source
 * database starts or stops linking to row `rowId` of `db`.
 */
export const toggleReverseLink = (
  db: DatabaseBlockModel,
  reversePropertyId: string,
  rowId: string,
  sourceRowId: string
): void => {
  const pairing = reverseRelationSourceRef(
    getColumn(db, reversePropertyId),
    db.store.id
  );
  const source = findDatabase(db.store, pairing?.database);
  if (!pairing || !source) return;
  const links = relationLinks$(source, pairing.propertyId).value;
  if (!links || !isSameDatabase(refOf(links.target), refOf(db))) return;
  const current = links.backward.get(rowId) ?? [];
  setReverseLinks(
    source,
    pairing.propertyId,
    rowId,
    current.includes(sourceRowId)
      ? current.filter(id => id !== sourceRowId)
      : [...current, sourceRowId]
  );
};
