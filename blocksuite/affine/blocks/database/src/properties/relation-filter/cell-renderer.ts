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

import { DatabaseBlockModelKey } from '../../context/database-model.js';
import { EditorHostKey } from '../../context/host-context.js';
import { databaseT } from '../../i18n.js';
import { relationCellStyle } from '../relation/cell-renderer-css.js';
import {
  type RelationRow,
  renderRelationChip,
  toRelationRow,
} from '../relation/chips.js';
import { rowById } from '../relation/links.js';
import { linkedRowOpener } from '../relation/open-row.js';
import { linkedDatabaseOf } from '../relation/resolve.js';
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
    const own = this.view.serviceGet(DatabaseBlockModelKey);
    if (!own) return undefined;
    return linkedDatabaseOf(own, this.property.data$.value?.relationPropertyId);
  });

  private readonly rows$ = computed<RelationRow[]>(() => {
    const target = this.target$.value;
    const ids = this.value$.value ?? [];
    if (!target || ids.length === 0) return [];
    return ids
      .map(id => rowById(target, id))
      .filter((model): model is BlockModel => model != null)
      .map(model => toRelationRow(target, model, this.view.manager.dataSource));
  });

  override connectedCallback() {
    super.connectedCallback();
    this.classList.add(relationCellStyle);
  }

  override render() {
    const rows = this.rows$.value;
    const target = this.target$.value;
    if (rows.length === 0 || !target) return nothing;
    const untitled = databaseT(this.std)(
      'com.affine.database.relation.untitled'
    );
    const opener = linkedRowOpener(this.std, target);
    return repeat(
      rows,
      row => row.id,
      row => renderRelationChip(row, untitled, opener(row.id))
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
