import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { DataSource } from '@blocksuite/data-view';
import { createIdentifier } from '@blocksuite/global/di';

/**
 * The database block behind a data source, so cells and property menus can
 * reach their own block without searching the doc for it.
 */
export const DatabaseBlockModelKey = createIdentifier<DatabaseBlockModel>(
  'database-block-model'
);

/** Resolves the data source that reads a database's cells as its table shows them. */
export type DataSourceOf = (db: DatabaseBlockModel) => DataSource;

/**
 * Reaches the data source of another database, so values read through a
 * relation (titles, created time, derived columns) match what that table
 * shows.
 */
export const DataSourceOfKey = createIdentifier<DataSourceOf>(
  'database-data-source-of'
);
