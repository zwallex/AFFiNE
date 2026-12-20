import type {
  ColumnDataType,
  DatabaseBlockModel,
} from '@blocksuite/affine-model';
import zod from 'zod';

import { addProperty } from '../../utils/block-utils.js';
import { getDatabases } from '../../utils/database-lookup.js';
import {
  relationTargetRef,
  REVERSE_RELATION_TYPE,
  type ReverseRelationPropertyData,
  reverseRelationSourceRef,
} from './data.js';
import {
  findDatabase,
  isSameDatabase,
  refOf,
  writePartner,
} from './database-ref.js';
import {
  ensureReverseProperty,
  findReverseProperty,
  linkedDatabaseOf,
  removeReverseProperty,
} from './resolve.js';
import { reverseRelationPropertyModelConfig } from './reverse-define.js';

/**
 * Keeps a relation and its reverse paired through the generic property
 * operations of the data source (delete, retype, duplicate). Each helper
 * only writes; the caller owns the transaction and the undo step of its own
 * doc. A reverse in another doc is written as that doc's own transaction.
 */

/**
 * Adds a reverse column named after its source database, or after the
 * database and the relation when the target already has a column of that
 * name (e.g. the reverse of a duplicated relation).
 */
export const addReverseColumn = (
  target: DatabaseBlockModel,
  name: string,
  data: ReverseRelationPropertyData
): void => {
  // Plain props rather than signals: this runs inside the transaction that
  // may have just added the relation, before any signal has caught up.
  const taken = target.props.columns.some(c => c.name === name);
  const relationName = findDatabase(target.store, {
    docId: data.sourceDocId ?? target.store.id,
    databaseId: data.sourceDatabaseId,
  })?.props.columns.find(c => c.id === data.sourcePropertyId)?.name;
  const unique = taken && relationName ? `${name} (${relationName})` : name;
  addProperty(
    target,
    'end',
    reverseRelationPropertyModelConfig.create(unique, data)
  );
};

/**
 * Whether a property is the reverse of a relation. It is created and removed
 * with its relation, so it cannot be duplicated or retyped on its
 * own: either would write derived values into stored cells or leave a second
 * column for the same pairing.
 */
export const isReverseRelationProperty = (
  column: ColumnDataType | undefined
): boolean => column?.type === REVERSE_RELATION_TYPE;

/**
 * Removes the reverse of `propertyId` before the relation itself goes away
 * or stops being a relation, so the target never keeps an orphan column.
 * A target that is still loading or read-only keeps its reverse; that one
 * shows nothing once the pairing is gone and can be deleted by hand.
 */
export const detachReverse = (
  db: DatabaseBlockModel,
  propertyId: string
): void => {
  const reverse = findReverseProperty(db, propertyId);
  if (!reverse) return;
  writePartner(db.store.id, reverse.db, () =>
    removeReverseProperty(db, propertyId, reverse.db)
  );
};

/**
 * Gives a duplicated relation its own reverse when the original shows on its
 * target, so the copy behaves like the original from both sides.
 */
export const pairDuplicate = (
  db: DatabaseBlockModel,
  originalId: string,
  copyId: string
): void => {
  const reverse = findReverseProperty(db, originalId);
  if (!reverse) return;
  writePartner(db.store.id, reverse.db, () =>
    ensureReverseProperty(db, copyId, reverse.db, addReverseColumn)
  );
};

/** Something that refers to a property and stops working without it. */
export type PropertyDependant =
  | { kind: 'property'; name: string; database: string }
  | { kind: 'filter' | 'sort' | 'group'; view: string };

const throughRelationSchema = zod.object({
  relationPropertyId: zod.string(),
  targetPropertyId: zod.string(),
});

/** Types whose column data walks a relation to read a target property. */
const THROUGH_RELATION_TYPES = new Set(['rollup', 'relation-filter']);

type FilterRefs =
  | { type: 'filter'; left: { name: string } }
  | { type: 'group'; conditions: FilterRefs[] };

const filterRefsSchema: zod.ZodType<FilterRefs> = zod.lazy(() =>
  zod.union([
    zod.object({
      type: zod.literal('filter'),
      left: zod.object({ name: zod.string() }),
    }),
    zod.object({
      type: zod.literal('group'),
      conditions: zod.array(filterRefsSchema),
    }),
  ])
);

