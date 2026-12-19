import type { MenuConfig } from '@blocksuite/affine-components/context-menu';
import type { Property } from '@blocksuite/data-view';

import {
  choiceSubMenu,
  linkedDatabaseOf,
  relationMenuContext,
  relationPropertiesOf,
} from '../relation/menu-utils.js';
import { ROLLUP_CALCS, type RollupPropertyData } from './compute.js';

/**
 * The rollup's settings in its property menu: which relation to walk, which
 * property of the linked rows to read, how to aggregate and how to show it.
 */
export const rollupMenuItems = (property: Property): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  if (!ctx || property.readonly$.value) return [];
  const { store, db, t } = ctx;
  const data = property.data$.value as Partial<RollupPropertyData>;
  const notSetText = t('com.affine.database.relation.linked-database.not-set');
  const untitled = t('com.affine.database.relation.untitled');
  const update = (patch: Partial<RollupPropertyData>) =>
    property.dataUpdate(current => ({ ...current, ...patch }));
  const target = linkedDatabaseOf(store, db, data.relationPropertyId);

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
        // The rolled-up property belongs to the old relation's database. If
        // the new one lands somewhere without it, it would quietly read 0.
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
      name: t('com.affine.database.relation.rollup.property'),
      current: data.targetPropertyId ?? '',
      options: (target?.props.columns$.value ?? []).map(c => ({
        id: c.id,
        name: c.name || untitled,
      })),
      notSetText,
      onSelect: id => update({ targetPropertyId: id }),
    }),
    choiceSubMenu({
      name: t('com.affine.database.relation.rollup.calculate'),
      current: data.calc ?? '',
      options: ROLLUP_CALCS.map(calc => ({
        id: calc,
        name: t(`com.affine.database.relation.rollup.calc.${calc}`),
      })),
      notSetText,
      onSelect: id => update({ calc: id as RollupPropertyData['calc'] }),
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
      onSelect: id => update({ display: id as RollupPropertyData['display'] }),
    }),
  ];
};
