import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import {
  BaseCellRenderer,
  createFromBaseCellRenderer,
  createIcon,
} from '@blocksuite/data-view';
import { CheckBoxCheckSolidIcon, CheckBoxUnIcon } from '@blocksuite/icons/lit';
import type { EditorHost } from '@blocksuite/std';
import type { BlockModel } from '@blocksuite/store';
import { computed, type ReadonlySignal } from '@preact/signals-core';
import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';

import { EditorHostKey } from '../../context/host-context.js';
import {
  findDatabaseContainingRow,
  getDatabase,
} from '../../utils/database-lookup.js';
import {
  relationCellStyle,
  relationChipIconStyle,
  relationEmptyStyle,
  relationPickerCheckStyle,
  relationPickerRowStyle,
  relationPickerStyle,
} from './cell-renderer-css.js';
import {
  type RelationRow,
  renderRelationChip,
  toRelationRow,
} from './chips.js';
import { relationPropertyModelConfig } from './define.js';
import { toggleReverseLink } from './edit.js';
import { relationT } from './i18n.js';
import { relationMenuItems } from './menu.js';
import {
  findOrphanIds,
  type RelationPropertyData,
  resolveLinkedRows,
  type ReverseRelationPropertyData,
} from './resolve.js';
import { reverseRelationPropertyModelConfig } from './reverse-define.js';

/**
 * Shared by both directions. The linked database is set in the property
 * menu, so the picker only lists rows; each side decides what a toggle writes.
 */
abstract class RelationCellBase<
  Data extends Record<string, unknown>,
> extends BaseCellRenderer<string[], string[], Data> {
  protected get std(): EditorHost['std'] | undefined {
    return this.view.serviceGet(EditorHostKey)?.std;
  }

  protected get t() {
    return relationT(this.std);
  }

  /** The database this cell's own row lives in. */
  protected readonly ownDatabase$ = computed(() => {
    const store = this.std?.store;
    if (!store) return undefined;
    return findDatabaseContainingRow(store, this.cell.row.rowId);
  });

  /** The rows this cell links to, in either direction. */
  protected readonly linked$ = computed(() => {
    const store = this.std?.store;
    const own = this.ownDatabase$.value;
    if (!store || !own) return undefined;
    return resolveLinkedRows(
      store,
      own,
      this.cell.row.rowId,
      this.cell.propertyId
    );
  });

  protected readonly linkedRows$ = computed<RelationRow[]>(() => {
    const linked = this.linked$.value;
    if (!linked) return [];
    const byId = new Map(linked.target.children.map(row => [row.id, row]));
    return linked.rowIds
      .map(id => byId.get(id))
      .filter((model): model is BlockModel => model != null)
      .map(model => toRelationRow(linked.target, model));
  });

  /** The database whose rows the picker lists. */
  protected abstract readonly pickFrom$: ReadonlySignal<
    DatabaseBlockModel | undefined
  >;

  /** Rows the picker lists, every row of the other database. */
  protected readonly pickerRows$ = computed<RelationRow[]>(() => {
    const db = this.pickFrom$.value;
    if (!db) return [];
    return db.children.map(model => toRelationRow(db, model));
  });

  protected abstract toggleRow(rowId: string): void;

  private readonly onToggle = (rowId: string) => (e: Event) => {
    e.stopPropagation();
    if (this.readonly) return;
    this.toggleRow(rowId);
  };

  override connectedCallback() {
    super.connectedCallback();
    this.classList.add(relationCellStyle);
  }

  protected renderChips() {
    const rows = this.linkedRows$.value;
    if (rows.length === 0) return nothing;
    const untitled = this.t('com.affine.database.relation.untitled');
    return repeat(
      rows,
      row => row.id,
      row => renderRelationChip(row, untitled)
    );
  }

  protected renderPicker() {
    const t = this.t;
    const untitled = t('com.affine.database.relation.untitled');
    if (!this.pickFrom$.value) {
      return html`<div class="${relationPickerStyle}">
        <span class="${relationEmptyStyle}"
          >${t('com.affine.database.relation.picker.no-target')}</span
        >
      </div>`;
    }
    const rows = this.pickerRows$.value;
    const selected = new Set(this.linked$.value?.rowIds ?? []);
    return html`<div class="${relationPickerStyle}">
      ${
        rows.length === 0
          ? html`<span class="${relationEmptyStyle}"
              >${t('com.affine.database.relation.picker.no-rows')}</span
            >`
          : repeat(
              rows,
              row => row.id,
              row => html`<div
                class="${relationPickerRowStyle}"
                @click="${this.onToggle(row.id)}"
              >
                <span class="${relationPickerCheckStyle}"
                  >${
                    selected.has(row.id)
                      ? CheckBoxCheckSolidIcon({ style: 'color:#1E96EB' })
                      : CheckBoxUnIcon()
                  }</span
                >
                <span class="${relationChipIconStyle}">${row.icon}</span>
                <span>${row.title || untitled}</span>
              </div>`
            )
      }
    </div>`;
  }

  override render() {
    return this.isEditing$.value && !this.readonly
      ? this.renderPicker()
      : this.renderChips();
  }
}

export class RelationCell extends RelationCellBase<RelationPropertyData> {
  protected readonly pickFrom$ = computed(() => {
    const store = this.std?.store;
    if (!store) return undefined;
    return getDatabase(store, this.property.data$.value?.targetDatabaseId);
  });

  protected toggleRow(rowId: string) {
    const store = this.std?.store;
    const own = this.ownDatabase$.value;
    const current = this.value$.value ?? [];
    // Writing is the natural moment to drop ids whose row was deleted, so a
    // cell never accumulates references to rows that no longer exist.
    const orphans =
      store && own
        ? new Set(
            findOrphanIds(store, own, this.cell.row.rowId, this.cell.propertyId)
          )
        : new Set<string>();
    const kept = current.filter(id => !orphans.has(id));
    this.valueSetImmediate(
      kept.includes(rowId) ? kept.filter(id => id !== rowId) : [...kept, rowId]
    );
  }
}

/**
 * The other half of a relation. Its value is derived from the source cells,
 * so a toggle here rewrites the matching source cell instead.
 */
export class ReverseRelationCell extends RelationCellBase<ReverseRelationPropertyData> {
  protected readonly pickFrom$ = computed(() => this.linked$.value?.target);

  protected toggleRow(sourceRowId: string) {
    const store = this.std?.store;
    const own = this.ownDatabase$.value;
    if (!store || !own) return;
    toggleReverseLink(
      store,
      own,
      this.cell.propertyId,
      this.cell.row.rowId,
      sourceRowId
    );
  }
}

export const relationColumnConfig =
  relationPropertyModelConfig.createPropertyMeta({
    icon: createIcon('LinkedPageIcon'),
    cellRenderer: {
      view: createFromBaseCellRenderer(RelationCell),
    },
    menuItems: relationMenuItems,
  });

export const reverseRelationColumnConfig =
  reverseRelationPropertyModelConfig.createPropertyMeta({
    icon: createIcon('LinkedPageIcon'),
    cellRenderer: {
      view: createFromBaseCellRenderer(ReverseRelationCell),
    },
  });
