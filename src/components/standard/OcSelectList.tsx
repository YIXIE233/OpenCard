import { Scroll, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { OcRow } from './OcRow';
export interface OcSelectOption { value: string; label: string; disabled?: boolean; labelStyle?: ViewProps['style'] }
export interface OcSelectListProps extends OcViewProps {
  id?: string; options: readonly OcSelectOption[]; activeIndex: number; modelValue: string; emptyText: string;
  onActivate?: (index: number) => void; onSelect?: (option: OcSelectOption) => void;
}
export function OcSelectList(props: OcSelectListProps) {
  const theme = useOcTheme();
  return <Scroll testID={props.testID ?? props.id} accessibilityLabel={props.accessibilityLabel}
    ref={node => { if (typeof props.ref === 'function') props.ref(node); }}
    style={[{ maxHeight: '100%' }, props.style]}
    contentStyle={{ padding: theme.number('space-2xs') }}>
    <View role="listbox" style={{ flexDirection: 'column' }}>
      {props.options.map((option, index) => <OcRow as="button"
        testID={props.id ? props.id + '-option-' + index : undefined}
        role="option" focusable={false} disabled={option.disabled}
        active={index === props.activeIndex} selected={option.value === props.modelValue}
        accessibilityState={{ selected: option.value === props.modelValue, disabled: option.disabled }}
        onMouseEnter={() => props.onActivate?.(index)}
        onPress={() => { if (!option.disabled) props.onSelect?.(option); }}
        title={<OcText truncate style={option.labelStyle}>{option.label}</OcText>}
        append={option.value === props.modelValue ? <OcIcon name="mdiCheck" size="sm" /> : undefined} />)}
      {props.options.length === 0 ? <View style={{ padding: theme.number('space-sm'), alignItems: 'center' }}>
        <OcText tone="muted" size="sm">{props.emptyText}</OcText>
      </View> : null}
    </View>
  </Scroll>;
}
