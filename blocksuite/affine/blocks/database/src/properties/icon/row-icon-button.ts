import type { SingleView } from '@blocksuite/data-view';
import { html, type TemplateResult } from 'lit';

import { DatabaseBlockModelKey } from '../../context/database-model.js';
import { EditorHostKey } from '../../context/host-context.js';
import { isRelationFeatureEnabled } from '../relation/feature.js';
import { relationT } from '../relation/i18n.js';
import { iconButtonStyle } from './cell-renderer-css.js';
import { openIconPicker } from './open-picker.js';
import { setRowIcon } from './row-icon.js';
import { toIconValue } from './value.js';

/** Anchors whose picker is open, so a second Enter does not open another. */
const openAnchors = new WeakSet<HTMLElement>();

/** Keeps the press on the icon from reaching the title's editor. */
const stopPress = (event: PointerEvent) => {
  event.stopPropagation();
  event.preventDefault();
};

/** Keeps the table's own Enter and Space handling off the button. */
const stopActivationKeys = (event: KeyboardEvent) => {
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
};

/**
 * The icon in front of a row's title as a button that opens the icon picker
 * for that row, or nothing while the feature flag is off. The button stays in
 * the tab order: Enter on the title cell edits the text, so this is the only
 * keyboard route to the row's icon.
 */
export const renderRowIconButton = (
  view: SingleView,
  rowId: string,
  icon: unknown,
  className: string
): TemplateResult | undefined => {
  const db = view.serviceGet(DatabaseBlockModelKey);
  if (!db || !isRelationFeatureEnabled(db.store)) return undefined;
  const std = view.serviceGet(EditorHostKey)?.std;

  const pick = (event: MouseEvent) => {
    event.stopPropagation();
    const anchor = event.currentTarget;
    if (!(anchor instanceof HTMLElement) || openAnchors.has(anchor)) return;
    const close = openIconPicker(
      std,
      anchor,
      picked => setRowIcon(db, rowId, toIconValue(picked)),
      () => openAnchors.delete(anchor)
    );
    if (close) openAnchors.add(anchor);
  };

  return html`<button
    type="button"
    class="${className} ${iconButtonStyle}"
    aria-label="${relationT(std)('com.affine.database.relation.icon.change')}"
    @pointerdown="${stopPress}"
    @keydown="${stopActivationKeys}"
    @click="${pick}"
  >
    ${icon}
  </button>`;
};
