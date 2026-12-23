import { View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { RemoteResourcePolicy, RemoteResourcePolicyMode } from './networkPolicy';

export interface NetworkPolicyBadgeProps {
  /** Undefined policy means deny, matching the runtime semantics. */
  policy?: RemoteResourcePolicy | null;
  testID?: string;
}

export function remotePolicyModeKey(mode: RemoteResourcePolicyMode): string {
  return mode === 'allow-all' ? 'allowAll' : mode;
}

export function remotePolicyLabel(policy?: RemoteResourcePolicy | null): string {
  const mode = policy?.mode ?? 'deny';
  return t('projectConfig.remoteResources.' + remotePolicyModeKey(mode));
}

/** Compact pill naming the project's remote-resource mode. */
export function NetworkPolicyBadge(props: NetworkPolicyBadgeProps) {
  const theme = useOcTheme();
  const tone = () => props.policy?.mode === 'allow-all' ? 'warning' : props.policy?.mode === 'allowlist' ? 'accent' : 'muted';
  return (
    <View
      testID={props.testID ?? 'network-policy-badge'}
      accessibilityLabel={t('projectConfig.remoteResources.title') + ': ' + remotePolicyLabel(props.policy)}
      style={{
        flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.number('space-xs'),
        paddingVertical: theme.number('space-2xs'), borderRadius: theme.number('radius-pill'),
        borderWidth: hairline(), borderColor: theme.color('border-default'),
        backgroundColor: theme.color('bg-raised'),
      }}
    >
      <OcText size="xs" tone={tone()} bold>{remotePolicyLabel(props.policy)}</OcText>
    </View>
  );
}
