import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import { NotificationProvider } from '@blocksuite/affine-shared/services';
import type { Property } from '@blocksuite/data-view';
import { html, type TemplateResult } from 'lit';

import {
  canWriteDatabase,
  type DatabaseRef,
  resolveDatabase,
  whenLoaded,
} from './database-ref.js';
import {
  countRelationLinks,
  retargetRelation,
  setRelationTwoWay,
} from './edit.js';
import { type PropertyDependant, reverseDependants } from './lifecycle.js';
import { linkedDatabaseSubMenu } from './linked-database-menu.js';
import {
  postfixText,
  type RelationMenuContext,
  relationMenuContext,
} from './menu-utils.js';
import {
  findReverseProperty,
  linkedDatabaseOf,
  linkedDatabaseRef,
} from './resolve.js';

/** How long choosing a database waits for docs that are still loading. */
const RETARGET_TIMEOUT_MS = 15_000;

/**
 * The latest database choice per relation that still waits for docs or the
 * user. A newer choice replaces it, so an older one that finishes waiting
 * later does not win.
 */
const pendingRetargets = new WeakMap<DatabaseBlockModel, Map<string, symbol>>();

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
  const untitled = t('com.affine.database.relation.untitled');
  const notification = ctx.std.getOptional(NotificationProvider);

  // Choosing a database whose doc, or the old target's, is still loading
  // waits for it first: only then are the links and the reverse that would
  // be removed known, so the confirmation can list them.
  const retarget = async (target: DatabaseRef) => {
    const token = Symbol();
    let pending = pendingRetargets.get(db);
    if (!pending) {
      pending = new Map();
      pendingRetargets.set(db, pending);
    }
    pending.set(property.id, token);
    const stale = () => pending.get(property.id) !== token;
    const refs = [linkedDatabaseRef(db, property.id), target];
    const loading = refs.some(
      ref => ref && resolveDatabase(db.store, ref).status === 'loading'
    );
    if (loading) {
      notification?.toast(t('com.affine.database.relation.loading'));
      const loaded = await whenLoaded(db.store, refs, RETARGET_TIMEOUT_MS);
      if (stale()) return;
      if (!loaded) {
        notification?.toast(t('com.affine.database.relation.not-available'));
        return;
      }
    }
    if (!(await confirmRetarget(ctx, property.id)) || stale()) return;
    retargetRelation(db, property.id, target);
  };

  const items: MenuConfig[] = [
    linkedDatabaseSubMenu(ctx, property.id, target => {
      retarget(target).catch(console.error);
    }),
  ];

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
