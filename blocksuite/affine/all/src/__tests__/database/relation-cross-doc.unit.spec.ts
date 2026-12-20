import {
  addProperty,
  DatabaseBlockDataSource,
  DatabaseBlockModelKey,
  databaseBlockProperties,
  EditorHostKey,
  ensureReverseProperty,
  findReverseProperty,
  isSameDatabase,
  linkedDatabaseService,
  linkedDatabaseStatus,
  LinkedDatabaseWatcher,
  refOf,
  registerLinkedDatabaseService,
  resolveDatabase,
  resolveLinkedRows,
  retargetRelation,
  reverseDependants,
  setRelationTwoWay,
  toggleReverseLink,
  updateCell,
  whenLoaded,
} from '@blocksuite/affine-block-database';
import type {
  MenuConfig,
  MenuOptions,
} from '@blocksuite/affine-components/context-menu';
import {
  type DatabaseBlockModel,
  DatabaseBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  RootBlockSchemaExtension,
} from '@blocksuite/affine-model';
import {
  FeatureFlagService,
  LinkedDatabaseProvider,
  type LinkedDatabaseService,
  NotificationProvider,
} from '@blocksuite/affine-shared/services';
import { type Store, Text } from '@blocksuite/store';
import {
  createAutoIncrementIdGenerator,
  TestWorkspace,
} from '@blocksuite/store/test';
import { computed, signal } from '@preact/signals-core';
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

/** The first object in a rendered lit template that `match` accepts. */
const findInTemplate = <T extends object>(
  node: unknown,
  match: (value: object) => value is T
): T | undefined => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findInTemplate(child, match);
      if (found) return found;
    }
    return undefined;
  }
  if (!node || typeof node !== 'object') return undefined;
  if (match(node)) return node;
  return findInTemplate((node as { values?: unknown }).values, match);
};

const isSubMenuData = (value: object): value is { options: MenuOptions } =>
  'options' in value && !!(value as { options: MenuOptions }).options?.items;

type ActionData = {
  select: () => void;
  class: Record<string, boolean>;
};
const isActionData = (value: object): value is ActionData =>
  'select' in value && 'content' in value;

/**
 * The "Linked database" submenu of relation `relationId` of `db`, rendered by
 * a stand-in for the context menu that filters items by the typed query as
 * the real one does. `std` provides the app's services, none by default.
 */
const openLinkedDatabaseMenu = (
  db: DatabaseBlockModel,
  relationId: string,
  std: { getOptional: (key: unknown) => unknown } = {
    getOptional: () => undefined,
  }
) => {
  const services = new Map<unknown, unknown>([
    [EditorHostKey, { std }],
    [DatabaseBlockModelKey, db],
  ]);
  const property = {
    id: relationId,
    view: { serviceGet: (key: unknown) => services.get(key) },
    readonly$: { value: false },
  };
  const [item] = relationColumnConfig.renderer.menuItems!(property as never);
  const searchName$ = signal('');
  const fakeMenu = {
    searchName$,
    showSearch$: { value: false },
    search: (name: string) =>
      name.toLowerCase().includes(searchName$.value.toLowerCase()),
    renderItems(items: MenuConfig[]) {
      return items
        .map((config, index) => config(this as never, index))
        .filter(Boolean);
    },
  };
  const rendered = item(fakeMenu as never, 0);
  const { options } = findInTemplate(rendered, isSubMenuData)!;
  const nodes = () =>
    options.items
      .map(config => config(fakeMenu as never, 0))
      .filter(Boolean)
      .flatMap(node => {
        const values = (node as { values?: unknown[] }).values;
        return Array.isArray(values?.[0]) ? values[0] : [node];
      });
  const textOf = (node: unknown) =>
    textsOf(node)
      .filter(text => !text.startsWith('css-'))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  return {
    postfix: textsOf(rendered).join(' '),
    type: (query: string) => {
      searchName$.value = query;
    },
    /** The text of each entry, as listed. */
    entries: () => nodes().map(textOf),
    /** The entry whose text starts with `text`. */
    entry: (text: string) => {
      const node = nodes().find(n => textOf(n).startsWith(text));
      return node && findInTemplate(node, isActionData);
    },
  };
};

