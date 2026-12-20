import {
  BaseCellRenderer,
  createFromBaseCellRenderer,
  createIcon,
} from '@blocksuite/data-view';
import type { EditorHost } from '@blocksuite/std';
import { html } from 'lit';

import { EditorHostKey } from '../../context/host-context.js';
import { relationT } from '../relation/i18n.js';
import {
  iconButtonStyle,
  iconCellStyle,
  iconEmptyStyle,
  iconGlyphStyle,
} from './cell-renderer-css.js';
import { iconPropertyModelConfig, type IconValue } from './define.js';
import { openIconPicker } from './open-picker.js';
import { renderIconValue } from './render.js';
import { toIconValue } from './value.js';

export class IconCell extends BaseCellRenderer<IconValue, string> {
  private closePicker?: () => void;

  private get std(): EditorHost['std'] | undefined {
    return this.view.serviceGet(EditorHostKey)?.std;
  }

  private showPicker(anchor: HTMLElement) {
    this.closePicker = openIconPicker(
      this.std,
      anchor,
      icon => {
        this.valueSetImmediate(toIconValue(icon));
        this.selectCurrentCell(false);
      },
      () => {
        this.closePicker = undefined;
      }
    );
  }

  private readonly openPicker = (event: MouseEvent) => {
    event.stopPropagation();
    if (this.readonly) return;
    if (this.closePicker) {
      this.closePicker();
      this.closePicker = undefined;
      return;
    }
    const anchor = event.currentTarget;
    this.showPicker(anchor instanceof HTMLElement ? anchor : this);
  };

  /**
   * The keyboard route: Enter on a selected cell puts it in editing mode, and
   * that opens the picker, the same way a select cell opens its tag menu.
   */
  override afterEnterEditingMode() {
    if (this.readonly || this.closePicker) return;
    this.showPicker(this.querySelector<HTMLElement>('button') ?? this);
  }

  override beforeExitEditingMode() {
    this.closePicker?.();
    this.closePicker = undefined;
  }

  override disconnectedCallback() {
    this.closePicker?.();
    this.closePicker = undefined;
    super.disconnectedCallback();
  }

  override connectedCallback() {
    super.connectedCallback();
    this.classList.add(iconCellStyle);
  }

  override render() {
    const glyph = renderIconValue(this.value$.value);
    // Out of the tab order: the keyboard reaches the picker through the
    // cell, with Enter on the selected cell.
    return html`<button
      type="button"
      tabindex="-1"
      class="${glyph ? iconGlyphStyle : iconEmptyStyle} ${iconButtonStyle}"
      aria-label="${relationT(this.std)(
        glyph
          ? 'com.affine.database.relation.icon.change'
          : 'com.affine.database.relation.icon.add'
      )}"
      @click="${this.openPicker}"
    >
      ${glyph ?? '+'}
    </button>`;
  }
}

export const iconColumnConfig = iconPropertyModelConfig.createPropertyMeta({
  icon: createIcon('SmileIcon'),
  cellRenderer: {
    view: createFromBaseCellRenderer(IconCell),
  },
});
