import { signal, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import type { OcViewProps } from '../base/control';
import { OcActionButton } from './OcActionButton';
import { normalizeNodeTail } from './actionTypes';
import type { OcNodeTailPart } from './actionTypes';

// NSH has no CSS custom-property reveal like Vue's --oc-node-tail-action-display:
// hover/focus-within state is tracked here on the root; the tree host can also
// pass actionVisibility="always". There is no data-tree-interactive equivalent,
// so hosts must keep row drag from starting on the action wrapper themselves.
export interface OcNodeTailProps extends OcViewProps {
  tail: OcNodeTailPart | readonly OcNodeTailPart[];
  actionVisibility?: 'on-interaction' | 'always';
  buttonTabindex?: number;
  onAction?: (payload: { key: string }) => void;
}
export function OcNodeTail(props: OcNodeTailProps) {
  const theme = useOcTheme();
  const revealed = signal(false);
  const actionShown = (alwaysVisible?: boolean) =>
    props.actionVisibility === 'always' || alwaysVisible === true || revealed();
  const renderPart = (part: OcNodeTailPart) => {
    if (typeof part === 'string') return (
      <View style={{ minWidth: 0, flexShrink: 1 }}>
        <OcText tone="muted" size="xs" truncate>{part}</OcText>
      </View>
    );
    if (part.type === 'badge') return (
      <View role="image" accessibilityLabel={part.label}
        tooltip={<OcText size="xs">{part.label}</OcText>}
        style={{ flexShrink: 0, flexDirection: 'row', alignItems: 'center' }}>
        <OcIcon name={part.icon} tone={part.tone} size="sm" />
      </View>
    );
    return (
      <View
        style={{ display: actionShown(part.alwaysVisible) ? 'flex' : 'none', flexShrink: 0, flexDirection: 'row', alignItems: 'center' }}>
        <OcActionButton action={part} size="sm" variant="ghost" buttonTabindex={props.buttonTabindex}
          onSelect={p => props.onAction?.({ key: p.key })} />
      </View>
    );
  };
  return (
    <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      onMouseEnter={() => revealed.set(true)} onMouseLeave={() => revealed.set(false)}
      onFocusIn={() => revealed.set(true)} onFocusOut={() => revealed.set(false)}
      style={[{
        flexDirection: 'row', alignItems: 'center', minWidth: 0,
        gap: theme.number('space-2xs'),
      }, props.style]}>
      {normalizeNodeTail(props.tail).map(renderPart)}
    </View>
  );
}