/** A tiny seeded PRNG, so a failing random sequence can be replayed. */
const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** An app service that loads docs through `retainDoc`; all else allowed. */
const testService = (
  retainDoc: LinkedDatabaseService['retainDoc']
): LinkedDatabaseService => ({
  searchDatabases: async () => [],
  retainDoc,
  canEdit$: () => signal(true),
  isTrashed$: () => signal(false),
  indexing$: signal(false),
});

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

      const linkedDatabaseMenu = () =>
        openLinkedDatabaseMenu(projects, relationId);

      /** Lets the debounced search of the submenu finish. */
      const settle = async () => {
        await vi.advanceTimersByTimeAsync(500);
      };

      describe('linked database', () => {
        beforeEach(() => {
          vi.useFakeTimers();
          workspace.meta.setDocMeta('doc-a', { title: 'Doc A' });
          workspace.meta.setDocMeta('doc-b', { title: 'Doc B' });
        });
        afterEach(() => vi.useRealTimers());

        test('lists databases on this page first, then those of other docs', async () => {
          addDatabase({ store: storeA, noteId: projects.parent!.id }, 'Local');
          const menu = linkedDatabaseMenu();
          expect(menu.entries()).toEqual(['Local']);
          await settle();
          // The own database and the own doc's search hits are left out.
          const entries = menu.entries();
          expect(entries).toHaveLength(2);
          expect(entries[0]).toBe('Local');
          expect(entries[1]).toMatch(/^Tasks Doc B/);
          expect(menu.entry('Tasks')?.class['selected-item']).toBe(true);
          expect(menu.entry('Local')?.class['selected-item']).toBe(false);
        });

        test('shows a target in another doc with its doc title', () => {
          expect(linkedDatabaseMenu().postfix).toContain(
            'com.affine.database.relation.linked-database.in-doc'
          );
        });

        test('searches the workspace for what is typed, debounced', async () => {
          const searchDatabases = vi.fn(
            async (query: string, abort: AbortSignal) =>
              abort.aborted
                ? []
                : [
                    {
                      docId: 'doc-c',
                      databaseId: 'x',
                      databaseName: 'Bugs',
                      docTitle: query,
                    },
                  ]
          );
          const dispose = registerLinkedDatabaseService(workspace, {
            ...testService(() => () => {}),
            searchDatabases,
          });
          const menu = linkedDatabaseMenu();
          menu.entries();
          await settle();
          menu.type('b');
          menu.entries();
          menu.type('bu');
          menu.entries();
          await settle();
          expect(searchDatabases.mock.calls.map(([query]) => query)).toEqual([
            '',
            'bu',
          ]);
          expect(menu.entries()).toEqual(['Bugs bu']);
          dispose();
        });

        test('says so while the search is still indexing', () => {
          const dispose = registerLinkedDatabaseService(workspace, {
            ...testService(() => () => {}),
            indexing$: signal(true),
          });
          expect(linkedDatabaseMenu().entries()).toContain(
            'com.affine.database.relation.linked-database.indexing'
          );
          dispose();
        });

        test('says so when there is no other database', async () => {
          const dispose = registerLinkedDatabaseService(
            workspace,
            testService(() => () => {})
          );
          const menu = linkedDatabaseMenu();
          await settle();
          expect(menu.entries()).toEqual([
            'com.affine.database.relation.linked-database.none',
          ]);
          dispose();
        });
      });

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
      const loader = testService(vi.fn(() => () => {}));
      const dispose = registerLinkedDatabaseService(workspace, loader);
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
  const loader = testService(
    vi.fn((docId: string, ready: () => void) => {
      onReady = ready;
      return () => released.push(docId);
    })
  );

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
    dispose = registerLinkedDatabaseService(workspace, loader);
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

  test('the relation reads as loading, then as ready or missing', () => {
    const status = computed(() => linkedDatabaseStatus(projects, relationId));
    expect(status.value).toBe('loading');
    deliverDocC();
    expect(status.value).toBe('ready');
    workspace
      .getDoc('doc-c')!
      .getStore({ id: 'doc-c' })
      .deleteBlock(
        workspace.getDoc('doc-c')!.getStore({ id: 'doc-c' }).getBlock('tasks')!
          .model
      );
    onReady?.();
    expect(status.value).toBe('missing');
  });

  test('waits until docs are loaded, or gives up after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const ref = { docId: 'doc-c', databaseId: 'tasks' };
      let loaded: boolean | undefined;
      whenLoaded(projects.store, [ref, undefined], 1000)
        .then(result => (loaded = result))
        .catch(() => {});
      await vi.advanceTimersByTimeAsync(10);
      expect(loaded).toBeUndefined();
      onReady?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(loaded).toBe(true);

      const late = { docId: 'doc-d', databaseId: 'x' };
      workspace.createDoc('doc-d');
      let lateLoaded: boolean | undefined;
      whenLoaded(projects.store, [late], 1000)
        .then(result => (lateLoaded = result))
        .catch(() => {});
      await vi.advanceTimersByTimeAsync(1000);
      expect(lateLoaded).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  test('choosing a database waits for the old target, then asks', async () => {
    vi.useFakeTimers();
    try {
      const local = projects.store.getModelById(
        projects.store.addBlock(
          'affine:database',
          { columns: [], title: new Text('Local') },
          projects.parent!.id
        )
      ) as DatabaseBlockModel;
      const notification = {
        toast: vi.fn(),
        confirm: vi.fn(async () => true),
      };
      const menu = openLinkedDatabaseMenu(projects, relationId, {
        getOptional: key =>
          key === NotificationProvider ? notification : undefined,
      });
      menu.entry('Local')!.select();
      await vi.advanceTimersByTimeAsync(10);
      // Its links and reverse are not known yet, so nothing is asked or
      // written until the doc has loaded.
      expect(notification.toast).toHaveBeenCalledWith(
        'com.affine.database.relation.loading'
      );
      expect(notification.confirm).not.toHaveBeenCalled();

      deliverDocC();
      onReady?.();
      await vi.advanceTimersByTimeAsync(10);
      expect(notification.confirm).toHaveBeenCalledTimes(1);
      expect(
        projects.props.columns.find(c => c.id === relationId)?.data
      ).toEqual({ targetDatabaseId: local.id });
    } finally {
      vi.useRealTimers();
    }
  });

  test('releases the docs it retained when the loader is disposed', () => {
    resolveDatabase(projects.store, { docId: 'doc-c', databaseId: 'tasks' });
    dispose();
    expect(released).toEqual(['doc-c']);
  });
});

