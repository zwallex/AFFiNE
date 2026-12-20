import {
  addProperty,
  computeRollup,
  createRollupWalk,
  DatabaseBlockDataSource,
  databaseBlockProperties,
  databaseDataSourceOf,
  DataSourceOfKey,
  EditorHostKey,
  ensureReverseProperty,
  rollupStatistics,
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
import type { EditorHost } from '@blocksuite/std';
import { type Store, Text } from '@blocksuite/store';
import {
  createAutoIncrementIdGenerator,
  TestWorkspace,
} from '@blocksuite/store/test';
import { beforeEach, describe, expect, test } from 'vitest';

const extensions = [
  RootBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  DatabaseBlockSchemaExtension,
  FeatureFlagService,
];

const {
  checkboxColumnConfig,
  createdTimeColumnConfig,
  numberColumnConfig,
  relationColumnConfig,
  relationFilterColumnConfig,
  reverseRelationColumnConfig,
  rollupColumnConfig,
} = databaseBlockProperties;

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

/**
 * Projects link to tasks on the same page:
 *   p1 -> Write (2h, done, created at 300), Write (3h, open, created at
 *   100), Ship (5h, done, created at 200)
 *   p2 -> Ship
 *   p3 -> (nothing)
 */
describe('rollup property', () => {
  let store: Store;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let doneId: string;
  let hoursId: string;
  let createdId: string;
  let p1: string, p2: string, p3: string;
  let t3: string;

  const addDatabase = (noteId: string, title: string) => {
    const id = store.addBlock(
      'affine:database',
      { columns: [], title: new Text(title) },
      noteId
    );
    return store.getModelById(id) as DatabaseBlockModel;
  };
  const addRow = (db: DatabaseBlockModel, text: string, createdAt?: number) =>
    store.addBlock(
      'affine:paragraph',
      { text: new Text(text), 'meta:createdAt': createdAt },
      db.id
    );
  const addColumn = (
    db: DatabaseBlockModel,
    config: { create: (name: string) => object },
    name: string,
    data?: Record<string, unknown>
  ) =>
    addProperty(db, 'end', {
      ...(config.create(name) as Parameters<typeof addProperty>[2]),
      ...(data ? { data } : {}),
    });
  const rollup = (
    calc: string,
    targetPropertyId: string,
    relationPropertyId = relationId,
    db = projects
  ) =>
    addColumn(db, rollupColumnConfig, `Rollup ${calc}`, {
      relationPropertyId,
      targetPropertyId,
      calc,
      display: 'number',
    });
  const valueOf = (db: DatabaseBlockModel, rowId: string, propertyId: string) =>
    databaseDataSourceOf(db).cellValueGet(rowId, propertyId);
  const addReverse = () => {
    ensureReverseProperty(projects, relationId, tasks, (db, name, data) => {
      addColumn(db, reverseRelationColumnConfig, name, data);
    });
    return tasks.props.columns.find(c => c.type === 'relation-reverse')!.id;
  };

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', { title: new Text('t') });
    const noteId = store.addBlock('affine:note', {}, rootId);
    projects = addDatabase(noteId, 'Projects');
    tasks = addDatabase(noteId, 'Tasks');

    const t1 = addRow(tasks, 'Write', 300);
    const t2 = addRow(tasks, 'Write', 100);
    t3 = addRow(tasks, 'Ship', 200);
    doneId = addColumn(tasks, checkboxColumnConfig, 'Done');
    hoursId = addColumn(tasks, numberColumnConfig, 'Hours');
    createdId = addColumn(tasks, createdTimeColumnConfig, 'Created');
    for (const [row, done, hours] of [
      [t1, true, 2],
      [t2, false, 3],
      [t3, true, 5],
    ] as const) {
      updateCell(tasks, row, { columnId: doneId, value: done });
      updateCell(tasks, row, { columnId: hoursId, value: hours });
    }

    p1 = addRow(projects, 'Project 1');
    p2 = addRow(projects, 'Project 2');
    p3 = addRow(projects, 'Project 3');
    relationId = addColumn(projects, relationColumnConfig, 'Tasks', {
      targetDatabaseId: tasks.id,
    });
    updateCell(projects, p1, { columnId: relationId, value: [t1, t2, t3] });
    updateCell(projects, p2, { columnId: relationId, value: [t3] });
  });

  describe('reads values as the target table shows them', () => {
    test('titles', () => {
      expect(valueOf(projects, p1, rollup('count-not-empty', 'title'))).toBe(3);
      expect(
        valueOf(projects, p1, rollup('count-unique-values', 'title'))
      ).toBe(2);
    });

    test('created time', () => {
      expect(
        valueOf(projects, p1, rollup('count-unique-values', createdId))
      ).toBe(3);
      // A date is not a number: number statistics do not apply.
      expect(valueOf(projects, p1, rollup('min', createdId))).toBeUndefined();
    });

    test('a reverse relation', () => {
      const reverse = addReverse();
      // Write, Write and Ship belong to p1; Ship also to p2.
      expect(valueOf(projects, p1, rollup('count-values', reverse))).toBe(4);
    });
  });

  describe('calculates the column footer statistics', () => {
    test.each([
      ['median', 'hours', 3],
      ['range', 'hours', 3],
      ['average', 'hours', 3.33],
      ['count-not-empty', 'done', 2],
      ['percent-empty', 'done', 33.33],
    ])('%s of %s', (calc, target, expected) => {
      const id = rollup(calc, target === 'done' ? doneId : hoursId);
      expect(valueOf(projects, p1, id)).toBe(expected);
    });

    test('count-all needs no target property', () => {
      expect(valueOf(projects, p1, rollup('count-all', ''))).toBe(3);
      expect(valueOf(projects, p3, rollup('count-all', ''))).toBe(0);
    });

    test('a statistic that does not apply to the property has no value', () => {
      expect(valueOf(projects, p1, rollup('sum', 'title'))).toBeUndefined();
    });

    test('offers the statistics of the target property type', () => {
      const types = (propertyId: string) =>
        rollupStatistics(databaseDataSourceOf(tasks), propertyId).map(
          s => s.type
        );
      expect(types(hoursId)).toContain('median');
      expect(types(doneId)).toContain('percent-not-empty');
      expect(types(doneId)).not.toContain('count-unique-values');
      expect(types('')).toEqual(['count-all']);
    });
  });

  test('reads other databases with the editor host of its own', () => {
    const host = {} as EditorHost;
    const source = new DatabaseBlockDataSource(projects, ds =>
      ds.serviceSet(EditorHostKey, host)
    );
    source.serviceGet(DataSourceOfKey)?.(tasks);
    expect(databaseDataSourceOf(tasks).serviceGet(EditorHostKey)).toBe(host);
  });

  test('a cycle through a filtered relation terminates', () => {
    const reverse = addReverse();
    // Tasks -> its projects whose rollup is at least 1, and that rollup
    // counts the filter's rows: each reads the other.
    const onProjects = rollup('sum', 'placeholder');
    const filter = addColumn(tasks, relationFilterColumnConfig, 'Filter', {
      relationPropertyId: reverse,
      targetPropertyId: onProjects,
      condition: 'gte',
      threshold: 1,
    });
    store.transact(() => {
      const column = projects.props.columns.find(c => c.id === onProjects)!;
      column.data = {
        ...column.data,
        calc: 'count-values',
        targetPropertyId: filter,
      };
    });
    const alone = (row: string) =>
      computeRollup(
        projects,
        row,
        onProjects,
        createRollupWalk(databaseDataSourceOf)
      );
    const expected = [alone(p1), alone(p2)];
    expect(expected).toEqual([0, 0]);
    // A value cut short on one path is not handed to the next row.
    const shared = createRollupWalk(databaseDataSourceOf);
    expect(
      [p1, p2].map(row => computeRollup(projects, row, onProjects, shared))
    ).toEqual(expected);
    expect(valueOf(tasks, t3, filter)).toEqual([]);
  });
});
