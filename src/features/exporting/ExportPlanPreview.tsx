import { View } from 'nsh';
import { OcProgressBar } from '../../components/standard/OcProgressBar';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import { ExportSectionTitle } from './ExportFields';
import type { ExportJobProgress, ExportPlanSummary } from './exportPorts';
import { exportLabel } from './exportMessages';
import { t } from '../../foundation/i18n';

export interface ExportPlanPreviewProps {
  plan: ExportPlanSummary | null;
  progress: ExportJobProgress | null;
}

export function ExportPlanPreview(props: ExportPlanPreviewProps) {
  const theme = useOcTheme();
  const plan = () => props.plan;
  const progress = () => props.progress;
  const phaseLabel = () => {
    const current = progress();
    return current ? exportLabel(current.phase) : '';
  };
  const progressDetail = () => {
    const current = progress();
    if (!current) return '';
    const parts = [phaseLabel()];
    if (current.currentPath) parts.push(current.currentPath);
    if (current.message) parts.push(current.message);
    return parts.join(' - ');
  };
  const planSummary = () => {
    const current = plan();
    if (!current) return '';
    const docs = t('projectExport.documents') + ': ' + current.documentCount;
    if (current.unavailable) return docs + ' / ' + exportLabel('unavailable');
    return docs
      + ' / ' + exportLabel('cards') + ': ' + current.cardCount
      + ' / ' + exportLabel('files') + ': ' + current.fileCount
      + ' / ' + exportLabel('pages') + ': ' + current.pageCount
      + ' / DPI: ' + current.dpi;
  };
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
      <ExportSectionTitle title={t('projectExport.preview.alt')} />
      {progress() ? (
        <View style={{ gap: theme.number('space-2xs') }}>
          <OcProgressBar
            value={progress()!.current}
            max={progress()!.total}
            text={progress()!.current + ' / ' + progress()!.total}
          />
          <OcText size="sm" tone="muted">{progressDetail()}</OcText>
        </View>
      ) : null}
      {plan() ? (
        <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
          <OcText testID="export-plan-summary" size="sm">{planSummary()}</OcText>
          <OcText size="sm" tone="muted">{t('projectExport.sections.output') + ': ' + plan()!.outputPath}</OcText>
          <Each of={plan()!.samplePaths} key={path => path}>
            {path => <OcText size="xs" tone="subtle">{path()}</OcText>}
          </Each>
          <Each of={plan()!.issues} key={issue => issue.code + ':' + (issue.path ?? '')}>
            {issue => (
              <OcText size="sm" tone="danger">
                {issue().code + ': ' + (issue().path ?? issue().message ?? '')}
              </OcText>
            )}
          </Each>
        </View>
      ) : (
        <OcText size="sm" tone="muted">{t('projectExport.preparing')}</OcText>
      )}
    </View>
  );
}
