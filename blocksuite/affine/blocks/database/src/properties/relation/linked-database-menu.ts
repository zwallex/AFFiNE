import {
  menu,
  type MenuConfig,
} from '@blocksuite/affine-components/context-menu';
import type {
  LinkedDatabaseCandidate,
  LinkedDatabaseService,
} from '@blocksuite/affine-shared/services';
import { signal } from '@preact/signals-core';
import { html } from 'lit';

import {
  relationEmptyStyle,
  relationMenuDocTitleStyle,
  relationMenuHintStyle,
} from './cell-renderer-css.js';
import {
  type DatabaseRef,
  isSameDatabase,
  linkedDatabaseService,
  resolveDatabase,
} from './database-ref.js';
import { relationCandidates } from './edit.js';
import { postfixText, type RelationMenuContext } from './menu-utils.js';
import { linkedDatabaseRef } from './resolve.js';

/** How long typing pauses before the workspace is searched. */
const SEARCH_DELAY_MS = 200;

/** Most databases of other docs listed at once. */
const RESULT_LIMIT = 20;

/**
 * Databases of other docs matching what is typed in a menu. Each new query
 * cancels the one before; typing is debounced, the empty query that lists
 * recent docs when the menu opens is not.
 */
class LinkedDatabaseSearch {
  /** Matches of the last finished search, without databases of `ownDocId`. */
  readonly results$ = signal<LinkedDatabaseCandidate[]>([]);

  private query: string | undefined;

  private timer: ReturnType<typeof setTimeout> | undefined;

  private controller: AbortController | undefined;

  constructor(
    private readonly service: LinkedDatabaseService,
    private readonly ownDocId: string
  ) {}

  /**
   * Searches for `query` unless that is the current query. Safe to call while
   * rendering: results arrive later, never during this call.
   */
  request(query: string) {
    const text = query.trim();
    if (text === this.query) return;
    this.query = text;
    this.cancel();
    const controller = new AbortController();
    this.controller = controller;
    this.timer = setTimeout(
      () => {
        this.service
          .searchDatabases(text, controller.signal)
          .then(found => {
            if (controller.signal.aborted) return;
            this.results$.value = found
              .filter(candidate => candidate.docId !== this.ownDocId)
              .slice(0, RESULT_LIMIT);
          })
          .catch(error => {
            if (!controller.signal.aborted) console.error(error);
          });
      },
      text ? SEARCH_DELAY_MS : 0
    );
  }

  /** Stops the running search; the next `request` searches again. */
  reset() {
    this.cancel();
    this.query = undefined;
  }

  private cancel() {
    clearTimeout(this.timer);
    this.controller?.abort();
  }
}

type Choice = { ref: DatabaseRef; name: string; docTitle?: string };

/**
 * What the closed submenu shows as the relation's target: the database name,
 * with its doc title for a database of another doc, or why it cannot be read.
 */
const targetLabel = (
  { db, t }: RelationMenuContext,
  target: DatabaseRef | undefined
): string => {
  if (!target) return t('com.affine.database.relation.linked-database.not-set');
  const resolved = resolveDatabase(db.store, target);
  if (resolved.status === 'loading') {
    return t('com.affine.database.relation.loading');
  }
  if (resolved.status === 'missing') {
    return t('com.affine.database.relation.not-available');
  }
  const untitled = t('com.affine.database.relation.untitled');
  const database = resolved.db.props.title$.value.toString() || untitled;
  if (target.docId === db.store.id) return database;
  const doc =
    db.store.workspace.meta.getDocMeta(target.docId)?.title || untitled;
  return t('com.affine.database.relation.linked-database.in-doc', {
    database,
    doc,
  });
};

/**
 * The "Linked database" submenu of a relation: a search over the databases
 * of the workspace, those on this page first, the current one marked.
 * `onSelect` gets the database the user picked, never the current one.
 */
export const linkedDatabaseSubMenu = (
  ctx: RelationMenuContext,
  propertyId: string,
  onSelect: (target: DatabaseRef) => void
): MenuConfig => {
  const { db, t } = ctx;
  const service = linkedDatabaseService(db.store.workspace);
  const search = new LinkedDatabaseSearch(service, db.store.id);
  const current = linkedDatabaseRef(db, propertyId);
  const untitled = t('com.affine.database.relation.untitled');
  const onPage: Choice[] = relationCandidates(db, propertyId).map(c => ({
    ref: { docId: db.store.id, databaseId: c.id },
    name: c.title || untitled,
  }));

  const choiceItem = ({ ref, name, docTitle }: Choice): MenuConfig => {
    const selected = isSameDatabase(ref, current);
    return menu.action({
      // The menu filters items by name, so a doc title match keeps them.
      name: docTitle === undefined ? name : `${name} ${docTitle}`,
      label: () => html`${name}`,
      info:
        docTitle === undefined
          ? undefined
          : html`<span class="${relationMenuDocTitleStyle}"
              >${docTitle || untitled}</span
            >`,
      isSelected: selected,
      select: () => {
        if (!selected) onSelect(ref);
      },
    });
  };

  return menu.subMenu({
    name: t('com.affine.database.relation.linked-database'),
    postfix: postfixText(targetLabel(ctx, current)),
    options: {
      search: {
        placeholder: t('com.affine.database.relation.linked-database.search'),
      },
      onClose: () => search.reset(),
      items: [
        menu.dynamic(() => {
          const elsewhere: Choice[] = search.results$.value.map(c => ({
            ref: { docId: c.docId, databaseId: c.databaseId },
            name: c.databaseName || untitled,
            docTitle: c.docTitle,
          }));
          return [...onPage, ...elsewhere].map(choiceItem);
        }),
        menuInstance => {
          search.request(menuInstance.searchName$.value);
          if (service.indexing$.value) {
            return html`<div class="${relationMenuHintStyle}">
              ${t('com.affine.database.relation.linked-database.indexing')}
            </div>`;
          }
          if (
            onPage.length === 0 &&
            search.results$.value.length === 0 &&
            !menuInstance.searchName$.value
          ) {
            return html`<div class="${relationMenuHintStyle}">
              <span class="${relationEmptyStyle}"
                >${t('com.affine.database.relation.linked-database.none')}</span
              >
            </div>`;
          }
          return undefined;
        },
      ],
    },
  });
};
