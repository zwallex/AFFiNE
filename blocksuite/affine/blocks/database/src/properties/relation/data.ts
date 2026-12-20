import type { ColumnDataType } from '@blocksuite/affine-model';
import zod from 'zod';

import type { DatabaseRef } from './database-ref.js';

/** Type of a property that stores links to rows of another database. */
export const RELATION_TYPE = 'relation';

/** Type of the derived property that shows a relation on its target. */
export const REVERSE_RELATION_TYPE = 'relation-reverse';

/** Column data of a relation: the database its cells link to. */
export const relationDataSchema = zod.object({
  targetDatabaseId: zod.string(),
  /** Doc of the target database. Absent: the doc of the relation. */
  targetDocId: zod.string().optional(),
});

/** Column data of a reverse relation: the relation it mirrors. */
export const reverseRelationDataSchema = zod.object({
  sourceDatabaseId: zod.string(),
  sourcePropertyId: zod.string(),
  /** Doc of the source database. Absent: the doc of the reverse property. */
  sourceDocId: zod.string().optional(),
});

/** A relation cell's stored value: ids of rows in the target database. */
export const linkIdsSchema = zod.array(zod.string());

/**
 * A relation cell as text and JSON: a name per linked row, its title where
 * that identifies the row and its id otherwise.
 */
export const linkNamesSchema = zod.array(zod.string());

/** Column data of a relation property. */
export type RelationPropertyData = zod.infer<typeof relationDataSchema>;

/** Column data of a reverse relation property. */
export type ReverseRelationPropertyData = zod.infer<
  typeof reverseRelationDataSchema
>;

/**
 * The database a relation column of doc `docId` points at, or `undefined` if
 * the column is not a relation or has no target yet.
 */
export const relationTargetRef = (
  column: ColumnDataType | undefined,
  docId: string
): DatabaseRef | undefined => {
  if (column?.type !== RELATION_TYPE) return undefined;
  const data = relationDataSchema.safeParse(column.data).data;
  if (!data?.targetDatabaseId) return undefined;
  return {
    docId: data.targetDocId ?? docId,
    databaseId: data.targetDatabaseId,
  };
};

/**
 * The relation a reverse column of doc `docId` mirrors: its database and
 * property. `undefined` if the column is not a reverse relation or its data
 * is malformed.
 */
export const reverseRelationSourceRef = (
  column: ColumnDataType | undefined,
  docId: string
): { database: DatabaseRef; propertyId: string } | undefined => {
  if (column?.type !== REVERSE_RELATION_TYPE) return undefined;
  const source = reverseRelationDataSchema.safeParse(column.data).data;
  if (!source) return undefined;
  return {
    database: {
      docId: source.sourceDocId ?? docId,
      databaseId: source.sourceDatabaseId,
    },
    propertyId: source.sourcePropertyId,
  };
};

/** Reads a stored relation cell value; anything malformed reads as no links. */
export const parseLinkIds = (value: unknown): string[] =>
  linkIdsSchema.safeParse(value).data ?? [];
