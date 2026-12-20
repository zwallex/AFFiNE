import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import {
  type DataSource,
  type StatisticsConfig,
  statisticsFor,
  t,
} from '@blocksuite/data-view';
import zod from 'zod';

import type { DataSourceOf } from '../../context/database-model.js';
import { getColumn } from '../../utils/database-lookup.js';
import { MAX_RELATION_DEPTH, resolveLinkedRows } from '../relation/resolve.js';

/** The property type string; `define.ts` imports this module, not vice versa. */
const ROLLUP_TYPE = 'rollup';

/** The statistic that needs no target property: the number of linked rows. */
export const COUNT_ALL = 'count-all';

/** Column data of a rollup property. */
export const rollupDataSchema = zod.object({
  /** The relation (or reverse relation) property on this row to walk. */
  relationPropertyId: zod.string(),
  /** The property to read on each linked row. Ignored by `count-all`. */
  targetPropertyId: zod.string(),
  /** A column statistic type, such as `count-all`, `sum` or `percent-empty`. */
  calc: zod.string(),
  /** How the value reads in the cell: a plain number, or a filled bar. */
  display: zod.enum(['number', 'bar']),
});

/** Column data of a rollup property. */
export type RollupPropertyData = zod.infer<typeof rollupDataSchema>;

/**
 * Calculation names stored by earlier versions of the rollup, by the
 * statistic that replaces each, so existing rollups keep a value without a
 * migration. The value follows the statistic: "checked" counts truthy values,
 * percentages keep two decimals, and an empty relation has no sum.
 */
const LEGACY_CALCS: Record<string, string> = {
  count: COUNT_ALL,
  countChecked: 'count-not-empty',
  percentChecked: 'percent-not-empty',
  avg: 'average',
};

/** The statistic type a rollup's `calc` stands for. */
export const rollupStatistic = (calc: string | undefined): string =>
  calc ? (LEGACY_CALCS[calc] ?? calc) : COUNT_ALL;

/** Whether a rollup's value is a percentage, so the cell shows a `%`. */
export const isPercentRollup = (calc: string | undefined): boolean =>
  rollupStatistic(calc).startsWith('percent-');

/**
 * The statistics a rollup can calculate over `targetPropertyId` of `target`:
 * the ones the column footer offers for that property. Without a target
 * property only `count-all` applies.
 */
export const rollupStatistics = (
  target: DataSource | undefined,
  targetPropertyId: string | undefined
): StatisticsConfig[] => {
  const dataType =
    targetPropertyId && target?.propertyDataTypeGet(targetPropertyId);
  const groups = statisticsFor(dataType || t.unknown.instance());
  const all = Object.values(groups).flatMap(group => Object.values(group));
  return dataType ? all : all.filter(s => s.type === COUNT_ALL);
};

/**
 * State shared by one top-level evaluation. Only finished results that did
 * not depend on how they were reached are memoised: a value cut short by a
 * cycle or the depth cap is specific to its path, so caching it would hand a
 * truncated answer to a path that could have finished.
 */
export type RollupWalk = {
  dataSourceOf: DataSourceOf;
  memo: Map<string, number | undefined>;
};

/**
 * A fresh walk per call, so each read sees current data; share one across
 * several reads that happen together, as a relation filter testing many rows
 * does, so rows they have in common are worked out once.
 */
export const createRollupWalk = (dataSourceOf: DataSourceOf): RollupWalk => ({
  dataSourceOf,
  memo: new Map(),
});

type Evaluated = {
  value: number | undefined;
  /** True when a cycle or the depth cap cut the evaluation short. */
  cut: boolean;
};

/**
 * Derived values (rollups and filtered relations) being evaluated right now.
 * Evaluation is synchronous, and one can reach another through a data source
 * (a filtered relation that tests a rollup), where no state can be passed
 * along. Tracking them here catches a value that reaches itself on any path,
 * and caps how many derived values one value may depend on in a chain.
 */
const inProgress = new Set<string>();

/**
 * How many evaluations have been cut short so far. A read through a data
 * source cannot report that it was cut; comparing this before and after the
 * read tells.
 */
let cutCount = 0;

/** Identifies the derived value of `propertyId` on `rowId` of `db`. */
export const derivedValueKey = (
  db: DatabaseBlockModel,
  rowId: string,
  propertyId: string
): string => `${db.store.id}:${db.id}:${rowId}:${propertyId}`;

