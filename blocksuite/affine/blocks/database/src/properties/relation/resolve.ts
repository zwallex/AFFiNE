import type {
  ColumnDataType,
  DatabaseBlockModel,
} from '@blocksuite/affine-model';

import { deleteColumn } from '../../utils/block-utils.js';
import { getColumn } from '../../utils/database-lookup.js';
import {
  RELATION_TYPE,
  relationTargetRef,
  type ReverseRelationPropertyData,
  reverseRelationSourceRef,
} from './data.js';
import {
  type DatabaseRef,
  findDatabase,
  isSameDatabase,
  refOf,
  resolveDatabase,
  type ResolvedDatabase,
} from './database-ref.js';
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

  const source = reverseRelationSourceRef(column, db.store.id);
  const sourceDb = findDatabase(db.store, source?.database);
  if (!source || !sourceDb) return undefined;
  // Only answer while the pairing still holds. If the relation was deleted or
  // now points somewhere else, its ids are not rows of this database. The
  // relation may sit in another doc and see this database through another
  // store, so compare where the databases live, not their models.
  const sourceLinks = relationLinks$(sourceDb, source.propertyId).value;
  if (!sourceLinks || !isSameDatabase(refOf(sourceLinks.target), refOf(db))) {
    return undefined;
  }
  return { target: sourceDb, rowIds: sourceLinks.backward.get(rowId) ?? [] };
};

/**
 * Whether `column`, a column of a database in doc `docId`, is the reverse of
 * the relation `sourcePropertyId` of database `source`.
 */
const isReverseOf = (
  column: ColumnDataType,
  docId: string,
  source: DatabaseRef,
  sourcePropertyId: string
): boolean => {
  const pairing = reverseRelationSourceRef(column, docId);
  return (
    pairing?.propertyId === sourcePropertyId &&
    isSameDatabase(pairing.database, source)
  );
};

/** The reverse property paired with a relation, and the database it is on. */
export const findReverseProperty = (
  db: DatabaseBlockModel,
  propertyId: string
): { db: DatabaseBlockModel; column: ColumnDataType } | undefined => {
  const target = findDatabase(
    db.store,
    relationTargetRef(getColumn(db, propertyId), db.store.id)
  );
  const column = target?.props.columns$.value.find(c =>
    isReverseOf(c, target.store.id, refOf(db), propertyId)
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
    isReverseOf(column, target.store.id, refOf(source), sourcePropertyId)
  );
  if (already) return;
  const name = source.props.title$.value.toString() || 'Related';
  const data: ReverseRelationPropertyData = {
    sourceDatabaseId: source.id,
    sourcePropertyId,
  };
  // Same-doc pairings keep the shape they had before docs could differ.
  if (source.store.id !== target.store.id) data.sourceDocId = source.store.id;
  addProperty(target, name, data);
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
    .filter(column =>
      isReverseOf(column, target.store.id, refOf(source), sourcePropertyId)
    )
    .forEach(column => deleteColumn(target, column.id));
};

/**
 * Where a relation (or reverse relation) property lands: the target of a
 * relation, the source of a reverse relation. `undefined` while it has none.
 */
export const linkedDatabaseRef = (
  db: DatabaseBlockModel,
  relationPropertyId: string | undefined
): DatabaseRef | undefined => {
  if (!relationPropertyId) return undefined;
  const column = getColumn(db, relationPropertyId);
  return (
    relationTargetRef(column, db.store.id) ??
    reverseRelationSourceRef(column, db.store.id)?.database
  );
};

/** The database a relation (or reverse relation) property lands in. */
export const linkedDatabaseOf = (
  db: DatabaseBlockModel,
  relationPropertyId: string | undefined
): DatabaseBlockModel | undefined =>
  findDatabase(db.store, linkedDatabaseRef(db, relationPropertyId));

/**
 * Whether the database a relation (or reverse relation) property lands in
 * can be read, is still loading or is gone. `undefined` while it has none.
 */
export const linkedDatabaseStatus = (
  db: DatabaseBlockModel,
  relationPropertyId: string
): ResolvedDatabase['status'] | undefined => {
  const ref = linkedDatabaseRef(db, relationPropertyId);
  return ref && resolveDatabase(db.store, ref).status;
};
