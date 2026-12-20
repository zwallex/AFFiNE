import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { Property } from '@blocksuite/data-view';
import type { BlockStdScope } from '@blocksuite/std';
import type { Store } from '@blocksuite/store';
import { html } from 'lit';

import { EditorHostKey } from '../../context/host-context.js';
import {
  getColumn,
  getDatabase,
  getDatabases,
} from '../../utils/database-lookup.js';
import { type RelationT, relationT } from './i18n.js';
import {
  RELATION_TYPE,
  type RelationPropertyData,
  REVERSE_RELATION_TYPE,
  type ReverseRelationPropertyData,
} from './resolve.js';

/** What a property menu of the relation feature works on. */
export type RelationMenuContext = {
  std: BlockStdScope;
  store: Store;
  db: DatabaseBlockModel;
  t: RelationT;
};

export const relationMenuContext = (
  property: Property
): RelationMenuContext | undefined => {
  const std = property.view.serviceGet(EditorHostKey)?.std;
  if (!std) return undefined;
  const store = std.store;
  // Property ids are unique ids, so the database holding one is unambiguous.
  const db = getDatabases(store).find(candidate =>
    candidate.props.columns$.value.some(column => column.id === property.id)
  );
  if (!db) return undefined;
  return { std, store, db, t: relationT(std) };
};

/** The relation and reverse relation properties a rollup or filter can walk. */
export const relationPropertiesOf = (db: DatabaseBlockModel) =>
  db.props.columns$.value
    .filter(c => c.type === RELATION_TYPE || c.type === REVERSE_RELATION_TYPE)
    .map(c => ({ id: c.id, name: c.name }));

/** The database a relation (or reverse relation) property lands in. */
export const linkedDatabaseOf = (
  store: Store,
  db: DatabaseBlockModel,
  relationPropertyId: string | undefined
): DatabaseBlockModel | undefined => {
  if (!relationPropertyId) return undefined;
  const column = getColumn(db, relationPropertyId);
  if (column?.type === RELATION_TYPE) {
    return getDatabase(
      store,
      (column.data as Partial<RelationPropertyData>).targetDatabaseId
    );
  }
  if (column?.type === REVERSE_RELATION_TYPE) {
    return getDatabase(
      store,
      (column.data as Partial<ReverseRelationPropertyData>).sourceDatabaseId
    );
  }
  return undefined;
};

const postfixText = (text: string) =>
  html`<div
    style="color: var(--affine-text-secondary-color); font-size: 14px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
  >
    ${text}
  </div>`;

/**
 * One setting as a submenu: its name, the current choice beside it, and the
 * choices inside. An empty list shows `emptyText` instead.
 */
export const choiceSubMenu = <Id extends string>(config: {
  name: string;
  current: string;
  options: { id: Id; name: string }[];
  onSelect: (id: Id) => void;
  emptyText?: string;
  notSetText: string;
}): MenuConfig => {
  const selected = config.options.find(o => o.id === config.current);
  return menu.subMenu({
    name: config.name,
    postfix: postfixText(selected?.name ?? config.notSetText),
    options: {
      items: [
        menu.group({
          items:
            config.options.length === 0 && config.emptyText
              ? [
                  menu.action({
                    name: config.emptyText,
                    select: () => false,
                  }),
                ]
              : config.options.map(option =>
                  menu.action({
                    name: option.name,
                    isSelected: option.id === config.current,
                    select: () => {
                      if (option.id !== config.current) {
                        config.onSelect(option.id);
                      }
                    },
                  })
                ),
        }),
      ],
    },
  });
};
