import {
  addProperty,
  computeRelationFilter,
  DatabaseBlockModelKey,
  databaseBlockProperties,
  databaseDataSourceOf,
  DataSourceOfKey,
  EditorHostKey,
  ensureReverseProperty,
  relationFilterFunctions,
  updateCell,
} from '@blocksuite/affine-block-database';
import {
  type DatabaseBlockModel,
  DatabaseBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  RootBlockSchemaExtension,
} from '@blocksuite/affine-model';
import {
  FeatureFlagService,
  type TranslationService,
} from '@blocksuite/affine-shared/services';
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
  numberColumnConfig,
  relationColumnConfig,
  relationFilterColumnConfig,
  reverseRelationColumnConfig,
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

type FilterData = {
  relationPropertyId: string;
  targetPropertyId: string;
  condition: string;
  threshold: number;
};

/** Finds the input of a rendered menu item, to call it as the menu would. */
const inputOf = (
  template: unknown
): { onBlur?: (text: string) => void } | undefined => {
  const values = (template as { values?: unknown[] } | undefined)?.values;
  for (const value of values ?? []) {
    if (value && typeof value === 'object' && 'onBlur' in value) {
      return value as { onBlur?: (text: string) => void };
    }
    const nested = inputOf(value);
    if (nested) return nested;
  }
  return undefined;
};

/**
 * Every string a rendered menu item shows: template values, nested templates
 * and the content passed to menu entries rendered as elements.
 */
const textsOf = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(textsOf);
  if (!node || typeof node !== 'object') return [];
  if ('values' in node) return textsOf(node.values);
  const { content } = node as { content?: unknown };
  return typeof content === 'function' ? textsOf(content()) : [];
};

/**
 * Projects link to tasks on the same page:
 *   p1 -> Write (2h, done), "" (3h, open), Ship (5h, done)
 */
