import type { DocsService } from '@affine/core/modules/doc';
import type { DocsSearchService } from '@affine/core/modules/docs-search';
import type { GuardService } from '@affine/core/modules/permissions';
import { DebugLogger } from '@affine/debug';
import type { Query } from '@affine/nbstore';
import type { IndexerFrontend } from '@affine/nbstore/frontend';
import type {
  LinkedDatabaseCandidate,
  LinkedDatabaseService,
} from '@blocksuite/affine/shared/services';
import type { ReadonlySignal } from '@preact/signals-core';
import { z } from 'zod';

const logger = new DebugLogger('affine:linked-database');

/** Most results one search returns. */
export const LINKED_DATABASE_LIMIT = 20;

/**
 * Without a query, docs are searched in batches of this many, most recently
 * updated first, until enough databases are found.
 */
const RECENT_DOC_BATCH = 50;

/** Most database blocks read per batch of docs. */
const BATCH_BLOCK_LIMIT = 500;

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

/** What the search needs to know about the docs of the workspace. */
export type IndexedDocs = {
  /** Title and trash state of a doc the workspace lists. */
  info(docId: string): { title: string; trash: boolean } | undefined;
  /** Docs not in the trash, most recently updated first. */
  recentDocIds(): string[];
};

type DatabaseIndex = Pick<IndexerFrontend, 'search'>;
type IndexedNode = { fields: Record<string, IndexedField> };

const databaseBlocks = (
  index: DatabaseIndex,
  query: Query<'block'>,
  limit: number
) =>
  index.search(
    'block',
    {
      type: 'boolean',
      occur: 'must',
      queries: [
        { type: 'match', field: 'flavour', match: DATABASE_FLAVOUR },
        query,
      ],
    },
    {
      fields: [...DATABASE_FIELDS],
      pagination: { skip: 0, limit },
    }
  );

const inDocs = (docIds: string[]): Query<'block'> => ({
  type: 'boolean',
  occur: 'should',
  queries: docIds.map(docId => ({
    type: 'match',
    field: 'docId',
    match: docId,
  })),
});

/**
 * Searches the workspace index for database blocks: by database name or doc
 * title for a query, else those of the most recently updated docs. Docs the
 * workspace does not list or that are in the trash are left out.
 */
export async function searchLinkedDatabases(
  index: DatabaseIndex,
  docs: IndexedDocs,
  query: string,
  signal: AbortSignal
): Promise<LinkedDatabaseCandidate[]> {
  const text = query.trim().toLowerCase();
  const seen = new Set<string>();
  const toCandidates = (nodes: IndexedNode[]): LinkedDatabaseCandidate[] =>
    nodes.flatMap(({ fields }) => {
      const docId = first(fields.docId);
      const databaseId = first(fields.blockId);
      const doc = docId ? docs.info(docId) : undefined;
      const key = `${docId}:${databaseId}`;
      if (!docId || !databaseId || !doc || doc.trash || seen.has(key)) {
        return [];
      }
      seen.add(key);
      return [
        {
          docId,
          databaseId,
          databaseName: databaseNameOf(fields),
          docTitle: doc.title,
        },
      ];
    });

  if (!text) {
    const recent = docs.recentDocIds();
    const found: LinkedDatabaseCandidate[] = [];
    for (
      let start = 0;
      start < recent.length && found.length < LINKED_DATABASE_LIMIT;
      start += RECENT_DOC_BATCH
    ) {
      const batch = recent.slice(start, start + RECENT_DOC_BATCH);
      const { nodes } = await databaseBlocks(
        index,
        inDocs(batch),
        BATCH_BLOCK_LIMIT
      );
      signal.throwIfAborted();
      const order = new Map(batch.map((docId, i) => [docId, i]));
      found.push(
        ...toCandidates(nodes).sort(
          (a, b) => (order.get(a.docId) ?? 0) - (order.get(b.docId) ?? 0)
        )
      );
    }
    return found.slice(0, LINKED_DATABASE_LIMIT);
  }

  const [byContent, titled] = await Promise.all([
    // `content` also holds column names and options: keep name matches only.
    databaseBlocks(
      index,
      { type: 'match', field: 'content', match: text },
      BATCH_BLOCK_LIMIT
    ),
    index.search(
      'doc',
      { type: 'match', field: 'title', match: text },
      { pagination: { skip: 0, limit: LINKED_DATABASE_LIMIT } }
    ),
  ]);
  signal.throwIfAborted();
  const byName = toCandidates(byContent.nodes).filter(({ databaseName }) =>
    databaseName.toLowerCase().includes(text)
  );
  const titleDocIds = titled.nodes.map(node => node.id);
  const byTitle = titleDocIds.length
    ? toCandidates(
        (await databaseBlocks(index, inDocs(titleDocIds), BATCH_BLOCK_LIMIT))
          .nodes
      )
    : [];
  signal.throwIfAborted();
  return [...byName, ...byTitle].slice(0, LINKED_DATABASE_LIMIT);
}

