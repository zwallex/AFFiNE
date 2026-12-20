import {
  addProperty,
  DatabaseBlockDataSource,
  databaseBlockProperties,
  type DocLoader,
  ensureReverseProperty,
  findReverseProperty,
  isSameDatabase,
  refOf,
  registerDocLoader,
  resolveDatabase,
  resolveLinkedRows,
  retargetRelation,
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
import { type Store, Text } from '@blocksuite/store';
import {
  createAutoIncrementIdGenerator,
  TestWorkspace,
} from '@blocksuite/store/test';
import { computed } from '@preact/signals-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const extensions = [
  RootBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  DatabaseBlockSchemaExtension,
  FeatureFlagService,
];

const {
  relationColumnConfig,
  reverseRelationColumnConfig,
  rollupColumnConfig,
  relationFilterColumnConfig,
  numberColumnConfig,
} = databaseBlockProperties;

/**
 * Projects in doc A relate to tasks in doc B. Each doc is read through the
 * store the editor uses for it (`getStore({ id })`), which is also the store
 * the resolver reads another doc from.
 */
describe('relations across docs', () => {
  let workspace: TestWorkspace;
  let storeA: Store;
  let storeB: Store;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let hoursId: string;
  let p1: string, p2: string;
  let t1: string, t2: string, t3: string;

  const openDoc = (id: string) => {
    const doc = workspace.createDoc(id);
    doc.load();
    const store = doc.getStore({ id });
    const rootId = store.addBlock('affine:page', { title: new Text(id) });
    const noteId = store.addBlock('affine:note', {}, rootId);
    return { store, noteId };
  };
  const addDatabase = (
    { store, noteId }: { store: Store; noteId: string },
    title: string,
    id?: string
  ) =>
    store.getModelById(
      store.addBlock(
        'affine:database',
        { id, columns: [], title: new Text(title) },
        noteId
      )
    ) as DatabaseBlockModel;
  const addRow = (db: DatabaseBlockModel, text: string) =>
    db.store.addBlock('affine:paragraph', { text: new Text(text) }, db.id);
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
    return findReverseProperty(projects, relationId)!.column;
  };
  const valueOf = (db: DatabaseBlockModel, rowId: string, columnId: string) =>
    new DatabaseBlockDataSource(db).cellValueGet(rowId, columnId);

  beforeEach(() => {
    workspace = new TestWorkspace({
      id: 'test-collection',
      idGenerator: createAutoIncrementIdGenerator(),
    });
    workspace.storeExtensions = extensions;
    workspace.meta.initialize();
    const a = openDoc('doc-a');
    const b = openDoc('doc-b');
    storeA = a.store;
    storeB = b.store;
    projects = addDatabase(a, 'Projects');
    tasks = addDatabase(b, 'Tasks');
    t1 = addRow(tasks, 'Task 1');
    t2 = addRow(tasks, 'Task 2');
    t3 = addRow(tasks, 'Task 3');
    hoursId = addColumn(tasks, numberColumnConfig, 'Hours');
    setCell(tasks, t1, hoursId, 2);
    setCell(tasks, t2, hoursId, 3);
    setCell(tasks, t3, hoursId, 5);
    p1 = addRow(projects, 'Project 1');
    p2 = addRow(projects, 'Project 2');
    relationId = addColumn(projects, relationColumnConfig, 'Tasks', {
      targetDatabaseId: tasks.id,
      targetDocId: 'doc-b',
    });
    setCell(projects, p1, relationId, [t1, t3]);
    setCell(projects, p2, relationId, [t3]);
  });

  describe('resolver', () => {
    test('references compare where a database lives, not its model', () => {
      const readonlyTasks = workspace
        .getDoc('doc-b')!
        .getStore({ readonly: true })
        .getModelById(tasks.id) as DatabaseBlockModel;
      expect(readonlyTasks).not.toBe(tasks);
      expect(isSameDatabase(refOf(readonlyTasks), refOf(tasks))).toBe(true);
      expect(isSameDatabase(refOf(projects), refOf(tasks))).toBe(false);
      expect(isSameDatabase(undefined, undefined)).toBe(false);
    });

    test('a database of another doc is read from that doc', () => {
      expect(
        resolveDatabase(storeA, { docId: 'doc-b', databaseId: tasks.id })
      ).toEqual({ status: 'ready', db: tasks });
    });

    test('a database that does not exist, or a doc, is missing', () => {
      expect(
        resolveDatabase(storeA, { docId: 'doc-b', databaseId: 'gone' })
      ).toEqual({ status: 'missing' });
      expect(
        resolveDatabase(storeA, { docId: 'no-doc', databaseId: tasks.id })
      ).toEqual({ status: 'missing' });
    });
  });

  describe('reading (AC5, AC13)', () => {
    test('relation cells link to rows of the other doc', () => {
      expect(valueOf(projects, p1, relationId)).toEqual([t1, t3]);
      expect(resolveLinkedRows(projects, p1, relationId)).toEqual({
        target: tasks,
        rowIds: [t1, t3],
      });
    });

    test('relation cells read as the titles of rows in the other doc', () => {
      const config = relationColumnConfig.config.rawValue;
      const data = { targetDatabaseId: tasks.id, targetDocId: 'doc-b' };
      const dataSource = new DatabaseBlockDataSource(projects);
      expect(config.toString({ value: [t1, t3], data, dataSource })).toBe(
        'Task 1, Task 3'
      );
      expect(
        config.fromString({ value: 'Task 2, Task 3', data, dataSource }).value
      ).toEqual([t2, t3]);
    });

    test('the reverse in the other doc stores where its relation lives', () => {
      const reverse = addReverse();
      expect(reverse.data).toEqual({
        sourceDatabaseId: projects.id,
        sourcePropertyId: relationId,
        sourceDocId: 'doc-a',
      });
      expect(valueOf(tasks, t3, reverse.id)).toEqual([p1, p2]);
      expect(valueOf(tasks, t2, reverse.id)).toEqual([]);
      expect(
        reverseRelationColumnConfig.config.rawValue.toString({
          value: [p1, p2],
          data: reverse.data as never,
          dataSource: new DatabaseBlockDataSource(tasks),
        })
      ).toBe('Project 1, Project 2');
    });

    test('a reverse cell read through another store of its doc', () => {
      const reverse = addReverse();
      const readonlyTasks = workspace
        .getDoc('doc-b')!
        .getStore({ readonly: true })
        .getModelById(tasks.id) as DatabaseBlockModel;
      expect(valueOf(readonlyTasks, t3, reverse.id)).toEqual([p1, p2]);
      expect(findReverseProperty(projects, relationId)?.column.id).toBe(
        reverse.id
      );
    });

    test('rollups compute over the other doc', () => {
      const sum = addColumn(projects, rollupColumnConfig, 'Hours', {
        relationPropertyId: relationId,
        targetPropertyId: hoursId,
        calc: 'sum',
        display: 'number',
      });
      expect(valueOf(projects, p1, sum)).toBe(7);
      expect(valueOf(projects, p2, sum)).toBe(5);
    });

    test('filtered relations test rows of the other doc', () => {
      const big = addColumn(projects, relationFilterColumnConfig, 'Big', {
        relationPropertyId: relationId,
        targetPropertyId: hoursId,
        condition: 'greatThan',
        threshold: 4,
      });
      expect(valueOf(projects, p1, big)).toEqual([t3]);
    });

    test('a rollup over the reverse reads the doc of the relation', () => {
      const reverse = addReverse();
      const count = addColumn(tasks, rollupColumnConfig, 'Projects', {
        relationPropertyId: reverse.id,
        targetPropertyId: '',
        calc: 'count',
        display: 'number',
      });
      expect(valueOf(tasks, t3, count)).toBe(2);
    });

    test('values resolve with the relation flag off', () => {
      expect(
        storeA.get(FeatureFlagService).getFlag('enable_database_relation')
      ).toBe(false);
      expect(valueOf(projects, p2, relationId)).toEqual([t3]);
    });
  });

  describe('edits in the other doc (AC6)', () => {
    test('show up in links, rollups and reverse cells without a reload', () => {
      const reverse = addReverse();
      const sum = addColumn(projects, rollupColumnConfig, 'Hours', {
        relationPropertyId: relationId,
        targetPropertyId: hoursId,
        calc: 'sum',
        display: 'number',
      });
      const linked = computed(
        () => resolveLinkedRows(projects, p1, relationId)?.rowIds
      );
      expect(linked.value).toEqual([t1, t3]);

      setCell(tasks, t3, hoursId, 1);
      expect(valueOf(projects, p1, sum)).toBe(3);

      storeB.deleteBlock(storeB.getModelById(t1)!);
      expect(linked.value).toEqual([t3]);
      expect(valueOf(projects, p1, sum)).toBe(1);

      setCell(projects, p1, relationId, [t2]);
      expect(valueOf(tasks, t2, reverse.id)).toEqual([p1]);
    });
  });

  describe('compatibility (AC12)', () => {
    test('same-doc relations load nothing and keep their stored shape', () => {
      const loader: DocLoader = { retainDoc: vi.fn(() => () => {}) };
      const dispose = registerDocLoader(workspace, loader);
      const a = { store: storeA, noteId: projects.parent!.id };
      const local = addDatabase(a, 'Local');
      const l1 = addRow(local, 'Local 1');
      const localRelation = addColumn(projects, relationColumnConfig, 'Local');
      retargetRelation(projects, localRelation, local.id);
      setCell(projects, p1, localRelation, [l1]);

      expect(
        projects.props.columns.find(c => c.id === localRelation)?.data
      ).toEqual({ targetDatabaseId: local.id });
      expect(valueOf(projects, p1, localRelation)).toEqual([l1]);
      const reverse = findReverseProperty(projects, localRelation)!.column;
      expect(reverse.data).toEqual({
        sourceDatabaseId: projects.id,
        sourcePropertyId: localRelation,
      });
      expect(valueOf(local, l1, reverse.id)).toEqual([p1]);
      expect(loader.retainDoc).not.toHaveBeenCalled();
      dispose();
    });

    test('retargeting to this page drops the doc of the old target', () => {
      const a = { store: storeA, noteId: projects.parent!.id };
      const local = addDatabase(a, 'Local');
      retargetRelation(projects, relationId, local.id);
      expect(
        projects.props.columns.find(c => c.id === relationId)?.data
      ).toEqual({ targetDatabaseId: local.id });
    });
  });
});

