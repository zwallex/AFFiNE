import type { DatabaseBlockModel } from '@blocksuite/affine-model';
import type { DataSource } from '@blocksuite/data-view';
import type { BlockModel } from '@blocksuite/store';
import { html, type TemplateResult } from 'lit';

import { getIcon } from '../../block-icons.js';
import { getRowIcon } from '../icon/read.js';
import { renderIconValue } from '../icon/render.js';
import {
  relationChipIconStyle,
  relationChipStyle,
  relationChipTitleStyle,
} from './cell-renderer-css.js';
import { rowTitle } from './links.js';

export type RelationRow = {
  id: string;
  title: string;
  icon: TemplateResult | string;
};

/**
 * One linked row, as a chip needs it. The icon is the row's own when its
 * database carries an icon column -- the way a page icon follows a page
 * wherever it is mentioned -- and the block-type glyph otherwise. A row that
 * links a doc is titled by that doc where `dataSource` reaches an editor.
 */
export const toRelationRow = (
  db: DatabaseBlockModel,
  model: BlockModel,
  dataSource?: DataSource
): RelationRow => {
  const own = getRowIcon(db, model.id);
  const rendered = renderIconValue(own);
  return {
    id: model.id,
    title: rowTitle(model, dataSource),
    icon: rendered ?? getIcon(model as Parameters<typeof getIcon>[0]),
  };
};

export const renderRelationChip = (
  row: RelationRow,
  untitled: string
) => html`<span class="${relationChipStyle}">
  <span class="${relationChipIconStyle}">${row.icon}</span>
  <span class="${relationChipTitleStyle}">${row.title || untitled}</span>
</span>`;
