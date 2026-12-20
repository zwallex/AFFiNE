import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { Property } from '@blocksuite/data-view';
import type { BlockStdScope } from '@blocksuite/std';
import { html } from 'lit';

import { DatabaseBlockModelKey } from '../../context/database-model.js';
import { EditorHostKey } from '../../context/host-context.js';
import { type DatabaseT, databaseT } from '../../i18n.js';
import { relationMenuPostfixStyle } from './cell-renderer-css.js';
import { RELATION_TYPE, REVERSE_RELATION_TYPE } from './data.js';
import { linkedDatabaseOf } from './resolve.js';

/** What a property menu of the relation feature works on. */
export type RelationMenuContext = {
  std: BlockStdScope;
  db: DatabaseBlockModel;
  t: DatabaseT;
};

export const relationMenuContext = (
  property: Property
): RelationMenuContext | undefined => {
  const std = property.view.serviceGet(EditorHostKey)?.std;
  const db = property.view.serviceGet(DatabaseBlockModelKey);
  if (!std || !db) return undefined;
  return { std, db, t: databaseT(std) };
};

/** The relation and reverse relation properties a rollup or filter can walk. */
export const relationPropertiesOf = (db: DatabaseBlockModel) =>
  db.props.columns$.value
    .filter(c => c.type === RELATION_TYPE || c.type === REVERSE_RELATION_TYPE)
    .map(c => ({ id: c.id, name: c.name }));

/** A short text at the end of a menu item, such as its current value. */
export const postfixText = (text: string) =>
  html`<div class="${relationMenuPostfixStyle}">${text}</div>`;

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

/** Column data of a property that reads linked rows through a relation. */
export type ThroughRelationData = {
  relationPropertyId: string;
  targetPropertyId: string;
};

/**
 * The two settings every property that reads linked rows shares: which
 * relation to walk, and which property of the linked rows to read
 * (`propertyName` labels that one). Switching to a relation that lands in a
 * database without the chosen property clears it, since a property of the old
 * database would silently read as empty on every row.
 */
export const throughRelationMenuItems = (
  { db, t }: RelationMenuContext,
  config: {
    data: Partial<ThroughRelationData>;
    propertyName: string;
    update: (patch: Partial<ThroughRelationData>) => void;
  }
): MenuConfig[] => {
  const { data, update } = config;
  const notSetText = t('com.affine.database.relation.linked-database.not-set');
  const untitled = t('com.affine.database.relation.untitled');
  const target = linkedDatabaseOf(db, data.relationPropertyId);
  return [
    choiceSubMenu({
      name: t('com.affine.database.relation.through-relation'),
      current: data.relationPropertyId ?? '',
      options: relationPropertiesOf(db).map(o => ({
        id: o.id,
        name: o.name || untitled,
      })),
      emptyText: t('com.affine.database.relation.add-relation-first'),
      notSetText,
      onSelect: id => {
        const keep = linkedDatabaseOf(db, id)?.props.columns$.value.some(
          c => c.id === data.targetPropertyId
        );
        update({
          relationPropertyId: id,
          ...(keep ? {} : { targetPropertyId: '' }),
        });
      },
    }),
    choiceSubMenu({
      name: config.propertyName,
      current: data.targetPropertyId ?? '',
      options: (target?.props.columns$.value ?? []).map(c => ({
        id: c.id,
        name: c.name || untitled,
      })),
      notSetText,
      onSelect: id => update({ targetPropertyId: id }),
    }),
  ];
};
