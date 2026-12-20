import { LiveData } from '@toeverything/infra';
import { describe, expect, test, vi } from 'vitest';

import {
  createLinkedDatabaseService,
  type IndexedDocs,
  LINKED_DATABASE_LIMIT,
  searchLinkedDatabases,
} from './linked-database-service';

type Fields = Record<string, string | string[]>;
type Query =
  | { type: 'match'; field: string; match: string }
  | { type: 'boolean'; occur: 'must' | 'should'; queries: Query[] };

const FULL_TEXT = new Set(['content', 'title']);

/** Field values match like the indexer: full text by words, the rest exactly. */
const matches = (fields: Fields, query: Query): boolean => {
  if (query.type === 'boolean') {
    const results = query.queries.map(q => matches(fields, q));
    return query.occur === 'must'
      ? results.every(Boolean)
      : results.some(Boolean);
  }
  const values = [fields[query.field] ?? []].flat();
  return values.some(value =>
    FULL_TEXT.has(query.field)
      ? value.toLowerCase().includes(query.match.toLowerCase())
      : value === query.match
  );
};

/** An index over a few docs and blocks, answering `search` like the app's. */
const fakeIndex = (tables: { block: Fields[]; doc: Fields[] }) => {
  const queries: { table: string; query: Query }[] = [];
  return {
    queries,
    search: async (
      table: 'block' | 'doc',
      query: Query,
      options: { pagination: { limit: number } }
    ) => {
      queries.push({ table, query });
      const nodes = tables[table]
        .filter(fields => matches(fields, query))
        .slice(0, options.pagination.limit)
        .map(fields => ({ id: String(fields.docId), fields }));
      // Like the index: results come in no particular doc order.
      nodes.reverse();
      return { nodes, pagination: { count: nodes.length } };
    },
  };
};

const database = (
  docId: string,
  blockId: string,
  name: string,
  columns: string[] = []
): Fields => ({
  docId,
  blockId,
  flavour: 'affine:database',
  content: [name, ...columns],
  additional: JSON.stringify({ databaseName: name }),
});

const docInfo: Record<
  string,
  { title: string; trash: boolean; updatedDate: number }
> = {
  sprint: { title: 'Sprint board', trash: false, updatedDate: 3 },
  crm: { title: 'Customers', trash: false, updatedDate: 5 },
  old: { title: 'Old tasks', trash: true, updatedDate: 9 },
  notes: { title: 'Meeting notes', trash: false, updatedDate: 7 },
};

const tables = {
  block: [
    database('sprint', 'tasks', 'Tasks', ['Status', 'Owner']),
    database('crm', 'companies', 'Companies', ['Industry']),
    database('crm', 'contacts', 'Contacts'),
    database('old', 'archive', 'Task archive'),
    {
      docId: 'notes',
      blockId: 'p1',
      flavour: 'affine:paragraph',
      content: 'Tasks for next week',
    },
  ],
  doc: Object.entries(docInfo).map(([docId, { title }]) => ({ docId, title })),
};

const docs: IndexedDocs = {
  info: docId => docInfo[docId],
  recentDocIds: () =>
    Object.entries(docInfo)
      .filter(([, info]) => !info.trash)
      .sort(([, a], [, b]) => b.updatedDate - a.updatedDate)
      .map(([docId]) => docId),
};

const search = (
  query: string,
  index = fakeIndex(tables),
  signal = new AbortController().signal
) => searchLinkedDatabases(index as never, docs, query, signal);

