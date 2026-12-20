import {
  addProperty,
  DatabaseBlockDataSource,
  databaseBlockProperties,
  findReverseProperty,
  propertyDependants,
  refOf,
  retargetRelation,
  reverseDependants,
  setRelationTwoWay,
  updateCell,
} from '@blocksuite/affine-block-database';
import {
  type DatabaseBlockModel,
  DatabaseBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  RootBlockSchemaExtension,
  type ViewBasicDataType,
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
  numberColumnConfig,
  relationColumnConfig,
  relationFilterColumnConfig,
  rollupColumnConfig,
} = databaseBlockProperties;

const REVERSE = 'relation-reverse';

/**
 * Projects relate to tasks with two-way on, so the tasks database carries
 * the reverse column. p1 links to t1.
 */
describe('two-way relation lifecycle', () => {
  let store: Store;
  let noteId: string;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let p1: string;
  let t1: string;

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
  const reversesOn = (db: DatabaseBlockModel) =>
    db.props.columns$.value.filter(c => c.type === REVERSE);
  const reverseId = () => findReverseProperty(projects, relationId)!.column.id;
  const addRollup = (
    db: DatabaseBlockModel,
    relationPropertyId: string,
    targetPropertyId: string
  ) =>
    addProperty(
      db,
      'end',
      rollupColumnConfig.create('Rollup', {
        relationPropertyId,
        targetPropertyId,
        calc: 'count',
        display: 'number',
      })
    );
  const addView = (db: DatabaseBlockModel, view: ViewBasicDataType) => {
    store.transact(() => {
      db.props.views.push(view);
    });
  };

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', { title: new Text('rel') });
    noteId = store.addBlock('affine:note', {}, rootId);
    projects = addDatabase('Projects');
    tasks = addDatabase('Tasks');
    t1 = addRow(tasks, 'Task 1');
    p1 = addRow(projects, 'Project 1');
    relationId = addProperty(
      projects,
      'end',
      relationColumnConfig.create('Tasks')
    );
    retargetRelation(projects, relationId, refOf(tasks));
    updateCell(projects, p1, { columnId: relationId, value: [t1] });
    store.captureSync();
  });

  describe('retype, duplicate and delete keep the pair intact', () => {
    test('retyping a relation removes its reverse in the same undo step', () => {
      new DatabaseBlockDataSource(projects).propertyTypeSet(
        relationId,
        numberColumnConfig.type
      );
      expect(reversesOn(tasks)).toHaveLength(0);

      store.undo();
      expect(
        projects.props.columns$.value.find(c => c.id === relationId)
      ).toMatchObject({ type: 'relation' });
      expect(reversesOn(tasks)).toHaveLength(1);
      expect(findReverseProperty(projects, relationId)).toBeDefined();
    });

    test('picking relation again leaves no orphan reverse', () => {
      new DatabaseBlockDataSource(projects).propertyTypeSet(
        relationId,
        relationColumnConfig.type
      );
      expect(findReverseProperty(projects, relationId)).toBeUndefined();
      expect(reversesOn(tasks)).toHaveLength(0);
    });

    test('no property can be turned into a reverse by hand', () => {
      const hours = addProperty(
        tasks,
        'end',
        numberColumnConfig.create('Hours')
      );
      new DatabaseBlockDataSource(tasks).propertyTypeSet(hours, REVERSE);
      expect(reversesOn(tasks)).toHaveLength(1);
    });

    test('a reverse cannot be retyped, so no derived ids get stored', () => {
      const source = new DatabaseBlockDataSource(tasks);
      const id = reverseId();
      expect(source.propertyTypeCanSet(id)).toBe(false);
      source.propertyTypeSet(id, numberColumnConfig.type);
      expect(reversesOn(tasks)).toHaveLength(1);
      expect(tasks.props.cells[t1]?.[id]).toBeUndefined();
    });

    test('duplicating a relation gives the copy its own reverse, in one undo step', () => {
      const copyId = new DatabaseBlockDataSource(projects).propertyDuplicate(
        relationId
      )!;
      expect(reversesOn(tasks)).toHaveLength(2);
      const copyReverse = findReverseProperty(projects, copyId);
      expect(copyReverse?.db).toBe(tasks);
      expect(copyReverse?.column.id).not.toBe(reverseId());
      expect(copyReverse?.column.name).not.toBe(
        findReverseProperty(projects, relationId)?.column.name
      );
      expect(
        new DatabaseBlockDataSource(tasks).cellValueGet(
          t1,
          copyReverse!.column.id
        )
      ).toEqual([p1]);

      store.undo();
      expect(reversesOn(tasks)).toHaveLength(1);
      expect(projects.props.columns$.value).toHaveLength(1);
    });

    test('duplicating a one-way relation adds no reverse', () => {
      setRelationTwoWay(projects, relationId, false);
      new DatabaseBlockDataSource(projects).propertyDuplicate(relationId);
      expect(reversesOn(tasks)).toHaveLength(0);
    });

    test('a reverse cannot be duplicated, so no second reverse appears', () => {
      const source = new DatabaseBlockDataSource(tasks);
      expect(source.propertyCanDuplicate(reverseId())).toBe(false);
      expect(source.propertyDuplicate(reverseId())).toBeUndefined();
      expect(reversesOn(tasks)).toHaveLength(1);
    });

    test('deleting a relation removes its reverse in the same undo step', () => {
      new DatabaseBlockDataSource(projects).propertyDelete(relationId);
      expect(reversesOn(tasks)).toHaveLength(0);

      store.undo();
      expect(reversesOn(tasks)).toHaveLength(1);
      expect(findReverseProperty(projects, relationId)).toBeDefined();
    });

    test('the reverse type is never offered when adding a property', () => {
      store.get(FeatureFlagService).setFlag('enable_database_relation', true);
      const source = new DatabaseBlockDataSource(tasks);
      const offered = source.propertyMetas$.value.map(m => m.type);
      expect(offered).toContain('relation');
      expect(offered).not.toContain(REVERSE);
      expect(source.allPropertyMetas$.value.map(m => m.type)).toContain(
        REVERSE
      );
    });
  });

  describe('retargeting', () => {
    test('keeps two-way off when the previous target was deleted', () => {
      setRelationTwoWay(projects, relationId, false);
      store.deleteBlock(tasks);
      const other = addDatabase('Other');
      retargetRelation(projects, relationId, refOf(other));
      expect(findReverseProperty(projects, relationId)).toBeUndefined();
      expect(reversesOn(other)).toHaveLength(0);
    });

    test('a relation getting its first target shows on it', () => {
      const id = addProperty(
        projects,
        'end',
        relationColumnConfig.create('More')
      );
      retargetRelation(projects, id, refOf(tasks));
      expect(findReverseProperty(projects, id)?.db).toBe(tasks);
    });
  });

  describe('what removing a reverse would break', () => {
    test('nothing when no one uses the reverse', () => {
      expect(reverseDependants(projects, relationId).dependants).toEqual([]);
    });

    test('nothing when two-way is off', () => {
      setRelationTwoWay(projects, relationId, false);
      expect(reverseDependants(projects, relationId)).toEqual({
        database: projects,
        dependants: [],
      });
    });

    test('rollups and filtered relations that walk or read the reverse', () => {
      const hours = addProperty(
        projects,
        'end',
        numberColumnConfig.create('Hours')
      );
      // Walks the reverse from the tasks side.
      const walking = addRollup(tasks, reverseId(), hours);
      tasks.props.columns.find(c => c.id === walking)!.name = 'Project hours';
      // Reads the reverse through the relation from the projects side.
      addProperty(
        projects,
        'end',
        relationFilterColumnConfig.create('Linked back', {
          relationPropertyId: relationId,
          targetPropertyId: reverseId(),
          condition: 'notEmpty',
          threshold: 0,
        })
      );
      // Unrelated: reads another property.
      addRollup(projects, relationId, hours);

      const { database, dependants } = reverseDependants(projects, relationId);
      expect(database).toBe(tasks);
      expect(dependants).toEqual([
        { kind: 'property', name: 'Linked back', database: 'Projects' },
        { kind: 'property', name: 'Project hours', database: 'Tasks' },
      ]);
    });

    test('view filters (also nested), sorts and groupings', () => {
      const ref = { type: 'ref', name: reverseId() };
      const view = {
        id: 'view-1',
        name: 'Board',
        mode: 'kanban',
        columns: [],
        filter: {
          type: 'group',
          op: 'and',
          conditions: [
            {
              type: 'group',
              op: 'or',
              conditions: [
                { type: 'filter', left: ref, function: 'isNotEmpty', args: [] },
              ],
            },
          ],
        },
        sort: { sortBy: [{ ref, desc: false }], manuallySort: [] },
        groupBy: { type: 'groupBy', columnId: reverseId(), name: 'Projects' },
      };
      addView(tasks, view);
      const other = {
        id: 'view-2',
        name: 'Plain',
        mode: 'table',
        columns: [],
        filter: { type: 'group', op: 'and', conditions: [] },
      };
      addView(tasks, other);

      expect(propertyDependants(tasks, reverseId())).toEqual([
        { kind: 'filter', view: 'Board' },
        { kind: 'sort', view: 'Board' },
        { kind: 'group', view: 'Board' },
      ]);
    });

    test('an unknown filter shape does not hide sorts and groupings', () => {
      const ref = { type: 'ref', name: reverseId() };
      const view = {
        id: 'view-3',
        name: 'Odd',
        mode: 'table',
        columns: [],
        filter: { type: 'something-new' },
        sort: { sortBy: [{ ref, desc: true }], manuallySort: [] },
      };
      addView(tasks, view);
      expect(propertyDependants(tasks, reverseId())).toEqual([
        { kind: 'sort', view: 'Odd' },
      ]);
    });

    test('undoing two-way off brings back the same reverse', () => {
      const id = reverseId();
      setRelationTwoWay(projects, relationId, false);
      expect(reversesOn(tasks)).toHaveLength(0);
      store.undo();
      // Same id again, so whatever referred to the reverse works again.
      expect(reverseId()).toBe(id);
    });
  });
});
