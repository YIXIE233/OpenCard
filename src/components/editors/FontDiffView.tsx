import { Scroll, signal, View } from 'nsh';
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
    style={{ flex: 1, minWidth: 0, borderLeftWidth: props.sideName === 'after' ? 1 : 0, borderColor: theme.color('border-default') }}>
    <OcText testID={'side-' + props.sideName + '-caption'} size="sm" tone="muted" truncate
      style={{ backgroundColor: theme.color('bg-hover'), paddingHorizontal: 12, paddingVertical: 6 }}>{props.side.label}</OcText>
    <Scroll style={{ flex: 1 }} contentStyle={{ flexGrow: 1, justifyContent: 'center', padding: 16 }}>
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

// Two physical fonts side by side. One live shared sample drives both sides;
// the revision order is fixed. Same family name never merges sides:
// each side is keyed by its own physical identity inside the specimen port.
export function FontDiffView(props: FontDiffViewProps) {
  const theme = useOcTheme();
  const sample = signal(props.sample ?? t('fontPreview.sample'));
  const scale = signal(100);
  const editing = signal(false);
  const size = () => (props.baseSizePx ?? 48) * scale() / 100;
  const beforeSide = () => props.before;
  const afterSide = () => props.after;
  return <View testID={props.testID} style={{ flex: 1, minHeight: 0, backgroundColor: theme.color('bg-raised') }}>
    <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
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
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, paddingHorizontal: 8 }}>
      {editing() && <OcFieldInput testID="sample" accessibilityLabel={t('fontPreview.tryLabel')}
        placeholder={t('fontPreview.tryPlaceholder')} value={sample()} style={{ flex: 1 }} onChange={value => sample.set(value)} />}
      <OcButton testID="edit-sample" size="sm" variant="ghost" iconOnly icon="mdiPencil"
        label={t('fontPreview.tryLabel')} onPress={() => editing.set(!editing())} />
      <OcButton testID="font-smaller" size="sm" variant="ghost" label="−" onPress={() => scale.set(Math.max(25, scale() - 10))} />
      <OcButton testID="font-scale" size="sm" variant="ghost" label={scale() + '%'} onPress={() => scale.set(100)} />
      <OcButton testID="font-larger" size="sm" variant="ghost" label="+" onPress={() => scale.set(Math.min(300, scale() + 10))} />
    </View>
  </View>;
}
