import { signal, split } from 'nsh';
import { Input } from 'nsh/base';
import type { InputProps } from 'nsh/base';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { controlFont, controlHeight } from './control';
import { OcFieldContext } from './OcFieldFrame';
import type { OcFieldState } from './OcFieldFrame';

export interface OcFieldInputProps extends Omit<InputProps, 'size' | 'onChange'>, OcFieldState {
  as?: 'input' | 'textarea';
  variant?: 'filled' | 'plain' | 'underline';
  fullWidth?: boolean;
  mono?: boolean;
  onChange?: (value: string) => void;
}

export function OcFieldInput(props: OcFieldInputProps) {
  const theme = useOcTheme();
  const frame = OcFieldContext();
  const focus = signal(false);
  const size = () => props.size ?? frame?.size ?? 'md';
  const multiline = () => props.multiline ?? props.as === 'textarea';
  const height = () => controlHeight(theme, size()) - (frame ? 2 * hairline() : 0);
  const disabled = () => props.disabled ?? frame?.disabled;
  const readonly = () => props.readonly ?? frame?.readonly;
  const invalid = () => props.invalid ?? frame?.invalid;
  const variant = () => props.variant ?? 'filled';
  const color = () => theme.color(invalid() ? 'danger' : focus() ? 'border-accent'
    : variant() === 'plain' ? 'bg-input' : 'border-default');
  const [, input] = split(props, ['as', 'size', 'onChange', 'readonly', 'invalid', 'busy',
    'fullWidth', 'mono', 'variant', 'style', 'disabled', 'multiline', 'onFocus', 'onBlur']);
  return <Input
    {...input} disabled={disabled()} readonly={readonly()} multiline={multiline()}
    onChange={({ value }) => props.onChange?.(value)}
    onFocus={() => { focus.set(true); props.onFocus?.(); }}
    onBlur={() => { focus.set(false); props.onBlur?.(); }}
    style={[{
      width: props.fullWidth ? '100%' : undefined, minHeight: height(), height: multiline() ? undefined : height(),
      backgroundColor: frame || variant() !== 'filled' ? 'transparent' : theme.color(readonly() ? 'bg-raised' : 'bg-input'),
      borderWidth: frame || variant() === 'underline' ? 0 : hairline(),
      borderBottomWidth: !frame && variant() === 'underline' ? hairline() : undefined,
      borderRadius: frame || variant() !== 'filled' ? 0 : theme.number('radius-control'),
      borderColor: !focus() && !invalid() && variant() === 'plain' ? 'transparent' : color(),
      paddingHorizontal: frame || variant() === 'underline' ? 0 : theme.number('space-xs'),
      paddingVertical: multiline() ? theme.number('space-2xs') : 0,
      color: theme.color(disabled() ? 'fg-disabled' : readonly() ? 'fg-muted' : 'fg-default'),
      fontFamily: theme.token(props.mono ? 'font-mono' : 'font-sans'),
      fontSize: theme.number(`text-${controlFont(size())}`),
    }, props.style]}
  />;
}
