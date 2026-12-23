import { linkedSignal, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldFrame } from '../../components/base/OcFieldFrame';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcSwitch } from '../../components/base/OcSwitch';
import { OcText } from '../../components/base/OcText';
import { OcAutocompleteList } from '../../components/standard/OcAutocompleteList';
import { OcColorPicker } from '../../components/standard/OcColorPicker';
import { OcEnumStepper } from '../../components/standard/OcEnumStepper';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcSlider } from '../../components/standard/OcSlider';
import { useOcTheme } from '../../theme/ThemeProvider';
import { applyBindingCandidate, filterBindingCandidates, findBindingContext } from './binding';
import { t } from '../../foundation/i18n';
import { createDefaultValueForType, optionTitle } from './fieldDefinitions';
import { PositionField } from './positionFields';
import { RichTextField } from './RichTextSlot';
import type {
  BasePropertyFieldType,
  BindingCandidate,
  CardFieldProjection,
  PropertyFieldType,
  RichTextSlot,
} from './types';

export type ResourcePickerKind = 'file' | 'image' | 'font' | 'custom-block';

export function pickerKindForType(fieldType: string): ResourcePickerKind {
  if (fieldType === 'imageSource') return 'image';
  if (fieldType === 'fontFamily') return 'font';
  if (fieldType === 'customBlockSource') return 'custom-block';
  return 'file';
}

export interface FieldControlProps {
  projection: CardFieldProjection;
  disabled?: boolean;
  bindingCandidates?: readonly BindingCandidate[];
  richTextSlot?: RichTextSlot;
  browseLabel?: string;
  mixedLabel?: string;
  onSet: (value: unknown) => void;
  onPreview?: (value: unknown) => void;
  onCancelPreview?: () => void;
  onRequestPicker?: (kind: ResourcePickerKind, index?: number) => void;
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function toBool(value: unknown): boolean {
  return value === true || value === 'true';
}

function optionList(projection: CardFieldProjection) {
  const labels = projection.definition.optionLabels;
  return (projection.definition.options ?? []).map((value) => ({
    value,
    label: labels?.[value] ?? optionTitle(projection.definition.key, value),
  }));
}

function StringControl(props: FieldControlProps) {
  const theme = useOcTheme();
  const def = props.projection.definition;
  const text = () => toText(props.projection.value);
  const draft = linkedSignal(() => text());
  const options = () => optionList(props.projection);
  if (def.options && def.options.length > 0) {
    if (def.presentation === 'stepper') {
      return (
        <OcEnumStepper
          accessibilityLabel={def.title} modelValue={text()} options={options()}
          disabled={props.disabled} onChange={(v) => props.onSet(v)} />
      );
    }
    if (def.presentation === 'option-group') {
      return (
        <OcOptionGroup options={options()} value={text()} fill
          columns={Math.min(4, options().length)} disabled={props.disabled}
          onChange={(v) => props.onSet(v)} />
      );
    }
    return (
      <OcSelect accessibilityLabel={def.title} modelValue={text()} options={options()}
        fullWidth disabled={props.disabled} onChange={(v) => props.onSet(v)} />
    );
  }
  const candidates = () => props.bindingCandidates ?? [];
  const ctx = () => (def.acceptsBinding === false ? null : findBindingContext(draft()));
  const filtered = () => {
    const c = ctx();
    return c ? filterBindingCandidates(candidates(), c.expr) : [];
  };
  const active = linkedSignal(() => filtered()[0]?.insert ?? null);
  const apply = (insert: string) => {
    const c = ctx();
    if (!c) return;
    const next = applyBindingCandidate(draft(), c, { label: insert, insert });
    draft.set(next);
    props.onSet(next);
  };
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0 }}>
      <OcFieldFrame fullWidth wrap={def.multiline} disabled={props.disabled} invalid={props.projection.invalid}
        suffix={def.suffix ? <OcText size="xs" tone="subtle">{def.suffix}</OcText> : undefined}>
        <OcFieldInput
          variant="plain"
          fullWidth
          mono={def.fieldType === 'string' && draft().length > 0 && draft().includes('{{')}
          as={def.multiline ? 'textarea' : 'input'}
          accessibilityLabel={def.title}
          value={draft()}
          placeholder={def.placeholder ?? (def.defaultUnit ? t('editorUi.value') + ' (' + def.defaultUnit + ')' : undefined)}
          disabled={props.disabled}
          readonly={def.readonly}
          invalid={props.projection.invalid}
          onChange={(v) => {
            draft.set(v);
            props.onSet(v);
          }}
        />
      </OcFieldFrame>
      {filtered().length > 0 ? (
        <OcAutocompleteList
          id={'binding-' + def.key}
          items={filtered().map((c) => ({ key: c.insert, label: c.label, detail: c.detail }))}
          activeKey={active()}
          onSelect={(key) => apply(key)}
          onActivate={(key) => active.set(key)}
        />
      ) : null}
    </View>
  );
}

