import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import {
  BaseCellRenderer,
  createFromBaseCellRenderer,
  createIcon,
} from '@blocksuite/data-view';
import { CheckBoxCheckSolidIcon, CheckBoxUnIcon } from '@blocksuite/icons/lit';
import type { EditorHost } from '@blocksuite/std';
import type { BlockModel } from '@blocksuite/store';
import { computed } from '@preact/signals-core';
import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';

import { DatabaseBlockModelKey } from '../../context/database-model.js';
import { EditorHostKey } from '../../context/host-context.js';
import { databaseT } from '../../i18n.js';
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
import type {
  RelationPropertyData,
  ReverseRelationPropertyData,
} from './data.js';
import { canWriteDatabase } from './database-ref.js';
import { relationPropertyModelConfig } from './define.js';
import { toggleReverseLink } from './edit.js';
import { rowById } from './links.js';
import { relationMenuItems } from './menu.js';
import { linkedRowOpener } from './open-row.js';
import { linkedDatabaseStatus, resolveLinkedRows } from './resolve.js';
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
    return databaseT(this.std);
  }

  /** The database this cell's own row lives in. */
  protected get ownDatabase(): DatabaseBlockModel | undefined {
    return this.view.serviceGet(DatabaseBlockModelKey) ?? undefined;
  }

  /** The rows this cell links to, in either direction. */
  protected readonly linked$ = computed(() => {
    const own = this.ownDatabase;
    if (!own) return undefined;
    return resolveLinkedRows(own, this.cell.row.rowId, this.cell.propertyId);
  });

  protected readonly linkedRows$ = computed<RelationRow[]>(() => {
    const linked = this.linked$.value;
    if (!linked) return [];
    return linked.rowIds
      .map(id => rowById(linked.target, id))
      .filter((model): model is BlockModel => model != null)
      .map(model =>
        toRelationRow(linked.target, model, this.view.manager.dataSource)
      );
  });

  /**
   * What the cell shows instead of chips while the other database cannot be
   * read: a placeholder while its doc loads, a hint once it is gone.
   */
  protected readonly unavailableText$ = computed(() => {
    const own = this.ownDatabase;
    if (!own) return undefined;
    const status = linkedDatabaseStatus(own, this.cell.propertyId);
    if (status === 'loading')
      return this.t('com.affine.database.relation.loading');
    if (status === 'missing' && this.showsMissing) {
      return this.t('com.affine.database.relation.not-available');
    }
    return undefined;
  });

  /** Whether a gone database is pointed out, or the cell just stays empty. */
  protected get showsMissing(): boolean {
    return true;
  }

  /** The database whose rows the picker lists: the other side of the link. */
  protected readonly pickFrom$ = computed(() => this.linked$.value?.target);

  /** Rows the picker lists, every row of the other database. */
  protected readonly pickerRows$ = computed<RelationRow[]>(() => {
    const db = this.pickFrom$.value;
    if (!db) return [];
    return db.children.map(model =>
      toRelationRow(db, model, this.view.manager.dataSource)
    );
  });

  protected abstract toggleRow(rowId: string): void;

  /** Whether a toggle in the picker can be written. */
  protected get editable(): boolean {
    return !this.readonly;
  }

  private readonly onToggle = (rowId: string) => (e: Event) => {
    e.stopPropagation();
    if (!this.editable) return;
    this.toggleRow(rowId);
  };

  override connectedCallback() {
    super.connectedCallback();
    this.classList.add(relationCellStyle);
  }

  private renderUnavailable(text: string) {
    return html`<span class="${relationEmptyStyle}">${text}</span>`;
  }

  protected renderChips() {
    const unavailable = this.unavailableText$.value;
    if (unavailable) return this.renderUnavailable(unavailable);
    const rows = this.linkedRows$.value;
    const target = this.linked$.value?.target;
    if (rows.length === 0 || !target) return nothing;
    const untitled = this.t('com.affine.database.relation.untitled');
    const opener = linkedRowOpener(this.std, target);
    return repeat(
      rows,
      row => row.id,
      row => renderRelationChip(row, untitled, opener(row.id))
    );
  }

  protected renderPicker() {
    const t = this.t;
    const untitled = t('com.affine.database.relation.untitled');
    if (!this.pickFrom$.value) {
      return html`<div class="${relationPickerStyle}">
        ${this.renderUnavailable(
          this.unavailableText$.value ??
            t('com.affine.database.relation.picker.no-target')
        )}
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
              row => html`<button
                type="button"
                class="${relationPickerRowStyle}"
                role="checkbox"
                aria-checked="${selected.has(row.id)}"
                @click="${this.onToggle(row.id)}"
              >
                <span class="${relationPickerCheckStyle}"
                  >${
                    selected.has(row.id)
                      ? CheckBoxCheckSolidIcon()
                      : CheckBoxUnIcon()
                  }</span
                >
                <span class="${relationChipIconStyle}">${row.icon}</span>
                <span>${row.title || untitled}</span>
              </button>`
            )
      }
    </div>`;
  }

  override render() {
    return this.isEditing$.value && this.editable
      ? this.renderPicker()
      : this.renderChips();
  }
}

export class RelationCell extends RelationCellBase<RelationPropertyData> {
  protected toggleRow(rowId: string) {
    // The resolved ids hold only rows that still exist, so writing them back
    // also drops links to deleted rows.
    const current = this.linked$.value?.rowIds ?? [];
    this.valueSetImmediate(
      current.includes(rowId)
        ? current.filter(id => id !== rowId)
        : [...current, rowId]
    );
  }
}

/**
 * The other half of a relation. Its value is derived from the source cells,
 * so a toggle here rewrites the matching source cell instead.
 */
export class ReverseRelationCell extends RelationCellBase<ReverseRelationPropertyData> {
  // A reverse whose relation is gone is left over, not broken: it shows
  // nothing until it is deleted.
  protected override get showsMissing(): boolean {
    return false;
  }

  /** Toggles write the source cells, so their doc must be writable too. */
  protected override get editable(): boolean {
    const source = this.linked$.value?.target;
    return super.editable && !!source && canWriteDatabase(source);
  }

  protected toggleRow(sourceRowId: string) {
    const own = this.ownDatabase;
    if (!own) return;
    toggleReverseLink(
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
