import { cleanup, effect, linkedSignal, signal, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcSize, OcViewProps } from '../base/control';
import { OcFieldFrame } from '../base/OcFieldFrame';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { OcOverlayMarker } from './OcOverlayMarker';
import { OcSelectList } from './OcSelectList';
import type { OcSelectOption } from './OcSelectList';
export type { OcSelectOption };
let selectSeq = 0;
export interface OcSelectProps extends OcViewProps {
  modelValue?: string; options: readonly OcSelectOption[]; placeholder?: string; emptyText?: string;
  size?: OcSize; fullWidth?: boolean; disabled?: boolean; readonly?: boolean; invalid?: boolean; busy?: boolean;
  maxHeight?: number;
  onChange?: (value: string) => void; onCommit?: (value: string) => void;
  onUpdateModelValue?: (value: string) => void; onOpenChange?: (open: boolean) => void;
}
export function OcSelect(props: OcSelectProps) {
  const theme = useOcTheme();
  const id = 'oc-select-' + (++selectSeq);
  const open = signal(false);
  const triggerWidth = signal(0);
  let triggerRef: ViewRef | null = null;
  let typeahead = ''; let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTypeahead = () => { typeahead = ''; if (timer) clearTimeout(timer); timer = null; };
  cleanup(clearTypeahead);
  const selected = () => props.options.find(o => o.value === (props.modelValue ?? ''));
  const resolveInitial = () => {
    const s = props.options.findIndex(o => o.value === (props.modelValue ?? '') && !o.disabled);
    return s >= 0 ? s : props.options.findIndex(o => !o.disabled);
  };
  const activeIndex = linkedSignal(() => open() ? resolveInitial() : -1);
  const closeSelect = (restore: boolean) => {
    if (open()) { open.set(false); props.onOpenChange?.(false); }
    clearTypeahead();
    if (restore) triggerRef?.focus();
  };
  const setOpen = (next: boolean) => {
    if (open() === next) return;
    if (!next) { closeSelect(false); return; }
    open.set(true); props.onOpenChange?.(true);
  };
  const toggle = () => { if (props.disabled || props.readonly || props.busy) return; setOpen(!open()); };
  const commit = (o: OcSelectOption) => {
    if (o.disabled) return;
    props.onUpdateModelValue?.(o.value); props.onChange?.(o.value); props.onCommit?.(o.value);
    closeSelect(true);
  };
  const moveActive = (d: 1 | -1) => {
    if (!props.options.length) return;
    let n = activeIndex();
    for (let c = 0; c < props.options.length; c++) {
      n = (n + d + props.options.length) % props.options.length;
      if (!props.options[n]?.disabled) { activeIndex.set(n); return; }
    }
  };
  effect(() => {
    if ((props.disabled || props.readonly || props.busy) && open()) queueMicrotask(() => closeSelect(false));
  });
  const onKey = (e: { key: string; modifiers: { control: boolean; alt: boolean; platform: boolean } }) => {
    if (props.disabled || props.readonly || props.busy) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') { if (!open()) setOpen(true); else moveActive(k === 'ArrowDown' ? 1 : -1); return; }
    if ((k === 'Home' || k === 'End') && open()) {
      const idx = props.options.map((_, i) => i).filter(i => !props.options[i]?.disabled);
      activeIndex.set(k === 'Home' ? (idx[0] ?? -1) : (idx[idx.length - 1] ?? -1)); return;
    }
    if (k === 'Enter' || k === ' ') {
      const option = props.options[activeIndex()];
      if (!open()) setOpen(true);
      else if (option) commit(option);
      return;
    }
    if (k === 'Escape' && open()) { closeSelect(true); return; }
    if (k === 'Tab') { closeSelect(false); return; }
    if (k.length === 1 && !e.modifiers.control && !e.modifiers.platform && !e.modifiers.alt) {
      typeahead += k.toLocaleLowerCase();
      if (!open()) setOpen(true);
      const m = props.options.findIndex(o => !o.disabled && o.label.toLocaleLowerCase().startsWith(typeahead));
      if (m >= 0) activeIndex.set(m);
      if (timer) clearTimeout(timer);
      timer = setTimeout(clearTypeahead, 500);
    }
  };
  return <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
    style={[{ width: props.fullWidth ? '100%' : undefined, minWidth: 0 }, props.style]}>
    <OcFieldFrame size={props.size ?? 'md'} fullWidth={props.fullWidth} disabled={props.disabled}
      readonly={props.readonly} invalid={props.invalid} busy={props.busy}>
      <View ref={r => { triggerRef = r as ViewRef | null; }} role="combobox" focusable={!props.disabled}
        disabled={props.disabled} accessibilityLabel={selected()?.label ?? props.placeholder ?? 'Select'}
        accessibilityState={{ expanded: open(), disabled: props.disabled, hasPopup: true }}
        onPress={toggle} onKeyDown={onKey}
        captureKeys={['down', 'up', 'home', 'end', 'enter', 'space', 'escape']}
        onLayout={e => triggerWidth.set(e.bounds.size.width)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'), width: '100%', minWidth: 0, height: '100%' }}>
        <View style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
          {selected() ? <OcText truncate style={selected()?.labelStyle}>{selected()!.label}</OcText>
            : <OcText truncate tone="muted">{props.placeholder ?? 'Select'}</OcText>}
        </View>
        <View style={{ transform: [{ rotate: open() ? '180deg' : '0deg' }] }}>
          <OcIcon name="mdiChevronDown" size="sm" tone="muted" />
        </View>
      </View>
    </OcFieldFrame>
    <OcOverlayMarker group={id} anchor={triggerRef} placement="bottom-start" maxHeight={props.maxHeight ?? 240} open={open()}
      onOpenChange={v => { if (!v && open()) closeSelect(false); }}>
      <View style={{
        width: triggerWidth() || undefined, maxHeight: props.maxHeight ?? 240,
        backgroundColor: theme.color('bg-surface'), borderRadius: theme.number('radius-control'),
        overflow: 'hidden',
      }}>
        <OcSelectList id={id + '-listbox'} options={props.options} activeIndex={activeIndex()}
          modelValue={props.modelValue ?? ''} emptyText={props.emptyText ?? 'No options'}
          onActivate={i => { if (!props.options[i]?.disabled) activeIndex.set(i); }}
          onSelect={commit} />
      </View>
    </OcOverlayMarker>
  </View>;
}
