import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type { Property } from '@blocksuite/data-view';
import { html } from 'lit';

import {
  choiceSubMenu,
  linkedDatabaseOf,
  relationMenuContext,
  relationPropertiesOf,
} from '../relation/menu-utils.js';
import {
  RELATION_CONDITIONS,
  type RelationFilterPropertyData,
} from './define.js';

/**
 * The filtered relation's settings in its property menu: which relation to
 * walk, which property of the linked rows to test, and the condition.
 */
export const relationFilterMenuItems = (property: Property): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  if (!ctx || property.readonly$.value) return [];
  const { store, db, t } = ctx;
  const data = property.data$.value as Partial<RelationFilterPropertyData>;
  const notSetText = t('com.affine.database.relation.linked-database.not-set');
  const untitled = t('com.affine.database.relation.untitled');
  const update = (patch: Partial<RelationFilterPropertyData>) =>
    property.dataUpdate(current => ({ ...current, ...patch }));
  const target = linkedDatabaseOf(store, db, data.relationPropertyId);
  const numeric = data.condition === 'gte' || data.condition === 'lt';

  const items: MenuConfig[] = [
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
        // Left in place, a property of the old database reads as empty on
        // every row, so `empty` and `unchecked` would pass untested rows.
        const next = linkedDatabaseOf(store, db, id);
        const keep = next?.props.columns$.value.some(
          c => c.id === data.targetPropertyId
        );
        update({
          relationPropertyId: id,
          ...(keep ? {} : { targetPropertyId: '' }),
        });
      },
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.filter.property'),
      current: data.targetPropertyId ?? '',
      options: (target?.props.columns$.value ?? []).map(c => ({
        id: c.id,
        name: c.name || untitled,
      })),
      notSetText,
      onSelect: id => update({ targetPropertyId: id }),
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.filter.condition'),
      current: data.condition ?? '',
      options: RELATION_CONDITIONS.map(condition => ({
        id: condition,
        name: t(`com.affine.database.relation.filter.condition.${condition}`),
      })),
      notSetText,
      onSelect: id =>
        update({ condition: id as RelationFilterPropertyData['condition'] }),
    }),
  ];
  if (numeric) {
    items.push(
      menu.input({
        prefix: html`<span style="color: var(--affine-text-secondary-color)"
          >${t('com.affine.database.relation.filter.value')}</span
        >`,
        placeholder: t('com.affine.database.relation.filter.value'),
        initialValue: String(data.threshold ?? 100),
        onComplete: value => update({ threshold: Number(value) || 0 }),
        onBlur: value => update({ threshold: Number(value) || 0 }),
      })
    );
  }
  return items;
};
