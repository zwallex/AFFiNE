import {
  addProperty,
  DatabaseBlockDataSource,
  DatabaseBlockModelKey,
  databaseBlockProperties,
  EditorHostKey,
  ensureReverseProperty,
  resolveLinkedRows,
  type ReverseRelationPropertyData,
  updateCell,
} from '@blocksuite/affine-block-database';
import {
  type DatabaseBlockModel,
  DatabaseBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  RootBlockSchemaExtension,
} from '@blocksuite/affine-model';
import { FeatureFlagService } from '@blocksuite/affine-shared/services';
import type { AffineTextAttributes } from '@blocksuite/affine-shared/types';
import type { EditorHost } from '@blocksuite/std';
import type { Store } from '@blocksuite/store';
import { Text } from '@blocksuite/store';
import {
  createAutoIncrementIdGenerator,
  TestWorkspace,
} from '@blocksuite/store/test';
import { signal } from '@preact/signals-core';
import { beforeEach, describe, expect, test } from 'vitest';

const extensions = [
  RootBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  DatabaseBlockSchemaExtension,
  FeatureFlagService,
];

function createStore(): Store {
  const collection = new TestWorkspace({
    id: 'test-collection',
    idGenerator: createAutoIncrementIdGenerator(),
  });
  collection.meta.initialize();
  const doc = collection.createDoc('doc0');
  doc.load();
  return doc.getStore({ extensions });
}

const { relationColumnConfig, reverseRelationColumnConfig } =
  databaseBlockProperties;

/** Counts reads of `db.children`, the walk that made reverse cells quadratic. */
const countChildReads = (db: DatabaseBlockModel) => {
  let proto: object | null = Object.getPrototypeOf(db);
  let descriptor: PropertyDescriptor | undefined;
  while (proto && !descriptor) {
    descriptor = Object.getOwnPropertyDescriptor(proto, 'children');
    proto = Object.getPrototypeOf(proto);
  }
  const counter = { reads: 0 };
  Object.defineProperty(db, 'children', {
    configurable: true,
    get() {
      counter.reads++;
      return descriptor?.get?.call(db);
    },
  });
  return counter;
};

