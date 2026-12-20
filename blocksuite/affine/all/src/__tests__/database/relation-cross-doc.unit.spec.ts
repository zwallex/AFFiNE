import {
  addProperty,
  DatabaseBlockDataSource,
  DatabaseBlockModelKey,
  databaseBlockProperties,
  type DocLoader,
  EditorHostKey,
  ensureReverseProperty,
  findReverseProperty,
  isSameDatabase,
  refOf,
  registerDocLoader,
  resolveDatabase,
  resolveLinkedRows,
  retargetRelation,
  reverseDependants,
  setRelationTwoWay,
  toggleReverseLink,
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

/** The texts a rendered menu item shows, read from its lit template. */
const textsOf = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(textsOf);
  if (!node || typeof node !== 'object') return [];
  if ('values' in node) return textsOf(node.values);
  const { content } = node as { content?: unknown };
  return typeof content === 'function' ? textsOf(content()) : [];
};

/** A tiny seeded PRNG, so a failing random sequence can be replayed. */
const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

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

  describe('reading', () => {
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

  describe('edits in the other doc', () => {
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

  describe('writing across docs', () => {
    const reversesOn = (db: DatabaseBlockModel) =>
      db.props.columns.filter(c => c.type === 'relation-reverse');
    const storedLinks = (rowId: string) =>
      projects.props.cells[rowId]?.[relationId]?.value;

    test('retargeting into another doc stores the doc and adds the reverse there', () => {
      const fresh = addColumn(projects, relationColumnConfig, 'Fresh');
      expect(retargetRelation(projects, fresh, refOf(tasks))).toBe(true);
      expect(projects.props.columns.find(c => c.id === fresh)?.data).toEqual({
        targetDatabaseId: tasks.id,
        targetDocId: 'doc-b',
      });
      const reverse = findReverseProperty(projects, fresh);
      expect(reverse?.db).toBe(tasks);
      expect(reverse?.column.data).toMatchObject({ sourceDocId: 'doc-a' });

      // Each doc undoes its own part.
      storeB.undo();
      expect(findReverseProperty(projects, fresh)).toBeUndefined();
      expect(
        projects.props.columns.find(c => c.id === fresh)?.data
      ).toMatchObject({ targetDocId: 'doc-b' });
      storeA.undo();
      expect(projects.props.columns.find(c => c.id === fresh)?.data).toEqual({
        targetDatabaseId: '',
      });
    });

    test('retargeting away removes the reverse in the other doc', () => {
      addReverse();
      const local = addDatabase(
        { store: storeA, noteId: projects.parent!.id },
        'Local'
      );
      retargetRelation(projects, relationId, refOf(local));
      expect(reversesOn(tasks)).toHaveLength(0);
      expect(findReverseProperty(projects, relationId)?.db).toBe(local);
      expect(storedLinks(p1)).toEqual([]);

      storeB.undo();
      expect(reversesOn(tasks)).toHaveLength(1);
      storeA.undo();
      expect(storedLinks(p1)).toEqual([t1, t3]);
      expect(findReverseProperty(projects, relationId)?.db).toBe(tasks);
    });

    test('the two-way switch writes only the other doc', () => {
      storeA.resetHistory();
      setRelationTwoWay(projects, relationId, true);
      expect(reversesOn(tasks)).toHaveLength(1);
      setRelationTwoWay(projects, relationId, true);
      expect(reversesOn(tasks)).toHaveLength(1);
      expect(storeA.canUndo).toBe(false);

      setRelationTwoWay(projects, relationId, false);
      expect(reversesOn(tasks)).toHaveLength(0);
      expect(storedLinks(p1)).toEqual([t1, t3]);
      storeB.undo();
      expect(reversesOn(tasks)).toHaveLength(1);
    });

    test('a reverse cell edits the source cells in the other doc', () => {
      const reverse = addReverse();
      toggleReverseLink(tasks, reverse.id, t2, p2);
      expect(storedLinks(p2)).toEqual([t3, t2]);
      expect(valueOf(tasks, t2, reverse.id)).toEqual([p2]);
      expect(tasks.props.cells[t2]?.[reverse.id]).toBeUndefined();

      storeA.undo();
      expect(storedLinks(p2)).toEqual([t3]);
    });

    test('both sides always agree after random edits on either side', () => {
      const random = mulberry32(2026);
      const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
      const reverseId = addReverse().id;
      for (let step = 0; step < 150; step++) {
        const sources = projects.children.map(r => r.id);
        const targets = tasks.children.map(r => r.id);
        const roll = random();
        if (roll < 0.4 && sources.length && targets.length) {
          const row = pick(sources);
          const current =
            (valueOf(projects, row, relationId) as string[]) ?? [];
          const target = pick(targets);
          setCell(
            projects,
            row,
            relationId,
            current.includes(target)
              ? current.filter(id => id !== target)
              : [...current, target]
          );
        } else if (roll < 0.8 && sources.length && targets.length) {
          toggleReverseLink(tasks, reverseId, pick(targets), pick(sources));
        } else if (roll < 0.86 && targets.length > 1) {
          storeB.deleteBlock(storeB.getModelById(pick(targets))!);
        } else if (roll < 0.9 && sources.length > 1) {
          storeA.deleteBlock(storeA.getModelById(pick(sources))!);
        } else if (roll < 0.95) {
          addRow(tasks, `Task ${step}`);
        } else {
          addRow(projects, `Project ${step}`);
        }

        const fromA = new Set<string>();
        for (const row of projects.children) {
          const linked = resolveLinkedRows(projects, row.id, relationId);
          for (const target of linked?.rowIds ?? []) {
            fromA.add(`${row.id}->${target}`);
          }
        }
        const fromB = new Set<string>();
        for (const row of tasks.children) {
          for (const source of (valueOf(
            tasks,
            row.id,
            reverseId
          ) as string[]) ?? []) {
            fromB.add(`${source}->${row.id}`);
          }
        }
        expect(fromB).toEqual(fromA);
      }
    });

    test('deleting the relation removes its reverse in the other doc', () => {
      addReverse();
      new DatabaseBlockDataSource(projects).propertyDelete(relationId);
      expect(reversesOn(tasks)).toHaveLength(0);

      storeB.undo();
      storeA.undo();
      expect(findReverseProperty(projects, relationId)?.db).toBe(tasks);
    });

    test('deleting the reverse only switches two-way off', () => {
      const reverse = addReverse();
      new DatabaseBlockDataSource(tasks).propertyDelete(reverse.id);
      expect(findReverseProperty(projects, relationId)).toBeUndefined();
      expect(valueOf(projects, p1, relationId)).toEqual([t1, t3]);
    });

    test('retyping the relation removes its reverse in the other doc', () => {
      addReverse();
      new DatabaseBlockDataSource(projects).propertyTypeSet(
        relationId,
        numberColumnConfig.type
      );
      expect(reversesOn(tasks)).toHaveLength(0);
    });

    test('a duplicated relation gets its own reverse in the other doc', () => {
      addReverse();
      const copyId = new DatabaseBlockDataSource(projects).propertyDuplicate(
        relationId
      )!;
      expect(reversesOn(tasks)).toHaveLength(2);
      expect(findReverseProperty(projects, copyId)?.db).toBe(tasks);
      expect(
        valueOf(tasks, t3, findReverseProperty(projects, copyId)!.column.id)
      ).toEqual([p1, p2]);
    });

    test('dependants of the reverse are found in both docs', () => {
      const reverse = addReverse();
      addColumn(projects, rollupColumnConfig, 'Linked back', {
        relationPropertyId: relationId,
        targetPropertyId: reverse.id,
        calc: 'count',
        display: 'number',
      });
      addColumn(tasks, rollupColumnConfig, 'Project count', {
        relationPropertyId: reverse.id,
        targetPropertyId: '',
        calc: 'count',
        display: 'number',
      });
      const { database, dependants } = reverseDependants(projects, relationId);
      expect(database).toBe(tasks);
      expect(dependants).toEqual([
        { kind: 'property', name: 'Project count', database: 'Tasks' },
        { kind: 'property', name: 'Linked back', database: 'Projects' },
      ]);
    });

    describe('property menu', () => {
      /** The texts of the relation's menu items, in an app without texts. */
      const menuTexts = () => {
        const services = new Map<unknown, unknown>([
          [EditorHostKey, { std: { getOptional: () => undefined } }],
          [DatabaseBlockModelKey, projects],
        ]);
        const property = {
          id: relationId,
          view: { serviceGet: (key: unknown) => services.get(key) },
          readonly$: { value: false },
        };
        const items = relationColumnConfig.renderer.menuItems!(
          property as never
        );
        // A menu whose search matches every item, so each one renders.
        const fakeMenu = {
          showSearch$: { value: false },
          search: () => true,
        } as never;
        return items.map(item => textsOf(item(fakeMenu, 0)).join(' '));
      };

      test('offers the two-way switch for a target in another doc', () => {
        const texts = menuTexts();
        expect(texts).toHaveLength(2);
        expect(texts[1]).toContain('com.affine.database.relation.show-on');
        expect(texts[1]).not.toContain(
          'com.affine.database.relation.read-only'
        );
      });

      test('shows the switch as read-only when that doc is', () => {
        storeB.readonly = true;
        expect(menuTexts()[1]).toContain(
          'com.affine.database.relation.read-only'
        );
      });
    });

    describe('a read-only doc', () => {
      test('gets no reverse from the two-way switch', () => {
        storeB.readonly = true;
        setRelationTwoWay(projects, relationId, true);
        expect(reversesOn(tasks)).toHaveLength(0);
      });

      test('keeps its relation cells when edited from the reverse side', () => {
        const reverse = addReverse();
        storeA.readonly = true;
        toggleReverseLink(tasks, reverse.id, t2, p2);
        expect(storedLinks(p2)).toEqual([t3]);
      });

      test('keeps its reverse when the relation is deleted elsewhere', () => {
        addReverse();
        storeB.readonly = true;
        new DatabaseBlockDataSource(projects).propertyDelete(relationId);
        expect(reversesOn(tasks)).toHaveLength(1);
        // The orphan shows nothing until someone deletes it.
        expect(valueOf(tasks, t3, reversesOn(tasks)[0].id)).toEqual([]);
      });
    });
  });

  describe('compatibility', () => {
    test('same-doc relations load nothing and keep their stored shape', () => {
      const loader: DocLoader = { retainDoc: vi.fn(() => () => {}) };
      const dispose = registerDocLoader(workspace, loader);
      const a = { store: storeA, noteId: projects.parent!.id };
      const local = addDatabase(a, 'Local');
      const l1 = addRow(local, 'Local 1');
      const localRelation = addColumn(projects, relationColumnConfig, 'Local');
      retargetRelation(projects, localRelation, refOf(local));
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
      retargetRelation(projects, relationId, refOf(local));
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
describe('loading another doc', () => {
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

  test('retargeting waits until the old and the new target are loaded', () => {
    const data = () => projects.props.columns.find(c => c.id === relationId);
    const local = projects.store.getModelById(
      projects.store.addBlock(
        'affine:database',
        { columns: [], title: new Text('Local') },
        projects.parent!.id
      )
    ) as DatabaseBlockModel;
    expect(retargetRelation(projects, relationId, refOf(local))).toBe(false);
    expect(data()?.data).toEqual({
      targetDatabaseId: 'tasks',
      targetDocId: 'doc-c',
    });
    expect(projects.props.cells[p1]?.[relationId]?.value).toEqual(['t1']);

    onReady?.();
    expect(retargetRelation(projects, relationId, refOf(local))).toBe(true);
    expect(data()?.data).toEqual({ targetDatabaseId: local.id });

    const other = { docId: 'doc-d', databaseId: 'x' };
    workspace.createDoc('doc-d');
    expect(retargetRelation(projects, relationId, other)).toBe(false);
    expect(data()?.data).toEqual({ targetDatabaseId: local.id });
  });

  test('releases the docs it retained when the loader is disposed', () => {
    resolveDatabase(projects.store, { docId: 'doc-c', databaseId: 'tasks' });
    dispose();
    expect(released).toEqual(['doc-c']);
  });
});
