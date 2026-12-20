import { RefNodeSlotsProvider } from '@blocksuite/affine-inline-reference';
import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import { isNewTabTrigger } from '@blocksuite/affine-shared/utils';
import type { BlockStdScope } from '@blocksuite/std';

import { RowOpenerIdentifier } from './row-opener.js';

/**
 * Takes the user to a linked row. Within the same doc the row opens right
 * here; for another doc, or when a new tab is asked for, a block link to the
 * row goes to the app like any other block link, and the editor that opens
 * the doc opens the row (see `RowLinkWatcher`).
 */
export const openLinkedRow = (
  std: BlockStdScope,
  target: DatabaseBlockModel,
  rowId: string,
  event?: MouseEvent
): void => {
  const here = std.getOptional(RowOpenerIdentifier);
  if (here && target.store.id === std.store.id && !isNewTabTrigger(event)) {
    here.openRow(rowId);
    return;
  }
  std.getOptional(RefNodeSlotsProvider)?.docLinkClicked.next({
    pageId: target.store.id,
    params: { mode: 'page', blockIds: [rowId] },
    host: std.host,
    event,
  });
};

/**
 * What a chip of a row of `target` does when clicked, or `undefined` where
 * there is no editor to open it in.
 */
export const linkedRowOpener =
  (std: BlockStdScope | undefined, target: DatabaseBlockModel) =>
  (rowId: string) =>
    std && ((event: MouseEvent) => openLinkedRow(std, target, rowId, event));
