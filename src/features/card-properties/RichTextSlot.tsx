import { linkedSignal, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldFrame } from '../../components/base/OcFieldFrame';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcDialog } from '../../components/standard/OcDialog';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { RichTextSlot as RichTextSlotFn } from './types';

export interface RichTextFieldProps {
  fieldKey: string;
  title: string;
  value: string;
  disabled?: boolean;
  // Host-injected editor; the inspector ships a source-text fallback.
  richTextSlot?: RichTextSlotFn;
  onSave: (value: string) => void;
}

// Rich-text field: a pressable preview row that opens a dialog. The host
// editor (richTextSlot) gets draft save/cancel callbacks; without one a
// mono source textarea plus a live plain preview is shown instead.
export function RichTextField(props: RichTextFieldProps) {
  const theme = useOcTheme();
  const open = signal(false);
  const draft = linkedSignal(() => props.value);
  const close = () => { open.set(false); draft.set(props.value); };
  const save = () => {
    if (draft() !== props.value) props.onSave(draft());
    close();
  };
  const preview = () => (props.value ? props.value : '-');
  const slot = props.richTextSlot;
  return (
    <View style={{ gap: theme.number('space-2xs') }}>
      <View
        role="button" focusable={!props.disabled} testID={'rich-edit:' + props.fieldKey}
        accessibilityLabel={t('editorUi.editRich') + ' ' + props.title}
        disabled={props.disabled}
        onPress={() => {
          if (!props.disabled) open.set(true);
        }}
      >
        <OcFieldFrame fullWidth disabled={props.disabled}>
          <OcText tone={props.value ? 'default' : 'subtle'} truncate>
            {preview()}
          </OcText>
        </OcFieldFrame>
      </View>
      <OcDialog
        open={open()}
        title={t('propertyEditor.fields.content')}
        size="xl"
        scrollable={false}
        heightMode="fixed"
        height="workspace"
        padded={false}
        onRequestClose={close}
        footer={slot ? undefined :
          <View style={{
            flexDirection: 'row', justifyContent: 'flex-end',
            gap: theme.number('space-xs'), padding: theme.number('space-xs'),
          }}>
            <OcButton variant="soft" label={t('propertyEditor.richText.cancel')} onPress={close} />
            <OcButton variant="solid" label={t('propertyEditor.richText.save')} onPress={save} />
          </View>
        }
      >
        {slot ? slot({
          fieldKey: props.fieldKey,
          title: props.title,
          value: draft(),
          disabled: props.disabled,
          onSave: (v) => {
            draft.set(v);
            save();
          },
          onCancel: close,
        }) : (
          <View style={{ gap: theme.number('space-xs'), padding: theme.number('space-sm') }}>
            <OcFieldInput
              as="textarea"
              mono
              fullWidth
              disabled={props.disabled}
              accessibilityLabel={props.title + ' ' + t('propertyEditor.richText.sourceMode')}
              value={draft()}
              placeholder={t('editorUi.richSource')}
              onChange={(v) => draft.set(v)}
            />
            <OcText size="xs" tone="subtle">
              {draft() ? draft() : '-'}
            </OcText>
            <OcText size="xs" tone="subtle">
              {t('editorUi.bindingHint', { example: '{{name}}' })}
            </OcText>
          </View>
        )}
      </OcDialog>
    </View>
  );
}
