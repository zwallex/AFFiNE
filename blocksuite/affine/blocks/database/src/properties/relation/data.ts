import type { ColumnDataType } from '@blocksuite/affine-model';
import zod from 'zod';

/** Type of a property that stores links to rows of another database. */
export const RELATION_TYPE = 'relation';

/** Type of the derived property that shows a relation on its target. */
export const REVERSE_RELATION_TYPE = 'relation-reverse';

/** Column data of a relation: the database its cells link to. */
export const relationDataSchema = zod.object({
  targetDatabaseId: zod.string(),
});

/** Column data of a reverse relation: the relation it mirrors. */
export const reverseRelationDataSchema = zod.object({
  sourceDatabaseId: zod.string(),
  sourcePropertyId: zod.string(),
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
 * The target database id of a relation column, or `undefined` if the column
 * is not a relation or its data is malformed. An unset target is `''`.
 */
export const relationTargetId = (
  column: ColumnDataType | undefined
): string | undefined => {
  if (column?.type !== RELATION_TYPE) return undefined;
  return relationDataSchema.safeParse(column.data).data?.targetDatabaseId;
};

/**
 * The relation a reverse column mirrors, or `undefined` if the column is not
 * a reverse relation or its data is malformed.
 */
export const reverseRelationSource = (
  column: ColumnDataType | undefined
): ReverseRelationPropertyData | undefined => {
  if (column?.type !== REVERSE_RELATION_TYPE) return undefined;
  return reverseRelationDataSchema.safeParse(column.data).data;
};

/** Reads a stored relation cell value; anything malformed reads as no links. */
export const parseLinkIds = (value: unknown): string[] =>
  linkIdsSchema.safeParse(value).data ?? [];
