import { effect, Scroll, View } from 'nsh';
import type { ViewProps, ViewRef } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { OcViewProps } from '../base/control';
import { OcIcon } from '../base/OcIcon';
import { OcRow } from './OcRow';
import { OcOverflowText } from './OcOverflowText';
export interface OcAutocompleteItem {
  key: string; label: string; detail?: string; icon?: string;
  thumbnailStyle?: ViewProps['style']; thumbnailLabel?: string; labelStyle?: ViewProps['style'];
}
export function completionOptionId(listId: string, key: string): string { return listId + '-option-' + key; }
export interface OcAutocompleteListProps extends OcViewProps {
  id: string; items: readonly OcAutocompleteItem[]; activeKey: string | null; maxHeight?: number;
  onActivate?: (key: string) => void; onSelect?: (key: string) => void;
}
export function OcAutocompleteList(props: OcAutocompleteListProps) {
  const theme = useOcTheme();
  const refs = new Map<string, ViewRef>();
  effect(() => {
    const k = props.activeKey; if (!k) return;
    refs.get(k)?.reveal();
  });
  return <Scroll testID={props.testID ?? props.id} accessibilityLabel={props.accessibilityLabel}
    ref={node => { if (typeof props.ref === 'function') props.ref(node); }}
    style={[{ minWidth: 240, maxWidth: 420, maxHeight: props.maxHeight ?? theme.number('list-max-height-sm') }, props.style]}
    contentStyle={{ padding: theme.number('space-2xs') }}>
    <View role="listbox" style={{ flexDirection: 'column' }}>
      {props.items.map(item => <OcRow
        ref={r => { if (r) refs.set(item.key, r as ViewRef); else refs.delete(item.key); }}
        testID={completionOptionId(props.id, item.key)}
        role="option" focusable={false}
        active={item.key === props.activeKey}
        accessibilityState={{ selected: item.key === props.activeKey }}
        onMouseEnter={() => props.onActivate?.(item.key)}
        onPress={() => props.onSelect?.(item.key)}
        leading={item.icon ? <OcIcon name={item.icon} size="sm" />
          : item.thumbnailStyle ? <View role="image" accessibilityLabel={item.thumbnailLabel ?? item.label}
            style={[item.thumbnailStyle, {
              width: theme.number('icon-size-sm'), height: theme.number('icon-size-sm'),
            }]} />
          : undefined}
        title={<View style={{ flexDirection: 'row', alignItems: 'baseline', gap: theme.number('space-sm'), minWidth: 0 }}>
          <OcOverflowText text={item.label} active={item.key === props.activeKey} />
          {item.detail ? <OcOverflowText text={item.detail} active={item.key === props.activeKey} align="right" /> : null}
        </View>} />)}
    </View>
  </Scroll>;
}
