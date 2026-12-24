import { cleanup, signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import type { OcIconSize } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { isFocusOpenSuppressed, withFocusOpenSuppressed } from '../../foundation/overlayGroups';
import { actionAccessibleLabel, actionTitleText, formatActionBadge, hasActionBadge } from './actionBadge';
import { OcActionMenu } from './OcActionMenu';
import type { OcRenderMenu } from './OcActionMenu';
import { OcOverlayMarker } from './OcOverlayMarker';
import { actionChildren, hasActionChildren } from './actionTypes';
import type { ActionButtonSize, ActionButtonVariant, OcActionDefinition, OcActionSelectPayload } from './actionTypes';
import { inlineMarkupToText } from './inlineMarkup';
export type { OcActionDefinition, OcActionSelectPayload, ActionButtonSize, ActionButtonVariant };
export interface OcActionButtonProps extends OcViewProps {
  action: OcActionDefinition; size?: ActionButtonSize; iconSize?: OcIconSize;
  variant?: ActionButtonVariant; active?: boolean; ariaPressed?: boolean;
  buttonTabindex?: number; appearance?: 'icon' | 'text';
  buttonRef?: (node: ViewRef | null) => void;
  onSelect?: (p: OcActionSelectPayload) => void;
  renderMenu?: OcRenderMenu;
}
export function OcActionButton(props: OcActionButtonProps) {
  const theme = useOcTheme();
  const menuOpen = signal(false); const pinned = signal(false);
  let rootRef: ViewRef | null = null; let btnRef: ViewRef | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancelClose = () => { if (timer) { clearTimeout(timer); timer = null; } };
  cleanup(cancelClose);
  const closeMenu = (restore = false) => {
    const was = menuOpen(); cancelClose(); pinned.set(false); menuOpen.set(false);
    if (restore && was) withFocusOpenSuppressed(() => btnRef?.focus());
  };
  const scheduleClose = () => {
    if (pinned()) return; cancelClose();
    timer = setTimeout(() => { timer = null; closeMenu(); }, 90);
  };
  const openMenu = (): boolean => {
    if (isFocusOpenSuppressed() || props.action.disabled || !hasActionChildren(props.action)) return false;
    cancelClose(); menuOpen.set(true); return true;
  };
  const handleClick = () => {
    if (props.action.disabled) return;
    if (!hasActionChildren(props.action)) { props.onSelect?.({ key: props.action.key }); return; }
    if (pinned()) { closeMenu(); return; }
    pinned.set(openMenu());
  };
  const kids = () => hasActionChildren(props.action);
  const menu = () => props.renderMenu
    ? props.renderMenu({
      actions: actionChildren(props.action),
      onSelect: k => { closeMenu(); props.onSelect?.({ key: k }); },
      close: () => closeMenu(),
    })
    : <OcActionMenu overlayKey={props.action.key} actions={actionChildren(props.action)}
        onSelect={k => { closeMenu(); props.onSelect?.({ key: k }); }} onClose={closeMenu} />;
  return <View testID={props.testID} ref={r => {
    rootRef = r as ViewRef | null;
    if (typeof props.ref === 'function') (props.ref as (n: ViewRef | null) => void)(r as ViewRef | null);
  }}
    accessibilityLabel={props.accessibilityLabel}
    onMouseLeave={scheduleClose}
    onFocusIn={() => { if (!pinned()) openMenu(); }}
    onFocusOut={scheduleClose}
    onKeyDown={e => { if (e.key === 'Escape' && menuOpen()) closeMenu(true); }}
    style={[{ position: 'relative', flexDirection: 'row' }, props.style]}>
    <OcButton testID={props.action.testID} ref={r => { btnRef = r; props.buttonRef?.(r); }} focusable={props.buttonTabindex !== -1}
      accessibilityState={{ expanded: kids() ? menuOpen() : undefined, hasPopup: kids() || undefined, pressed: props.ariaPressed }}
      variant={props.variant ?? 'ghost'} size={props.size ?? 'md'} iconSize={props.iconSize ?? 'action'}
      active={props.active} iconOnly={(props.appearance ?? 'icon') === 'icon'}
      icon={props.action.icon} iconTone={props.action.iconTone} disabled={props.action.disabled === true}
      accessibilityLabel={actionAccessibleLabel(
        inlineMarkupToText(actionTitleText(props.action) ?? props.action.key), props.action.badgeLabel,
      )}
      onPress={handleClick}>
      {(props.appearance ?? 'icon') === 'text' ? inlineMarkupToText(actionTitleText(props.action) ?? props.action.key) : null}
    </OcButton>
    {hasActionBadge(props.action.badge) ? <View accessibilityElementsHidden
      style={{ pointerEvents: 'none', position: 'absolute', top: -theme.number('space-2xs'),
        right: -theme.number('space-2xs'), zIndex: 1, minWidth: theme.number('size-sm'),
        paddingHorizontal: theme.number('space-2xs'), borderRadius: theme.number('radius-pill'),
        backgroundColor: theme.color('bg-accent'), alignItems: 'center', justifyContent: 'center' }}>
      <OcText size="xs" color={theme.color('accent-fg')}>{formatActionBadge(props.action.badge!)}</OcText>
    </View> : null}
    {kids() ? <OcOverlayMarker group="menu" anchor={rootRef} placement="bottom-end" open={menuOpen()}
      onOpenChange={v => menuOpen.set(v)}
      onClose={() => { cancelClose(); menuOpen.set(false); pinned.set(false); }}>
      <View onMouseEnter={cancelClose} onFocusIn={cancelClose}>{menu()}</View>
    </OcOverlayMarker> : null}
  </View>;
}
