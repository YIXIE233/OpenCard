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
  previewFamily?: string;
  testID?: string;
}

export function FontPreviewEditor(props: FontPreviewEditorProps) {
  const theme = useOcTheme();
  const sample = signal(props.sample ?? t('fontPreview.sample'));
  const identity = signal(props.identity);
  const failed = signal('');
  const repairing = signal(false);
  const editing = signal(false);
  const size = () => props.baseSizePx ?? 48;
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
      sample={props.sample} baseSizePx={props.baseSizePx} /> : <View style={{ flex: 1, gap: theme.number('space-sm') }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 32 }}>
        <OcText bold>{props.displayName}</OcText>
        <OcText size="sm" tone="muted">{t('fontPreview.subtitle')}</OcText>
      </View>
      {identity() && !failed() ? <View style={{ flex: 1, padding: 16, gap: 6, backgroundColor: theme.color('bg-raised') }}>
        <OcText tone="muted">{t('fontPreview.tryLabel')}</OcText>
        <View style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
          <OcFieldInput testID="sample" accessibilityLabel={t('fontPreview.tryLabel')} multiline
            onFocus={() => editing.set(true)} onBlur={() => editing.set(false)}
            style={{ flex: 1, padding: 16, fontFamily: props.previewFamily ?? theme.token('font-sans'), fontSize: size(),
              lineHeight: Math.round(size() * 1.33), color: editing() ? theme.color('fg-default') : 'transparent' }}
            value={sample()} onChange={sample.set} placeholder={t('fontPreview.tryPlaceholder')} fullWidth />
          <View style={{ position: 'absolute', left: 16, top: 16, right: 16, pointerEvents: 'none',
            opacity: editing() || !sample() ? 0 : 1 }}>
            <ProjectFontSpecimen plain faces={[face(identity()!)]} sample={sample()}
              baseSizePx={size()} specimen={props.ports.specimen} onFailure={failed.set} />
          </View>
        </View>
      </View> : <View>
        <OcText tone="danger">{failed() || t('fontPreview.loadFailed')}</OcText>
        <OcText tone="muted">{t('fontPreview.repairDescription')}</OcText>
        {identity() && props.ports.repairFont ? <OcButton testID="repair" disabled={repairing()} onPress={repair}
          label={repairing() ? t('fontPreview.repairing') : t('fontPreview.attemptRepair')} /> : null}
      </View>}
    </View>}
  </View>;
}
