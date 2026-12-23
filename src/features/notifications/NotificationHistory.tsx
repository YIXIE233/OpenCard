import { Scroll, View } from 'nsh';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { NotificationStore } from './notificationStore';

export interface NotificationHistoryProps {
  store: NotificationStore;
  testID?: string;
}

/** History panel port: newest row first, right-aligned wrapping copy. */
export function NotificationHistory(props: NotificationHistoryProps) {
  const theme = useOcTheme();
  const rows = () => [...props.store.notices()].reverse();
  return <>{rows().length > 0 && <Scroll testID={props.testID ?? 'notification-history'} style={{ maxHeight: 360 }}>
    <View
      accessibilityLabel="Title bar messages"
      style={{
        gap: theme.number('space-sm'), padding: theme.number('space-xs'),
        paddingRight: theme.number('space-sm'), width: 420, maxWidth: 420,
      }}
    >
      {rows().map(notice => <View
        testID={`notification-history-${notice.id}`}
        style={{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end',
          gap: theme.number('space-2xs'),
        }}
      >
        {notice.icon && <OcIcon name={notice.icon} size="sm" tone={notice.tone ?? notice.severity} />}
        <OcText size="xs">{notice.message}</OcText>
      </View>)}
    </View>
  </Scroll>}</>;
}
