import { cssVarV2 } from '@blocksuite/affine-shared/theme';
import { css } from '@emotion/css';

export const iconCellStyle = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '100%',
  height: '100%',
});

export const iconGlyphStyle = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '20px',
  fontSize: '16px',
  lineHeight: 1,
  padding: 0,
  background: 'none',
  color: 'inherit',
});

export const iconEmptyStyle = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '20px',
  padding: 0,
  background: 'none',
  color: cssVarV2('text/placeholder'),
});

/** The icon picker's panel inside the popup layer. */
export const iconPickerPopupStyle = css({
  position: 'absolute',
  backgroundColor: cssVarV2('layer/background/overlayPanel'),
  boxShadow: 'var(--affine-menu-shadow)',
  borderRadius: '8px',
});

/** Resets the native buttons that open the icon picker. */
export const iconButtonStyle = css({
  border: 'none',
  font: 'inherit',
  cursor: 'pointer',
  '&:focus-visible': {
    outline: `2px solid ${cssVarV2('button/primary')}`,
  },
});
