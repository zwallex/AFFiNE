import {
  DatabaseBlockComponent,
  openLinkedRow,
  RowLinkWatcher,
  RowOpenerIdentifier,
} from '@blocksuite/affine-block-database';
import { RefNodeSlotsProvider } from '@blocksuite/affine-inline-reference';
import {
  type DatabaseBlockModel,
  DatabaseBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  RootBlockSchemaExtension,
} from '@blocksuite/affine-model';
import { HighlightSelection } from '@blocksuite/affine-shared/selection';
import { FeatureFlagService } from '@blocksuite/affine-shared/services';
import type { BaseSelection, Store } from '@blocksuite/store';
import { Text } from '@blocksuite/store';
import {
  createAutoIncrementIdGenerator,
  TestWorkspace,
} from '@blocksuite/store/test';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const extensions = [
  RootBlockSchemaExtension,
  NoteBlockSchemaExtension,
  ParagraphBlockSchemaExtension,
  DatabaseBlockSchemaExtension,
  FeatureFlagService,
];

type ViewUpdate = { type: 'block'; method: 'add'; id: string };

/** A slot as the watcher uses it: subscribe, emit, unsubscribe. */
const slot = <T>() => {
  const listeners = new Set<(value: T) => void>();
  return {
    subscribe: (listener: (value: T) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    next: (value: T) => [...listeners].forEach(listener => listener(value)),
  };
};

/**
 * The parts of an editor that opening a row touches: its selection, its
 * block views and the slots the app listens to for block links.
 */
const fakeEditor = (store: Store) => {
  const changed = slot<BaseSelection[]>();
  const docLinkClicked = { next: vi.fn() };
  const views = new Map<string, unknown>();
  const viewUpdated = slot<ViewUpdate>();
  const watcher = { openRow: vi.fn() };
  const std = {
    store,
    host: document.createElement('div'),
    selection: {
      slots: { changed },
      create: (type: typeof HighlightSelection, params: object) =>
        new type(params),
      setGroup: (_group: string, selections: BaseSelection[]) =>
        changed.next(selections),
    },
    view: { getBlock: (id: string) => views.get(id) ?? null, viewUpdated },
    getOptional: (key: unknown) => {
      if (key === RefNodeSlotsProvider) return { docLinkClicked };
      if (key === RowOpenerIdentifier) return watcher;
      return null;
    },
  };
  return { std, changed, docLinkClicked, views, viewUpdated, watcher };
};

/** A rendered database block, reduced to what opening a row calls. */
const fakeDatabaseView = () => {
  const view = Object.create(
    DatabaseBlockComponent.prototype
  ) as DatabaseBlockComponent;
  const openRowDetail = vi.fn();
  Object.defineProperties(view, {
    scrollIntoView: { value: vi.fn() },
    openRowDetail: { value: openRowDetail },
  });
  return { view, openRowDetail };
};

/** Rows open one frame after the highlight, once the editor has settled. */
const nextFrame = () =>
  new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

const highlight = (blockId: string) =>
  new HighlightSelection({ mode: 'page', blockIds: [blockId] });

describe('opening linked rows', () => {
  let workspace: TestWorkspace;
  let storeA: Store;
  let storeB: Store;
  let tasks: DatabaseBlockModel;
  let otherTasks: DatabaseBlockModel;
  let task: string;
  let paragraph: string;

  const openDoc = (id: string) => {
    const doc = workspace.createDoc(id);
    doc.load();
    const store = doc.getStore({ id });
    const rootId = store.addBlock('affine:page', { title: new Text(id) });
    const noteId = store.addBlock('affine:note', {}, rootId);
    return { store, noteId };
  };
  const addDatabase = ({ store, noteId }: { store: Store; noteId: string }) =>
    store.getModelById(
      store.addBlock(
        'affine:database',
        { columns: [], title: new Text('Tasks') },
        noteId
      )
    ) as DatabaseBlockModel;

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
    tasks = addDatabase(a);
    otherTasks = addDatabase(b);
    task = storeA.addBlock(
      'affine:paragraph',
      { text: new Text('Task') },
      tasks.id
    );
    paragraph = storeA.addBlock('affine:paragraph', {}, a.noteId);
  });

  describe('a chip', () => {
    test('opens a row of the same doc right here', () => {
      const editor = fakeEditor(storeA);

      openLinkedRow(editor.std as never, tasks, task, new MouseEvent('click'));

      expect(editor.watcher.openRow).toHaveBeenCalledWith(task);
      expect(editor.docLinkClicked.next).not.toHaveBeenCalled();
    });

    test('follows a block link to a row of another doc', () => {
      const editor = fakeEditor(storeA);
      const event = new MouseEvent('click');

      openLinkedRow(editor.std as never, otherTasks, 'row-in-b', event);

      expect(editor.docLinkClicked.next).toHaveBeenCalledWith({
        pageId: 'doc-b',
        params: { mode: 'page', blockIds: ['row-in-b'] },
        host: editor.std.host,
        event,
      });
      expect(editor.watcher.openRow).not.toHaveBeenCalled();
    });

    test.each([
      ['the same doc', 'doc-a'],
      ['another doc', 'doc-b'],
    ])('leaves a new-tab click on %s to the app', (_, docId) => {
      const editor = fakeEditor(storeA);
      const event = new MouseEvent('click', { ctrlKey: true });
      const target = docId === 'doc-a' ? tasks : otherTasks;

      openLinkedRow(editor.std as never, target, task, event);

      expect(editor.docLinkClicked.next).toHaveBeenCalledWith(
        expect.objectContaining({ pageId: docId, event })
      );
      expect(editor.watcher.openRow).not.toHaveBeenCalled();
    });
  });

  describe('the row link watcher', () => {
    const mount = (store: Store, enabled = true) => {
      store
        .get(FeatureFlagService)
        .setFlag('enable_database_relation', enabled);
      const editor = fakeEditor(store);
      const watcher = new RowLinkWatcher(editor.std as never);
      watcher.mounted();
      return { ...editor, watcher };
    };

    test('opens a highlighted row of a rendered database', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.changed.next([highlight(task)]);
      await nextFrame();

      expect(view.scrollIntoView).toHaveBeenCalled();
      expect(openRowDetail).toHaveBeenCalledWith(task);
    });

    test('waits for the database to render, then opens the row', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();

      editor.changed.next([highlight(task)]);
      editor.views.set(tasks.id, view);
      editor.viewUpdated.next({ type: 'block', method: 'add', id: tasks.id });
      await nextFrame();

      expect(openRowDetail).toHaveBeenCalledWith(task);
    });

    test('waits for a row that has not synced yet', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.changed.next([highlight('late-row')]);
      storeA.addBlock('affine:paragraph', { id: 'late-row' }, tasks.id);
      await nextFrame();

      expect(openRowDetail).toHaveBeenCalledWith('late-row');
    });

    test('a newer highlight ends the wait for an earlier one', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();

      editor.changed.next([highlight(task)]);
      editor.changed.next([highlight(paragraph)]);
      editor.views.set(tasks.id, view);
      editor.viewUpdated.next({ type: 'block', method: 'add', id: tasks.id });
      await nextFrame();

      expect(openRowDetail).not.toHaveBeenCalled();
    });

    test('opens a row on request at once, also with relations off', () => {
      const editor = mount(storeA, false);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.watcher.openRow(task);

      expect(openRowDetail).toHaveBeenCalledWith(task);
    });

    test('ignores a jump to a comment on a row', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.changed.next([
        new HighlightSelection({
          mode: 'page',
          blockIds: [task],
          highlight: false,
        }),
      ]);
      await nextFrame();

      expect(openRowDetail).not.toHaveBeenCalled();
    });

    test('a row that is still missing when the user acts never opens', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.changed.next([highlight('late-row')]);
      editor.std.host.dispatchEvent(new Event('pointerdown'));
      storeA.addBlock('affine:paragraph', { id: 'late-row' }, tasks.id);
      await nextFrame();

      expect(openRowDetail).not.toHaveBeenCalled();
    });

    test('ignores blocks that are not rows', async () => {
      const editor = mount(storeA);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.changed.next([highlight(paragraph)]);
      editor.changed.next([]);
      await nextFrame();

      expect(openRowDetail).not.toHaveBeenCalled();
    });

    test('does nothing while relations are off', async () => {
      const editor = mount(storeA, false);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.views.set(tasks.id, view);

      editor.changed.next([highlight(task)]);
      await nextFrame();

      expect(openRowDetail).not.toHaveBeenCalled();
    });

    test('stops listening once unmounted', async () => {
      const editor = mount(storeB);
      const { view, openRowDetail } = fakeDatabaseView();
      editor.changed.next([highlight('late-row')]);
      editor.watcher.unmounted();

      editor.views.set(otherTasks.id, view);
      storeB.addBlock('affine:paragraph', { id: 'late-row' }, otherTasks.id);
      editor.changed.next([highlight('late-row')]);
      await nextFrame();

      expect(openRowDetail).not.toHaveBeenCalled();
    });
  });
});
