import type {
  ColumnDataType,
  DatabaseBlockModel,
} from '@blocksuite/affine-model';

import { deleteColumn } from '../../utils/block-utils.js';
import { getColumn, getDatabase } from '../../utils/database-lookup.js';
import {
  RELATION_TYPE,
  relationTargetId,
  type ReverseRelationPropertyData,
  reverseRelationSource,
} from './data.js';
import { relationLinks$ } from './links.js';

/**
 * How many derived values a value may depend on in a chain before giving up.
 * A relation can point at a database that points back, so a cap keeps a long
 * or cyclic chain from hanging the editor; rollups also detect a cycle
 * directly, which catches the common case earlier.
 */
export const MAX_RELATION_DEPTH = 8;

/**
 * The rows a relation cell points at, plus the database they live in.
 * Handles both directions: a relation reads its own links, a reverse
 * relation reads the links of the relation it mirrors. Both come from the
 * shared index, so this is constant time per cell.
 */
export const resolveLinkedRows = (
  db: DatabaseBlockModel,
  rowId: string,
  propertyId: string
): { target: DatabaseBlockModel; rowIds: readonly string[] } | undefined => {
  const column = getColumn(db, propertyId);
  if (column?.type === RELATION_TYPE) {
    const links = relationLinks$(db, propertyId).value;
    return (
      links && { target: links.target, rowIds: links.forward.get(rowId) ?? [] }
    );
  }

  const source = reverseRelationSource(column);
  if (!source) return undefined;
  const sourceDb = getDatabase(db.store, source.sourceDatabaseId);
  if (!sourceDb) return undefined;
  // Only answer while the pairing still holds. If the relation was deleted or
  // now points somewhere else, its ids are not rows of this database.
  const sourceLinks = relationLinks$(sourceDb, source.sourcePropertyId).value;
  if (sourceLinks?.target !== db) return undefined;
  return { target: sourceDb, rowIds: sourceLinks.backward.get(rowId) ?? [] };
};

/** Whether `column` is the reverse of the relation `sourcePropertyId`. */
const isReverseOf = (
  column: ColumnDataType,
  sourceDatabaseId: string,
  sourcePropertyId: string
): boolean => {
  const source = reverseRelationSource(column);
  return (
    source?.sourceDatabaseId === sourceDatabaseId &&
    source.sourcePropertyId === sourcePropertyId
  );
};

/** The reverse property paired with a relation, and the database it is on. */
export const findReverseProperty = (
  db: DatabaseBlockModel,
  propertyId: string
): { db: DatabaseBlockModel; column: ColumnDataType } | undefined => {
  const target = getDatabase(
    db.store,
    relationTargetId(getColumn(db, propertyId))
  );
  const column = target?.props.columns$.value.find(c =>
    isReverseOf(c, db.id, propertyId)
  );
  return target && column ? { db: target, column } : undefined;
};

/**
 * Adds the matching reverse property on the target database, so linking two
 * databases gives both sides at once instead of leaving the other half to be
 * wired by hand. Does nothing if that pairing already exists.
 */
export const ensureReverseProperty = (
  source: DatabaseBlockModel,
  sourcePropertyId: string,
  target: DatabaseBlockModel,
  addProperty: (
    target: DatabaseBlockModel,
    name: string,
    data: ReverseRelationPropertyData
  ) => void
): void => {
  const already = target.props.columns$.value.some(column =>
    isReverseOf(column, source.id, sourcePropertyId)
  );
  if (already) return;
  const name = source.props.title$.value.toString() || 'Related';
  addProperty(target, name, {
    sourceDatabaseId: source.id,
    sourcePropertyId,
  });
};

/**
 * Removes the reverse property a relation left on a database it no longer
 * points at. Without this, retargeting a relation leaves the old database
 * with a column for a pairing that is gone.
 */
export const removeReverseProperty = (
  source: DatabaseBlockModel,
  sourcePropertyId: string,
  target: DatabaseBlockModel
): void => {
  target.props.columns$.value
    .filter(column => isReverseOf(column, source.id, sourcePropertyId))
    .forEach(column => deleteColumn(target, column.id));
};

/** The database a relation (or reverse relation) property lands in. */
export const linkedDatabaseOf = (
  db: DatabaseBlockModel,
  relationPropertyId: string | undefined
): DatabaseBlockModel | undefined => {
  if (!relationPropertyId) return undefined;
  const column = getColumn(db, relationPropertyId);
  return getDatabase(
    db.store,
    relationTargetId(column) ?? reverseRelationSource(column)?.sourceDatabaseId
  );
};
