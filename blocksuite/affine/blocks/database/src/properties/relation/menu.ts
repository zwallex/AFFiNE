import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import { NotificationProvider } from '@blocksuite/affine-shared/services';
import type { Property } from '@blocksuite/data-view';
import { html, type TemplateResult } from 'lit';

import { canWriteDatabase } from './database-ref.js';
import {
  countRelationLinks,
  relationCandidates,
  retargetRelation,
  setRelationTwoWay,
} from './edit.js';
import { type PropertyDependant, reverseDependants } from './lifecycle.js';
import {
  choiceSubMenu,
  postfixText,
  type RelationMenuContext,
  relationMenuContext,
} from './menu-utils.js';
import { findReverseProperty, linkedDatabaseOf } from './resolve.js';

const VIEW_DEPENDANT_KEYS = {
  filter: 'com.affine.database.relation.dependant.filter',
  sort: 'com.affine.database.relation.dependant.sort',
  group: 'com.affine.database.relation.dependant.group',
} as const;

/** One line per thing that stops working, e.g. "Done % in Projects". */
const describeDependant = (
  ctx: RelationMenuContext,
  dependant: PropertyDependant
): string => {
  const { t } = ctx;
  if (dependant.kind === 'property') {
    return t('com.affine.database.relation.dependant.property', {
      name: dependant.name,
      database:
        dependant.database || t('com.affine.database.relation.untitled'),
    });
  }
  return t(VIEW_DEPENDANT_KEYS[dependant.kind], { view: dependant.view });
};

/**
 * Asks the user to confirm a change that removes something. Without a
 * notification service there is no way to ask, so nothing is removed.
 */
const confirmRemoval = async (
  ctx: RelationMenuContext,
  texts: { title: string; message: TemplateResult; confirm: string }
): Promise<boolean> => {
  const notification = ctx.std.getOptional(NotificationProvider);
  if (!notification) return false;
  return notification.confirm({
    title: texts.title,
    message: texts.message,
    confirmText: texts.confirm,
    cancelText: ctx.t('com.affine.database.relation.cancel'),
  });
};

/** What turning the reverse off or moving it would break, one line each. */
const reverseLoss = (
  ctx: RelationMenuContext,
  propertyId: string
): string[] => {
  const { database, dependants } = reverseDependants(ctx.db, propertyId);
  if (dependants.length === 0) return [];
  return [
    ctx.t('com.affine.database.relation.dependants', {
      database:
        database.props.title$.value.toString() ||
        ctx.t('com.affine.database.relation.untitled'),
    }),
    ...dependants.map(d => describeDependant(ctx, d)),
  ];
};

const lines = (texts: string[]) =>
  html`${texts.map(text => html`<div>${text}</div>`)}`;

/**
 * Asks before a retarget throws links away or removes a reverse that other
 * properties or views use; nothing to ask when neither happens.
 */
const confirmRetarget = (
  ctx: RelationMenuContext,
  propertyId: string
): Promise<boolean> => {
  const { t, db } = ctx;
  const links = countRelationLinks(db, propertyId);
  const parts = [
    ...(links === 0
      ? []
      : [
          links === 1
            ? t('com.affine.database.relation.retarget.message-one')
            : t('com.affine.database.relation.retarget.message-many', {
                count: links,
              }),
        ]),
    ...reverseLoss(ctx, propertyId),
  ];
  if (parts.length === 0) return Promise.resolve(true);
  return confirmRemoval(ctx, {
    title: t('com.affine.database.relation.retarget.title'),
    message: lines(parts),
    confirm: t('com.affine.database.relation.retarget.confirm'),
  });
};

/** Asks before hiding a reverse that other properties or views use. */
const confirmTwoWayOff = (
  ctx: RelationMenuContext,
  loss: string[],
  database: string
): Promise<boolean> =>
  confirmRemoval(ctx, {
    title: ctx.t('com.affine.database.relation.two-way-off.title', {
      database,
    }),
    message: lines(loss),
    confirm: ctx.t('com.affine.database.relation.two-way-off.confirm'),
  });

/**
 * The relation's own settings in its property menu: which database it links
 * to, and whether the link also shows on that database.
 */
export const relationMenuItems = (property: Property): MenuConfig[] => {
  const ctx = relationMenuContext(property);
  if (!ctx || property.readonly$.value) return [];
  const { db, t } = ctx;
  const candidates = relationCandidates(db, property.id);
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
        confirmRetarget(ctx, property.id)
          .then(ok => {
            if (ok) {
              retargetRelation(db, property.id, {
                docId: db.store.id,
                databaseId: id,
              });
            }
          })
          .catch(console.error);
      },
    }),
  ];

  // Read from the relation, not the candidates: those are on this page only.
  const targetDb = linkedDatabaseOf(db, property.id);
  const database = targetDb?.props.title$.value.toString() || untitled;
  if (targetDb && !canWriteDatabase(targetDb)) {
    // The reverse would live in a doc this user cannot change.
    items.push(
      menu.action({
        name: t('com.affine.database.relation.show-on', { database }),
        postfix: postfixText(t('com.affine.database.relation.read-only')),
        select: () => false,
      })
    );
  } else if (targetDb) {
    // Wrapped to reach the open menu: it closes before asking, so a cancelled
    // switch never stays drawn in the state the user just refused.
    items.push(current =>
      menu.toggleSwitch({
        name: t('com.affine.database.relation.show-on', { database }),
        on: !!findReverseProperty(db, property.id),
        // Toggle from the stored state: the switch and a click on the row
        // both land here, with different arguments.
        onChange: () => {
          if (!findReverseProperty(db, property.id)) {
            setRelationTwoWay(db, property.id, true);
            return;
          }
          const loss = reverseLoss(ctx, property.id);
          if (loss.length === 0) {
            setRelationTwoWay(db, property.id, false);
            return;
          }
          current.close();
          confirmTwoWayOff(ctx, loss, database)
            .then(ok => {
              if (ok) setRelationTwoWay(db, property.id, false);
            })
            .catch(console.error);
        },
      })(current)
    );
  }
  return items;
};
