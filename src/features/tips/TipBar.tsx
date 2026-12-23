import { View } from 'nsh';
import type { KeyEvent } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { TipStore } from './tipStore';

export interface TipBarProps {
  store: TipStore;
  testID?: string;
  /** Extra hook after the tip is dismissed through this bar. */
  onDismiss?: () => void;
}

/** Titlebar tip row: lightbulb tip icon plus copy, dismissible by button or Escape. */
export function TipBar(props: TipBarProps) {
  const theme = useOcTheme();
  const dismiss = () => {
    props.store.dismissTip();
    props.onDismiss?.();
  };
  const onKeyDown = (event: KeyEvent) => {
    if (event.key === 'Escape') dismiss();
  };
  return <>{props.store.visible() && props.store.current() && <View
    testID={props.testID ?? 'tip-bar'}
    role="status"
    focusable
    onKeyDown={onKeyDown}
    style={{
      flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
      maxWidth: 420, paddingHorizontal: theme.number('space-2xs'),
    }}
  >
    <OcIcon name="mdiLightbulbOnOutline" size="sm" tone="warning" />
    <OcText size="xs" tone="muted" truncate testID="tip-bar-message">{props.store.message()}</OcText>
    <OcButton
      variant="ghost" size="sm" iconOnly icon="mdiClose" label="Dismiss tip"
      accessibilityLabel="Dismiss tip" testID="tip-dismiss" onPress={dismiss}
    />
  </View>}</>;
}
