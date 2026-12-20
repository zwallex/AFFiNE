import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import { NotificationProvider } from '@blocksuite/affine-shared/services';
import type { Property } from '@blocksuite/data-view';

import {
  countRelationLinks,
  relationCandidates,
  retargetRelation,
  setRelationTwoWay,
} from './edit.js';
import {
  choiceSubMenu,
  type RelationMenuContext,
  relationMenuContext,
} from './menu-utils.js';
import { findReverseProperty } from './resolve.js';

/** Asks before a retarget throws links away; nothing to ask without links. */
const confirmRetarget = async (
  ctx: RelationMenuContext,
  links: number
): Promise<boolean> => {
  if (links === 0) return true;
  const { t } = ctx;
  const message =
    links === 1
      ? t('com.affine.database.relation.retarget.message-one')
      : t('com.affine.database.relation.retarget.message-many', {
          count: links,
        });
  const notification = ctx.std.getOptional(NotificationProvider);
  if (notification) {
    return notification.confirm({
      title: t('com.affine.database.relation.retarget.title'),
      message,
      confirmText: t('com.affine.database.relation.retarget.confirm'),
      cancelText: t('com.affine.database.relation.retarget.cancel'),
    });
  }
  return globalThis.confirm?.(message) ?? true;
};

/**
 * The relation's own settings in its property menu: which database it links
 * to, and whether the link also shows on that database.
 */
export const relationMenuItems = (property: Property): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  if (!ctx || property.readonly$.value) return [];
  const { store, db, t } = ctx;
  const candidates = relationCandidates(store, db, property.id);
  const target = candidates.find(c => c.selected);
  const untitled = t('com.affine.database.relation.untitled');

  const items: MenuConfig[] = [
    choiceSubMenu({
      name: t('com.affine.database.relation.linked-database'),
      current: target?.id ?? '',
      options: candidates.map(c => ({ id: c.id, name: c.title || untitled })),
      emptyText: t('com.affine.database.relation.linked-database.none'),
      notSetText: t('com.affine.database.relation.linked-database.not-set'),
      onSelect: id => {
        const links = countRelationLinks(db, property.id);
        confirmRetarget(ctx, links)
          .then(ok => {
            if (ok) retargetRelation(store, db, property.id, id);
          })
          .catch(console.error);
      },
    }),
  ];

  if (target) {
    const on = !!findReverseProperty(db, property.id);
    items.push(
      menu.toggleSwitch({
        name: t('com.affine.database.relation.show-on', {
          database: target.title || untitled,
        }),
        on,
        // Toggle from the stored state: the switch and a click on the row
        // both land here, with different arguments.
        onChange: () =>
          setRelationTwoWay(
            store,
            db,
            property.id,
            !findReverseProperty(db, property.id)
          ),
      })
    );
  }
  return items;
};
