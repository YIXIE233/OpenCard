import type { JSX } from 'nsh';
import { linkedSignal, Scroll, View } from 'nsh';
import { OcText } from '../../components/base/OcText';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcButton } from '../../components/base/OcButton';
import { OcColorPicker } from '../../components/standard/OcColorPicker';
import { useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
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
  inspector?: boolean;
  fontFamily?: string;
  fontFamilies?: readonly string[];
  fontSizeMm?: number;
  color?: string;
  onStyle?: (command: string) => void;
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
    snap()?.preview?.color ?? props.color ?? '#24292f';
  const bgColor = () =>
    snap()?.preview?.backgroundColor ?? '#00000000';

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
        variant={props.inspector ? 'field' : 'default'} allowAlpha
        label={t(background ? 'propertyEditor.richText.textBackgroundColor' : 'propertyEditor.richText.foregroundColor')}
        value={args.value}
        disabled={args.disabled}
        onPreview={args.onPreview}
        onCommit={args.onCommit}
        onCancel={args.onCancel}
      />
    );
  };

  const msg = (key: string) => t('propertyEditor.richText.' + key);
  const write = (command: string) => { if (idle() && caretOk()) props.onStyle?.(command); };
  const size = linkedSignal(() => String(props.fontSizeMm ?? 4) + 'mm');
  const changeSize = (step = 0) => {
    const v = Number(size().replace(/mm$/i, '')) + step;
    if (Number.isFinite(v) && v >= 0.5 && v <= 100) { size.set(v + 'mm'); write('size=' + size()); }
    else size.set(String(props.fontSizeMm ?? 4) + 'mm');
  };
  const btn = (id: string, label: string, icon: string, click: () => void, disabled = false) =>
    <View tooltip={<OcText size="sm">{label}</OcText>}>
      <OcButton testID={'rich-' + id} size="sm" variant="ghost" iconOnly icon={icon} accessibilityLabel={label}
        disabled={!idle() || disabled} onPress={click} />
    </View>;
  const format = (id: string, label: string, icon: string) =>
    btn(id, msg(label), 'mdiFormat' + icon, () => props.onFormat(label), !hasSelection());
  const command = (id: string, label: string, icon: string) =>
    btn(id, msg(label), icon, () => write(id), !props.onStyle || !caretOk());
  const row = { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 } as const;
  const family = () => (props.fontFamilies?.length ?
    <OcSelect size="sm" modelValue={props.fontFamily} style={{ width: 148 }} placeholder={msg('defaultFont')}
      options={props.fontFamilies.map(value => ({ value, label: value }))}
      onCommit={v => write('font=' + JSON.stringify(v))} />
    : <OcFieldInput size="sm" value={props.fontFamily ?? ''} style={{ width: 148 }} placeholder={msg('defaultFont')}
      onSubmit={e => { if (e.text.trim()) write('font=' + JSON.stringify(e.text.trim())); }} />);
  const sizeInput = () => <OcFieldInput size="sm" value={size()} style={{ width: 82 }} onChange={size.set}
    onSubmit={() => changeSize()} accessibilityLabel={msg('fontSize')} />;
  const align = () => <>
    {command('align:start', 'alignLeft', 'mdiFormatAlignLeft')}{command('align:center', 'alignCenter', 'mdiFormatAlignCenter')}
    {command('align:end', 'alignRight', 'mdiFormatAlignRight')}{command('align:justify', 'alignJustify', 'mdiFormatAlignJustify')}
  </>;
  if (props.inspector) return <Scroll testID="rich-properties" style={{ flex: 1, minHeight: 0, padding: 10 }}>
    <OcText bold>{msg('properties')}</OcText>
    <View style={{ gap: 7, paddingTop: 10 }}>
      <OcText bold>{msg(hasSelection() ? 'selectionProperties' : 'inputProperties')}</OcText>
      <OcText>{msg('groupTypography')}</OcText>
      <View style={row}><OcText style={{ flex: 1 }}>{msg('family')}</OcText>{family()}</View>
      <View style={row}><OcText style={{ flex: 1 }}>{msg('size')}</OcText>{sizeInput()}</View>
      <View style={row}><OcText style={{ flex: 1 }}>{msg('letterSpacing')}</OcText>
        <OcFieldInput size="sm" placeholder="0mm" style={{ width: 82 }}
          onSubmit={e => { if (/^-?\d+(\.\d+)?mm$/.test(e.text)) write('spacing=' + e.text); }} />
      </View>
      <OcText>{msg('groupColorAndFill')}</OcText>{picker(false)}
      <OcText>{msg('groupBackground')}</OcText>{picker(true)}
      <View style={row}><OcText style={{ flex: 1 }}>{msg('groupOutline')}</OcText>
        {command('stroke=#24292f 0.2mm', 'strokeWidth', 'mdiFormatColorText')}</View>
      <View style={row}><OcText style={{ flex: 1 }}>{msg('groupShadow')}</OcText>
        {command('shadow=#24292f 0.3mm 0.3mm 0.4mm', 'shadowColor', 'mdiBoxShadow')}</View>
      <OcText>{msg('groupParagraph')}</OcText><View style={row}>{align()}</View>
    </View>
  </Scroll>;
  return <View testID="richtext-toolbar" style={{ padding: 4, gap: 4, backgroundColor: theme.color('bg-raised') }}>
    <View style={row}>
      {btn('undo', t('app.menu.undo'), 'mdiUndo', props.onUndo, !snap()?.canUndo)}
      {btn('redo', t('app.menu.redo'), 'mdiRedo', props.onRedo, !snap()?.canRedo)}
      {family()}{sizeInput()}
      {btn('smaller', msg('decreaseFontSize'), 'mdiFormatFontSizeDecrease', () => changeSize(-1))}
      {btn('larger', msg('increaseFontSize'), 'mdiFormatFontSizeIncrease', () => changeSize(1))}
      {format('bold', 'bold', 'Bold')}{format('italic', 'italic', 'Italic')}
      {format('underline', 'underline', 'Underline')}{format('strike', 'strikethrough', 'Strikethrough')}
    </View>
    <View style={row}>
      {command('bullet', 'bulletList', 'mdiFormatListBulleted')}{command('ordered', 'orderedList', 'mdiFormatListNumbered')}
      {btn('binding', msg('insertBinding'), 'mdiCodeBraces', props.onInsertBinding, !caretOk())}
      {btn('icon', msg('insertProjectIcon'), 'mdiImageOutline', props.onInsertIcon, !caretOk())}
      {picker(false)}{picker(true)}{align()}<View style={{ flex: 1 }} />
      {command('clear', 'clearCharacterFormatting', 'mdiFormatClear')}
    </View>
  </View>;
}
