import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type { Property } from '@blocksuite/data-view';
import { html } from 'lit';

import {
  choiceSubMenu,
  relationMenuContext,
  throughRelationMenuItems,
} from '../relation/menu-utils.js';
import {
  RELATION_CONDITIONS,
  type RelationFilterPropertyData,
} from './define.js';

/**
 * The filtered relation's settings in its property menu: which relation to
 * walk, which property of the linked rows to test, and the condition.
 */
export const relationFilterMenuItems = (
  property: Property<unknown, unknown, Partial<RelationFilterPropertyData>>
): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  if (!ctx || property.readonly$.value) return [];
  const { t } = ctx;
  const data = property.data$.value;
  const notSetText = t('com.affine.database.relation.linked-database.not-set');
  const update = (patch: Partial<RelationFilterPropertyData>) =>
    property.dataUpdate(current => ({ ...current, ...patch }));
  const numeric = data.condition === 'gte' || data.condition === 'lt';

  const items: MenuConfig[] = [
    ...throughRelationMenuItems(ctx, {
      data,
      propertyName: t('com.affine.database.relation.filter.property'),
      update,
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.filter.condition'),
      current: data.condition ?? '',
      options: RELATION_CONDITIONS.map(condition => ({
        id: condition,
        name: t(`com.affine.database.relation.filter.condition.${condition}`),
      })),
      notSetText,
      onSelect: id => update({ condition: id }),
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
