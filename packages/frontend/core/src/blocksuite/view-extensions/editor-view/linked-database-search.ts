import type { Query } from '@affine/nbstore';
import type { IndexerFrontend } from '@affine/nbstore/frontend';
import type { LinkedDatabaseCandidate } from '@blocksuite/affine/shared/services';
import { z } from 'zod';

/** Most results one search returns. */
export const LINKED_DATABASE_LIMIT = 20;

/**
 * Database blocks read to find those of the most recently updated docs.
 * The index cannot sort by doc, so they are sorted here.
 */
const RECENT_SCAN_LIMIT = 500;

const DATABASE_FLAVOUR = 'affine:database';

const DATABASE_FIELDS = ['docId', 'blockId', 'content', 'additional'] as const;

type IndexedField = string | string[] | undefined;

const first = (field: IndexedField) =>
  Array.isArray(field) ? field[0] : field;

const AdditionalSchema = z.object({ databaseName: z.string().optional() });

/** The name the indexer stored for a database block. */
const databaseNameOf = (fields: Record<string, IndexedField>) => {
  const additional = first(fields.additional);
  if (additional) {
    try {
      const name = AdditionalSchema.safeParse(JSON.parse(additional)).data
        ?.databaseName;
      if (name !== undefined) return name;
    } catch {
      // Fall back to the content, whose first entry is the title.
    }
  }
  return first(fields.content) ?? '';
};

/** What the search needs to know about a doc of the workspace. */
export type IndexedDocInfo = {
  title: string;
  trash: boolean;
  updatedDate?: number;
};

type DatabaseIndex = Pick<IndexerFrontend, 'search'>;

const databaseBlocks = (
  index: DatabaseIndex,
  query: Query<'block'> | undefined,
  limit: number
) =>
  index.search(
    'block',
    {
      type: 'boolean',
      occur: 'must',
      queries: [
        { type: 'match', field: 'flavour', match: DATABASE_FLAVOUR },
        ...(query ? [query] : []),
      ],
    },
    {
      fields: [...DATABASE_FIELDS],
      pagination: { skip: 0, limit },
    }
  );

/**
 * Searches the workspace index for database blocks: by database name or doc
 * title for a query, else those of the most recently updated docs. Docs the
 * workspace does not list or that are in the trash are left out.
 */
export async function searchLinkedDatabases(
  index: DatabaseIndex,
  docInfo: (docId: string) => IndexedDocInfo | undefined,
  query: string,
  signal: AbortSignal
): Promise<LinkedDatabaseCandidate[]> {
  const text = query.trim();
  const toCandidates = (nodes: { fields: Record<string, IndexedField> }[]) =>
    nodes.flatMap(({ fields }) => {
      const docId = first(fields.docId);
      const databaseId = first(fields.blockId);
      const doc = docId ? docInfo(docId) : undefined;
      if (!docId || !databaseId || !doc || doc.trash) return [];
      return [
        {
          docId,
          databaseId,
          databaseName: databaseNameOf(fields),
          docTitle: doc.title,
          updatedDate: doc.updatedDate ?? 0,
        },
      ];
    });

  if (!text) {
    const { nodes } = await databaseBlocks(index, undefined, RECENT_SCAN_LIMIT);
    signal.throwIfAborted();
    return toCandidates(nodes)
      .sort((a, b) => b.updatedDate - a.updatedDate)
      .slice(0, LINKED_DATABASE_LIMIT)
      .map(({ updatedDate: _, ...candidate }) => candidate);
  }

  const [byName, docs] = await Promise.all([
    databaseBlocks(
      index,
      { type: 'match', field: 'content', match: text },
      LINKED_DATABASE_LIMIT
    ),
    index.search(
      'doc',
      { type: 'match', field: 'title', match: text },
      {
        fields: ['docId'],
        pagination: { skip: 0, limit: LINKED_DATABASE_LIMIT },
      }
    ),
  ]);
  signal.throwIfAborted();
  const titleDocIds = docs.nodes.map(node => node.id);
  const byTitle = titleDocIds.length
    ? await databaseBlocks(
        index,
        {
          type: 'boolean',
          occur: 'should',
          queries: titleDocIds.map(docId => ({
            type: 'match' as const,
            field: 'docId' as const,
            match: docId,
          })),
        },
        LINKED_DATABASE_LIMIT
      )
    : { nodes: [] };
  signal.throwIfAborted();

  const seen = new Set<string>();
  return toCandidates([...byName.nodes, ...byTitle.nodes])
    .filter(({ docId, databaseId }) => {
      const key = `${docId}:${databaseId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, LINKED_DATABASE_LIMIT)
    .map(({ updatedDate: _, ...candidate }) => candidate);
}
