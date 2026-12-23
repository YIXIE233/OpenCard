import { View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { DesignerProjection } from './designerPorts';

export interface HeaderProps {
  state: DesignerProjection;
  frozen: boolean;
  table: boolean;
  issues: boolean;
  toggleTable(): void;
  toggleIssues(): void;
  export(): void;
  canExportWorkbook: boolean;
  exportWorkbook?: () => void;
  importWorkbook?: () => void;
}

export function CdeHeaderBar(props: HeaderProps) {
  const theme = useOcTheme();
  return <View testID="cde-header" style={{ flexDirection: 'row', height: 32, alignItems: 'center',
    paddingLeft: theme.number('space-md'), paddingRight: theme.number('space-sm'), gap: theme.number('space-xs'),
    backgroundColor: theme.color('bg-surface') }}>
    <OcIcon name="mdiCardsOutline" size="md" />
    <View style={{ width: 2, height: 10, borderRadius: 1, backgroundColor: theme.color('fg-accent') }} />
    <OcText truncate style={{ flex: 1 }}>{props.state.title}</OcText>
    {!props.table && <OcButton size="sm" iconOnly icon="mdiImageOutline" testID="cde-render-image"
      accessibilityLabel={t('cardDesigner.customBlock.exportConfirm')} onPress={props.export} />}
    {props.table && props.importWorkbook ? <OcButton size="sm" iconOnly icon="mdiImport"
      testID="cde-grid-import" accessibilityLabel={t('cardDesigner.dataTable.importWorkbook')}
      disabled={props.frozen} onPress={props.importWorkbook} /> : null}
    {props.table && props.exportWorkbook ? <OcButton size="sm" iconOnly icon="mdiExport"
      testID="cde-grid-export" accessibilityLabel={t('cardDesigner.dataTable.exportWorkbook')}
      disabled={!props.canExportWorkbook} onPress={props.exportWorkbook} /> : null}
    <OcButton size="sm" iconOnly icon={props.table ? 'mdiCardsOutline' : 'mdiTableLarge'} testID="cde-table"
      accessibilityLabel={t('cardDesigner.dataTable.' + (props.table ? 'switchToDesignMode' : 'switchToTableMode'))}
      disabled={!!props.state.comparison}
      onPress={props.toggleTable} />
    {!!props.state.issues.length && <OcButton size="sm" iconOnly icon="mdiAlertOutline" testID="cde-issues" active={props.issues}
      accessibilityLabel={t('cardDesigner.dataTable.title') + ' ' + props.state.issues.length}
      onPress={props.toggleIssues} />}
  </View>;
}
