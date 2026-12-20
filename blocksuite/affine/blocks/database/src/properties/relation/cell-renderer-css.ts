import { cssVarV2 } from '@blocksuite/affine-shared/theme';
import { css } from '@emotion/css';
import { baseTheme } from '@toeverything/theme';

export const relationCellStyle = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '4px',
  width: '100%',
  height: '100%',
  padding: '0',
  overflow: 'hidden',
  fontFamily: baseTheme.fontSansFamily,
  fontSize: 'var(--data-view-cell-text-size)',
  lineHeight: 'var(--data-view-cell-text-line-height)',
  color: cssVarV2('text/primary'),
});

/** The Notion-style chip: the target row's icon, then its title, underlined. */
export const relationChipStyle = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  maxWidth: '100%',
  padding: '0 4px',
  borderRadius: '4px',
  backgroundColor: cssVarV2('layer/background/hoverOverlay'),
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

/** A chip that opens its row: a native button that still looks like a chip. */
export const relationChipButtonStyle = css({
  border: 'none',
  font: 'inherit',
  color: 'inherit',
  cursor: 'pointer',
  '&:hover': {
    color: cssVarV2('button/primary'),
  },
  '&:focus-visible': {
    outline: `2px solid ${cssVarV2('button/primary')}`,
  },
});

export const relationChipTitleStyle = css({
  textDecoration: 'underline',
  textUnderlineOffset: '2px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
});

export const relationChipIconStyle = css({
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  fontSize: '16px',
  color: cssVarV2('icon/primary'),
});

export const relationEmptyStyle = css({
  color: cssVarV2('text/placeholder'),
});

export const relationPickerStyle = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  width: '100%',
  maxHeight: '180px',
  overflowY: 'auto',
  padding: '4px',
  borderRadius: '4px',
  backgroundColor: cssVarV2('layer/background/primary'),
  boxShadow: 'var(--affine-shadow-2)',
});

export const relationPickerRowStyle = css({
  display: 'flex',
  border: 'none',
  background: 'none',
  font: 'inherit',
  color: 'inherit',
  alignItems: 'center',
  justifyContent: 'flex-start',
  width: '100%',
  textAlign: 'left',
  gap: '6px',
  padding: '2px 4px',
  borderRadius: '4px',
  cursor: 'pointer',
  '&:hover, &:focus-visible': {
    backgroundColor: cssVarV2('layer/background/hoverOverlay'),
  },
});

export const relationPickerCheckStyle = css({
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  fontSize: '16px',
  color: cssVarV2('icon/primary'),
  '[aria-checked="true"] > &': {
    color: cssVarV2('icon/activated'),
  },
});

/** The current choice shown beside a setting in the property menu. */
export const relationMenuPostfixStyle = css({
  maxWidth: '140px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: '14px',
  color: cssVarV2('text/secondary'),
});

/** The doc of a database from another doc, beside its name in a menu. */
export const relationMenuDocTitleStyle = css({
  marginLeft: '8px',
  fontSize: '12px',
  color: cssVarV2('text/secondary'),
});

/** A line of text in a menu that is not a choice, such as a status. */
export const relationMenuHintStyle = css({
  padding: '4px 8px',
  fontSize: '12px',
  color: cssVarV2('text/secondary'),
});
