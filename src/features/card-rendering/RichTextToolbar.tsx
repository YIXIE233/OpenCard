import type { JSX } from 'nsh';
import { View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcColorPicker } from '../../components/standard/OcColorPicker';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { RichSnapshot } from './richTextModel';

// Toolbar for the native rich-text editor. Color flows through the
// injectable picker slot; the default is the standard OcColorPicker
// (preview = zero history repaint, commit = one history entry).
export interface RichTextPickerArgs {
  background: boolean;
  value: string;
  disabled: boolean;
  onPreview: (color: string) => void;
  onCommit: (color: string) => void;
  onCancel: () => void;
}

export type RichTextPickerSlot = (
  args: RichTextPickerArgs,
) => JSX.Element;

export interface RichTextToolbarProps {
  snapshot: RichSnapshot | null;
  disabled?: boolean;
  pickerSlot?: RichTextPickerSlot;
  onUndo: () => void;
  onRedo: () => void;
  onFormat: (kind: string) => void;
  onInsertBinding: () => void;
  onInsertIcon: () => void;
  onPreviewColor: (color: string, background: boolean) => void;
  onClearPreview: () => void;
  onCommitPreview: () => void;
}

export function RichTextToolbar(props: RichTextToolbarProps) {
  const theme = useOcTheme();
  const snap = () => props.snapshot;
  const idle = () => {
    const s = snap();
    return !props.disabled && !!s && s.mode === 'rich' && s.ime === 'idle';
  };
  const hasSelection = () => {
    const s = snap();
    return !!s && s.selection.valid && s.selection.start < s.selection.end;
  };
  const caretOk = () => {
    const s = snap();
    return !!s && s.selection.valid;
  };
  const textColor = () =>
    snap()?.preview?.color ?? '#1a1a1a';
  const bgColor = () =>
    snap()?.preview?.backgroundColor ?? '#ffffff';

  const picker = (background: boolean) => {
    const args: RichTextPickerArgs = {
      background,
      value: background ? bgColor() : textColor(),
      disabled: !idle() || !caretOk(),
      onPreview: (c) => props.onPreviewColor(c, background),
      onCommit: (c) => { props.onPreviewColor(c, background); props.onCommitPreview(); },
      onCancel: () => props.onClearPreview(),
    };
    if (props.pickerSlot) return props.pickerSlot(args);
    return (
      <OcColorPicker
        label={background ? 'Background' : 'Text'}
        value={args.value}
        disabled={args.disabled}
        onPreview={args.onPreview}
        onCommit={args.onCommit}
        onCancel={args.onCancel}
      />
    );
  };

  const btn = (
    testID: string,
    label: string,
    disabled: boolean,
    onPress: () => void,
  ) => (
    <OcButton
      testID={testID}
      size="sm"
      variant="ghost"
      disabled={disabled}
      onPress={onPress}
    >
      {label}
    </OcButton>
  );

  return (
    <View
      testID="richtext-toolbar"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: theme.number('space-xs'),
        padding: theme.number('space-xs'),
        backgroundColor: theme.color('bg-raised'),
      }}
    >
      {btn('rich-undo', 'Undo', !idle() || !snap()?.canUndo, props.onUndo)}
      {btn('rich-redo', 'Redo', !idle() || !snap()?.canRedo, props.onRedo)}
      {btn('rich-bold', 'B', !idle() || !hasSelection(), () =>
        props.onFormat('bold'))}
      {btn('rich-italic', 'I', !idle() || !hasSelection(), () =>
        props.onFormat('italic'))}
      {btn('rich-underline', 'U', !idle() || !hasSelection(), () =>
        props.onFormat('underline'))}
      {btn('rich-strike', 'S', !idle() || !hasSelection(), () =>
        props.onFormat('strikethrough'))}
      {btn('rich-binding', '{{}}', !idle() || !caretOk(), () =>
        props.onInsertBinding())}
      {btn('rich-icon', 'Icon', !idle() || !caretOk(), () =>
        props.onInsertIcon())}
      {picker(false)}
      {picker(true)}
    </View>
  );
}
