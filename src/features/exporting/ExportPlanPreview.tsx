import { View } from 'nsh';
import { OcProgressBar } from '../../components/standard/OcProgressBar';
import { OcText } from '../../components/base/OcText';
import { useOcTheme } from '../../theme/ThemeProvider';
import { ExportSectionTitle } from './ExportFields';
import type { ExportJobPhase, ExportJobProgress, ExportPlanSummary } from './exportPorts';

export interface ExportPlanPreviewProps {
  plan: ExportPlanSummary | null;
  progress: ExportJobProgress | null;
}

const PHASE_LABELS: Record<ExportJobPhase, string> = {
  queued: 'Queued',
  rendering: 'Rendering',
  writing: 'Writing',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function ExportPlanPreview(props: ExportPlanPreviewProps) {
  const theme = useOcTheme();
  const plan = () => props.plan;
  const progress = () => props.progress;
  const phaseLabel = () => {
    const current = progress();
    return current ? PHASE_LABELS[current.phase] : '';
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
    if (current.unavailable) return 'Documents: ' + current.documentCount + ' / Native plan unavailable';
    return 'Documents: ' + current.documentCount
      + ' / Cards: ' + current.cardCount
      + ' / Files: ' + current.fileCount
      + ' / Pages: ' + current.pageCount
      + ' / DPI: ' + current.dpi;
  };
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
      <ExportSectionTitle title="Plan preview" />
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
          <OcText size="sm" tone="muted">{'Output: ' + plan()!.outputPath}</OcText>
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
        <OcText size="sm" tone="muted">Planning...</OcText>
      )}
    </View>
  );
}