/**
 * Doc C is loaded only when a relation reads it: until its loader reports
 * it ready, its database cannot be told apart from one still to arrive.
 */
describe('loading another doc (AC4)', () => {
  let workspace: TestWorkspace;
  let projects: DatabaseBlockModel;
  let relationId: string;
  let p1: string;
  let onReady: (() => void) | undefined;
  let released: string[];
  let dispose: () => void;
  const loader: DocLoader = {
    retainDoc: vi.fn((docId: string, ready: () => void) => {
      onReady = ready;
      return () => released.push(docId);
    }),
  };

  beforeEach(() => {
    vi.mocked(loader.retainDoc).mockClear();
    onReady = undefined;
    released = [];
    workspace = new TestWorkspace({
      id: 'test-collection',
      idGenerator: createAutoIncrementIdGenerator(),
    });
    workspace.storeExtensions = extensions;
    workspace.meta.initialize();
    workspace.createDoc('doc-c');
    const docA = workspace.createDoc('doc-a');
    docA.load();
    const store = docA.getStore({ id: 'doc-a' });
    const rootId = store.addBlock('affine:page', { title: new Text('A') });
    const noteId = store.addBlock('affine:note', {}, rootId);
    projects = store.getModelById(
      store.addBlock(
        'affine:database',
        { columns: [], title: new Text('Projects') },
        noteId
      )
    ) as DatabaseBlockModel;
    p1 = store.addBlock(
      'affine:paragraph',
      { text: new Text('Project 1') },
      projects.id
    );
    relationId = addProperty(projects, 'end', {
      ...(relationColumnConfig.create('Tasks') as Parameters<
        typeof addProperty
      >[2]),
      data: { targetDatabaseId: 'tasks', targetDocId: 'doc-c' },
    });
    updateCell(projects, p1, { columnId: relationId, value: ['t1'] });
    dispose = registerDocLoader(workspace, loader);
  });

  afterEach(() => dispose());

  /** What sync would deliver: the database of doc C with one row. */
  const deliverDocC = () => {
    const doc = workspace.getDoc('doc-c')!;
    doc.load();
    const store = doc.getStore({ id: 'doc-c' });
    const rootId = store.addBlock('affine:page', { title: new Text('C') });
    const noteId = store.addBlock('affine:note', {}, rootId);
    store.addBlock(
      'affine:database',
      { id: 'tasks', columns: [], title: new Text('Tasks') },
      noteId
    );
    store.addBlock(
      'affine:paragraph',
      { id: 't1', text: new Text('Task 1') },
      'tasks'
    );
  };

  test('is loading until the doc arrives, then the links appear', () => {
    const ref = { docId: 'doc-c', databaseId: 'tasks' };
    const linked = computed(
      () => resolveLinkedRows(projects, p1, relationId)?.rowIds
    );
    expect(resolveDatabase(projects.store, ref)).toEqual({
      status: 'loading',
    });
    expect(linked.value).toBeUndefined();
    expect(loader.retainDoc).toHaveBeenCalledTimes(1);

    deliverDocC();
    expect(linked.value).toEqual(['t1']);
    onReady?.();
    expect(resolveDatabase(projects.store, ref).status).toBe('ready');
    // One retain per doc, however often it is read.
    expect(loader.retainDoc).toHaveBeenCalledTimes(1);
  });

  test('a doc that is ready without the database reads as missing', () => {
    const ref = { docId: 'doc-c', databaseId: 'tasks' };
    expect(resolveDatabase(projects.store, ref).status).toBe('loading');
    onReady?.();
    expect(resolveDatabase(projects.store, ref).status).toBe('missing');
  });

  test('releases the docs it retained when the loader is disposed', () => {
    resolveDatabase(projects.store, { docId: 'doc-c', databaseId: 'tasks' });
    dispose();
    expect(released).toEqual(['doc-c']);
  });
});