function NumberControl(props: FieldControlProps) {
  const def = props.projection.definition;
  const current = () => props.projection.value;
  const num = () => {
    const n = Number(toText(current()));
    return Number.isFinite(n) ? n : (def.min ?? 0);
  };
  const emit = (n: number) => {
    props.onSet(typeof current() === 'string' ? String(n) : n);
  };
  if (def.presentation === 'slider' && def.min !== undefined && def.max !== undefined) {
    return (
      <OcSlider
        accessibilityLabel={def.title}
        value={num()}
        min={def.min}
        max={def.max}
        step={def.step ?? 1}
        disabled={props.disabled}
        onPreview={(v) => props.onPreview?.(typeof current() === 'string' ? String(v) : v)}
        onCommit={(v) => emit(v)}
        onCancel={() => props.onCancelPreview?.()}
      />
    );
  }
  return (
    <OcFieldInput
      accessibilityLabel={def.title} value={toText(current())}
      placeholder={def.suffix ?? def.defaultUnit} disabled={props.disabled}
      readonly={def.readonly} invalid={props.projection.invalid} fullWidth
      onChange={(v) => {
        if (v.trim() === '') return;
        const n = Number(v);
        if (Number.isFinite(n)) emit(n);
      }}
    />
  );
}

function BooleanControl(props: FieldControlProps) {
  const def = props.projection.definition;
  const mixed = () => props.projection.valueState === 'mixed';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <OcSwitch
        accessibilityLabel={def.title}
        checked={toBool(props.projection.value)}
        disabled={props.disabled || def.readonly}
        onChange={(checked) => props.onSet(typeof props.projection.value === 'boolean' ? checked : String(checked))}
      />
      {mixed() ? <OcText size="xs" tone="muted">{props.mixedLabel ?? t('propertyEditor.richText.mixed')}</OcText> : null}
    </View>
  );
}

function ColorControl(props: FieldControlProps) {
  const def = props.projection.definition;
  return (
    <OcColorPicker
      variant="field"
      accessibilityLabel={def.title}
      label={def.title}
      value={toText(props.projection.value) || '#000000'}
      allowAlpha={def.allowAlpha}
      disabled={props.disabled || def.readonly}
      onPreview={(v) => props.onPreview?.(v)}
      onCommit={(v) => props.onSet(v)}
      onCancel={() => props.onCancelPreview?.()}
    />
  );
}

function SourceControl(props: FieldControlProps) {
  const theme = useOcTheme();
  const def = props.projection.definition;
  const sources = () => props.projection.sourceOptions ?? [];
  const kind = pickerKindForType(def.fieldType);
  return (
    <View style={{ flexDirection: 'row', gap: theme.number('space-2xs'), alignItems: 'center' }}>
      {sources().length > 0 ? (
        <OcSelect
          accessibilityLabel={def.title} modelValue={toText(props.projection.value)}
          options={sources().map((s) => ({ value: s.value, label: s.label }))}
          disabled={props.disabled} onChange={(v) => props.onSet(v)}
          style={{ flex: 1, minWidth: 0 }}
        />
      ) : (
        <OcFieldInput
          accessibilityLabel={def.title} value={toText(props.projection.value)}
          disabled={props.disabled} readonly={def.readonly}
          invalid={props.projection.invalid} style={{ flex: 1, minWidth: 0 }}
          onChange={(v) => props.onSet(v)}
        />
      )}
      <OcButton
        variant="soft" label={props.browseLabel ?? t('projectTemplates.actions.browse')}
        accessibilityLabel={(props.browseLabel ?? t('projectTemplates.actions.browse')) + ' ' + def.title}
        disabled={props.disabled}
        onPress={() => props.onRequestPicker?.(kind)}
      />
    </View>
  );
}

function ObjectControl(props: FieldControlProps) {
  const def = props.projection.definition;
  const initial = () => {
    const v = props.projection.value;
    return v === undefined || v === null ? '{}' : JSON.stringify(v, null, 2);
  };
  const draft = linkedSignal(() => initial());
  const invalid = signal(false);
  const commit = () => {
    if (props.disabled || def.readonly || draft() === initial()) return;
    try {
      const parsed = JSON.parse(draft()) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return invalid.set(true);
      invalid.set(false);
      props.onSet(parsed);
    } catch {
      invalid.set(true);
    }
  };
  return (
    <OcFieldInput
      as="textarea" mono fullWidth accessibilityLabel={def.title} value={draft()}
      disabled={props.disabled} readonly={def.readonly}
      invalid={invalid() || props.projection.invalid}
      onChange={(v) => draft.set(v)}
      onBlur={commit}
    />
  );
}

