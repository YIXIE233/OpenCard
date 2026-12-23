import { Scroll, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcOptionGroup } from '../standard/OcOptionGroup';
import type { OcViewProps } from '../base/control';
import type { ProjectFontRegistryEntryRow } from './ProjectFontRegistryModel';

export interface ProjectFontLoadErrorRow { fontKey: string; message: string }
export const PROJECT_FONT_PREVIEW_SIZES = [
  { value: '32', label: 'Small' }, { value: '48', label: 'Medium' },
  { value: '88', label: 'Large' },
] as const;
export interface ProjectFontRegistryWorkbenchProps extends OcViewProps {
  families: readonly ProjectFontRegistryEntryRow[];
  compositions: readonly ProjectFontRegistryEntryRow[];
  selectedKind?: 'family' | 'composition';
  selectedKey?: string;
  error?: string;
  loadErrors?: readonly ProjectFontLoadErrorRow[];
  busy?: boolean;
  previewText?: string;
  previewSize?: number;
  specimen?: JSX.Element;
  inspector?: JSX.Element;
  onSelect?: (kind: 'family' | 'composition', key: string) => void;
  onAddFamily?: () => void;
  onAddComposition?: () => void;
  onConfigureFamily?: (key: string) => void;
  onConfigureComposition?: (key: string) => void;
  onRemoveFamily?: (key: string) => void;
  onRemoveComposition?: (key: string) => void;
  onPreviewTextChange?: (text: string) => void;
  onPreviewSizeChange?: (size: number) => void;
}
interface EntryRowProps {
  row: ProjectFontRegistryEntryRow;
  selected: boolean;
  busy: boolean;
  onSelect: ProjectFontRegistryWorkbenchProps['onSelect'];
  onConfigure: (key: string) => void;
  onRemove?: (key: string) => void;
}
function EntryRow(props: EntryRowProps) {
  const theme = useOcTheme();
  const row = props.row;
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={row.name}
      accessibilityState={{ selected: props.selected }}
      onPress={() => props.onSelect?.(row.kind, row.key)}
      testID={'font-entry-' + row.kind + '-' + row.key}
      style={[{
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
        paddingHorizontal: theme.number('space-sm'), paddingVertical: theme.number('space-xs'),
        borderRadius: theme.number('radius-control'),
        backgroundColor: theme.color(props.selected ? 'bg-active' : 'bg-hover'),
      }]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <OcText size="sm">{row.name}</OcText>
        <OcText size="xs" tone="muted">{row.detail}</OcText>
      </View>
      <OcButton
        size="sm" variant="ghost" icon="mdiCogOutline"
        accessibilityLabel={'Configure ' + row.name}
        label={'Configure'}
        disabled={props.busy}
        onPress={() => props.onConfigure(row.key)}
      />
      {props.onRemove && !row.referenced ? (
        <OcButton
          size="sm" variant="ghost" icon="mdiTrashCanOutline" iconOnly
          accessibilityLabel={'Remove ' + row.name}
          disabled={props.busy}
          onPress={() => props.onRemove?.(row.key)}
        />
      ) : null}
    </View>
  );
}
export function ProjectFontRegistryWorkbench(props: ProjectFontRegistryWorkbenchProps) {
  const theme = useOcTheme();
  const hasSelection = () => !!props.selectedKey;
  const group = (title: string, rows: readonly ProjectFontRegistryEntryRow[],
    empty: string, onConfigure: (key: string) => void,
    onRemove?: (key: string) => void) => (
    <View style={{ gap: theme.number('space-2xs') }}>
      <OcText size="sm" tone="muted" bold>{title}</OcText>
      {rows.length ? rows.map(row => (
        <EntryRow
          row={row}
          selected={props.selectedKind === row.kind && props.selectedKey === row.key}
          busy={!!props.busy}
          onSelect={props.onSelect}
          onConfigure={onConfigure}
          onRemove={onRemove}
        />
      )) : <OcText size="sm" tone="muted">{empty}</OcText>}
    </View>
  );
  return (
    <View
      testID={props.testID}
      style={[{
        flex: 1, minHeight: 0, flexDirection: 'row', gap: theme.number('space-md'),
        padding: theme.number('space-md'),
      }, props.style]}
    >
      <View style={{
        width: 260, minWidth: 0, gap: theme.number('space-md'),
        borderWidth: hairline(), borderColor: theme.color('border-default'),
        borderRadius: theme.number('radius-surface'), padding: theme.number('space-sm'),
      }}>
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
          <OcButton size="sm" variant="soft" icon="mdiPlus" label="Add font"
            disabled={props.busy} onPress={() => props.onAddFamily?.()} />
          <OcButton size="sm" variant="soft" icon="mdiPlus" label="Add set"
            disabled={props.busy} onPress={() => props.onAddComposition?.()} />
        </View>
        {props.error ? <OcText size="sm" tone="danger">{props.error}</OcText> : null}
        {(props.loadErrors ?? []).map(item => (
          <OcText size="sm" tone="danger">
            {item.fontKey + ': ' + item.message}
          </OcText>
        ))}
        <Scroll style={{ flex: 1 }}>
        {group('Project fonts', props.families, 'No project fonts',
          key => props.onConfigureFamily?.(key), props.onRemoveFamily)}
        {group('Compositions', props.compositions, 'No compositions',
          key => props.onConfigureComposition?.(key), props.onRemoveComposition)}
        </Scroll>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: theme.number('space-md') }}>
        {hasSelection() ? (
          <View style={{ flexDirection: 'row', gap: theme.number('space-xs'),
            alignItems: 'center' }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <OcFieldInput
                fullWidth
                value={props.previewText ?? ''}
                accessibilityLabel="Preview text"
                placeholder="Preview text"
                onChange={value => props.onPreviewTextChange?.(value)}
              />
            </View>
            <OcOptionGroup
              modelValue={String(props.previewSize ?? 48)}
              options={[...PROJECT_FONT_PREVIEW_SIZES]}
              appearance="sliding-outline"
              accessibilityLabel="Preview size"
              onChange={value => props.onPreviewSizeChange?.(Number(value))}
            />
          </View>
        ) : null}
        <Scroll style={{ flex: 1, minHeight: 0 }}>
          {props.specimen ?? (
            <OcEmpty icon="mdiFormatFont" tone="muted" fill>
              {props.compositions.length && !props.families.length
                ? 'No set selected' : 'No font selected'}
            </OcEmpty>
          )}
          {props.inspector ? <View>{props.inspector}</View> : null}
        </Scroll>
      </View>
    </View>
  );
}
export type { ProjectFontRegistryEntryRow };