/** The parts of any view's data that can refer to a property. */
const viewNameSchema = zod.object({ name: zod.string() });
const viewFilterSchema = zod.object({ filter: filterRefsSchema });
const viewSortSchema = zod.object({
  sort: zod.object({
    sortBy: zod.array(zod.object({ ref: zod.object({ name: zod.string() }) })),
  }),
});
const viewGroupSchema = zod.object({
  groupBy: zod.object({ columnId: zod.string() }),
});

const filterRefers = (filter: FilterRefs, propertyId: string): boolean =>
  filter.type === 'filter'
    ? filter.left.name === propertyId
    : filter.conditions.some(c => filterRefers(c, propertyId));

/**
 * The databases that can refer to properties of `db`: those of its own doc
 * and of each doc its relations and reverse relations pair it with, as far
 * as they are loaded. A pairing's doc is loaded anyway for its cells; other
 * docs pointing at `db` are not loaded just for this, so their rollups are
 * not listed.
 */
const databasesAround = (db: DatabaseBlockModel): DatabaseBlockModel[] => {
  const docId = db.store.id;
  const stores = new Map([[docId, db.store]]);
  for (const column of db.props.columns$.value) {
    const ref =
      relationTargetRef(column, docId) ??
      reverseRelationSourceRef(column, docId)?.database;
    if (!ref || stores.has(ref.docId)) continue;
    const partner = findDatabase(db.store, ref);
    if (partner) stores.set(ref.docId, partner.store);
  }
  return [...stores.values()].flatMap(store => getDatabases(store));
};

/**
 * Everything that refers to `propertyId` of `db`: rollups and filtered
 * relations that walk it or read it through a relation, and filters, sorts
 * and groupings of the database's views. One pass over the columns of `db`'s
 * doc and of the docs paired with it, meant for a confirmation before the
 * property is removed.
 */
export const propertyDependants = (
  db: DatabaseBlockModel,
  propertyId: string
): PropertyDependant[] => {
  const dependants: PropertyDependant[] = [];
  const ref = refOf(db);

  for (const other of databasesAround(db)) {
    for (const column of other.props.columns$.value) {
      if (!THROUGH_RELATION_TYPES.has(column.type)) continue;
      const data = throughRelationSchema.safeParse(column.data).data;
      if (!data) continue;
      const walks =
        data.relationPropertyId === propertyId &&
        isSameDatabase(refOf(other), ref);
      const linked = linkedDatabaseOf(other, data.relationPropertyId);
      const reads =
        data.targetPropertyId === propertyId &&
        !!linked &&
        isSameDatabase(refOf(linked), ref);
      if (walks || reads) {
        dependants.push({
          kind: 'property',
          name: column.name,
          database: other.props.title$.value.toString(),
        });
      }
    }
  }

  // Each part is read on its own, so one unknown filter shape does not hide
  // the view's sorts and grouping.
  for (const raw of db.props.views$.value) {
    const view = viewNameSchema.safeParse(raw).data?.name ?? '';
    const filter = viewFilterSchema.safeParse(raw).data?.filter;
    if (filter && filterRefers(filter, propertyId)) {
      dependants.push({ kind: 'filter', view });
    }
    const sort = viewSortSchema.safeParse(raw).data?.sort;
    if (sort?.sortBy.some(s => s.ref.name === propertyId)) {
      dependants.push({ kind: 'sort', view });
    }
    if (viewGroupSchema.safeParse(raw).data?.groupBy.columnId === propertyId) {
      dependants.push({ kind: 'group', view });
    }
  }
  return dependants;
};

/**
 * What would stop working if the reverse of relation `propertyId` were
 * removed, and the database it is on. Empty when there is no reverse.
 */
export const reverseDependants = (
  db: DatabaseBlockModel,
  propertyId: string
): { database: DatabaseBlockModel; dependants: PropertyDependant[] } => {
  const reverse = findReverseProperty(db, propertyId);
  if (!reverse) return { database: db, dependants: [] };
  return {
    database: reverse.db,
    dependants: propertyDependants(reverse.db, reverse.column.id),
  };
};
