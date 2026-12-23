import { View } from 'nsh';
import type { KeyEvent } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { NotificationStore, ShellNotification } from './notificationStore';

export interface NotificationStackProps {
  store: NotificationStore;
  testID?: string;
  /** Newest toasts shown; older active ones stay in history. Default 3. */
  maxVisible?: number;
}

function Toast(props: { store: NotificationStore; notice: ShellNotification }) {
  const theme = useOcTheme();
  const notice = props.notice;
  const onKeyDown = (event: KeyEvent) => {
    if (event.key === 'Escape') props.store.dismiss(notice.id);
  };
  return <View
    testID={`notification-${notice.id}`}
    role="status"
    focusable
    onKeyDown={onKeyDown}
    style={{
      flexDirection: 'row', alignItems: 'flex-start', gap: theme.number('space-2xs'),
      maxWidth: 420, padding: theme.number('space-sm'),
      backgroundColor: theme.color('bg-surface'),
      borderWidth: hairline(), borderColor: theme.color('border-default'),
      borderRadius: theme.number('radius-control'),
      boxShadow: theme.token('shadow-lg'),
    }}
  >
    {notice.icon && <OcIcon name={notice.icon} size="sm" tone={notice.tone ?? notice.severity} />}
    <View style={{ flex: 1, gap: theme.number('space-2xs') }}>
      <OcText size="xs" tone="muted">{notice.message}</OcText>
      {notice.actions.length > 0 && <View style={{ flexDirection: 'row', gap: theme.number('space-2xs') }}>
        {notice.actions.map(action => <OcButton
          variant="soft" size="sm" label={action.label} icon={action.icon}
          testID={`notification-action-${notice.id}-${action.id}`}
          onPress={() => props.store.runAction(notice.id, action.id)}
        />)}
      </View>}
    </View>
    <OcButton
      variant="ghost" size="sm" iconOnly icon="mdiClose" label="Dismiss notification"
      accessibilityLabel="Dismiss notification" testID={`notification-dismiss-${notice.id}`}
      onPress={() => props.store.dismiss(notice.id)}
    />
  </View>;
}

/** Active toast stack, newest first. Dismissed/expired notices leave the stack. */
export function NotificationStack(props: NotificationStackProps) {
  const theme = useOcTheme();
  const shown = () => [...props.store.active()].reverse().slice(0, props.maxVisible ?? 3);
  return <>{shown().length > 0 && <View
    testID={props.testID ?? 'notification-stack'}
    style={{ gap: theme.number('space-sm'), alignItems: 'flex-end' }}
  >
    {shown().map(notice => <Toast store={props.store} notice={notice} />)}
  </View>}</>;
}