describe('filtered relation property', () => {
  let store: Store;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let doneId: string;
  let hoursId: string;
  let p1: string;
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
  const filtered = (
    condition: string,
    targetPropertyId: string,
    threshold = 0
  ) =>
    addColumn(projects, relationFilterColumnConfig, 'Filter', {
      relationPropertyId: relationId,
      targetPropertyId,
      condition,
      threshold,
    });
  const valueOf = (propertyId: string) =>
    databaseDataSourceOf(projects).cellValueGet(p1, propertyId);
  const dataOf = (propertyId: string) =>
    projects.props.columns.find(c => c.id === propertyId)!.data as FilterData;

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', { title: new Text('t') });
    const noteId = store.addBlock('affine:note', {}, rootId);
    projects = addDatabase(noteId, 'Projects');
    tasks = addDatabase(noteId, 'Tasks');

    t1 = addRow(tasks, 'Write');
    t2 = addRow(tasks, '');
    t3 = addRow(tasks, 'Ship');
    doneId = addColumn(tasks, checkboxColumnConfig, 'Done');
    hoursId = addColumn(tasks, numberColumnConfig, 'Hours');
    for (const [row, done, hours] of [
      [t1, true, 2],
      [t2, false, 3],
      [t3, true, 5],
    ] as const) {
      updateCell(tasks, row, { columnId: doneId, value: done });
      updateCell(tasks, row, { columnId: hoursId, value: hours });
    }

    p1 = addRow(projects, 'Project 1');
    relationId = addColumn(projects, relationColumnConfig, 'Tasks', {
      targetDatabaseId: tasks.id,
    });
    updateCell(projects, p1, { columnId: relationId, value: [t1, t2, t3] });
  });

  describe('applies the view filters', () => {
    test.each([
      ['isChecked', 'done', 0, ['t1', 't3']],
      ['isUnchecked', 'done', 0, ['t2']],
      ['greatThan', 'hours', 2, ['t2', 't3']],
      ['lessThanOrEqual', 'hours', 3, ['t1', 't2']],
      ['equal', 'hours', 5, ['t3']],
    ])('%s on %s (%s)', (condition, target, threshold, names) => {
      const ids = { t1, t2, t3 } as Record<string, string>;
      const id = filtered(
        condition,
        target === 'done' ? doneId : hoursId,
        threshold
      );
      expect(valueOf(id)).toEqual(names.map(n => ids[n]));
    });

    test('offers the view filters of the target property type', () => {
      const names = (propertyId: string) =>
        relationFilterFunctions(databaseDataSourceOf(tasks), propertyId).map(
          f => f.name
        );
      expect(names(doneId)).toEqual(
        expect.arrayContaining(['isChecked', 'isUnchecked'])
      );
      expect(names(hoursId)).toEqual(
        expect.arrayContaining(['greatThanOrEqual', 'lessThan', 'isEmpty'])
      );
      // Text arguments have no input in the menu yet.
      expect(names('title')).not.toContain('contains');
      expect(names('')).toEqual([]);
    });

    test.each([
      ['checked', 'done', 0, ['t1', 't3']],
      ['unchecked', 'done', 0, ['t2']],
      // Earlier versions counted an unchecked checkbox as empty.
      ['notEmpty', 'done', 0, ['t1', 't3']],
      ['empty', 'done', 0, ['t2']],
      ['notEmpty', 'hours', 0, ['t1', 't2', 't3']],
      ['empty', 'hours', 0, []],
      ['gte', 'hours', 3, ['t2', 't3']],
      ['lt', 'hours', 3, ['t1']],
    ])(
      'a condition stored by an earlier version: %s on %s (%s)',
      (condition, target, threshold, names) => {
        const ids = { t1, t2, t3 } as Record<string, string>;
        const id = filtered(
          condition,
          target === 'done' ? doneId : hoursId,
          threshold
        );
        expect(valueOf(id)).toEqual(names.map(n => ids[n]));
      }
    );

    test('an unknown condition passes no row', () => {
      expect(valueOf(filtered('noSuchFilter', hoursId))).toEqual([]);
    });

    test('without a target property every linked row passes', () => {
      expect(valueOf(filtered('isNotEmpty', ''))).toEqual([t1, t2, t3]);
    });
  });

  describe('stays safe', () => {
    test('a filter kept from before the property was retyped passes no row', () => {
      const id = filtered('greatThan', hoursId, 2);
      store.transact(() => {
        tasks.props.columns.find(c => c.id === hoursId)!.type = 'rich-text';
      });
      expect(valueOf(id)).toEqual([]);
    });

    test('stored data without a number passes no row', () => {
      const id = addColumn(projects, relationFilterColumnConfig, 'Filter', {
        relationPropertyId: relationId,
        targetPropertyId: hoursId,
        condition: 'greatThan',
      });
      expect(valueOf(id)).toEqual([]);
    });

    test('a filtered relation that tests itself terminates', () => {
      const self = addColumn(tasks, relationColumnConfig, 'Blocked by', {
        targetDatabaseId: tasks.id,
      });
      updateCell(tasks, t1, { columnId: self, value: [t2, t3] });
      updateCell(tasks, t2, { columnId: self, value: [t1] });
      const id = addColumn(tasks, relationFilterColumnConfig, 'Open', {
        relationPropertyId: self,
        targetPropertyId: 'placeholder',
        condition: 'isNotEmpty',
        threshold: 0,
      });
      store.transact(() => {
        const column = tasks.props.columns.find(c => c.id === id)!;
        column.data = { ...column.data, targetPropertyId: id };
      });
      const value = (row: string) =>
        databaseDataSourceOf(tasks).cellValueGet(row, id);
      // t1 tests t2, whose only link leads back to t1: the cycle is cut there.
      expect(value(t2)).toEqual([]);
      expect(() => value(t1)).not.toThrow();
    });
  });

  describe('reads values as the target table shows them', () => {
    test('titles', () => {
      expect(valueOf(filtered('isNotEmpty', 'title'))).toEqual([t1, t3]);
      expect(valueOf(filtered('isEmpty', 'title'))).toEqual([t2]);
    });

    test('a reverse relation', () => {
      ensureReverseProperty(projects, relationId, tasks, (db, name, data) => {
        addColumn(db, reverseRelationColumnConfig, name, data);
      });
      const reverse = tasks.props.columns.find(
        c => c.type === 'relation-reverse'
      )!.id;
      updateCell(projects, p1, { columnId: relationId, value: [t1, t3] });
      expect(
        computeRelationFilter(
          projects,
          p1,
          filtered('isNotEmpty', reverse),
          databaseDataSourceOf
        )
      ).toEqual([t1, t3]);
    });
  });

  describe('property menu', () => {
    const menuOf = (
      propertyId: string,
      translate: TranslationService['translate'] = () => undefined
    ) => {
      const services = new Map<unknown, unknown>([
        [EditorHostKey, { std: { getOptional: () => ({ translate }) } }],
        [DatabaseBlockModelKey, projects],
        [DataSourceOfKey, databaseDataSourceOf],
      ]);
      let writes = 0;
      const property = {
        view: { serviceGet: (key: unknown) => services.get(key) },
        readonly$: { value: false },
        data$: { value: dataOf(propertyId) },
        dataUpdate: (update: (data: FilterData) => Partial<FilterData>) => {
          writes++;
          store.transact(() => {
            const column = projects.props.columns.find(
              c => c.id === propertyId
            )!;
            column.data = update(column.data as FilterData);
          });
        },
      };
      const items = relationFilterColumnConfig.renderer.menuItems!(
        property as never
      );
      // The number, when offered, comes after the submenus.
      const fakeMenu = {
        showSearch$: { value: false },
        search: () => false,
      } as never;
      const input = inputOf(items.at(-1)?.(fakeMenu, 0));
      return { items, input, writes: () => writes };
    };

    test('shows the condition in the app language', () => {
      const translate = (key: string) =>
        key === 'com.affine.database.relation.filter.condition.isChecked'
          ? 'Ist abgehakt'
          : undefined;
      const { items } = menuOf(filtered('isChecked', doneId), translate);
      // A menu whose search matches every item, so each one renders.
      const fakeMenu = {
        showSearch$: { value: false },
        search: () => true,
      } as never;
      const texts = items.flatMap(item => textsOf(item(fakeMenu, 0)));
      expect(texts).toContain('Ist abgehakt');
    });

    test('offers the number only for a filter that takes one', () => {
      expect(menuOf(filtered('isChecked', doneId)).input).toBeUndefined();
      expect(menuOf(filtered('greatThan', hoursId)).input).toBeDefined();
      // A condition stored by an earlier version maps to its view filter.
      expect(menuOf(filtered('gte', hoursId)).input).toBeDefined();
    });

    test('writes the number once, when the input loses focus', () => {
      const id = filtered('greatThan', hoursId, 2);
      const { input, writes } = menuOf(id);
      input?.onBlur?.('4');
      expect(writes()).toBe(1);
      expect(dataOf(id).threshold).toBe(4);
      expect(valueOf(id)).toEqual([t3]);
    });

    test.each(['', 'abc', '  '])(
      'keeps the number when the input is %j',
      text => {
        const id = filtered('greatThan', hoursId, 2);
        const { input, writes } = menuOf(id);
        expect(input).toBeDefined();
        input?.onBlur?.(text);
        expect(writes()).toBe(0);
        expect(dataOf(id).threshold).toBe(2);
      }
    );

    test('an unchanged number is not written again', () => {
      const id = filtered('greatThan', hoursId, 2);
      const { input, writes } = menuOf(id);
      expect(input).toBeDefined();
      input?.onBlur?.('2');
      expect(writes()).toBe(0);
    });
  });
});
