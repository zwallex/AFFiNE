import {
  BaseCellRenderer,
  createFromBaseCellRenderer,
  createIcon,
} from '@blocksuite/data-view';
import type { EditorHost } from '@blocksuite/std';
import type { BlockModel } from '@blocksuite/store';
import { computed } from '@preact/signals-core';
import { nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';

import { EditorHostKey } from '../../context/host-context.js';
import { findDatabaseContainingRow } from '../../utils/database-lookup.js';
import { relationCellStyle } from '../relation/cell-renderer-css.js';
import {
  type RelationRow,
  renderRelationChip,
  toRelationRow,
} from '../relation/chips.js';
import { relationT } from '../relation/i18n.js';
import { linkedDatabaseOf } from '../relation/menu-utils.js';
import {
  type RelationFilterPropertyData,
  relationFilterPropertyModelConfig,
} from './define.js';
import { relationFilterMenuItems } from './menu.js';

/** Shows the linked rows that pass; its settings live in the property menu. */
export class RelationFilterCell extends BaseCellRenderer<
  string[],
  string[],
  RelationFilterPropertyData
> {
  private get std(): EditorHost['std'] | undefined {
    return this.view.serviceGet(EditorHostKey)?.std;
  }

  private readonly target$ = computed(() => {
    const store = this.std?.store;
    if (!store) return undefined;
    const own = findDatabaseContainingRow(store, this.cell.row.rowId);
    if (!own) return undefined;
    return linkedDatabaseOf(
      store,
      own,
      this.property.data$.value?.relationPropertyId
    );
  });

  private readonly rows$ = computed<RelationRow[]>(() => {
    const target = this.target$.value;
    const ids = this.value$.value ?? [];
    if (!target || ids.length === 0) return [];
    const byId = new Map(target.children.map(row => [row.id, row]));
    return ids
      .map(id => byId.get(id))
      .filter((model): model is BlockModel => model != null)
      .map(model => toRelationRow(target, model));
  });

  override connectedCallback() {
    super.connectedCallback();
    this.classList.add(relationCellStyle);
  }

  override render() {
    const rows = this.rows$.value;
    if (rows.length === 0) return nothing;
    const untitled = relationT(this.std)(
      'com.affine.database.relation.untitled'
    );
    return repeat(
      rows,
      row => row.id,
      row => renderRelationChip(row, untitled)
    );
  }
}

export const relationFilterColumnConfig =
  relationFilterPropertyModelConfig.createPropertyMeta({
    icon: createIcon('FilterIcon'),
    cellRenderer: {
      view: createFromBaseCellRenderer(RelationFilterCell),
    },
    menuItems: relationFilterMenuItems,
  });
