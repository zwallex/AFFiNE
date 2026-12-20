import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type { Property } from '@blocksuite/data-view';
import { html } from 'lit';

import { DataSourceOfKey } from '../../context/database-model.js';
import type { DatabaseI18nKey } from '../../i18n.js';
import { relationMenuPostfixStyle } from '../relation/cell-renderer-css.js';
import {
  choiceSubMenu,
  relationMenuContext,
  throughRelationMenuItems,
} from '../relation/menu-utils.js';
import { linkedDatabaseOf } from '../relation/resolve.js';
import { relationFilterFunctions, relationFilterName } from './compute.js';
import type { RelationFilterPropertyData } from './define.js';

/**
 * Translated labels of the view filters that read as words; the rest, such
 * as `≥`, keep their symbol.
 */
const CONDITION_LABEL_KEYS: Partial<Record<string, DatabaseI18nKey>> = {
  isChecked: 'com.affine.database.relation.filter.condition.isChecked',
  isUnchecked: 'com.affine.database.relation.filter.condition.isUnchecked',
  isEmpty: 'com.affine.database.relation.filter.condition.isEmpty',
  isNotEmpty: 'com.affine.database.relation.filter.condition.isNotEmpty',
};

/**
 * The filtered relation's settings in its property menu: which relation to
 * walk, which property of the linked rows to test, and the view filter to
 * test it with, plus its number when it takes one.
 */
export const relationFilterMenuItems = (
  property: Property<unknown, unknown, Partial<RelationFilterPropertyData>>
): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  const dataSourceOf = property.view.serviceGet(DataSourceOfKey);
  if (!ctx || !dataSourceOf || property.readonly$.value) return [];
  const { db, t } = ctx;
  const data = property.data$.value;
  const notSetText = t('com.affine.database.relation.linked-database.not-set');
  const update = (patch: Partial<RelationFilterPropertyData>) =>
    property.dataUpdate(current => ({ ...current, ...patch }));
  const sourceOf = (next: Partial<RelationFilterPropertyData>) => {
    const target = linkedDatabaseOf(db, next.relationPropertyId);
    return target && dataSourceOf(target);
  };
  const functionsOf = (next: Partial<RelationFilterPropertyData>) =>
    relationFilterFunctions(sourceOf(next), next.targetPropertyId);
  const functions = functionsOf(data);
  const current = relationFilterName(
    data.condition,
    data.targetPropertyId
      ? sourceOf(data)?.propertyDataTypeGet(data.targetPropertyId)
      : undefined
  );
  const takesNumber = !!functions.find(f => f.name === current)?.args.length;

  const items: MenuConfig[] = [
    ...throughRelationMenuItems(ctx, {
      data,
      propertyName: t('com.affine.database.relation.filter.property'),
      update: patch => {
        // A filter for the old property's type may not apply to the new one;
        // fall back to one that does, preferring one without a number, which
        // would otherwise default to a value that may hide every row.
        const next = functionsOf({ ...data, ...patch });
        const applies = next.some(f => f.name === current);
        const fallback = (next.find(f => f.args.length === 0) ?? next[0])?.name;
        update(
          applies || !fallback ? patch : { ...patch, condition: fallback }
        );
      },
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.filter.condition'),
      current: current ?? '',
      options: functions.map(f => {
        const key = CONDITION_LABEL_KEYS[f.name];
        return { id: f.name, name: key ? t(key) : f.label };
      }),
      notSetText,
      onSelect: id => update({ condition: id }),
    }),
  ];
  if (takesNumber) {
    items.push(
      menu.input({
        prefix: html`<span class="${relationMenuPostfixStyle}"
          >${t('com.affine.database.relation.filter.value')}</span
        >`,
        placeholder: t('com.affine.database.relation.filter.value'),
        initialValue: String(data.threshold ?? ''),
        // Enter and Escape blur the input too, so this is the one place the
        // value is written. Text that is not a number keeps the old value.
        onBlur: text => {
          const threshold = Number(text);
          const valid = text.trim() !== '' && Number.isFinite(threshold);
          if (valid && threshold !== data.threshold) update({ threshold });
        },
      })
    );
  }
  return items;
};
