import { View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';

export interface FeedbackBadgeProps {
  unreadCount: number;
  showZero?: boolean;
  testID?: string;
  onPress?: () => void;
}

/** Unread-replies pill; hidden at zero unless showZero is set. */
export function FeedbackBadge(props: FeedbackBadgeProps) {
  const theme = useOcTheme();
  if (props.unreadCount <= 0 && !props.showZero) return null;
  const label = t('app.feedback.unreadReplies', { count: props.unreadCount });
  const testID = props.testID ?? 'feedback-badge';
  if (props.onPress) {
    return (
      <OcButton
        size="sm"
        variant="soft"
        label={label}
        testID={testID}
        onPress={() => props.onPress?.()}
      />
    );
  }
  return (
    <View
      testID={testID}
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: theme.number('space-xs'),
        paddingVertical: theme.number('space-2xs'),
        borderRadius: theme.number('radius-pill'),
        borderWidth: hairline(),
        borderColor: theme.color('border-default'),
        backgroundColor: theme.color('bg-raised'),
      }}
    >
      <OcText size="xs" tone={props.unreadCount > 0 ? 'accent' : 'muted'} bold>
        {label}
      </OcText>
    </View>
  );
}
