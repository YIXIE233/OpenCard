import { View } from 'nsh';
import { t } from '../../foundation/i18n';
import { OcPanel } from '../base/OcPanel';
import { OcText } from '../base/OcText';

export interface FontInfoLayerProps {
  fontName?: string;
  fontKey?: string;
  faceLabel?: string;
  source?: string;
  coverageFailed?: boolean;
  isFallback?: boolean;
  testID?: string;
}

function InfoRow(props: { label: string; value: string }) {
  return <View style={{ flexDirection: 'row', gap: 8 }}>
    <OcText tone="muted" size="sm">{props.label}</OcText>
    <OcText size="sm" truncate>{props.value}</OcText>
  </View>;
}

// Snapshot-only info card: no positioning, no state, no font registration.
export function FontInfoLayer(props: FontInfoLayerProps) {
  if (props.coverageFailed) {
    return <OcPanel testID={props.testID} tone="raised" border="muted" padding="sm" gap="xs">
      <OcText size="sm" bold>{t('projectConfig.fonts.previewCoverageUnavailable')}</OcText>
      <OcText size="sm" tone="muted">
        {t('projectConfig.fonts.previewCoverageUnavailableDescription')}
      </OcText>
    </OcPanel>;
  }
  if (props.isFallback || (!props.fontName && !props.fontKey)) {
    return <OcPanel testID={props.testID} tone="raised" border="muted" padding="sm" gap="xs">
      <OcText size="sm" bold>{t('projectConfig.fonts.previewSystemFallback')}</OcText>
      <OcText size="sm" tone="muted">
        {t('projectConfig.fonts.previewSystemFallbackDescription')}
      </OcText>
    </OcPanel>;
  }
  return <OcPanel testID={props.testID} tone="raised" border="muted" padding="sm" gap="xs">
    {props.fontName ? <OcText size="sm" bold>{props.fontName}</OcText> : null}
    {props.faceLabel ? <InfoRow
      label={t('projectConfig.fonts.faces')} value={props.faceLabel} /> : null}
    {props.fontKey ? <InfoRow
      label={t('projectConfig.fonts.previewFontKey')} value={props.fontKey} /> : null}
    {props.source ? <InfoRow
      label={t('projectConfig.fonts.previewFontSource')} value={props.source} /> : null}
  </OcPanel>;
}
