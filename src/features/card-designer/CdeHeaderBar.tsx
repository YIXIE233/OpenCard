import { View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { useOcEntryMotion } from '../../theme/OcMotion';
import type { DesignerProjection, DialogOpener } from './designerPorts';

export interface HeaderProps {
  editText?: () => void;
  state: DesignerProjection;
  frozen: boolean;
  table: boolean;
  issues: boolean;
  open: DialogOpener;
  toggleTable(): void;
  toggleIssues(): void;
  export(): void;
}

export function CdeHeaderBar(props: HeaderProps) {
  const theme = useOcTheme();
  const dimensions = () => props.state.widthMm + ' × ' + props.state.heightMm + ' mm';
  const motion = useOcEntryMotion('card-info-value-highlight', dimensions);
  return <View testID="cde-header" style={{ flexDirection: 'row', height: 42, alignItems: 'center',
    paddingHorizontal: 10, gap: 6, backgroundColor: theme.color('bg-raised') }}>
    <OcText bold truncate style={{ flex: 1 }}>{props.state.title}</OcText>
    {props.editText && <OcButton size="sm" testID="cde-text" label={t('propertyEditor.fieldTypes.richText')}
      onPress={() => props.editText?.()} />}
    <OcButton size="sm" testID="cde-dimensions" disabled={props.frozen} onPress={() => props.open('dimensions')}>
      <OcText size="sm" numeric style={motion.style()}>{dimensions()}</OcText>
    </OcButton>
    <OcButton size="sm" testID="cde-table" active={props.table} disabled={!!props.state.comparison}
      label={t('cardDesigner.dataTable.title')} onPress={props.toggleTable} />
    <OcButton size="sm" testID="cde-issues" active={props.issues} label={'⚠ ' + props.state.issues.length}
      onPress={props.toggleIssues} />
    <OcButton size="sm" testID="cde-export" variant="solid" label={t('cardDesigner.customBlock.exportConfirm')}
      disabled={!!props.state.comparison} onPress={props.export} />
  </View>;
}
