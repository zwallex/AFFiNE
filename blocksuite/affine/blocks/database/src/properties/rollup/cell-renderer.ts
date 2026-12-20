import {
  BaseCellRenderer,
  createFromBaseCellRenderer,
  createIcon,
} from '@blocksuite/data-view';
import { html } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';

import {
  rollupBarFillStyle,
  rollupBarLabelStyle,
  rollupBarTrackStyle,
  rollupBarWrapStyle,
  rollupCellStyle,
  rollupValueStyle,
} from './cell-renderer-css.js';
import { isPercentRollup, type RollupPropertyData } from './compute.js';
import { rollupPropertyModelConfig } from './define.js';
import { rollupMenuItems } from './menu.js';

/** Shows the rolled-up value; its settings live in the property menu. */
export class RollupCell extends BaseCellRenderer<
  number | undefined,
  number | undefined,
  RollupPropertyData
> {
  override connectedCallback() {
    super.connectedCallback();
    this.classList.add(rollupCellStyle);
  }

  override render() {
    const value = this.value$.value;
    const data = this.property.data$.value;
    // Only a percentage is one; a sum of 5 is not 5%.
    const suffix = isPercentRollup(data?.calc) ? '%' : '';
    if (data?.display === 'bar') {
      // Percentages already run 0-100; other aggregates are clamped so the
      // bar stays a bar rather than overflowing its track.
      const pct = Math.max(0, Math.min(100, value ?? 0));
      return html`<div class="${rollupBarWrapStyle}">
        <div class="${rollupBarTrackStyle}">
          <div
            class="${rollupBarFillStyle}"
            style=${styleMap({ width: `${pct}%` })}
          ></div>
        </div>
        <span class="${rollupBarLabelStyle}"
          >${value == null ? '' : `${value}${suffix}`}</span
        >
      </div>`;
    }
    return html`<span class="${rollupValueStyle}"
      >${value == null ? '' : `${value}${suffix}`}</span
    >`;
  }
}

export const rollupColumnConfig = rollupPropertyModelConfig.createPropertyMeta({
  icon: createIcon('DatabaseKanbanViewIcon'),
  cellRenderer: {
    view: createFromBaseCellRenderer(RollupCell),
  },
  menuItems: rollupMenuItems,
});
