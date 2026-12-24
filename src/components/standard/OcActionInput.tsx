import { signal } from 'nsh';
import type { InputRef } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { controlHeight } from '../base/control';
import type { OcViewProps } from '../base/control';
import { OcFieldInput } from '../base/OcFieldInput';
import type { ActionButtonSize, OcActionInputItem } from './actionTypes';
// OcActionInputItem is the Vue OcActionInput type; named *Item here to avoid clash with component.
export interface OcActionInputProps extends OcViewProps {
  item: OcActionInputItem; size?: ActionButtonSize;
  onChange?: (value: string) => void; onBlur?: () => void;
}
export function OcActionInput(props: OcActionInputProps) {
  const theme = useOcTheme();
  const draft = signal<string | null>(null);
  const composing = signal(false);
  let inputRef: InputRef | null = null;
  let cancelOnBlur = false;
  const size = () => props.size ?? 'sm';
  const value = () => draft() ?? props.item.value;
  const commit = () => {
    const v = draft(); draft.set(null);
    if (v !== null && v !== props.item.value) props.onChange?.(v);
  };
  const widthPx = () => Math.max(theme.number('size-sm'), props.item.width * theme.number('text-sm') * 0.62);
  return <OcFieldInput testID={props.testID} ref={r => { inputRef = r as InputRef | null; }}
    accessibilityLabel={props.accessibilityLabel ?? props.item.title}
    size={size()} value={value()} placeholder={props.item.placeholder}
    autoFocus={props.item.autofocus}
    style={[{
      width: widthPx(), height: controlHeight(theme, size()), minHeight: 0,
      textAlign: props.item.live ? undefined : 'center',
    }, props.style]}
    captureKeys={['escape']}
    onFocus={() => { if (!props.item.live) { const len = value().length; inputRef?.setSelection(0, len); } }}
    onChange={v => {
      draft.set(v);
      if (props.item.live && !composing()) { draft.set(null); if (v !== props.item.value) props.onChange?.(v); }
    }}
    onCompositionChange={e => composing.set(e.composing)}
    onKeyDown={e => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      if (e.key === 'Escape') { cancelOnBlur = true; draft.set(null); inputRef?.blur(); }
    }}
    onSubmit={() => { commit(); inputRef?.blur(); }}
    onBlur={() => {
      if (cancelOnBlur || props.item.commitOnBlur === false) { cancelOnBlur = false; draft.set(null); }
      else commit();
      props.onBlur?.();
    }} />;
}
