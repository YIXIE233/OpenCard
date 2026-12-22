import { signal, View } from 'nsh';
import type { ViewProps, JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcIcon } from './OcIcon';
import type { IconTone, OcIconSize } from './OcIcon';
import { OcText } from './OcText';
import { controlFont, controlHeight } from './control';
import type { OcSize, OcViewProps } from './control';

export type OcButtonVariant = 'solid' | 'soft' | 'ghost' | 'outline';
export interface OcButtonProps extends OcViewProps {
  variant?: OcButtonVariant;
  size?: OcSize;
  radius?: 'sm' | 'md' | 'full';
  icon?: string;
  iconTone?: IconTone;
  iconSize?: OcIconSize | number;
  iconSide?: 'left' | 'right';
  iconOnly?: boolean;
  active?: boolean;
  block?: boolean;
  disabled?: boolean;
  focusable?: boolean;
  accessibilityState?: ViewProps['accessibilityState'];
  label?: string;
  onPress?: ViewProps['onPress'];
  children?: JSX.Element;
}

export function OcButton(props: OcButtonProps) {
  const theme = useOcTheme();
  const hovered = signal(false);
  const focused = signal(false);
  const solid = () => props.variant === 'solid';
  const soft = () => props.variant === 'soft';
  const iconOnly = () => !!props.iconOnly || (!!props.icon && props.children == null && !props.label);
  const foreground = () => theme.color(solid() ? 'accent-fg' : soft() ? 'fg-accent' : 'fg-default');
  const content = () => {
    const child = props.children ?? props.label;
    if (typeof child !== 'string' && typeof child !== 'number') return child;
    return <OcText size={controlFont(props.size)} truncate color={foreground()}>{child}</OcText>;
  };
  const bg = () => props.active ? theme.color('bg-active')
    : solid() ? theme.color(hovered() ? 'bg-accent-hover' : 'bg-accent')
    : soft() ? theme.color('bg-accent-subtle')
    : hovered() && props.variant !== 'outline' ? theme.color('bg-hover') : 'transparent';
  const border = () => props.active || (hovered() && (soft() || props.variant === 'outline')) ? theme.color('border-accent')
    : props.variant === 'outline' ? theme.color('border-default') : 'transparent';
  const icon = () => props.icon && <OcIcon name={props.icon} tone={props.iconTone}
    color={!props.iconTone || props.iconTone === 'default' ? foreground() : undefined}
    size={props.iconSize ?? (iconOnly() ? 'action' : props.size ?? 'md')} />;
  return (
    <View
      ref={props.ref} testID={props.testID} role="button" accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ ...props.accessibilityState, disabled: !!props.disabled }}
      disabled={props.disabled} focusable={!props.disabled && props.focusable !== false} onPress={props.onPress}
      onMouseEnter={() => hovered.set(true)} onMouseLeave={() => hovered.set(false)}
      onFocus={() => focused.set(true)} onBlur={() => focused.set(false)}
      activeStyle={{ backgroundColor: theme.color(solid() ? 'bg-accent-hover' : 'bg-active') }}
      style={[{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minWidth: 0,
        width: props.block ? '100%' : iconOnly() ? controlHeight(theme, props.size) : undefined,
        height: controlHeight(theme, props.size), gap: theme.number(props.size === 'sm' ? 'space-xs' : 'space-sm'),
        paddingHorizontal: iconOnly() ? 0 : theme.number(props.size === 'sm' ? 'space-sm' : 'space-md'),
        borderRadius: theme.number(props.radius === 'full' ? 'radius-pill' : 'radius-control'),
        borderWidth: hairline(), borderColor: border(), boxShadow: focused() ? theme.token('focus-ring') : undefined,
        backgroundColor: bg(), opacity: props.disabled ? theme.number('opacity-disabled') : 1,
      }, props.style]}
    >
      {props.iconSide !== 'right' ? icon() : null}
      {iconOnly() ? null : content()}
      {props.iconSide === 'right' ? icon() : null}
    </View>
  );
}
