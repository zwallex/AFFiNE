import {
  addProperty,
  countRelationLinks,
  DatabaseBlockDataSource,
  databaseBlockProperties,
  findReverseProperty,
  RELATION_I18N_EN,
  relationCandidates,
  relationT,
  resolveLinkedRows,
  retargetRelation,
  setRelationTwoWay,
  setReverseLinks,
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
import type { Store } from '@blocksuite/store';
import { Text } from '@blocksuite/store';
import {
  createAutoIncrementIdGenerator,
  TestWorkspace,
} from '@blocksuite/store/test';
import { beforeEach, describe, expect, test } from 'vitest';

import de from '../../../../../../packages/frontend/i18n/src/resources/de.json';
import en from '../../../../../../packages/frontend/i18n/src/resources/en.json';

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

const { relationColumnConfig, rollupColumnConfig, relationFilterColumnConfig } =
  databaseBlockProperties;

/** A tiny seeded PRNG, so a failing random sequence can be replayed. */
const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * Projects (A) relate to tasks (B) on the same page, configured the way the
 * property menu does it: a relation without a target, then `retargetRelation`.
 */
describe('relation column config and two-way edits (spec 0002)', () => {
  let store: Store;
  let noteId: string;
  let projects: DatabaseBlockModel;
  let tasks: DatabaseBlockModel;
  let relationId: string;
  let p1: string, p2: string, p3: string;
  let t1: string, t2: string, t3: string;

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
  const stored = (db: DatabaseBlockModel, rowId: string, columnId: string) =>
    db.props.cells[rowId]?.[columnId]?.value as string[] | undefined;
  const reverseOf = () => findReverseProperty(store, projects, relationId);
  const reverseValue = (rowId: string) =>
    new DatabaseBlockDataSource(tasks).cellValueGet(
      rowId,
      reverseOf()!.column.id
    );
  const relationValue = (rowId: string) =>
    new DatabaseBlockDataSource(projects).cellValueGet(rowId, relationId);

  beforeEach(() => {
    store = createStore();
    const rootId = store.addBlock('affine:page', { title: new Text('rel') });
    noteId = store.addBlock('affine:note', {}, rootId);
    projects = addDatabase('Projects');
    tasks = addDatabase('Tasks');
    t1 = addRow(tasks, 'Task 1');
    t2 = addRow(tasks, 'Task 2');
    t3 = addRow(tasks, 'Task 3');
    p1 = addRow(projects, 'Project 1');
    p2 = addRow(projects, 'Project 2');
    p3 = addRow(projects, 'Project 3');
    relationId = addProperty(
      projects,
      'end',
      relationColumnConfig.create('Tasks')
    );
    retargetRelation(store, projects, relationId, tasks.id);
  });

  describe('AC1 linked database candidates', () => {
    test('lists the other databases on the page, the current one marked', () => {
      const other = addDatabase('Other');
      const candidates = relationCandidates(store, projects, relationId);
      expect(candidates.map(c => c.id)).toEqual([tasks.id, other.id]);
      expect(candidates.find(c => c.selected)?.id).toBe(tasks.id);
      expect(candidates.map(c => c.title)).toEqual(['Tasks', 'Other']);
    });
  });

  describe('AC4 retargeting', () => {
    test('counts the stored links that retargeting would remove', () => {
      updateCell(projects, p1, { columnId: relationId, value: [t1, t2] });
      updateCell(projects, p2, { columnId: relationId, value: [t3] });
      expect(countRelationLinks(projects, relationId)).toBe(3);
    });

    test('clears every cell, moves the reverse, and is one undo step', () => {
      updateCell(projects, p1, { columnId: relationId, value: [t1, t2] });
      const other = addDatabase('Other');
      retargetRelation(store, projects, relationId, other.id);
      expect(stored(projects, p1, relationId)).toEqual([]);
      expect(
        tasks.props.columns.filter(c => c.type === 'relation-reverse')
      ).toHaveLength(0);
      expect(reverseOf()?.db.id).toBe(other.id);

      store.undo();
      expect(stored(projects, p1, relationId)).toEqual([t1, t2]);
      expect(reverseOf()?.db.id).toBe(tasks.id);
    });

    test('keeps two-way off when it was switched off', () => {
      setRelationTwoWay(store, projects, relationId, false);
      const other = addDatabase('Other');
      retargetRelation(store, projects, relationId, other.id);
      expect(reverseOf()).toBeUndefined();
    });
  });

  describe('AC5 rollup and filtered relation config items', () => {
    test('rollup and filtered relation offer menu items', () => {
      expect(rollupColumnConfig.renderer.menuItems).toBeTypeOf('function');
      expect(relationFilterColumnConfig.renderer.menuItems).toBeTypeOf(
        'function'
      );
      expect(relationColumnConfig.renderer.menuItems).toBeTypeOf('function');
    });
  });

  describe('AC6 two-way switch', () => {
    test('on by default: a new relation gets its reverse on the target', () => {
      const reverse = reverseOf();
      expect(reverse?.db.id).toBe(tasks.id);
      expect(reverse?.column.name).toBe('Projects');
    });

    test('off removes the reverse, on adds it back, links stay', () => {
      updateCell(projects, p1, { columnId: relationId, value: [t1] });
      setRelationTwoWay(store, projects, relationId, false);
      expect(reverseOf()).toBeUndefined();
      expect(stored(projects, p1, relationId)).toEqual([t1]);
      setRelationTwoWay(store, projects, relationId, true);
      expect(reverseValue(t1)).toEqual([p1]);
    });

    test('switching on twice adds one reverse only', () => {
      setRelationTwoWay(store, projects, relationId, true);
      setRelationTwoWay(store, projects, relationId, true);
      expect(
        tasks.props.columns.filter(c => c.type === 'relation-reverse')
      ).toHaveLength(1);
    });
  });

  describe('AC7/AC9 editing from the reverse side', () => {
    test('checking a source row stores the link on the source', () => {
      toggleReverseLink(store, tasks, reverseOf()!.column.id, t2, p1);
      expect(stored(projects, p1, relationId)).toEqual([t2]);
      expect(reverseValue(t2)).toEqual([p1]);
      toggleReverseLink(store, tasks, reverseOf()!.column.id, t2, p1);
      expect(stored(projects, p1, relationId)).toEqual([]);
      expect(reverseValue(t2)).toEqual([]);
    });

    test('nothing is stored on the reverse side', () => {
      const reverseId = reverseOf()!.column.id;
      toggleReverseLink(store, tasks, reverseId, t1, p1);
      expect(tasks.props.cells[t1]?.[reverseId]).toBeUndefined();
    });

    test('setting several source rows is one undo step', () => {
      updateCell(projects, p3, { columnId: relationId, value: [t3] });
      setReverseLinks(store, projects, relationId, t3, [p1, p2]);
      expect(stored(projects, p1, relationId)).toEqual([t3]);
      expect(stored(projects, p2, relationId)).toEqual([t3]);
      expect(stored(projects, p3, relationId)).toEqual([]);
      store.undo();
      expect(stored(projects, p1, relationId) ?? []).toEqual([]);
      expect(stored(projects, p2, relationId) ?? []).toEqual([]);
      expect(stored(projects, p3, relationId)).toEqual([t3]);
    });

    test('drops orphan ids of deleted rows while writing', () => {
      updateCell(projects, p1, { columnId: relationId, value: [t1, t2] });
      store.deleteBlock(store.getModelById(t1)!);
      setReverseLinks(store, projects, relationId, t3, [p1]);
      expect(stored(projects, p1, relationId)).toEqual([t2, t3]);
    });
  });

  describe('AC8 both sides always agree', () => {
    test('random edit sequences on both sides plus row deletion', () => {
      const random = mulberry32(2026);
      const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
      const reverseId = reverseOf()!.column.id;
      for (let step = 0; step < 150; step++) {
        const sources = projects.children.map(r => r.id);
        const targets = tasks.children.map(r => r.id);
        const roll = random();
        if (roll < 0.4 && sources.length && targets.length) {
          // Edit on A: toggle a target in a relation cell.
          const row = pick(sources);
          const current = (relationValue(row) as string[]) ?? [];
          const target = pick(targets);
          updateCell(projects, row, {
            columnId: relationId,
            value: current.includes(target)
              ? current.filter(id => id !== target)
              : [...current, target],
          });
        } else if (roll < 0.8 && sources.length && targets.length) {
          // Edit on B: toggle a source in a reverse cell.
          toggleReverseLink(
            store,
            tasks,
            reverseId,
            pick(targets),
            pick(sources)
          );
        } else if (roll < 0.86 && targets.length > 1) {
          store.deleteBlock(store.getModelById(pick(targets))!);
        } else if (roll < 0.9 && sources.length > 1) {
          store.deleteBlock(store.getModelById(pick(sources))!);
        } else if (roll < 0.95) {
          addRow(tasks, `Task ${step}`);
        } else {
          addRow(projects, `Project ${step}`);
        }

        // Same set of links, read from either side.
        const fromA = new Set<string>();
        for (const row of projects.children) {
          const linked = resolveLinkedRows(store, projects, row.id, relationId);
          for (const target of linked?.rowIds ?? []) {
            fromA.add(`${row.id}->${target}`);
          }
        }
        const fromB = new Set<string>();
        for (const row of tasks.children) {
          for (const source of (reverseValue(row.id) as string[]) ?? []) {
            fromB.add(`${source}->${row.id}`);
          }
        }
        expect([...fromB].sort()).toEqual([...fromA].sort());
      }
    });
  });

  describe('AC10 deleting either side', () => {
    test('deleting the reverse keeps the relation and its links', () => {
      updateCell(projects, p1, { columnId: relationId, value: [t1] });
      new DatabaseBlockDataSource(tasks).propertyDelete(reverseOf()!.column.id);
      expect(reverseOf()).toBeUndefined();
      expect(
        resolveLinkedRows(store, projects, p1, relationId)?.rowIds
      ).toEqual([t1]);
    });
  });

  describe('AC12 flag off', () => {
    test('editing from the reverse side works with the flag off', () => {
      expect(
        store.get(FeatureFlagService).getFlag('enable_database_relation')
      ).toBe(false);
      toggleReverseLink(store, tasks, reverseOf()!.column.id, t1, p2);
      expect(stored(projects, p2, relationId)).toEqual([t1]);
    });
  });

  describe('AC14 translations', () => {
    const resources: Record<string, Record<string, string>> = { en, de };
    const resource = (lang: string) => resources[lang];

    test('every relation key exists in en.json with the same text', () => {
      const en = resource('en');
      for (const [key, text] of Object.entries(RELATION_I18N_EN)) {
        expect(en[key], key).toBe(text);
      }
    });

    test('every relation key is translated in de.json', () => {
      const de = resource('de');
      for (const key of Object.keys(RELATION_I18N_EN)) {
        expect(de[key], key).toBeTruthy();
      }
    });

    test('the experimental flag has English and German texts', () => {
      const prefix =
        'com.affine.settings.workspace.experimental-features.enable-database-relation';
      for (const lang of ['en', 'de']) {
        expect(resource(lang)[`${prefix}.name`]).toBeTruthy();
        expect(resource(lang)[`${prefix}.description`]).toBeTruthy();
      }
    });

    test('falls back to English and fills in parameters', () => {
      const t = relationT(undefined);
      expect(
        t('com.affine.database.relation.show-on', { database: 'Tasks' })
      ).toBe('Show on Tasks');
    });
  });
});
