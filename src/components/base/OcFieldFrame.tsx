import { context, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { controlHeight } from './control';
import type { OcSize, OcViewProps } from './control';

export interface OcFieldState {
  size?: OcSize;
  disabled?: boolean;
  readonly?: boolean;
  invalid?: boolean;
  busy?: boolean;
}
export interface OcFieldFrameProps extends OcViewProps, OcFieldState {
  fullWidth?: boolean;
  wrap?: boolean;
  prefix?: JSX.Element;
  suffix?: JSX.Element;
  children?: JSX.Element;
}
export const OcFieldContext = context<OcFieldState | undefined>(undefined);

export function OcFieldFrame(props: OcFieldFrameProps) {
  const theme = useOcTheme();
  const focus = signal(false);
  return <View testID={props.testID} ref={props.ref} accessibilityLabel={props.accessibilityLabel}
    disabled={props.disabled} onFocusIn={() => focus.set(true)} onFocusOut={() => focus.set(false)}
    accessibilityState={{ busy: props.busy, disabled: props.disabled, invalid: props.invalid }}
    style={[{
      flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
      paddingHorizontal: theme.number('space-xs'), overflow: 'hidden',
      flexWrap: props.wrap ? 'wrap' : 'nowrap',
      width: props.fullWidth ? '100%' : undefined, minHeight: controlHeight(theme, props.size),
      height: props.wrap ? undefined : controlHeight(theme, props.size),
      borderWidth: hairline(), borderRadius: theme.number('radius-control'),
      backgroundColor: theme.color(props.readonly ? 'bg-raised' : 'bg-input'),
      borderColor: theme.color(props.invalid ? 'danger' : focus() ? 'border-accent' : 'border-default'),
    }, props.style]}>
    {props.prefix}
    <View style={{ flex: 1, minWidth: 0 }}>
      <OcFieldContext.Provider value={props}>{props.children}</OcFieldContext.Provider>
    </View>
    {props.suffix}
  </View>;
}