/**
 * Runs `run` for the derived value `key`, unless that value is already being
 * evaluated further up the chain (a cycle) or the chain is longer than
 * `MAX_RELATION_DEPTH`; then the evaluation is cut short and `onCut` answers.
 */
export const withCycleGuard = <T>(
  key: string,
  onCut: () => T,
  run: () => T
): T => {
  if (inProgress.has(key) || inProgress.size > MAX_RELATION_DEPTH) {
    cutCount++;
    return onCut();
  }
  inProgress.add(key);
  try {
    return run();
  } finally {
    inProgress.delete(key);
  }
};

/**
 * Statistics format their result for the column footer ("12.5", "50.00%",
 * "None"), rounded to two decimals. A rollup keeps the number so it can be
 * sorted, drawn as a bar and rolled up again.
 */
const toNumber = (formatted: string): number | undefined => {
  const value = Number.parseFloat(formatted);
  return Number.isFinite(value) ? value : undefined;
};

/**
 * Reads `propertyId` of rows of `db` as its table shows them, as the JSON
 * value filters and statistics work on. Nested rollups are evaluated here so
 * they share the walk; everything else, including titles and other derived
 * values, comes from the data source. Everything that does not depend on the
 * row is looked up once. `cut` tells that a cycle or the depth cap cut the
 * value short.
 */
export const linkedValueReader = (
  db: DatabaseBlockModel,
  propertyId: string,
  walk: RollupWalk
): ((rowId: string) => { value: unknown; cut: boolean }) => {
  if (getColumn(db, propertyId)?.type === ROLLUP_TYPE) {
    return rowId => evaluate(db, rowId, propertyId, walk);
  }
  const dataSource = walk.dataSourceOf(db);
  const type = dataSource.propertyTypeGet(propertyId);
  const toJson = type
    ? dataSource.propertyMetaGet(type)?.config.rawValue.toJson
    : undefined;
  const data = dataSource.propertyDataGet(propertyId);
  return rowId => {
    const cutBefore = cutCount;
    const value = toJson?.({
      value: dataSource.cellValueGet(rowId, propertyId),
      data,
      dataSource,
    });
    return { value, cut: cutCount !== cutBefore };
  };
};

const aggregate = (
  db: DatabaseBlockModel,
  rowIds: readonly string[],
  data: RollupPropertyData,
  walk: RollupWalk
): Evaluated => {
  const statistic = rollupStatistic(data.calc);
  if (statistic === COUNT_ALL) return { value: rowIds.length, cut: false };

  const dataSource = walk.dataSourceOf(db);
  const impl = rollupStatistics(dataSource, data.targetPropertyId).find(
    s => s.type === statistic
  )?.impl;
  const type = dataSource.propertyTypeGet(data.targetPropertyId);
  const meta = type ? dataSource.propertyMetaGet(type) : undefined;
  if (!impl || !meta) return { value: undefined, cut: false };

  const read = linkedValueReader(db, data.targetPropertyId, walk);
  let cut = false;
  const values = rowIds.map(id => {
    const result = read(id);
    cut ||= result.cut;
    return result.value;
  });
  return { value: toNumber(impl(values, { meta, dataSource })), cut };
};

const evaluate = (
  db: DatabaseBlockModel,
  rowId: string,
  propertyId: string,
  walk: RollupWalk
): Evaluated => {
  const key = derivedValueKey(db, rowId, propertyId);
  // Rows reached along several paths, such as a task shared by two projects
  // of the same team, are worked out once per walk instead of once per path.
  if (walk.memo.has(key)) return { value: walk.memo.get(key), cut: false };

  const data = rollupDataSchema.safeParse(getColumn(db, propertyId)?.data).data;
  const linked =
    data?.relationPropertyId &&
    resolveLinkedRows(db, rowId, data.relationPropertyId);
  if (!data || !linked) return { value: undefined, cut: false };

  return withCycleGuard(
    key,
    () => ({ value: undefined, cut: true }),
    () => {
      const result = aggregate(linked.target, linked.rowIds, data, walk);
      if (!result.cut) walk.memo.set(key, result.value);
      return result;
    }
  );
};

/**
 * The value of rollup `propertyId` on `rowId`: a column statistic over one
 * property of the rows its relation links to. A rollup that reaches itself,
 * or a chain longer than `MAX_RELATION_DEPTH`, has no value.
 */
export const computeRollup = (
  db: DatabaseBlockModel,
  rowId: string,
  propertyId: string,
  walk: RollupWalk
): number | undefined => evaluate(db, rowId, propertyId, walk).value;
