import { propertyType, t } from '@blocksuite/data-view';
import zod from 'zod';

export const relationFilterColumnType = propertyType('relation-filter');

/** Column data of a filtered relation property. */
export const relationFilterDataSchema = zod.object({
  /** The relation on this row to walk. */
  relationPropertyId: zod.string(),
  /** The property to test on each linked row. */
  targetPropertyId: zod.string(),
  /** The view filter function applied to it, such as `isChecked`. */
  condition: zod.string(),
  /** The argument of a filter that takes a number; ignored by the rest. */
  threshold: zod.number(),
});

/** Column data of a filtered relation property. */
export type RelationFilterPropertyData = zod.infer<
  typeof relationFilterDataSchema
>;

/**
 * A relation narrowed by a condition, which is how a "Done Tasks" column shows
 * the finished tasks themselves rather than a count of them.
 */
export const relationFilterPropertyModelConfig =
  relationFilterColumnType.modelConfig({
    name: 'Filtered relation',
    propertyData: {
      schema: relationFilterDataSchema,
      default: () => ({
        relationPropertyId: '',
        targetPropertyId: '',
        condition: 'isNotEmpty',
        threshold: 100,
      }),
    },
    jsonValue: {
      schema: zod.array(zod.string()),
      type: () => t.array.instance(t.string.instance()),
      isEmpty: ({ value }) => value.length === 0,
    },
    rawValue: {
      schema: zod.array(zod.string()),
      default: () => [],
      toString: ({ value }) => value.join(','),
      // Derived: text can never set it.
      fromString: () => ({ value: [] }),
      toJson: ({ value }) => value,
      fromJson: ({ value }) => value,
      // Nor can anything else: there is no stored value to write.
      setValue: () => {},
    },
  });
