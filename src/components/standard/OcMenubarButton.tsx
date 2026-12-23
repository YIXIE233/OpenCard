import type { ViewProps } from 'nsh';
import { OcButton } from '../base/OcButton';
import type { OcViewProps } from '../base/control';
import { actionAccessibleLabel, actionTitleText, formatActionBadge, hasActionBadge } from './actionBadge';
import type { ActionButtonSize, OcActionDefinition } from './actionTypes';
import { inlineMarkupToText } from './inlineMarkup';
import { useOcTheme } from '../../theme/ThemeProvider';
import { signal, View } from 'nsh';
import { OcText } from '../base/OcText';
export interface OcMenubarButtonProps extends OcViewProps {
  action: OcActionDefinition; open: boolean; size: ActionButtonSize; iconOnly?: boolean;
  onPress?: ViewProps['onPress']; onMouseEnter?: ViewProps['onMouseEnter'];
  onFocus?: ViewProps['onFocus'];
}
export function OcMenubarButton(props: OcMenubarButtonProps) {
  const theme = useOcTheme();
  const hovered = signal(false);
  const title = () => inlineMarkupToText(actionTitleText(props.action) ?? props.action.key);
  const badge = () => !props.iconOnly && hasActionBadge(props.action.badge) ? formatActionBadge(props.action.badge) : null;
  return <View onMouseEnter={event => { hovered.set(true); props.onMouseEnter?.(event); }}
    onMouseLeave={() => hovered.set(false)} onFocusIn={props.onFocus} style={props.style}>
    <OcButton variant="ghost" size={props.size} icon={props.action.icon} iconOnly={props.iconOnly}
      testID={props.testID} ref={props.ref}
      disabled={props.action.disabled} accessibilityState={{ expanded: props.open, hasPopup: true }}
      accessibilityLabel={actionAccessibleLabel(title(), props.action.badgeLabel)}
      active={props.open} onPress={props.onPress}>
      {props.iconOnly ? null : <>
        <OcText tone={props.open || hovered() ? 'default' : 'muted'}>{title()}</OcText>
        {badge() ? <View style={{
          minWidth: theme.number('size-sm'), paddingHorizontal: theme.number('space-2xs'),
          borderRadius: theme.number('radius-pill'), backgroundColor: theme.color('bg-accent'),
          alignItems: 'center', justifyContent: 'center',
        }}>
          <OcText size="xs" color={theme.color('accent-fg')}>{badge()}</OcText>
        </View> : null}
      </>}
    </OcButton>
  </View>;
}
