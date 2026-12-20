import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import zod from 'zod';

import { addProperty, updateCell } from '../../utils/block-utils.js';
import { isRelationFeatureEnabled } from '../relation/feature.js';
import { ICON_TYPE } from './read.js';
import type { IconValue } from './value.js';

const viewColumnsSchema = zod.object({
  columns: zod.array(zod.object({ id: zod.string() }).passthrough()),
});

/**
 * Hides `propertyId` in every view of `db`. Written to the view data rather
 * than through the view managers, whose signals have not seen a property
 * added in the same transaction yet. A view that does not list every property
 * yet gets the others first, so the hidden property lands last, where the
 * view would have put it, and not ahead of the title.
 */
const hideInAllViews = (db: DatabaseBlockModel, propertyId: string) => {
  db.props.views = db.props.views.map(view => {
    const columns = viewColumnsSchema.safeParse(view).data?.columns;
    if (!columns) return view;
    const listed = new Set(columns.map(column => column.id));
    const unlisted = db.props.columns
      .filter(column => column.id !== propertyId && !listed.has(column.id))
      .map(column => ({ id: column.id }));
    return {
      ...view,
      columns: [
        ...columns.filter(column => column.id !== propertyId),
        ...unlisted,
        { id: propertyId, hide: true },
      ],
    };
  });
};

/**
 * Sets the icon a row shows in its title cell, or clears it with `null`.
 *
 * The icon lives in the database's icon property. The first icon set in a
 * database creates that property, hidden in every view because the title cell
 * already shows it. Creating, hiding and writing happen in one transaction, so
 * a single undo takes back all of it. Does nothing in a read-only doc or
 * while the feature flag is off, and clearing never creates the property.
 */
export const setRowIcon = (
  db: DatabaseBlockModel,
  rowId: string,
  icon: IconValue
): void => {
  if (db.store.readonly || !isRelationFeatureEnabled(db.store)) return;
  let propertyId = db.props.columns.find(c => c.type === ICON_TYPE)?.id;
  if (!propertyId && !icon) return;
  db.store.captureSync();
  db.store.transact(() => {
    if (!propertyId) {
      propertyId = addProperty(db, 'end', {
        type: ICON_TYPE,
        name: 'Icon',
        data: {},
      });
      hideInAllViews(db, propertyId);
    }
    updateCell(db, rowId, { columnId: propertyId, value: icon });
  });
};