describe('relation property', () => {
  let store: Store;
  let noteId: string;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;

  const addDatabase = (title: string) => {
    const id = store.addBlock(
      'affine:database',
      { columns: [], title: new Text(title) },
      noteId
    );
    return store.getModelById(id) as DatabaseBlockModel;
  };
  const addRow = (db: DatabaseBlockModel, text: string) =>
    store.addBlock('affine:paragraph', { text: new Text(text) }, db.id);
  const setLinks = (rowId: string, ids: string[]) =>
    updateCell(projects, rowId, { columnId: relationId, value: ids });
  const addReverse = () => {
    ensureReverseProperty(projects, relationId, tasks, (db, name, data) => {
      addProperty(db, 'end', reverseRelationColumnConfig.create(name, data));
    });
    const reverse = tasks.props.columns.find(
      c => c.type === 'relation-reverse'
    );
    if (!reverse) throw new Error('reverse property was not added');
    return reverse.id;
  };

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', { title: new Text('doc') });
    noteId = store.addBlock('affine:note', {}, rootId);
    projects = addDatabase('Projects');
    tasks = addDatabase('Tasks');
    relationId = addProperty(
      projects,
      'end',
      relationColumnConfig.create('Tasks', { targetDatabaseId: tasks.id })
    );
  });

  describe('index', () => {
    test('reverse values cost linear work in the number of links', () => {
      const size = 1000;
      const taskIds = Array.from({ length: size }, (_, i) =>
        addRow(tasks, `Task ${i}`)
      );
      const projectIds = Array.from({ length: size }, (_, i) =>
        addRow(projects, `Project ${i}`)
      );
      store.transact(() => {
        projectIds.forEach((id, i) =>
          setLinks(id, [taskIds[i], taskIds[(i + 1) % size]])
        );
      });
      const reverseId = addReverse();

      const projectReads = countChildReads(projects);
      const taskReads = countChildReads(tasks);
      const source = new DatabaseBlockDataSource(tasks);
      const reverseValues = taskIds.map(id =>
        source.cellValueGet(id, reverseId)
      );
      const forwardValues = projectIds.map(
        id => resolveLinkedRows(projects, id, relationId)?.rowIds
      );

      expect(reverseValues[0]).toEqual([projectIds[0], projectIds[size - 1]]);
      expect(forwardValues[0]).toEqual([taskIds[0], taskIds[1]]);
      // The index walks each database once; a per-cell scan would read
      // `children` once per row, a thousand times.
      expect(projectReads.reads).toBeLessThanOrEqual(2);
      expect(taskReads.reads).toBeLessThanOrEqual(2);
    }, 10_000);

    test('follows writes, deleted rows and a new target', () => {
      const t1 = addRow(tasks, 'Task 1');
      const t2 = addRow(tasks, 'Task 2');
      const p1 = addRow(projects, 'Project 1');
      setLinks(p1, [t1]);
      expect(resolveLinkedRows(projects, p1, relationId)?.rowIds).toEqual([t1]);

      setLinks(p1, [t1, t2]);
      expect(resolveLinkedRows(projects, p1, relationId)?.rowIds).toEqual([
        t1,
        t2,
      ]);

      store.deleteBlock(store.getModelById(t1)!);
      expect(resolveLinkedRows(projects, p1, relationId)?.rowIds).toEqual([t2]);

      const other = addDatabase('Other');
      store.transact(() => {
        const column = projects.props.columns.find(c => c.id === relationId)!;
        column.data = { targetDatabaseId: other.id };
      });
      expect(resolveLinkedRows(projects, p1, relationId)).toEqual({
        target: other,
        rowIds: [],
      });
    });

    test('ignores malformed stored values and duplicate ids', () => {
      const t1 = addRow(tasks, 'Task 1');
      const p1 = addRow(projects, 'Project 1');
      const p2 = addRow(projects, 'Project 2');
      updateCell(projects, p1, { columnId: relationId, value: 'not a list' });
      setLinks(p2, [t1, t1]);
      expect(resolveLinkedRows(projects, p1, relationId)?.rowIds).toEqual([]);
      expect(resolveLinkedRows(projects, p2, relationId)?.rowIds).toEqual([t1]);
    });
  });

  describe('as text', () => {
    let t1: string, t2: string, p1: string;
    const config = relationColumnConfig.config.rawValue;
    const data = () => ({ targetDatabaseId: tasks.id });

    beforeEach(() => {
      t1 = addRow(tasks, 'Write spec');
      t2 = addRow(tasks, 'Ship it');
      p1 = addRow(projects, 'Project 1');
      setLinks(p1, [t1, t2]);
    });

    test('reads as the titles of the linked rows', () => {
      const dataSource = new DatabaseBlockDataSource(projects);
      expect(
        config.toString({ value: [t1, t2], data: data(), dataSource })
      ).toBe('Write spec, Ship it');
      expect(
        config.toJson({ value: [t1, t2], data: data(), dataSource })
      ).toEqual(['Write spec', 'Ship it']);
    });

    test('a row titled by a linked doc reads as that doc, renames included', () => {
      const docTitle = signal('Roadmap');
      const t3 = store.addBlock(
        'affine:paragraph',
        {
          text: new Text<AffineTextAttributes>([
            {
              insert: ' ',
              attributes: {
                reference: { type: 'LinkedPage', pageId: 'roadmap' },
              },
            },
          ]),
        },
        tasks.id
      );
      const dataSource = new DatabaseBlockDataSource(projects);
      expect(
        config.toString({ value: [t1, t3], data: data(), dataSource })
      ).toBe(`Write spec, ${t3}`);

      // With an editor, the title column resolves the doc's title.
      const displayMeta = { title: () => docTitle };
      dataSource.serviceSet(EditorHostKey, {
        std: { get: () => displayMeta },
      } as unknown as EditorHost);
      expect(
        config.toString({ value: [t1, t3], data: data(), dataSource })
      ).toBe('Write spec, Roadmap');
      docTitle.value = 'Plan';
      expect(
        config.toString({ value: [t1, t3], data: data(), dataSource })
      ).toBe('Write spec, Plan');
      expect(
        config.fromString({ value: 'Plan', data: data(), dataSource }).value
      ).toEqual([t3]);
    });

    test('reads as ids where no data source reaches the rows', () => {
      expect(config.toString({ value: [t1, t2], data: data() })).toBe(
        `${t1}, ${t2}`
      );
    });

    test('pasted text keeps only rows that exist, by title or id', () => {
      const dataSource = new DatabaseBlockDataSource(projects);
      expect(
        config.fromString({
          value: `Ship it, nothing like this, ${t1}`,
          data: data(),
          dataSource,
        }).value
      ).toEqual([t2, t1]);
      expect(
        config.fromJson?.({
          value: ['Write spec', 'gone'],
          data: data(),
          dataSource,
        })
      ).toEqual([t1]);
    });

    test('copy and paste round-trips rows a title cannot name', () => {
      const untitled = addRow(tasks, '');
      const comma = addRow(tasks, 'Plan, then build');
      const twinA = addRow(tasks, 'Twin');
      const twinB = addRow(tasks, 'Twin');
      const dataSource = new DatabaseBlockDataSource(projects);
      const value = [t1, untitled, comma, twinB, twinA];
      const text = config.toString({ value, data: data(), dataSource });
      expect(text).toBe(
        `Write spec, ${untitled}, ${comma}, ${twinB}, ${twinA}`
      );
      expect(
        config.fromString({ value: text, data: data(), dataSource }).value
      ).toEqual(value);
      expect(
        config.fromString({ value: 'Twin', data: data(), dataSource }).value
      ).toEqual([]);
    });

    test('the reverse side reads as the titles of the linking rows', () => {
      const reverseId = addReverse();
      const dataSource = new DatabaseBlockDataSource(tasks);
      const reverse = tasks.props.columns.find(c => c.id === reverseId)!;
      expect(
        reverseRelationColumnConfig.config.rawValue.toString({
          value: dataSource.cellValueGet(t1, reverseId) as string[],
          data: reverse.data as ReverseRelationPropertyData,
          dataSource,
        })
      ).toBe('Project 1');
    });
  });

  test('a data source provides its database block to cells and menus', () => {
    const dataSource = new DatabaseBlockDataSource(projects);
    expect(dataSource.serviceGet(DatabaseBlockModelKey)).toBe(projects);
  });
});