/** One signal per doc, created on first use and kept with the service. */
const perDoc = <T>(create: (docId: string) => ReadonlySignal<T>) => {
  const signals = new Map<string, ReadonlySignal<T>>();
  return (docId: string) => {
    let value = signals.get(docId);
    if (!value) {
      value = create(docId);
      signals.set(docId, value);
    }
    return value;
  };
};

/** The app services the linked database service is built from. */
export type LinkedDatabaseDeps = {
  docsService: Pick<DocsService, 'open' | 'list'>;
  docsSearch: Pick<DocsSearchService, 'indexer' | 'indexerState$'>;
  guard: Pick<GuardService, 'can$' | 'revalidateCan'>;
};

/**
 * The editor's access to databases in other docs: the workspace index for
 * search, `DocsService` to keep docs loaded and synced, `GuardService` for
 * the edit permission and the doc records for the trash.
 */
export function createLinkedDatabaseService({
  docsService,
  docsSearch,
  guard,
}: LinkedDatabaseDeps): LinkedDatabaseService {
  const docs: IndexedDocs = {
    info: docId => {
      const record = docsService.list.doc$(docId).value;
      return (
        record && { title: record.title$.value, trash: record.trash$.value }
      );
    },
    recentDocIds: () =>
      docsService.list.docs$.value
        .filter(record => !record.trash$.value)
        .sort((a, b) => (b.updatedAt$.value ?? 0) - (a.updatedAt$.value ?? 0))
        .map(record => record.id),
  };
  const canEdit$ = perDoc(
    docId => guard.can$('Doc_Update', docId).map(can => !!can).signal
  );
  let indexing$: ReadonlySignal<boolean> | undefined;

  return {
    searchDatabases: (query, signal) =>
      searchLinkedDatabases(docsSearch.indexer, docs, query, signal),
    retainDoc: (docId, onReady) => {
      let docRef: ReturnType<DocsService['open']>;
      try {
        docRef = docsService.open(docId);
      } catch (error) {
        // No such doc: report it ready, so it reads as missing.
        logger.warn('Linked doc cannot be opened', { docId, error });
        onReady();
        return () => {};
      }
      const abort = new AbortController();
      let disposePriority: (() => void) | undefined =
        docRef.doc.addPriorityLoad(10);
      const endPriority = () => {
        disposePriority?.();
        disposePriority = undefined;
      };
      // Ready once synced and the permission is known, so a write into the
      // doc is never refused only because the permission is still loading.
      guard.revalidateCan('Doc_Update', docId);
      Promise.all([
        docRef.doc.waitForSyncReady(),
        guard
          .can$('Doc_Update', docId)
          .waitFor(can => can !== undefined, abort.signal),
      ])
        .catch(error => {
          if (!abort.signal.aborted) {
            logger.error('Linked doc failed to load', { docId, error });
          }
        })
        .finally(() => {
          endPriority();
          // After a failure the doc reads as what has arrived so far.
          if (!abort.signal.aborted) onReady();
        });
      return () => {
        if (abort.signal.aborted) return;
        abort.abort();
        endPriority();
        docRef.release();
      };
    },
    canEdit$,
    isTrashed$: perDoc(
      docId =>
        docsService.list
          .doc$(docId)
          .map(record => record?.trash$ ?? false)
          .flat().signal
    ),
    get indexing$() {
      indexing$ ??= docsSearch.indexerState$.map(
        state => state.indexing > 0
      ).signal;
      return indexing$;
    },
  };
}
