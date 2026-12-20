import { propertyType, t } from '@blocksuite/data-view';

import {
  linkIdsSchema,
  linkNamesSchema,
  relationDataSchema,
  type RelationPropertyData,
} from './data.js';
import { databaseInDoc, rowIdsFromNames, rowNames } from './links.js';

export const relationColumnType = propertyType('relation');

/**
 * A relation links rows of its database to rows of another database, in the
 * same doc or another one. The stored value is the list of target row ids.
 * As text (copy, export, filters) a relation reads as the names of those
 * rows, and pasted text is matched back to rows by id or title.
 */
export const relationPropertyModelConfig = relationColumnType.modelConfig({
  name: 'Relation',
  propertyData: {
    schema: relationDataSchema,
    default: (): RelationPropertyData => ({ targetDatabaseId: '' }),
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
      const target = databaseInDoc(
        dataSource,
        data.targetDatabaseId,
        data.targetDocId
      );
      // Without a data source (e.g. doc export) the ids are all there is.
      return (target ? rowNames(target, value, dataSource) : value).join(', ');
    },
    fromString: ({ value, data, dataSource }) => {
      const target = databaseInDoc(
        dataSource,
        data.targetDatabaseId,
        data.targetDocId
      );
      return {
        value: target
          ? rowIdsFromNames(target, value.split(','), dataSource)
          : [],
      };
    },
    toJson: ({ value, data, dataSource }) => {
      const target = databaseInDoc(
        dataSource,
        data.targetDatabaseId,
        data.targetDocId
      );
      return target ? rowNames(target, value, dataSource) : [];
    },
    fromJson: ({ value, data, dataSource }) => {
      const target = databaseInDoc(
        dataSource,
        data.targetDatabaseId,
        data.targetDocId
      );
      return target ? rowIdsFromNames(target, value, dataSource) : [];
    },
  },
});
