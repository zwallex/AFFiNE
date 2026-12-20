import type { TypeInstance } from '../logical/type.js';
import { typeSystem } from '../logical/type-system.js';
import { anyTypeStatsFunctions } from './any.js';
import { checkboxTypeStatsFunctions } from './checkbox.js';
import { numberStatsFunctions } from './number.js';
import type { StatisticsConfig } from './types.js';

export const statsFunctions: StatisticsConfig[] = [
  ...anyTypeStatsFunctions,
  ...numberStatsFunctions,
  ...checkboxTypeStatsFunctions,
];

/**
 * The statistics that apply to values of `dataType`, keyed by group and then
 * by type. A statistic for a more specific type replaces a general one of the
 * same group and type, and one without `impl` removes it: a checkbox counts
 * "Checked" instead of "Not Empty" and offers no "Unique Values".
 */
export const statisticsFor = (
  dataType: TypeInstance | undefined
): Record<string, Record<string, StatisticsConfig>> => {
  const groups: Record<string, Record<string, StatisticsConfig>> = {};
  for (const func of statsFunctions) {
    if (!typeSystem.unify(dataType, func.dataType)) continue;
    const group = (groups[func.group] ??= {});
    const old = group[func.type];
    if (old && !typeSystem.unify(func.dataType, old.dataType)) continue;
    if (func.impl) {
      group[func.type] = func;
    } else {
      delete group[func.type];
    }
  }
  return groups;
};
