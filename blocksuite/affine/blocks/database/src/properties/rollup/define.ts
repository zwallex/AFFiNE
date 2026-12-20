import { propertyType, t } from '@blocksuite/data-view';
import zod from 'zod';

import { COUNT_ALL, rollupDataSchema } from './compute.js';

export const rollupColumnType = propertyType('rollup');

/**
 * A rollup walks a relation on the same row and calculates a column statistic
 * over one property of every row it reaches. The target property may itself
 * be a rollup, which is how a percentage climbs several levels of a plan.
 */
export const rollupPropertyModelConfig = rollupColumnType.modelConfig({
  name: 'Rollup',
  propertyData: {
    schema: rollupDataSchema,
    default: () => ({
      relationPropertyId: '',
      targetPropertyId: '',
      calc: COUNT_ALL,
      display: 'number' as const,
    }),
  },
  jsonValue: {
    schema: zod.number().optional(),
    type: () => t.number.instance(),
    isEmpty: ({ value }) => value == null,
  },
  rawValue: {
    schema: zod.number().optional(),
    default: () => undefined,
    toString: ({ value }) => (value == null ? '' : String(value)),
    // The value is derived, so text can never set it.
    fromString: () => ({ value: undefined }),
    toJson: ({ value }) => value,
    fromJson: ({ value }) => value,
    // Nor can anything else: there is no stored value to write.
    setValue: () => {},
  },
});
