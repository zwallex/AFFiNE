import { createIdentifier } from '@blocksuite/global/di';

/** Opens a row of the editor's doc in its database's detail panel. */
export interface RowOpener {
  openRow(rowId: string): void;
}

/**
 * Lets relation cells open rows without depending on the database block
 * view, which itself renders those cells.
 */
export const RowOpenerIdentifier = createIdentifier<RowOpener>(
  'AffineDatabaseRowOpener'
);
