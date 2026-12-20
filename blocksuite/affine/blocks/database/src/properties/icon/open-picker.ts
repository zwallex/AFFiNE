import {
  createPopup,
  popupTargetFromElement,
} from '@blocksuite/affine-components/context-menu';
import {
  type IconData,
  IconPickerServiceIdentifier,
} from '@blocksuite/affine-shared/services';
import type { EditorHost } from '@blocksuite/std';

import { iconPickerPopupStyle } from './cell-renderer-css.js';

/**
 * Opens the editor's icon picker under `anchor`, in the same popup the
 * database menus use, so a click outside closes it like any other menu.
 * Returns a function that closes it, safe to call more than once, or nothing
 * when the editor has no icon picker.
 */
export const openIconPicker = (
  std: EditorHost['std'] | undefined,
  anchor: HTMLElement,
  onSelect: (icon?: IconData) => void,
  /** Called once, whichever way the picker was closed. */
  onClosed?: () => void
): (() => void) | undefined => {
  const service = std?.getOptional(IconPickerServiceIdentifier);
  if (!service) return undefined;

  const content = document.createElement('div');
  content.classList.add(iconPickerPopupStyle);
  let closed = false;
  let closePopup: (() => void) | undefined;
  const close = () => {
    if (!closed) closePopup?.();
  };
  const picker = service.iconPickerComponent(
    content,
    {
      onSelect: icon => {
        onSelect(icon);
        close();
      },
    },
    () => {}
  );
  closePopup = createPopup(popupTargetFromElement(anchor), content, {
    onClose: () => {
      closed = true;
      picker.unmount();
      onClosed?.();
    },
  });
  return close;
};
