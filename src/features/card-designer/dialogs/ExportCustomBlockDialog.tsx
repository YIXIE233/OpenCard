import { signal, View } from 'nsh';
import { OcButton } from '../../../components/base/OcButton';
import { OcCheckbox } from '../../../components/base/OcCheckbox';
import { OcText } from '../../../components/base/OcText';
import { OcDialog } from '../../../components/standard/OcDialog';
import { useOcTheme } from '../../../theme/ThemeProvider';
import type { CustomBlockExportPort } from './ports';

export function ExportCustomBlockDialog(props: {
  port: CustomBlockExportPort;
  onClose: () => void;
}) {
  const theme = useOcTheme();
  const fields = props.port.fields;
  const selected = signal<string[]>(fields.map((field) => field.key));

  const toggle = (key: string, checked: boolean) => {
    selected.set(checked
      ? [...selected(), key]
      : selected().filter((item) => item !== key));
  };

  const submit = () => {
    props.port.onSubmit({
      fieldKeys: fields
        .filter((field) => selected().includes(field.key))
        .map((field) => field.key),
    });
    props.onClose();
  };

  return (
    <OcDialog open title="导出自定义块" description="选择允许自定义块使用者修改的属性。"
      onRequestClose={props.onClose}
      footer={
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" label="取消" onPress={props.onClose} />
          <OcButton variant="solid" icon="mdiToyBrickOutline" label="导出" onPress={submit} />
        </View>
      }>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" size="sm" label="全选"
            onPress={() => selected.set(fields.map((field) => field.key))} />
          <OcButton variant="ghost" size="sm" label="清空" onPress={() => selected.set([])} />
        </View>
        <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
          {fields.map((field) => {
            const label = field.title && field.title !== field.key
              ? `${field.title} (${field.key})`
              : field.key;
            return (
              <OcCheckbox checked={selected().includes(field.key)} label={label}
                accessibilityLabel={label}
                onChange={(checked) => toggle(field.key, checked)} />
            );
          })}
        </View>
        {fields.length === 0 ? (
          <OcText tone="muted">暂无可公开的属性。</OcText>
        ) : null}
      </View>
    </OcDialog>
  );
}
