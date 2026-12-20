import type { MenuConfig } from '@blocksuite/affine-components/context-menu';
import type { Property } from '@blocksuite/data-view';

import { DataSourceOfKey } from '../../context/database-model.js';
import {
  choiceSubMenu,
  relationMenuContext,
  throughRelationMenuItems,
} from '../relation/menu-utils.js';
import { linkedDatabaseOf } from '../relation/resolve.js';
import {
  COUNT_ALL,
  type RollupPropertyData,
  rollupStatistic,
  rollupStatistics,
} from './compute.js';

/**
 * The rollup's settings in its property menu: which relation to walk, which
 * property of the linked rows to read, which statistic to calculate and how
 * to show it.
 */
export const rollupMenuItems = (
  property: Property<unknown, unknown, Partial<RollupPropertyData>>
): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  const dataSourceOf = property.view.serviceGet(DataSourceOfKey);
  if (!ctx || !dataSourceOf || property.readonly$.value) return [];
  const { db, t } = ctx;
  const data = property.data$.value;
  const notSetText = t('com.affine.database.relation.linked-database.not-set');
  const update = (patch: Partial<RollupPropertyData>) =>
    property.dataUpdate(current => ({ ...current, ...patch }));
  const statisticsOf = (next: Partial<RollupPropertyData>) => {
    const target = linkedDatabaseOf(db, next.relationPropertyId);
    return rollupStatistics(
      target && dataSourceOf(target),
      next.targetPropertyId
    );
  };

  return [
    ...throughRelationMenuItems(ctx, {
      data,
      propertyName: t('com.affine.database.relation.rollup.property'),
      update: patch => {
        // A statistic of the old property's type may not apply to the new
        // one; counting the linked rows always does.
        const applies = statisticsOf({ ...data, ...patch }).some(
          s => s.type === rollupStatistic(data.calc)
        );
        update(applies ? patch : { ...patch, calc: COUNT_ALL });
      },
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.rollup.calculate'),
      current: rollupStatistic(data.calc),
      options: statisticsOf(data).map(s => ({
        id: s.type,
        name: s.menuName ?? s.type,
      })),
      notSetText,
      onSelect: id => update({ calc: id }),
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.rollup.show-as'),
      current: data.display ?? 'number',
      options: [
        {
          id: 'number',
          name: t('com.affine.database.relation.rollup.show-as.number'),
        },
        {
          id: 'bar',
          name: t('com.affine.database.relation.rollup.show-as.bar'),
        },
      ],
      notSetText,
      onSelect: id => update({ display: id }),
    }),
  ];
};
