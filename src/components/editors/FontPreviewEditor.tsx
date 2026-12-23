import { effect, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { FontDiffView } from './FontDiffView';
import type { FontDiffSide } from './FontDiffView';
import type { FontEditorPorts } from './FontSpecimenPort';
import type {
  FontFaceFile,
  FontFaceIdentity,
} from './FontSpecimenModel';
import { ProjectFontSpecimen } from './ProjectFontSpecimen';

export interface FontPreviewEditorProps {
  identity: FontFaceIdentity | null;
  displayName: string;
  source?: string;
  file?: FontFaceFile;
  ports: FontEditorPorts;
  diff?: { before: FontDiffSide; after: FontDiffSide } | null;
  sample?: string;
  baseSizePx?: number;
  testID?: string;
}

export function FontPreviewEditor(props: FontPreviewEditorProps) {
  const theme = useOcTheme();
  const sample = signal(props.sample ?? t('fontPreview.sample'));
  const identity = signal(props.identity);
  const failed = signal('');
  const repairing = signal(false);
  let revision = 0;
  effect(() => {
    revision++;
    identity.set(props.identity);
    failed.set('');
    repairing.set(false);
  });
  const repair = async () => {
    const current = identity();
    if (!current || !props.ports.repairFont || repairing()) return;
    const request = revision;
    repairing.set(true);
    try {
      const replacement = await props.ports.repairFont(current);
      if (revision === request) {
        failed.set('');
        identity.set(replacement);
      }
    } catch (error) {
      if (revision === request) failed.set(t('fontPreview.repairFailed', { message: String(error) }));
    } finally {
      if (revision === request) repairing.set(false);
    }
  };
  const face = (current: FontFaceIdentity) => ({
    file: props.file ?? { weight: 'normal' as const, style: 'upright' as const, source: props.source ?? '' }, identity: current,
  });
  return <View testID={props.testID} style={{ flex: 1, gap: theme.number('space-md') }}>
    {props.diff ? <FontDiffView before={props.diff.before} after={props.diff.after} ports={props.ports}
      sample={props.sample} baseSizePx={props.baseSizePx} /> : <View style={{ gap: theme.number('space-sm') }}>
      <OcText bold>{t('fontPreview.title', { name: props.displayName })}</OcText>
      <OcText size="sm" tone="muted">{t('fontPreview.subtitle')}</OcText>
      <OcFieldInput testID="sample" accessibilityLabel={t('fontPreview.tryLabel')}
        value={sample()} onChange={sample.set} placeholder={t('fontPreview.tryPlaceholder')} fullWidth />
      {identity() && !failed() ? <ProjectFontSpecimen faces={[face(identity()!)]} sample={sample()}
        baseSizePx={props.baseSizePx} specimen={props.ports.specimen} onFailure={failed.set} /> : <View>
        <OcText tone="danger">{failed() || t('fontPreview.loadFailed')}</OcText>
        {identity() && props.ports.repairFont ? <OcButton testID="repair" disabled={repairing()} onPress={repair}
          label={repairing() ? t('fontPreview.repairing') : t('fontPreview.attemptRepair')} /> : null}
      </View>}
    </View>}
  </View>;
}