/**
 * What the app provides for relations to other docs: retaining docs, the
 * trash and edit permissions, and the search behind the database picker.
 */
describe('the linked database service', () => {
  let workspace: TestWorkspace;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let p1: string;
  let t1: string;

  const createDatabase = (docId: string, title: string, id?: string) => {
    const doc = workspace.createDoc(docId);
    doc.load();
    const store = doc.getStore({ id: docId });
    const rootId = store.addBlock('affine:page', { title: new Text(docId) });
    const noteId = store.addBlock('affine:note', {}, rootId);
    return store.getModelById(
      store.addBlock(
        'affine:database',
        { id, columns: [], title: new Text(title) },
        noteId
      )
    ) as DatabaseBlockModel;
  };
  const relateTo = (target: { docId: string; databaseId: string }) =>
    addProperty(projects, 'end', {
      ...(relationColumnConfig.create('Tasks') as Parameters<
        typeof addProperty
      >[2]),
      data: { targetDatabaseId: target.databaseId, targetDocId: target.docId },
    });
  const linked = () => resolveLinkedRows(projects, p1, relationId)?.rowIds;
  const reversesOn = (db: DatabaseBlockModel) =>
    db.props.columns.filter(c => c.type === 'relation-reverse');
  const search = (query: string) =>
    linkedDatabaseService(workspace).searchDatabases(
      query,
      new AbortController().signal
    );

  beforeEach(() => {
    workspace = new TestWorkspace({
      id: 'test-collection',
      idGenerator: createAutoIncrementIdGenerator(),
    });
    workspace.storeExtensions = extensions;
    workspace.meta.initialize();
    projects = createDatabase('doc-a', 'Projects');
    tasks = createDatabase('doc-b', 'Tasks');
    t1 = tasks.store.addBlock(
      'affine:paragraph',
      { text: new Text('Task 1') },
      tasks.id
    );
    p1 = projects.store.addBlock(
      'affine:paragraph',
      { text: new Text('Project 1') },
      projects.id
    );
    relationId = relateTo(refOf(tasks));
    updateCell(projects, p1, { columnId: relationId, value: [t1] });
  });

  describe('a doc in the trash', () => {
    test('reads as missing and comes back with its links when restored', () => {
      const links = computed(linked);
      expect(links.value).toEqual([t1]);

      workspace.meta.setDocMeta('doc-b', { trash: true });
      expect(resolveDatabase(projects.store, refOf(tasks))).toEqual({
        status: 'missing',
      });
      expect(links.value).toBeUndefined();
      expect(projects.props.cells[p1]?.[relationId]?.value).toEqual([t1]);

      workspace.meta.setDocMeta('doc-b', { trash: false });
      expect(links.value).toEqual([t1]);
    });

    test('is not loaded', () => {
      const retainDoc = vi.fn(() => () => {});
      const dispose = registerLinkedDatabaseService(workspace, {
        ...testService(retainDoc),
        isTrashed$: () => signal(true),
      });
      expect(resolveDatabase(projects.store, refOf(tasks)).status).toBe(
        'missing'
      );
      expect(retainDoc).not.toHaveBeenCalled();
      dispose();
    });

    test('is not written', () => {
      workspace.meta.setDocMeta('doc-b', { trash: true });
      setRelationTwoWay(projects, relationId, true);
      expect(reversesOn(tasks)).toHaveLength(0);
    });
  });

  test('a doc that arrives after the relation was read shows up', () => {
    relationId = relateTo({ docId: 'doc-x', databaseId: 'late' });
    updateCell(projects, p1, { columnId: relationId, value: ['r1'] });
    const links = computed(linked);
    expect(links.value).toBeUndefined();

    const late = createDatabase('doc-x', 'Late', 'late');
    late.store.addBlock(
      'affine:paragraph',
      { id: 'r1', text: new Text('Row 1') },
      late.id
    );
    expect(links.value).toEqual(['r1']);
  });

  test('writes into another doc follow the edit permission', () => {
    const canEdit = signal(false);
    const dispose = registerLinkedDatabaseService(workspace, {
      ...testService((docId, onReady) => {
        workspace.getDoc(docId)?.load();
        onReady();
        return () => {};
      }),
      canEdit$: docId => (docId === 'doc-b' ? canEdit : signal(true)),
    });
    setRelationTwoWay(projects, relationId, true);
    expect(reversesOn(tasks)).toHaveLength(0);

    canEdit.value = true;
    setRelationTwoWay(projects, relationId, true);
    expect(reversesOn(tasks)).toHaveLength(1);
    dispose();
  });

  describe('registration', () => {
    let released: string[];
    const retaining = () =>
      testService((docId, onReady) => {
        onReady();
        return () => released.push(docId);
      });

    beforeEach(() => {
      released = [];
    });

    test('editors of one app share its service; the last releases the docs', () => {
      const service = retaining();
      const first = registerLinkedDatabaseService(workspace, service);
      const second = registerLinkedDatabaseService(workspace, service);
      resolveDatabase(projects.store, refOf(tasks));
      first();
      first();
      expect(released).toEqual([]);
      expect(linkedDatabaseService(workspace)).toBe(service);
      second();
      expect(released).toEqual(['doc-b']);
      expect(linkedDatabaseService(workspace)).not.toBe(service);
    });

    test('another service replaces the current one and releases its docs', () => {
      const old = retaining();
      const disposeOld = registerLinkedDatabaseService(workspace, old);
      resolveDatabase(projects.store, refOf(tasks));
      const current = retaining();
      const disposeCurrent = registerLinkedDatabaseService(workspace, current);
      expect(released).toEqual(['doc-b']);
      disposeOld();
      expect(linkedDatabaseService(workspace)).toBe(current);
      disposeCurrent();
    });

    /** An editor of doc A in an app that provides `service`. */
    const editorWith = (service: LinkedDatabaseService | null) =>
      new LinkedDatabaseWatcher({
        workspace,
        store: projects.store,
        getOptional: (key: unknown) =>
          key === LinkedDatabaseProvider ? service : null,
      } as never);
    const enableRelations = () =>
      projects.store
        .get(FeatureFlagService)
        .setFlag('enable_database_relation', true);

    test('an editor registers the app service while it is mounted', () => {
      enableRelations();
      const service = retaining();
      const editor = editorWith(service);
      editor.mounted();
      expect(linkedDatabaseService(workspace)).toBe(service);
      editor.unmounted();
      expect(linkedDatabaseService(workspace)).not.toBe(service);
    });

    test('an editor keeps the fallback without the app service or the flag', () => {
      const fallback = linkedDatabaseService(workspace);
      const withoutFlag = editorWith(retaining());
      withoutFlag.mounted();
      expect(linkedDatabaseService(workspace)).toBe(fallback);
      withoutFlag.unmounted();

      enableRelations();
      const withoutService = editorWith(null);
      withoutService.mounted();
      expect(linkedDatabaseService(workspace)).toBe(fallback);
      withoutService.unmounted();
    });

    test('docs read after a release are retained again by the next service', () => {
      const retainDoc = vi.fn((docId: string, onReady: () => void) => {
        onReady();
        return () => released.push(docId);
      });
      const links = computed(linked);
      const first = registerLinkedDatabaseService(
        workspace,
        testService(retainDoc)
      );
      expect(links.value).toEqual([t1]);
      expect(retainDoc).toHaveBeenCalledTimes(1);
      first();
      expect(released).toEqual(['doc-b']);

      const second = registerLinkedDatabaseService(
        workspace,
        testService(retainDoc)
      );
      expect(links.value).toEqual([t1]);
      expect(retainDoc).toHaveBeenCalledTimes(2);
      second();
    });
  });

  describe('fallback search', () => {
    test('finds databases of loaded docs by database name or doc title', async () => {
      workspace.meta.setDocMeta('doc-b', { title: 'Sprint board' });
      const tasksHit = {
        docId: 'doc-b',
        databaseId: tasks.id,
        databaseName: 'Tasks',
        docTitle: 'Sprint board',
      };
      expect(await search('task')).toEqual([tasksHit]);
      expect(await search('SPRINT')).toEqual([tasksHit]);
      expect(await search('nothing')).toEqual([]);
    });

    test('lists the most recently updated docs first without a query', async () => {
      workspace.meta.setDocMeta('doc-a', { updatedDate: 1 });
      workspace.meta.setDocMeta('doc-b', { updatedDate: 2 });
      expect((await search('')).map(hit => hit.databaseName)).toEqual([
        'Tasks',
        'Projects',
      ]);
    });

    test('leaves out docs in the trash', async () => {
      workspace.meta.setDocMeta('doc-b', { trash: true });
      expect(await search('task')).toEqual([]);
    });
  });
});