function ArrayControl(props: FieldControlProps) {
  const theme = useOcTheme();
  const def = props.projection.definition;
  const innerType = def.fieldType.slice(0, -2) as PropertyFieldType;
  const items = () => (Array.isArray(props.projection.value) ? props.projection.value : []);
  const setItems = (next: unknown[]) => props.onSet(next);
  const replaceAt = (i: number, v: unknown) => {
    const next = [...items()];
    next[i] = v;
    setItems(next);
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...items()];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    const tmp = next[i];
    next[i] = next[j];
    next[j] = tmp;
    setItems(next);
  };
  const removeAt = (i: number) => setItems(items().filter((_, idx) => idx !== i));
  return (
    <View style={{ gap: theme.number('space-2xs') }}>
      <Each of={items()} key={(item, index) => def.key + ':' + String(index)}>
        {(item, index) => {
          const i = index();
          const sub = (): CardFieldProjection => ({
            definition: { ...def, fieldType: innerType, title: def.title + ' ' + String(i + 1) },
            value: item(),
            sourceOptions: props.projection.sourceOptions,
            triState: 'present',
            origin: 'default',
          });
          return (
            <View style={{ flexDirection: 'row', gap: theme.number('space-2xs'), alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <FieldControl
                  projection={sub()}
                  disabled={props.disabled}
                  bindingCandidates={props.bindingCandidates}
                  richTextSlot={props.richTextSlot}
                  onSet={(v) => replaceAt(i, v)}
                  onPreview={v => props.onPreview?.(items().map((old, index) => index === i ? v : old))}
                  onCancelPreview={props.onCancelPreview}
                  onRequestPicker={kind => props.onRequestPicker?.(kind, i)}
                />
              </View>
              <OcButton variant="ghost" iconOnly icon="mdiArrowUp" disabled={props.disabled || i === 0}
                accessibilityLabel={t('propertyEditor.arrays.moveUp') + ' ' + sub().definition.title} onPress={() => move(i, -1)} />
              <OcButton variant="ghost" iconOnly icon="mdiArrowDown" disabled={props.disabled || i >= items().length - 1}
                accessibilityLabel={t('propertyEditor.arrays.moveDown') + ' ' + sub().definition.title} onPress={() => move(i, 1)} />
              <OcButton variant="ghost" iconOnly icon="mdiTrashCanOutline" disabled={props.disabled}
                accessibilityLabel={t('propertyEditor.arrays.delete') + ' ' + sub().definition.title} onPress={() => removeAt(i)} />
            </View>
          );
        }}
      </Each>
      <OcButton
        variant="soft" icon="mdiPlus" label={t('propertyEditor.arrays.add') + ' ' + def.title}
        accessibilityLabel={t('propertyEditor.arrays.add') + ' ' + def.title} disabled={props.disabled}
        onPress={() => setItems([...items(), createDefaultValueForType(innerType, {
          options: def.options, min: def.min,
        })])}
      />
    </View>
  );
}

// One field's editor. Dispatches on the (single-layer-stripped) field type;
// arrays recurse through ArrayControl. Emits structured callbacks only.
export function FieldControl(props: FieldControlProps) {
  const def = props.projection.definition;
  const fieldType = def.fieldType;
  if (fieldType.endsWith('[]')) return <ArrayControl {...props} />;
  const base = fieldType as BasePropertyFieldType;
  if (
    base === 'anchorPosition' || base === 'alignPosition'
    || base === 'verticalAlignPosition' || base === 'flowDirection'
  ) {
    return (
      <PositionField
        fieldType={base}
        value={toText(props.projection.value)}
        disabled={props.disabled || def.readonly}
        onCommit={(v) => props.onSet(v)}
      />
    );
  }
  switch (base) {
    case 'richText':
      return (
        <RichTextField
          fieldKey={def.key}
          title={def.title}
          value={toText(props.projection.value)}
          disabled={props.disabled || def.readonly}
          richTextSlot={props.richTextSlot}
          onSave={(v) => props.onSet(v)}
        />
      );
    case 'boolean':
      return <BooleanControl {...props} />;
    case 'color':
      return <ColorControl {...props} />;
    case 'number':
      return <NumberControl {...props} />;
    case 'object':
      return <ObjectControl {...props} />;
    case 'filePath':
    case 'imageSource':
    case 'fontFamily':
    case 'customBlockSource':
      return <SourceControl {...props} />;
    default:
      return <StringControl {...props} />;
  }
}
