import { View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcSelect } from '../../components/standard/OcSelect';
import { t } from '../../foundation/i18n';
import { useOcEntryMotion } from '../../theme/OcMotion';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { ViewportOptions } from './designerPorts';

const zooms = [10, 25, 50, 75, 100, 125, 150, 200, 400, 800, 1200, 2000];
const choices = zooms.map(n => ({ value: String(n), label: n + '%' }));

export interface ToolbarProps {
  options: ViewportOptions;
  status: string;
  statusSeq: number;
  change(update: Partial<ViewportOptions>): void;
  fit(): void;
  flip(): void;
  zoom(value: number): void;
}

export function CdeToolbar(props: ToolbarProps) {
  const theme = useOcTheme();
  const flash = useOcEntryMotion('card-viewport-status-flash', () => props.statusSeq);
  const percent = () => String(Math.round(props.options.zoom * 100));
  const next = { checker: 'white', white: 'black', black: 'checker' } as const;
  const symbols = { checker: '▦', white: '□', black: '■' };
  return <View style={{ pointerEvents: 'box-none', position: 'absolute', left: 0, right: 0, top: 8, alignItems: 'center', gap: 6 }}>
    <View testID="cde-toolbar" style={{
      flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', padding: 3,
      backgroundColor: theme.color('bg-surface'), borderRadius: theme.number('radius-control'), maxWidth: '100%',
    }}>
      <OcButton size="sm" label="−" accessibilityLabel={t('cardDesigner.shortcuts.zoomOut')}
        onPress={() => props.zoom(props.options.zoom / 1.25)} />
      <OcSelect testID="cde-zoom" size="sm" style={{ width: 88 }} modelValue={percent()} placeholder={percent() + '%'}
        options={choices} onCommit={v => props.zoom(Number(v) / 100)} />
      <OcButton size="sm" label="+" testID="cde-zoom-in" accessibilityLabel={t('cardDesigner.shortcuts.zoomIn')}
        onPress={() => props.zoom(props.options.zoom * 1.25)} />
      <OcButton size="sm" label="⊡" testID="cde-fit" accessibilityLabel={t('cardDesigner.shortcuts.fitViewport')} onPress={props.fit} />
      <OcButton size="sm" label="▦" testID="cde-grid" accessibilityLabel={t('editorUi.grid')} active={props.options.grid}
        onPress={() => props.change({ grid: !props.options.grid })} />
      <OcButton size="sm" label="╋" testID="cde-guides" accessibilityLabel={t('editorUi.guides')} active={props.options.guides}
        onPress={() => props.change({ guides: !props.options.guides })} />
      <OcButton size="sm" label="⊞" testID="cde-slots" accessibilityLabel={t('editorUi.slots')} active={props.options.slotFrames}
        onPress={() => props.change({ slotFrames: !props.options.slotFrames })} />
      <OcButton size="sm" label="⌖" testID="cde-snap" accessibilityLabel={t('editorUi.snap')} active={props.options.snapping}
        onPress={() => props.change({ snapping: !props.options.snapping })} />
      <OcButton size="sm" label={symbols[props.options.background]} testID="cde-background"
        accessibilityLabel={t('propertyEditor.fields.background')}
        onPress={() => props.change({ background: next[props.options.background] })} />
      <OcButton size="sm" label="↔" testID="cde-flip" accessibilityLabel={t('editorUi.flip')} onPress={props.flip} />
    </View>
    {props.status ? <View style={[{ pointerEvents: 'none', padding: 5, backgroundColor: theme.color('bg-raised') }, flash.style()]}>
      <OcText testID="cde-status" size="sm">{props.status}</OcText>
    </View> : null}
  </View>;
}
