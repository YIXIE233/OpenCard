import { View } from 'nsh';
import { t } from '../../foundation/i18n';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import { ExportSectionTitle } from './ExportFields';
import type { ExportProfile } from './exportTypes';

export interface ExportProfileManagerProps {
  profiles: readonly ExportProfile[];
  activeId: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

export function ExportProfileManager(props: ExportProfileManagerProps) {
  const theme = useOcTheme();
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
      <ExportSectionTitle title={t('projectExport.profiles')} />
      <Each of={props.profiles} key={profile => profile.id}>
        {profile => (
          <View style={{
            flexDirection: 'row', alignItems: 'center',
            gap: theme.number('space-md'), minWidth: 0,
          }}>
            <OcButton
              label={profile().name}
              variant="ghost"
              active={props.activeId === profile().id}
              disabled={props.disabled}
              onPress={() => props.onSelect(profile().id)}
            />
            <OcText size="xs" tone="subtle">
              {profile().rule.kind + ' / ' + profile().id}
            </OcText>
          </View>
        )}
      </Each>
      <OcButton
        label={t('projectExport.newProfile')}
        variant="outline"
        disabled={props.disabled}
        onPress={() => props.onCreate()}
      />
    </View>
  );
}
