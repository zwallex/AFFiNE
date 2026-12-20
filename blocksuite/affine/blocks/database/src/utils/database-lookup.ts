import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { Store } from '@blocksuite/store';

/** Flavour of the database block. */
export const DATABASE_FLAVOUR = 'affine:database';

/** Every database block of the doc. */
export const getDatabases = (store: Store): DatabaseBlockModel[] =>
  store.getModelsByFlavour(DATABASE_FLAVOUR) as DatabaseBlockModel[];

/** Databases are blocks, so `getBlock$` keeps this reactive. */
export const getDatabase = (
  store: Store,
  databaseId: string | undefined
): DatabaseBlockModel | undefined => {
  if (!databaseId) return undefined;
  const block = store.getBlock$(databaseId);
  if (!block || block.flavour !== DATABASE_FLAVOUR) return undefined;
  return block.model as DatabaseBlockModel;
};

/** A column of `db` by id. */
export const getColumn = (db: DatabaseBlockModel, propertyId: string) =>
  db.props.columns$.value.find(column => column.id === propertyId);
