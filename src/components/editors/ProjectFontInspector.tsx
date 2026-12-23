import { View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { OcRow } from '../standard/OcRow';
import type {
  ProjectFontComposition,
  ProjectFontFamily,
} from './FontSpecimenModel';
import {
  findProjectFont,
  formatAxes,
  formatMemberRanges,
  styleLabelKey,
  weightLabelKey,
} from './FontSpecimenModel';
import type { FontFaceMetadata } from './FontSpecimenPort';

export interface ProjectFontInspectorProps {
  family?: ProjectFontFamily | null;
  composition?: ProjectFontComposition | null;
  families?: ProjectFontFamily[];
  // Keyed by face source string (the stable display key for slot metadata).
  faceMetadata?: Record<string, FontFaceMetadata>;
  onConfigure?: () => void;
  testID?: string;
}

function metaAppend(meta: FontFaceMetadata | undefined): string {
  if (!meta) return '';
  const parts: string[] = [];
  if (meta.weightClass) parts.push('wght ' + String(meta.weightClass));
  if (meta.styleName) parts.push(meta.styleName);
  if (meta.axes.length > 0) parts.push(formatAxes(meta.axes));
  return parts.join(' \u00b7 ');
}

function IdentityRow(props: { label: string; value: string }) {
  return <OcRow
    title={<OcText tone="muted" size="sm">{props.label}</OcText>}
    append={<OcText mono size="sm" truncate>{props.value}</OcText>}
  />;
}

// Read-only identity inspector: key/name, faces or ordered composition members,
// plus per-face weight/style/axes metadata when the host supplies it.
export function ProjectFontInspector(props: ProjectFontInspectorProps) {
  const theme = useOcTheme();
  return <View testID={props.testID} style={{ gap: theme.number('space-sm') }}>
    <IdentityRow label={t('projectConfig.fonts.key')} value={props.family?.key ?? props.composition?.key ?? ''} />
    <IdentityRow label={t('projectConfig.fonts.name')} value={props.family?.name ?? props.composition?.name ?? ''} />
    {props.family ? <View style={{ gap: theme.number('space-xs') }}>
      <OcText size="sm" bold>{t('projectConfig.fonts.faces')}</OcText>
      {props.family.faces.map(face => {
        const label = t(weightLabelKey(face.weight)) + ' \u00b7 '
          + t(styleLabelKey(face.style));
        const meta = metaAppend(props.faceMetadata?.[face.source]);
        return <OcRow
          title={<OcText truncate>{label}</OcText>}
          subtitle={face.source}
          append={meta ? <OcText mono size="sm" tone="muted">{meta}</OcText> : undefined}
        />;
      })}
    </View> : null}
    {props.composition ? <View style={{ gap: theme.number('space-xs') }}>
      <OcText size="sm" bold>{t('projectConfig.fonts.members')}</OcText>
      {props.composition.members.map((member, index) => {
        const memberFont = findProjectFont(props.families ?? [], member.fontKey);
        const ranges = formatMemberRanges(member);
        return <OcRow
          leading={<OcText mono size="sm" tone="muted">
            {String(index + 1)}
          </OcText>}
          title={<OcText truncate>{memberFont?.name ?? member.fontKey}</OcText>}
          subtitle={ranges || t('projectConfig.fonts.memberRangeRest')}
        />;
      })}
    </View> : null}
    {!props.family && !props.composition ? <OcText tone="muted">
      {t('projectConfig.fonts.noFontSelected')}
    </OcText> : null}
    {props.onConfigure ? <OcButton
      testID="configure"
      variant="soft"
      label={props.composition
        ? t('projectConfig.fonts.configureSet')
        : t('projectConfig.fonts.configure')}
      onPress={props.onConfigure}
    /> : null}
  </View>;
}