describe('searchLinkedDatabases', () => {
  test('finds databases by name, with the title of their doc', async () => {
    expect(await search('task')).toEqual([
      {
        docId: 'sprint',
        databaseId: 'tasks',
        databaseName: 'Tasks',
        docTitle: 'Sprint board',
      },
    ]);
  });

  test('finds every database of a doc whose title matches', async () => {
    const hits = await search('customers');
    expect(hits).toHaveLength(2);
    expect(hits).toEqual(
      expect.arrayContaining([
        {
          docId: 'crm',
          databaseId: 'companies',
          databaseName: 'Companies',
          docTitle: 'Customers',
        },
        {
          docId: 'crm',
          databaseId: 'contacts',
          databaseName: 'Contacts',
          docTitle: 'Customers',
        },
      ])
    );
  });

  test('lists a database matching by name and doc title once', async () => {
    const hits = await search('c');
    const keys = hits.map(hit => `${hit.docId}:${hit.databaseId}`);
    expect(keys).toEqual([...new Set(keys)]);
  });

  test('lists databases of the most recently updated docs without a query', async () => {
    expect((await search('  ')).map(hit => hit.docId)).toEqual([
      'crm',
      'crm',
      'sprint',
    ]);
  });

  test('leaves out docs in the trash and docs the workspace does not list', async () => {
    const index = fakeIndex({
      ...tables,
      block: [...tables.block, database('gone', 'ghost', 'Task ghost')],
    });
    const names = (await search('task', index)).map(hit => hit.databaseName);
    expect(names).toEqual(['Tasks']);
  });

  test('falls back to the indexed content for the name', async () => {
    const index = fakeIndex({
      ...tables,
      block: [{ ...database('sprint', 'tasks', 'Tasks'), additional: '{' }],
    });
    expect((await search('task', index))[0]?.databaseName).toBe('Tasks');
  });

  test('returns at most the limit', async () => {
    const many = Array.from({ length: LINKED_DATABASE_LIMIT + 5 }, (_, i) =>
      database('sprint', `db${i}`, `Board ${i}`)
    );
    const index = fakeIndex({ ...tables, block: many });
    expect(await search('board', index)).toHaveLength(LINKED_DATABASE_LIMIT);
    expect(await search('', index)).toHaveLength(LINKED_DATABASE_LIMIT);
  });

  test('searches only database blocks', async () => {
    const index = fakeIndex(tables);
    await search('task', index);
    const blockQueries = index.queries.filter(q => q.table === 'block');
    expect(blockQueries.length).toBeGreaterThan(0);
    for (const { query } of blockQueries) {
      expect(query).toMatchObject({
        type: 'boolean',
        occur: 'must',
        queries: expect.arrayContaining([
          { type: 'match', field: 'flavour', match: 'affine:database' },
        ]),
      });
    }
  });

  test('stops when the search is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      search('task', fakeIndex(tables), controller.signal)
    ).rejects.toThrow();
  });
});

describe('createLinkedDatabaseService', () => {
  const setup = () => {
    const permission = new LiveData<boolean | undefined>(undefined);
    const trash = new LiveData(false);
    let sync = { resolve: () => {}, reject: (_: Error) => {} };
    const synced = new Promise<void>((resolve, reject) => {
      sync = { resolve, reject };
    });
    const release = vi.fn();
    const disposePriority = vi.fn();
    const open = vi.fn((_docId: string) => ({
      doc: {
        addPriorityLoad: () => disposePriority,
        waitForSyncReady: () => synced,
      },
      release,
    }));
    const revalidateCan = vi.fn();
    const service = createLinkedDatabaseService({
      docsService: {
        open,
        list: { doc$: () => new LiveData({ trash$: trash }) },
      },
      docsSearch: {},
      guard: { can$: () => permission, revalidateCan },
    } as never);
    return {
      service,
      permission,
      trash,
      sync,
      open,
      release,
      disposePriority,
      revalidateCan,
    };
  };
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  test('a doc is ready once synced and its edit permission is known', async () => {
    const { service, permission, sync, revalidateCan } = setup();
    const onReady = vi.fn();
    service.retainDoc('doc-b', onReady);
    expect(revalidateCan).toHaveBeenCalledWith('Doc_Update', 'doc-b');

    sync.resolve();
    await flush();
    expect(onReady).not.toHaveBeenCalled();
    expect(service.canEdit$('doc-b').value).toBe(false);

    permission.next(true);
    await flush();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(service.canEdit$('doc-b').value).toBe(true);
  });

  test('a doc released before it is ready is never reported ready', async () => {
    const { service, permission, sync, release, disposePriority } = setup();
    const onReady = vi.fn();
    const dispose = service.retainDoc('doc-b', onReady);
    dispose();
    dispose();
    sync.resolve();
    permission.next(true);
    await flush();
    expect(onReady).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    expect(disposePriority).toHaveBeenCalledTimes(1);
  });

  test('a doc that cannot be opened or synced is reported ready', async () => {
    const { service, open, sync } = setup();
    open.mockImplementationOnce(() => {
      throw new Error('Doc record not found');
    });
    const missing = vi.fn();
    service.retainDoc('gone', missing);
    expect(missing).toHaveBeenCalledTimes(1);

    const failing = vi.fn();
    service.retainDoc('doc-b', failing);
    sync.reject(new Error('offline'));
    await flush();
    expect(failing).toHaveBeenCalledTimes(1);
  });

  test('the trash state follows the doc record', () => {
    const { service, trash } = setup();
    const trashed = service.isTrashed$('doc-b');
    expect(trashed.value).toBe(false);
    trash.next(true);
    expect(trashed.value).toBe(true);
    expect(service.isTrashed$('doc-b')).toBe(trashed);
  });
});
