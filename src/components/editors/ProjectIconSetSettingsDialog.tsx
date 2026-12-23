import { linkedSignal, View } from 'nsh';
import type { JSX } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcDialog } from '../standard/OcDialog';
import type { ProjectIconSetSettingsRequest } from './ProjectIconModel';

export type { ProjectIconSetSettingsRequest };

export interface ProjectIconSetSettingsDialogProps {
  open: boolean;
  name?: string;
  seriesKey?: string;
  busy?: boolean;
  testID?: string;
  onClose?: () => void;
  onSubmit?: (request: ProjectIconSetSettingsRequest) => void;
}

/**
 * Rename-only settings for one icon set (port of ProjectIconSetSettingsDialog.vue).
 * The key is the set's folder name and is shown read-only; blank names are invalid.
 */
export function ProjectIconSetSettingsDialog(props: ProjectIconSetSettingsDialogProps) {
  const theme = useOcTheme();
  const draftName = linkedSignal(() => props.open ? props.name ?? '' : '');
  const valid = () => draftName().trim().length > 0;

  const submit = () => {
    if (props.busy || !valid()) return;
    props.onSubmit?.({ name: draftName().trim() });
  };

  const field = (label: string, control: JSX.Element) => (
    <View style={{ gap: theme.number('space-xs') }}>
      <OcText size="sm">{label}</OcText>
      {control}
    </View>
  );

  return (
    <OcDialog
      open={props.open}
      testID={props.testID}
      title={t('projectConfig.icons.configureIconSet')}
      as="form"
      size="sm"
      closeOnBackdrop
      onRequestClose={() => props.onClose?.()}
      onSubmit={submit}
      footer={<>
        <OcButton disabled={props.busy} onPress={() => props.onClose?.()}>
          {t('projectConfig.icons.cancel')}
        </OcButton>
        <OcButton variant="solid" accessibilityLabel={t('projectConfig.icons.save')} disabled={!valid() || props.busy} onPress={submit}>
          {t('projectConfig.icons.save')}
        </OcButton>
      </>}
    >
      <View style={{ gap: theme.number('space-sm') }}>
        {field(t('projectConfig.icons.iconSetName'), (
          <OcFieldInput
            fullWidth value={draftName()} invalid={!valid()}
            accessibilityLabel={t('projectConfig.icons.iconSetName')}
            onChange={value => draftName.set(value)}
          />
        ))}
        {field(t('projectConfig.icons.iconSetKey'), (
          <OcFieldInput
            fullWidth mono disabled value={props.seriesKey ?? ''}
            accessibilityLabel={t('projectConfig.icons.iconSetKey')}
          />
        ))}
        {!valid() ? (
          <OcText tone="danger" size="sm">
            {t('projectConfig.icons.invalidIconSetName')}
          </OcText>
        ) : null}
      </View>
    </OcDialog>
  );
}
