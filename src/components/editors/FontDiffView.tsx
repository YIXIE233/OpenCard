import { Scroll, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcEmpty } from '../base/OcEmpty';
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
    style={{ flex: 1, minWidth: 0, borderLeftWidth: props.sideName === 'after' ? 1 : 0, borderColor: theme.color('border-muted') }}>
    <OcText testID={'side-' + props.sideName + '-caption'} size="sm" tone="muted" truncate
      style={{ backgroundColor: theme.color('bg-raised'), borderBottomWidth: 1, borderColor: theme.color('border-muted'),
        paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs') }}>{props.side.label}</OcText>
    <Scroll style={{ flex: 1 }} contentStyle={{ flexGrow: 1, justifyContent: 'center', padding: theme.number('space-lg') }}>
    {props.side.identity
      ? <ProjectFontSpecimen plain
        faces={[{
          file: props.side.file ?? FALLBACK_FILE,
          identity: props.side.identity,
        }]}
        sample={props.sample}
        baseSizePx={props.baseSizePx}
        specimen={props.specimen}
        sampleTestID={'side-' + props.sideName + '-sample'}
      />
      : <OcEmpty label={t('fontPreview.loadFailed')} />}
    </Scroll>
  </View>;
}

// Two physical fonts side by side. One shared sample drives both sides;
// the revision order is fixed. Same family name never merges sides:
// each side is keyed by its own physical identity inside the specimen port.
export function FontDiffView(props: FontDiffViewProps) {
  const theme = useOcTheme();
  const sample = () => props.sample ?? t('fontPreview.sample');
  const size = () => props.baseSizePx ?? 48;
  const beforeSide = () => props.before;
  const afterSide = () => props.after;
  return <View testID={props.testID} style={{ flex: 1, minHeight: 0, flexDirection: 'row', backgroundColor: theme.color('bg-base') }}>
    <DiffSide
      sideName="before"
      side={beforeSide()}
      specimen={props.ports.specimen}
      sample={sample()}
      baseSizePx={size()}
    />
    <DiffSide
      sideName="after"
      side={afterSide()}
      specimen={props.ports.specimen}
      sample={sample()}
      baseSizePx={size()}
    />
  </View>;
}
