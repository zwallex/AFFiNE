import {
  addProperty,
  databaseBlockProperties,
  setRowIcon,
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

const ROCKET = { type: 'emoji', unicode: '🚀' };
const STAR = { type: 'emoji', unicode: '⭐' };

// Built outside the literal: the model types views without their columns.
const tableView = (columns: { id: string }[]) => ({
  id: 'table',
  name: 'Table',
  mode: 'table',
  columns,
});
const kanbanView = { id: 'kanban', name: 'Board', mode: 'kanban', columns: [] };

describe('row icon in the title cell', () => {
  let store: Store;
  let db: DatabaseBlockModel;
  let row1: string;
  let row2: string;

  const iconColumns = () => db.props.columns.filter(c => c.type === 'icon');
  const iconOf = (rowId: string) => {
    const column = iconColumns()[0];
    return column ? db.props.cells[rowId]?.[column.id]?.value : undefined;
  };
  const enableFlag = () =>
    store.get(FeatureFlagService).setFlag('enable_database_relation', true);

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', { title: new Text('doc') });
    const noteId = store.addBlock('affine:note', {}, rootId);
    const dbId = store.addBlock(
      'affine:database',
      {
        columns: [],
        title: new Text('Tasks'),
        views: [tableView([]), kanbanView],
      },
      noteId
    );
    db = store.getModelById(dbId) as DatabaseBlockModel;
    row1 = store.addBlock('affine:paragraph', { text: new Text('A') }, dbId);
    row2 = store.addBlock('affine:paragraph', { text: new Text('B') }, dbId);
    store.captureSync();
  });

  test('with the flag off, setting an icon creates no property', () => {
    setRowIcon(db, row1, ROCKET);

    expect(iconColumns()).toHaveLength(0);
    expect(db.props.cells[row1]).toBeUndefined();
  });

  test('the first icon creates the property hidden in every view', () => {
    enableFlag();
    setRowIcon(db, row1, ROCKET);

    const [column] = iconColumns();
    expect(column).toBeDefined();
    expect(iconOf(row1)).toEqual(ROCKET);
    for (const view of db.props.views) {
      expect(view).toMatchObject({ columns: [{ id: column!.id, hide: true }] });
    }
  });

  test('the hidden property lands after the properties a view lists', () => {
    enableFlag();
    const number = addProperty(
      db,
      'end',
      databaseBlockProperties.numberColumnConfig.create('Points')
    );
    const text = addProperty(
      db,
      'end',
      databaseBlockProperties.richTextColumnConfig.create('Notes')
    );
    store.transact(() => {
      db.props.views = [tableView([{ id: text }])];
    });
    setRowIcon(db, row1, ROCKET);

    const [icon] = iconColumns();
    expect(db.props.views[0]).toMatchObject({
      columns: [{ id: text }, { id: number }, { id: icon!.id, hide: true }],
    });
  });

  test('one undo removes the icon and the property it created', () => {
    enableFlag();
    setRowIcon(db, row1, ROCKET);
    store.undo();

    expect(iconColumns()).toHaveLength(0);
    expect(db.props.cells[row1]).toBeUndefined();
    for (const view of db.props.views) {
      expect(view).toMatchObject({ columns: [] });
    }
  });

  test('later icons reuse the property and leave the views alone', () => {
    enableFlag();
    setRowIcon(db, row1, ROCKET);
    const views = db.props.views;
    setRowIcon(db, row2, STAR);

    expect(iconColumns()).toHaveLength(1);
    expect(iconOf(row1)).toEqual(ROCKET);
    expect(iconOf(row2)).toEqual(STAR);
    expect(db.props.views).toEqual(views);
  });

  test('an icon property the user added is used as it is', () => {
    enableFlag();
    const id = addProperty(
      db,
      'end',
      databaseBlockProperties.iconColumnConfig.create('Icon')
    );
    setRowIcon(db, row1, ROCKET);

    expect(iconColumns().map(c => c.id)).toEqual([id]);
    expect(iconOf(row1)).toEqual(ROCKET);
    expect(db.props.views).toMatchObject([{ columns: [] }, { columns: [] }]);
  });

  test('clearing an icon creates no property', () => {
    enableFlag();
    setRowIcon(db, row1, null);

    expect(iconColumns()).toHaveLength(0);
  });

  test('clearing an icon keeps the property for the other rows', () => {
    enableFlag();
    setRowIcon(db, row1, ROCKET);
    setRowIcon(db, row2, STAR);
    setRowIcon(db, row1, null);

    expect(iconColumns()).toHaveLength(1);
    expect(iconOf(row1)).toBeNull();
    expect(iconOf(row2)).toEqual(STAR);
  });
});
