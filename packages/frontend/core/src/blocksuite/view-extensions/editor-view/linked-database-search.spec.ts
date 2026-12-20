import { describe, expect, test } from 'vitest';

import {
  type IndexedDocInfo,
  LINKED_DATABASE_LIMIT,
  searchLinkedDatabases,
} from './linked-database-search';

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

const docs: Record<string, IndexedDocInfo> = {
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
  doc: Object.entries(docs).map(([docId, { title }]) => ({ docId, title })),
};

const search = (
  query: string,
  index = fakeIndex(tables),
  signal = new AbortController().signal
) => searchLinkedDatabases(index as never, docId => docs[docId], query, signal);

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
    expect(await search('customers')).toEqual([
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
    ]);
  });

  test('lists a database matching by name and doc title once', async () => {
    const hits = await search('c');
    const keys = hits.map(hit => `${hit.docId}:${hit.databaseId}`);
    expect(keys).toEqual([...new Set(keys)]);
  });

  test('lists databases of the most recently updated docs without a query', async () => {
    expect(
      (await search('  ')).map(hit => `${hit.docId}:${hit.databaseId}`)
    ).toEqual(['crm:companies', 'crm:contacts', 'sprint:tasks']);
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
