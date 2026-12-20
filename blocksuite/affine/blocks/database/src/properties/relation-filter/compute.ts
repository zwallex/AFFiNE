import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import {
  type DataSource,
  evalFilter,
  type FilterConfig,
  filterMatcher,
  type SingleFilter,
  t,
  type TypeInstance,
} from '@blocksuite/data-view';

import type { DataSourceOf } from '../../context/database-model.js';
import { getColumn } from '../../utils/database-lookup.js';
import { resolveLinkedRows } from '../relation/resolve.js';
import {
  createRollupWalk,
  derivedValueKey,
  linkedValueReader,
  withCycleGuard,
} from '../rollup/compute.js';
import { relationFilterDataSchema } from './define.js';

/**
 * Conditions stored by earlier versions of the filtered relation, by the view
 * filter that replaces each, so existing columns keep their rows without a
 * migration. "checked" now accepts any truthy value, as a view filter does.
 */
const LEGACY_CONDITIONS: Record<string, string> = {
  checked: 'isChecked',
  unchecked: 'isUnchecked',
  notEmpty: 'isNotEmpty',
  empty: 'isEmpty',
  gte: 'greatThanOrEqual',
  lt: 'lessThan',
};

/**
 * Earlier versions counted an unchecked checkbox as empty, where a view
 * filter counts it as a value; on a checkbox these keep their old rows.
 */
const LEGACY_CHECKBOX_CONDITIONS: Record<string, string> = {
  notEmpty: 'isChecked',
  empty: 'isUnchecked',
};

/**
 * The view filter function a filtered relation's `condition` stands for when
 * it tests a property of `dataType`.
 */
export const relationFilterName = (
  condition: string | undefined,
  dataType: TypeInstance | undefined
): string | undefined => {
  if (!condition) return undefined;
  const checkbox = dataType && t.boolean.is(dataType);
  return (
    (checkbox ? LEGACY_CHECKBOX_CONDITIONS[condition] : undefined) ??
    LEGACY_CONDITIONS[condition] ??
    condition
  );
};

/**
 * The view filters a filtered relation can apply to `targetPropertyId` of
 * `target`: those a view filter offers for that property, limited to the
 * ones whose argument, if any, is the number kept in `threshold`.
 */
export const relationFilterFunctions = (
  target: DataSource | undefined,
  targetPropertyId: string | undefined
): FilterConfig[] => {
  const dataType =
    targetPropertyId && target?.propertyDataTypeGet(targetPropertyId);
  if (!dataType) return [];
  return filterMatcher
    .filterListBySelfType(dataType)
    .filter(f => f.args.length <= 1 && f.args.every(arg => t.number.is(arg)));
};

/**
 * The linked rows of filtered relation `propertyId` on `rowId` that pass its
 * view filter, tested on the values the linked table shows. `dataSourceOf`
 * reaches that table, and the tables any rollups on the linked rows read.
 */
export const computeRelationFilter = (
  db: DatabaseBlockModel,
  rowId: string,
  propertyId: string,
  dataSourceOf: DataSourceOf
): string[] => {
  const data = relationFilterDataSchema.safeParse(
    getColumn(db, propertyId)?.data
  ).data;
  const linked =
    data?.relationPropertyId &&
    resolveLinkedRows(db, rowId, data.relationPropertyId);
  if (!data || !linked) return [];
  const { target, rowIds } = linked;
  const { targetPropertyId, threshold } = data;
  if (!targetPropertyId) return [...rowIds];

  // Only a filter that applies to the property as it is typed now: one kept
  // from before the property was retyped would compare unrelated values.
  const targetSource = dataSourceOf(target);
  const name = relationFilterName(
    data.condition,
    targetSource.propertyDataTypeGet(targetPropertyId)
  );
  const fn = relationFilterFunctions(targetSource, targetPropertyId).find(
    f => f.name === name
  );
  if (!fn) return [];
  const filter: SingleFilter = {
    type: 'filter',
    left: { type: 'ref', name: targetPropertyId },
    function: fn.name,
    args: fn.args.map(() => ({ type: 'literal', value: threshold })),
  };
  // One walk for every row tested, so rollups the rows share are worked out
  // once rather than once per row. A filtered relation can test another one,
  // so a chain of them that comes back here is cut short.
  return withCycleGuard(
    derivedValueKey(db, rowId, propertyId),
    () => [],
    () => {
      const read = linkedValueReader(
        target,
        targetPropertyId,
        createRollupWalk(dataSourceOf)
      );
      return rowIds.filter(id =>
        evalFilter(filter, { [targetPropertyId]: read(id).value })
      );
    }
  );
};
