import {
  addProperty,
  computeRelationFilter,
  computeRollup,
  createRollupWalk,
  DatabaseBlockDataSource,
  databaseBlockProperties,
  databaseDataSourceOf,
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
import type { Store } from '@blocksuite/store';
import { Text } from '@blocksuite/store';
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

const RELATION_FLAG = 'enable_database_relation';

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

const {
  checkboxColumnConfig,
  numberColumnConfig,
  relationColumnConfig,
  reverseRelationColumnConfig,
  rollupColumnConfig,
  relationFilterColumnConfig,
} = databaseBlockProperties;

/**
 * Projects (A) link to tasks (B) on the same page:
 *   p1 -> t1, t2, t3     p2 -> t3     p3 -> (nothing)
 * Tasks carry `done` (checkbox) and `hours` (number):
 *   t1 done 2h, t2 open 3h, t3 done 5h
 */
describe('database relations (same doc)', () => {
  let store: Store;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let doneId: string;
  let hoursId: string;
  let p1: string, p2: string, p3: string;
  let t1: string, t2: string, t3: string;

  const addDatabase = (noteId: string, title: string) => {
    const id = store.addBlock(
      'affine:database',
      { columns: [], title: new Text(title) },
      noteId
    );
    return store.getModelById(id) as DatabaseBlockModel;
  };
  const addRow = (db: DatabaseBlockModel, text: string) =>
    store.addBlock('affine:paragraph', { text: new Text(text) }, db.id);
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
  const setCell = (
    db: DatabaseBlockModel,
    rowId: string,
    columnId: string,
    value: unknown
  ) => updateCell(db, rowId, { columnId, value });

  const addReverse = () => {
    ensureReverseProperty(projects, relationId, tasks, (db, name, data) => {
      addColumn(db, reverseRelationColumnConfig, name, data);
    });
    return tasks.props.columns.filter(c => c.type === 'relation-reverse');
  };

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', {
      title: new Text('relations'),
    });
    const noteId = store.addBlock('affine:note', {}, rootId);
    projects = addDatabase(noteId, 'Projects');
    tasks = addDatabase(noteId, 'Tasks');

    t1 = addRow(tasks, 'Task 1');
    t2 = addRow(tasks, 'Task 2');
    t3 = addRow(tasks, 'Task 3');
    doneId = addColumn(tasks, checkboxColumnConfig, 'Done');
    hoursId = addColumn(tasks, numberColumnConfig, 'Hours');
    setCell(tasks, t1, doneId, true);
    setCell(tasks, t2, doneId, false);
    setCell(tasks, t3, doneId, true);
    setCell(tasks, t1, hoursId, 2);
    setCell(tasks, t2, hoursId, 3);
    setCell(tasks, t3, hoursId, 5);

    p1 = addRow(projects, 'Project 1');
    p2 = addRow(projects, 'Project 2');
    p3 = addRow(projects, 'Project 3');
    relationId = addColumn(projects, relationColumnConfig, 'Tasks', {
      targetDatabaseId: tasks.id,
    });
    setCell(projects, p1, relationId, [t1, t2, t3]);
    setCell(projects, p2, relationId, [t3]);
  });

  describe('AC1 relation', () => {
    test('resolves to the stored rows of the target database', () => {
      const linked = resolveLinkedRows(projects, p1, relationId);
      expect(linked?.target.id).toBe(tasks.id);
      expect(linked?.rowIds).toEqual([t1, t2, t3]);
      expect(resolveLinkedRows(projects, p3, relationId)?.rowIds).toEqual([]);
    });

    test('drops ids of rows that were deleted', () => {
      store.deleteBlock(store.getModelById(t2)!);
      expect(resolveLinkedRows(projects, p1, relationId)?.rowIds).toEqual([
        t1,
        t3,
      ]);
    });

    test('resolves to nothing when the target database does not exist', () => {
      const dangling = addColumn(projects, relationColumnConfig, 'Gone', {
        targetDatabaseId: 'missing',
      });
      setCell(projects, p1, dangling, [t1]);
      expect(resolveLinkedRows(projects, p1, dangling)).toBeUndefined();
    });
  });

  describe('AC2 reverse relation', () => {
    test('adds exactly one reverse property, also when asked twice', () => {
      addReverse();
      const reverse = addReverse();
      expect(reverse).toHaveLength(1);
      const data = reverse[0].data as ReverseRelationPropertyData;
      expect(data).toEqual({
        sourceDatabaseId: projects.id,
        sourcePropertyId: relationId,
      });
    });

    test('lists the source rows that point at a row', () => {
      const [reverse] = addReverse();
      const source = new DatabaseBlockDataSource(tasks);
      expect(source.cellValueGet(t3, reverse.id)).toEqual([p1, p2]);
      expect(source.cellValueGet(t1, reverse.id)).toEqual([p1]);
    });

    test('is derived: writing to it stores nothing', () => {
      const [reverse] = addReverse();
      const source = new DatabaseBlockDataSource(tasks);
      source.cellValueChange(t1, reverse.id, [p3]);
      expect(source.cellValueGet(t1, reverse.id)).toEqual([p1]);
      expect(tasks.props.cells[t1]?.[reverse.id]).toBeUndefined();
    });
  });

  describe('AC3 pairing', () => {
    test('deleting the relation deletes its reverse property', () => {
      addReverse();
      new DatabaseBlockDataSource(projects).propertyDelete(relationId);
      expect(
        tasks.props.columns.filter(c => c.type === 'relation-reverse')
      ).toHaveLength(0);
    });

    test('retargeting the relation empties the reverse cells', () => {
      const [reverse] = addReverse();
      const other = addDatabase(projects.parent!.id, 'Other');
      store.transact(() => {
        const column = projects.props.columns.find(c => c.id === relationId)!;
        column.data = { targetDatabaseId: other.id };
      });
      expect(resolveLinkedRows(tasks, t1, reverse.id)).toBeUndefined();
      expect(
        new DatabaseBlockDataSource(tasks).cellValueGet(t1, reverse.id)
      ).toEqual([]);
    });
  });

  describe('AC4 rollup', () => {
    const rollup = (
      calc: string,
      targetPropertyId: string,
      relation = relationId,
      db = projects
    ) =>
      addColumn(db, rollupColumnConfig, `Rollup ${calc}`, {
        relationPropertyId: relation,
        targetPropertyId,
        calc,
        display: 'number',
      });

    test.each([
      ['count', 'hours', 3],
      ['countChecked', 'done', 2],
      ['percentChecked', 'done', 66.67],
      ['sum', 'hours', 10],
      ['avg', 'hours', 3.33],
      ['min', 'hours', 2],
      ['max', 'hours', 5],
    ])('%s over p1', (calc, target, expected) => {
      const id = rollup(calc, target === 'done' ? doneId : hoursId);
      const source = new DatabaseBlockDataSource(projects);
      expect(source.cellValueGet(p1, id)).toBe(expected);
    });

    test('empty relation: count 0, sum and avg empty', () => {
      const source = new DatabaseBlockDataSource(projects);
      expect(source.cellValueGet(p3, rollup('count', hoursId))).toBe(0);
      expect(source.cellValueGet(p3, rollup('sum', hoursId))).toBeUndefined();
      expect(source.cellValueGet(p3, rollup('avg', hoursId))).toBeUndefined();
    });

    test('works over the reverse direction', () => {
      const [reverse] = addReverse();
      const id = rollup('count', '', reverse.id, tasks);
      expect(new DatabaseBlockDataSource(tasks).cellValueGet(t3, id)).toBe(2);
    });

    test('a rollup of a rollup climbs two levels', () => {
      // Tasks -> reverse to projects -> sum of each project's hours.
      const projectHours = rollup('sum', hoursId);
      const [reverse] = addReverse();
      const id = rollup('max', projectHours, reverse.id, tasks);
      // t3 belongs to p1 (10h) and p2 (5h).
      expect(new DatabaseBlockDataSource(tasks).cellValueGet(t3, id)).toBe(10);
    });

    test('a cycle of rollups terminates', () => {
      const [reverse] = addReverse();
      const onProjects = rollup('sum', 'placeholder');
      const onTasks = rollup('sum', onProjects, reverse.id, tasks);
      store.transact(() => {
        const column = projects.props.columns.find(c => c.id === onProjects)!;
        column.data = { ...column.data, targetPropertyId: onTasks };
      });
      expect(
        computeRollup(
          projects,
          p1,
          onProjects,
          createRollupWalk(databaseDataSourceOf)
        )
      ).toBeUndefined();
    });
  });

  describe('AC5 filtered relation', () => {
    const filtered = (
      condition: string,
      targetPropertyId: string,
      threshold = 0
    ) =>
      addColumn(projects, relationFilterColumnConfig, `Filter ${condition}`, {
        relationPropertyId: relationId,
        targetPropertyId,
        condition,
        threshold,
      });

    test.each([
      ['checked', 'done', 0, ['t1', 't3']],
      ['unchecked', 'done', 0, ['t2']],
      ['gte', 'hours', 3, ['t2', 't3']],
      ['lt', 'hours', 3, ['t1']],
      ['notEmpty', 'hours', 0, ['t1', 't2', 't3']],
      ['empty', 'hours', 0, []],
    ])('%s on %s (threshold %s)', (condition, target, threshold, names) => {
      const ids = { t1, t2, t3 } as Record<string, string>;
      const id = filtered(
        condition,
        target === 'done' ? doneId : hoursId,
        threshold
      );
      const source = new DatabaseBlockDataSource(projects);
      expect(source.cellValueGet(p1, id)).toEqual(names.map(n => ids[n]));
    });

    test('can test a rollup on the linked rows', () => {
      const [reverse] = addReverse();
      const projectCount = addColumn(tasks, rollupColumnConfig, 'Projects', {
        relationPropertyId: reverse.id,
        targetPropertyId: '',
        calc: 'count',
        display: 'number',
      });
      const id = filtered('gte', projectCount, 2);
      expect(
        computeRelationFilter(projects, p1, id, databaseDataSourceOf)
      ).toEqual([t3]);
    });
  });

  describe('AC6/AC7 feature flag', () => {
    const offered = (db: DatabaseBlockModel) =>
      new DatabaseBlockDataSource(db).propertyMetas$.value.map(m => m.type);
    const relationTypes = [
      'relation',
      'relation-reverse',
      'rollup',
      'relation-filter',
      'icon',
    ];

    test('off by default: no relation types are offered', () => {
      const types = offered(projects);
      expect(types).toContain('number');
      for (const type of relationTypes) expect(types).not.toContain(type);
    });

    test('off: existing relation values still resolve', () => {
      const source = new DatabaseBlockDataSource(projects);
      expect(source.cellValueGet(p2, relationId)).toEqual([t3]);
    });

    test('on: relation, rollup, filter and icon are offered, reverse never', () => {
      store.get(FeatureFlagService).setFlag(RELATION_FLAG, true);
      const types = offered(projects);
      for (const type of ['relation', 'rollup', 'relation-filter', 'icon']) {
        expect(types).toContain(type);
      }
      expect(types).not.toContain('relation-reverse');
    });
  });
});
