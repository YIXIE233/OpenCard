import { signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { OcButton } from '../../../components/base/OcButton';
import { OcFieldInput } from '../../../components/base/OcFieldInput';
import { OcSwitch } from '../../../components/base/OcSwitch';
import { OcText } from '../../../components/base/OcText';
import { OcDialog } from '../../../components/standard/OcDialog';
import { OcSelect } from '../../../components/standard/OcSelect';
import { useOcTheme } from '../../../theme/ThemeProvider';
import type {
  AdditionalFieldDefinition,
  AdditionalFieldFilter,
  AdditionalFieldPort,
} from './ports';
import {
  additionalFieldDefinitionErrorText,
  additionalFieldKeyErrorText,
  DEFAULT_ADDITIONAL_FIELD_TYPES,
  validateAdditionalFieldDefinition,
  validateAdditionalFieldKey,
} from './ports';

const PRESENTATION_OPTIONS = [
  { value: '', label: '（无）' },
  { value: 'select', label: '下拉选择' },
  { value: 'stepper', label: '步进选择' },
];

const TARGET_OPTIONS = [
  { value: '', label: '（不限制）' },
  { value: 'file', label: '仅文件' },
  { value: 'directory', label: '仅文件夹' },
  { value: 'both', label: '文件与文件夹' },
];

export function AdditionalFieldDialog(props: {
  port: AdditionalFieldPort;
  onClose: () => void;
}) {
  const theme = useOcTheme();
  const isEdit = props.port.mode === 'edit';
  const initial = props.port.initialDefinition;
  const fieldTypes = props.port.fieldTypes.length > 0
    ? props.port.fieldTypes
    : DEFAULT_ADDITIONAL_FIELD_TYPES;
  const numberText = (value: number | undefined) =>
    value !== undefined ? String(value) : '';

  const fieldType = signal(
    props.port.initialFieldType ?? initial?.fieldType ?? fieldTypes[0]?.value ?? 'string',
  );
  const fieldKey = signal(props.port.initialFieldKey ?? '');
  const keyTouched = signal(false);
  const title = signal(initial?.title ?? '');
  const advancedOpen = signal(false);
  const minLengthText = signal(numberText(initial?.minLength));
  const maxLengthText = signal(numberText(initial?.maxLength));
  const multiline = signal(!!initial?.multiline);
  const optionsText = signal((initial?.options ?? []).join('\n'));
  const presentation = signal(initial?.presentation ?? '');
  const minText = signal(numberText(initial?.min));
  const maxText = signal(numberText(initial?.max));
  const stepText = signal(numberText(initial?.step));
  const target = signal(initial?.filter?.target ?? '');
  const patternText = signal(initial?.filter?.pattern ?? '');
  const previewValue = signal('');

  const parseNumber = (text: string): number | undefined => {
    const trimmed = text.trim();
    return trimmed === '' ? undefined : Number(trimmed);
  };

  const buildDefinition = (): AdditionalFieldDefinition => {
    const definition: AdditionalFieldDefinition = { fieldType: fieldType() };
    const trimmedTitle = title().trim();
    if (trimmedTitle) definition.title = trimmedTitle;
    if (fieldType() === 'string') {
      const minLength = parseNumber(minLengthText());
      if (minLength !== undefined) definition.minLength = minLength;
      const maxLength = parseNumber(maxLengthText());
      if (maxLength !== undefined) definition.maxLength = maxLength;
      if (multiline()) definition.multiline = true;
      if (optionsText().trim() !== '') {
        definition.options = optionsText().split('\n').map((option) => option.trim());
      }
      if (presentation()) definition.presentation = presentation();
    }
    if (fieldType() === 'number') {
      const min = parseNumber(minText());
      if (min !== undefined) definition.min = min;
      const max = parseNumber(maxText());
      if (max !== undefined) definition.max = max;
      const step = parseNumber(stepText());
      if (step !== undefined) definition.step = step;
    }
    if (fieldType() === 'filePath') {
      const filter: AdditionalFieldFilter = {};
      if (target()) filter.target = target();
      const pattern = patternText().trim();
      if (pattern) filter.pattern = pattern;
      if (filter.target !== undefined || filter.pattern !== undefined) {
        definition.filter = filter;
      }
    }
    return definition;
  };

  const keyError = () =>
    validateAdditionalFieldKey(fieldKey(), props.port.reservedKeys ?? []);
  const definitionError = () => validateAdditionalFieldDefinition(buildDefinition());

  const resetConstraints = () => {
    minLengthText.set('');
    maxLengthText.set('');
    multiline.set(false);
    optionsText.set('');
    presentation.set('');
    minText.set('');
    maxText.set('');
    stepText.set('');
    target.set('');
    patternText.set('');
  };

  const changeFieldType = (value: string) => {
    fieldType.set(value);
    resetConstraints();
  };

  const submit = () => {
    if (keyError() || definitionError()) return;
    props.port.onSubmit({
      fieldKey: fieldKey().trim(),
      definition: buildDefinition(),
    });
    props.onClose();
  };

  const remove = () => {
    props.port.onRemove?.();
    props.onClose();
  };

  const labeled = (label: string, control: JSX.Element) => (
    <View style={{ flexDirection: 'column', gap: theme.number('space-2xs') }}>
      <OcText size="sm" tone="muted">{label}</OcText>
      {control}
    </View>
  );

  const numberField = (label: string, text: () => string, set: (v: string) => void) => (
    <OcFieldInput value={text()} mono fullWidth accessibilityLabel={label}
      placeholder={label} onChange={set} />
  );

  const advancedView = () => {
    if (fieldType() === 'string') {
      return (
        <View style={{ flexDirection: 'column', gap: theme.number('space-sm') }}>
          {labeled('最短长度', numberField('最短长度', minLengthText, (v) => minLengthText.set(v)))}
          {labeled('最长长度', numberField('最长长度', maxLengthText, (v) => maxLengthText.set(v)))}
          <OcSwitch label="多行文本" checked={multiline()}
            onChange={(checked) => multiline.set(checked)} />
          {labeled('候选值', (
            <OcFieldInput as="textarea" value={optionsText()} fullWidth
              accessibilityLabel="候选值" placeholder="候选值"
              onChange={(value) => optionsText.set(value)} />
          ))}
          {labeled('候选值控件', (
            <OcSelect modelValue={presentation()} options={PRESENTATION_OPTIONS} fullWidth
              accessibilityLabel="候选值控件"
              onChange={(value) => presentation.set(value)} />
          ))}
        </View>
      );
    }
    if (fieldType() === 'number') {
      return (
        <View style={{ flexDirection: 'column', gap: theme.number('space-sm') }}>
          {labeled('最小值', numberField('最小值', minText, (v) => minText.set(v)))}
          {labeled('最大值', numberField('最大值', maxText, (v) => maxText.set(v)))}
          {labeled('步长', numberField('步长', stepText, (v) => stepText.set(v)))}
        </View>
      );
    }
    if (fieldType() === 'filePath') {
      return (
        <View style={{ flexDirection: 'column', gap: theme.number('space-sm') }}>
          {labeled('路径目标', (
            <OcSelect modelValue={target()} options={TARGET_OPTIONS} fullWidth
              accessibilityLabel="路径目标"
              onChange={(value) => target.set(value)} />
          ))}
          {labeled('文件名匹配', (
            <OcFieldInput value={patternText()} mono fullWidth
              accessibilityLabel="文件名匹配" placeholder="pattern"
              onChange={(value) => patternText.set(value)} />
          ))}
        </View>
      );
    }
    return <OcText tone="muted">当前属性类型没有可配置的高级限定器。</OcText>;
  };

  return (
    <OcDialog open title={isEdit ? '编辑属性定义' : '添加自定义属性'}
      onRequestClose={props.onClose}
      footerStart={
        isEdit && props.port.canRemove && props.port.onRemove ? (
          <OcButton variant="ghost" label="删除属性" onPress={remove} />
        ) : undefined
      }
      footer={
        <View style={{
          flexDirection: 'row', gap: theme.number('space-sm'), alignItems: 'center',
        }}>
          <OcButton variant="ghost" label="取消" onPress={props.onClose} />
          <OcButton variant="solid" disabled={!!keyError() || !!definitionError()}
            label={isEdit ? '保存' : '创建'} onPress={submit} />
        </View>
      }>
      <View style={{ flexDirection: 'column', gap: theme.number('space-md') }}>
        {labeled('属性类型', (
          <OcSelect modelValue={fieldType()} fullWidth readonly={isEdit}
            accessibilityLabel="属性类型"
            options={fieldTypes.map((option) => ({
              value: option.value, label: option.label,
            }))}
            onChange={(value) => { if (!isEdit) changeFieldType(value); }} />
        ))}
        {labeled('属性 Key', (
          <OcFieldInput value={fieldKey()} mono fullWidth readonly={isEdit}
            accessibilityLabel="属性 Key" placeholder="fieldKey"
            invalid={keyTouched() && !!keyError()}
            onChange={(value) => { keyTouched.set(true); fieldKey.set(value); }} />
        ))}
        {keyTouched() && keyError() ? (
          <OcText size="sm" tone="danger">
            {additionalFieldKeyErrorText(keyError())}
          </OcText>
        ) : null}
        {labeled('显示标题（可选）', (
          <OcFieldInput value={title()} fullWidth accessibilityLabel="显示标题（可选）"
            placeholder={fieldKey() || 'title'}
            onChange={(value) => title.set(value)} />
        ))}
        <OcSwitch label="高级设置" checked={advancedOpen()}
          onChange={(checked) => advancedOpen.set(checked)} />
        {advancedOpen() ? advancedView() : null}
        {definitionError() ? (
          <OcText size="sm" tone="danger">
            {additionalFieldDefinitionErrorText(definitionError())}
          </OcText>
        ) : null}
        <View style={{ flexDirection: 'column', gap: theme.number('space-xs') }}>
          <OcText size="sm" tone="muted" bold>属性编辑器预览</OcText>
          <OcText>{title() || fieldKey() || '未命名属性'}</OcText>
          <OcFieldInput value={previewValue()} fullWidth accessibilityLabel="预览值"
            placeholder="预览值" onChange={(value) => previewValue.set(value)} />
        </View>
      </View>
    </OcDialog>
  );
}
