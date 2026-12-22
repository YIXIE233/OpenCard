import { signal, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from './control';
import { OcText } from './OcText';

export interface OcCheckboxProps extends OcViewProps {
  checked?: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  label?: string;
  onChange?: (checked: boolean) => void;
}

export function OcCheckbox(props: OcCheckboxProps) {
  const theme = useOcTheme();
  const focused = signal(false);
  const selected = () => props.indeterminate || props.checked;
  const state = (): ViewProps['accessibilityState'] => ({
    checked: props.indeterminate ? 'mixed' : !!props.checked, disabled: !!props.disabled,
  });
  return <View
    ref={props.ref} testID={props.testID} role="checkbox" accessibilityLabel={props.accessibilityLabel ?? props.label}
    accessibilityState={state()} disabled={props.disabled} focusable={!props.disabled}
    onPress={() => props.onChange?.(props.indeterminate || !props.checked)}
    onFocus={() => focused.set(true)} onBlur={() => focused.set(false)}
    style={[{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
      opacity: props.disabled ? theme.number('opacity-disabled') : 1 }, props.style]}
  >
    <View style={{
      width: 14, height: 14, alignItems: 'center', justifyContent: 'center', borderWidth: hairline(),
      borderRadius: theme.number('radius-control'),
      borderColor: theme.color(selected() ? 'bg-accent' : 'border-default'),
      boxShadow: focused() ? theme.token('focus-ring') : undefined,
      backgroundColor: selected() ? theme.color('bg-accent') : 'transparent',
    }}>
      {props.indeterminate ? <View style={{ position: 'absolute', top: 5, left: 3, right: 3, height: 2,
        borderRadius: 1, backgroundColor: theme.color('accent-fg') }} />
        : props.checked ? <View style={{
          position: 'absolute', left: 3, top: 0, width: 4, height: 8, borderColor: theme.color('accent-fg'),
          borderBottomWidth: 2, borderRightWidth: 2, transform: [{ rotate: '45deg' }],
        }} /> : null}
    </View>
    {props.label ? <OcText>{props.label}</OcText> : null}
  </View>;
}
