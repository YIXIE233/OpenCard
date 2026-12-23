import { effect, Image, linkedSignal, signal, View } from 'nsh';
import { OcNativeImage } from 'opencard-native';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcEmpty } from '../base/OcEmpty';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';
import { FontInfoLayer } from './FontInfoLayer';
import type {
  FontFaceSpecimenInput,
  FontFaceIdentity,
} from './FontSpecimenModel';
import {
  digestPrefix,
  fontPhysicalKey,
  formatAxes,
  GLYPH_GRID_SAMPLE,
  specimenSizes,
  styleLabelKey,
  weightLabelKey,
} from './FontSpecimenModel';
import type {
  FontFaceMetadata,
  FontSpecimenImage,
  FontSpecimenPort,
} from './FontSpecimenPort';

export interface ProjectFontSpecimenProps {
  plain?: boolean;
  faces: FontFaceSpecimenInput[];
  sample: string;
  baseSizePx?: number;
  specimen: FontSpecimenPort;
  captionTestID?: string;
  sampleTestID?: string;
  onFailure?: (message: string) => void;
  testID?: string;
}

type FaceState =
  | { status: 'loading' }
  | { status: 'ready'; image: FontSpecimenImage }
  | { status: 'failed'; message: string };

interface SpecimenFaceProps {
  plain?: boolean;
  file: FontFaceSpecimenInput['file'];
  identity: FontFaceIdentity;
  sample: string;
  baseSizePx: number;
  specimen: FontSpecimenPort;
  captionTestID?: string;
  sampleTestID?: string;
  imageTestID?: string;
  onFailure?: (message: string) => void;
}

function faceLabel(file: FontFaceSpecimenInput['file']): string {
  return t(weightLabelKey(file.weight)) + ' \u00b7 ' + t(styleLabelKey(file.style));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function SpecimenFace(props: SpecimenFaceProps) {
  const theme = useOcTheme();
  const state = linkedSignal<FaceState>(() => {
    void props.identity; void props.sample; void props.baseSizePx; void props.specimen;
    return { status: 'loading' };
  });
  const metadata = linkedSignal<FontFaceMetadata | null>(() => { void props.identity; void props.specimen; return null; });
  const hovered = signal(false);
  const width = signal(0);
  effect(() => {
    const identity = props.identity;
    const sample = props.sample;
    const baseSizePx = props.baseSizePx;
    const specimen = props.specimen;
    const plain = props.plain;
    const widthPx = plain ? width() : undefined;
    if (plain && !widthPx) return;
    let stale = false;
    specimen.renderSpecimen({ identity, sample, baseSizePx, sizes: specimenSizes(baseSizePx), plain, widthPx, dark: theme.id() === 'dark',
      grid: { text: GLYPH_GRID_SAMPLE, columns: 8, rows: 4 } })
      .then(image => {
        if (stale) return;
        if (image.physicalKey !== fontPhysicalKey(identity)) throw new Error('Font specimen identity mismatch');
        state.set({ status: 'ready', image });
      })
      .catch((error: unknown) => {
        if (stale) return;
        state.set({ status: 'failed', message: errorMessage(error) });
        props.onFailure?.(errorMessage(error));
      });
    return () => { stale = true; };
  });
  effect(() => {
    const { identity, specimen } = props;
    let stale = false;
    if (specimen.inspectFace) {
      specimen.inspectFace(identity)
        .then(meta => { if (!stale) metadata.set(meta); })
        .catch(() => { if (!stale) metadata.set(null); });
    }
    return () => { stale = true; };
  });
  const metaText = () => {
    const meta = metadata();
    if (!meta) return '';
    const parts: string[] = [];
    if (meta.weightClass) parts.push('wght ' + String(meta.weightClass));
    parts.push(meta.italic ? t(styleLabelKey('italic')) : t(styleLabelKey('upright')));
    if (meta.axes.length > 0) parts.push(formatAxes(meta.axes));
    return parts.join(' \u00b7 ');
  };
  const label = () => faceLabel(props.file);
  const physicalKey = () => fontPhysicalKey(props.identity);
  const render = (current: FaceState) => {
    if (current.status === 'loading') return <OcText tone="muted">{t('fontPreview.loading')}</OcText>;
    if (current.status === 'failed') return <OcText tone="danger">{current.message}</OcText>;
    if (current.image.frame) return <View testID={'sheet-' + digestPrefix(props.identity.byteDigest)}
      style={{ width: '100%', aspectRatio: current.image.width / Math.max(1, current.image.height), flexShrink: 0 }}>
      <OcNativeImage testID={props.imageTestID} frame={current.image.frame} />
    </View>;
    return <Image testID={props.imageTestID} src={current.image.src} accessibilityLabel={current.image.familyName}
      style={{ width: '100%', aspectRatio: current.image.width / Math.max(1, current.image.height), objectFit: 'contain' }} />;
  };
  if (props.plain) return <View testID={props.sampleTestID} accessibilityLabel={props.sample}
    onLayout={e => width.set(Math.floor(e.bounds.size.width))}
    style={{ minWidth: 0, width: '100%', justifyContent: 'center', minHeight: 32 }}>
    {render(state())}
  </View>;
  return <View
    onMouseEnter={() => hovered.set(true)}
    onMouseLeave={() => hovered.set(false)}
    style={{ gap: theme.number('space-sm') }}
  >
    <OcPanel tone="surface" border="muted" padding="sm" gap="sm">
      <OcText testID={props.captionTestID} size="sm" bold truncate>
        {label() + ' \u00b7 ' + digestPrefix(props.identity.byteDigest)}
      </OcText>
      {metaText() ? <OcText size="sm" mono tone="muted">{metaText()}</OcText> : null}
      <View style={{ flexDirection: 'row', gap: theme.number('space-md') }}>
        {specimenSizes(props.baseSizePx).map(px =>
          <OcText size="sm" mono tone="muted">{String(px) + 'px'}</OcText>)}
      </View>
      {render(state())}
      <OcText testID={props.sampleTestID}>{props.sample}</OcText>
    </OcPanel>
    {hovered() ? <FontInfoLayer
      fontName={metadata()?.familyName}
      fontKey={physicalKey()}
      faceLabel={label()}
      source={props.file.source}
    /> : null}
  </View>;
}

// Native specimen sheet per face: three size tiers (1 / 0.5 / 0.25) over one
// shared sample text, rasterized by the injected port. No font is registered.
export function ProjectFontSpecimen(props: ProjectFontSpecimenProps) {
  return <View testID={props.testID} style={{ gap: 12 }}>
    {props.faces.length === 0 ? <OcEmpty label={t('fontPreview.loadFailed')} /> : null}
    {props.faces.map((face, index) => <SpecimenFace
      plain={props.plain}
      file={face.file}
      identity={face.identity}
      sample={props.sample}
      baseSizePx={props.baseSizePx ?? 48}
      specimen={props.specimen}
      onFailure={props.onFailure}
      captionTestID={index === 0 ? props.captionTestID : undefined}
      sampleTestID={index === 0 ? props.sampleTestID : undefined}
      imageTestID={'specimen-' + fontPhysicalKey(face.identity)}
    />)}
  </View>;
}
