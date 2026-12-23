import { View } from 'nsh';
import { t } from '../../../foundation/i18n';
import { OcButton } from '../../../components/base/OcButton';
import { OcText } from '../../../components/base/OcText';
import { OcDialog } from '../../../components/standard/OcDialog';
import { useOcTheme } from '../../../theme/ThemeProvider';
import type { WorkbookImportPort } from './ports';
import { workbookHasChanges } from './ports';

export function DataTableWorkbookImportDialog(props: {
  port: WorkbookImportPort;
  onClose: () => void;
}) {
  const theme = useOcTheme();
  const result = props.port.result;
  const hasChanges = workbookHasChanges(result);
  const msg = (key: string) => t('cardDesigner.dataTable.import' + key);

  const confirm = () => {
    props.port.onConfirm();
    props.onClose();
  };

  const sectionTitle = (text: string) => (
    <OcText size="sm" tone="muted" bold>{text}</OcText>
  );

  return (
    <OcDialog open title={msg('ReviewTitle')} description={msg('ReviewDescription')}
      onRequestClose={props.onClose}
      footer={
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" label={msg('Cancel')} onPress={props.onClose} />
          <OcButton variant="solid" disabled={!hasChanges} label={msg('Confirm')} onPress={confirm} />
        </View>
      }>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
        <OcText>
          {[msg('ReviewInstances') + ' ' + result.newInstances.length, msg('ReviewBlockNames') + ' ' + result.blockRenames.length,
            msg('ReviewCells') + ' ' + result.updateCount].join(' · ')}
        </OcText>
        {result.newInstances.length > 0 ? (
          <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
            {sectionTitle(msg('ReviewNewInstances'))}
            {result.newInstances.map((instance) => (
              <OcText>{instance.label || instance.name || instance.id}</OcText>
            ))}
          </View>
        ) : null}
        {result.blockRenames.length > 0 ? (
          <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
            {sectionTitle(msg('ReviewRenamedBlocks'))}
            {result.blockRenames.map((rename) => (
              <OcText>
                {(rename.previousName || msg('ReviewEmptyName')) + ' → ' + (rename.nextName || msg('ReviewEmptyName'))}
              </OcText>
            ))}
          </View>
        ) : null}
        {result.updateCount > 0 && <View testID="workbook-changes" style={{ gap: 4 }}>
          {sectionTitle(msg('ReviewCells') + ' · ' + result.updateCount)}
          {result.updatedCells?.map(c => <OcText>{c.label + ': ' + (c.before ?? '∅') + ' → ' + (c.after ?? '∅')}</OcText>)}
        </View>}
        {result.warnings.length > 0 && <View testID="workbook-warnings" style={{ gap: 4 }}>
          {result.warnings.map(warning => <OcText tone="warning">{warning}</OcText>)}
        </View>}
        {!hasChanges ? <OcText tone="muted">{msg('NoChanges')}</OcText> : null}
      </View>
    </OcDialog>
  );
}
