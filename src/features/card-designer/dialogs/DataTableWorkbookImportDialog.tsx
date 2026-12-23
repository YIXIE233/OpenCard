import { View } from 'nsh';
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

  const confirm = () => {
    props.port.onConfirm();
    props.onClose();
  };

  const sectionTitle = (text: string) => (
    <OcText size="sm" tone="muted" bold>{text}</OcText>
  );

  return (
    <OcDialog open title="确认导入数据表" description="确认后将一次性写入以下变更。"
      onRequestClose={props.onClose}
      footer={
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" label="取消" onPress={props.onClose} />
          <OcButton variant="solid" disabled={!hasChanges} label="确认导入" onPress={confirm} />
        </View>
      }>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
        <OcText>
          {`新增卡牌 ${result.newInstances.length} · 块名变更 ${result.blockRenames.length} · 同步单元格 ${result.updateCount}`}
        </OcText>
        {result.newInstances.length > 0 ? (
          <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
            {sectionTitle('将新增的卡牌')}
            {result.newInstances.map((instance) => (
              <OcText>{instance.label || instance.name || instance.id}</OcText>
            ))}
          </View>
        ) : null}
        {result.blockRenames.length > 0 ? (
          <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
            {sectionTitle('将修改的块名')}
            {result.blockRenames.map((rename) => (
              <OcText>
                {`${rename.previousName || '未命名'} → ${rename.nextName || '未命名'}`}
              </OcText>
            ))}
          </View>
        ) : null}
        {result.warnings.map((warning) => (
          <OcText tone="warning">{warning}</OcText>
        ))}
        {!hasChanges ? <OcText tone="muted">表格内容没有产生变更。</OcText> : null}
      </View>
    </OcDialog>
  );
}
