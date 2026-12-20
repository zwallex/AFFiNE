import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import { createIdentifier } from '@blocksuite/global/di';

/**
 * The database block behind a data source, so cells and property menus can
 * reach their own block without searching the doc for it.
 */
export const DatabaseBlockModelKey = createIdentifier<DatabaseBlockModel>(
  'database-block-model'
);
