import { signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import type { FontEditorPorts } from './FontSpecimenPort';
import type {
  FontFaceFile,
  FontFaceIdentity,
} from './FontSpecimenModel';
import { ProjectFontSpecimen } from './ProjectFontSpecimen';

export interface FontDiffSide {
  label: string;
  identity: FontFaceIdentity | null;
  file?: FontFaceFile;
}

export interface FontDiffViewProps {
  before: FontDiffSide;
  after: FontDiffSide;
  ports: FontEditorPorts;
  sample?: string;
  baseSizePx?: number;
  testID?: string;
}

const FALLBACK_FILE: FontFaceFile = { weight: 'normal', style: 'upright', source: '' };

function DiffSide(props: {
  sideName: string;
  side: FontDiffSide;
  specimen: FontEditorPorts['specimen'];
  sample: string;
  baseSizePx?: number;
}) {
  const theme = useOcTheme();
  return <View testID={'side-' + props.sideName}
    style={{ flex: 1, minWidth: 0, gap: theme.number('space-xs') }}>
    <OcText size="sm" bold>{props.side.label}</OcText>
    {props.side.identity
      ? <ProjectFontSpecimen
        faces={[{
          file: props.side.file ?? FALLBACK_FILE,
          identity: props.side.identity,
        }]}
        sample={props.sample}
        baseSizePx={props.baseSizePx}
        specimen={props.specimen}
        captionTestID={'side-' + props.sideName + '-caption'}
        sampleTestID={'side-' + props.sideName + '-sample'}
      />
      : <OcEmpty label={t('fontPreview.loadFailed')} />}
  </View>;
}

// Two physical fonts side by side. One live shared sample drives both sides;
// swap exchanges the identities in place. Same family name never merges sides:
// each side is keyed by its own physical identity inside the specimen port.
export function FontDiffView(props: FontDiffViewProps) {
  const theme = useOcTheme();
  const sample = signal(props.sample ?? t('fontPreview.sample'));
  const swapped = signal(false);
  const beforeSide = () => swapped() ? props.after : props.before;
  const afterSide = () => swapped() ? props.before : props.after;
  return <View testID={props.testID} style={{ gap: theme.number('space-md'), padding: theme.number('space-lg') }}>
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm'),
    }}>
      <OcText size="sm">{t('fontPreview.tryLabel')}</OcText>
      <OcButton testID="swap" variant="soft" label={t('editorUi.swap')}
        accessibilityLabel={t('editorUi.swap')}
        onPress={() => swapped.set(!swapped())} />
    </View>
    <OcFieldInput
      testID="sample"
      accessibilityLabel={t('fontPreview.tryLabel')}
      placeholder={t('fontPreview.tryPlaceholder')}
      value={sample()}
      fullWidth
      onChange={value => sample.set(value)}
    />
    <View style={{ flexDirection: 'row', gap: theme.number('space-md') }}>
    <DiffSide
      sideName="before"
      side={beforeSide()}
      specimen={props.ports.specimen}
      sample={sample()}
      baseSizePx={props.baseSizePx}
    />
    <DiffSide
      sideName="after"
      side={afterSide()}
      specimen={props.ports.specimen}
      sample={sample()}
      baseSizePx={props.baseSizePx}
    />
    </View>
  </View>;
}
