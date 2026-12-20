import { propertyType, t } from '@blocksuite/data-view';

import {
  linkIdsSchema,
  linkNamesSchema,
  reverseRelationDataSchema,
  type ReverseRelationPropertyData,
} from './data.js';
import { databaseInDoc, rowNames } from './links.js';

export const reverseRelationColumnType = propertyType('relation-reverse');

/**
 * The other half of a relation. Nothing is stored here: the rows are found by
 * asking the owning side who points at us, so the two directions cannot drift
 * apart the way two stored arrays would. Reads as text like a relation does.
 */
export const reverseRelationPropertyModelConfig =
  reverseRelationColumnType.modelConfig({
    name: 'Related',
    // Created and removed with its relation, never added by hand.
    hide: true,
    propertyData: {
      schema: reverseRelationDataSchema,
      default: (): ReverseRelationPropertyData => ({
        sourceDatabaseId: '',
        sourcePropertyId: '',
      }),
    },
    jsonValue: {
      schema: linkNamesSchema,
      type: () => t.array.instance(t.string.instance()),
      isEmpty: ({ value }) => value.length === 0,
    },
    rawValue: {
      schema: linkIdsSchema,
      default: () => [],
      toString: ({ value, data, dataSource }) => {
        const source = databaseInDoc(
          dataSource,
          data.sourceDatabaseId,
          data.sourceDocId
        );
        return (source ? rowNames(source, value, dataSource) : value).join(
          ', '
        );
      },
      fromString: () => ({ value: [] }),
      toJson: ({ value, data, dataSource }) => {
        const source = databaseInDoc(
          dataSource,
          data.sourceDatabaseId,
          data.sourceDocId
        );
        return source ? rowNames(source, value, dataSource) : [];
      },
      fromJson: () => [],
      // Derived from the owning side, so there is nothing to write. Without
      // this a paste or a direct update would store an array that nothing
      // ever reads.
      setValue: () => {},
    },
  });
