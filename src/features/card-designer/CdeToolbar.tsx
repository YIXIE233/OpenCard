import { linkedSignal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { t } from '../../foundation/i18n';
import { useOcEntryMotion } from '../../theme/OcMotion';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { ViewportOptions } from './designerPorts';

export interface ToolbarProps {
  options: ViewportOptions;
  status: string;
  statusSeq: number;
  insets?: { left: number; right: number };
  change(update: Partial<ViewportOptions>): void;
  fit(): void;
  flip(): void;
  zoom(value: number): void;
}

export function CdeToolbar(props: ToolbarProps) {
  const theme = useOcTheme();
  const flash = useOcEntryMotion('card-viewport-status-flash', () => props.statusSeq);
  const percent = () => Math.round(props.options.zoom * 100) + '%';
  const zoomDraft = linkedSignal(percent);
  const commitZoom = (raw: string) => {
    const next = Number(raw.trim().replace(/%$/, ''));
    if (Number.isFinite(next) && next > 0) props.zoom(next / 100);
    else zoomDraft.set(percent());
  };
  return <View style={{ pointerEvents: 'box-none', position: 'absolute', left: props.insets?.left, right: props.insets?.right, bottom: 6,
    alignItems: 'center', gap: 6 }}>
    <View testID="cde-toolbar" style={{
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', padding: 3, gap: 2,
      width: 198, height: 39, boxShadow: theme.token('shadow-lg'),
      backgroundColor: theme.color('bg-surface'), borderRadius: theme.number('radius-control'),
    }}>
      <OcButton size="sm" iconOnly icon="mdiMagnifyMinusOutline" accessibilityLabel={t('cardDesigner.shortcuts.zoomOut')}
        onPress={() => props.zoom(props.options.zoom / 1.25)} />
      <OcFieldInput size="sm" testID="cde-zoom" value={zoomDraft()} style={{ width: 49, textAlign: 'center', paddingHorizontal: 2 }}
        onChange={zoomDraft.set} onSubmit={event => commitZoom(event.text)} onBlur={() => commitZoom(zoomDraft())} />
      <OcButton size="sm" iconOnly icon="mdiFitToScreenOutline" testID="cde-fit"
        accessibilityLabel={t('cardDesigner.shortcuts.fitViewport')} onPress={props.fit} />
      <OcButton size="sm" iconOnly icon="mdiMagnifyPlusOutline" testID="cde-zoom-in"
        accessibilityLabel={t('cardDesigner.shortcuts.zoomIn')} onPress={() => props.zoom(props.options.zoom * 1.25)} />
      <OcButton size="sm" iconOnly icon="mdiMagnet" testID="cde-snap"
        accessibilityLabel={t('editorUi.snap')} active={props.options.snapping}
        onPress={() => props.change({ snapping: !props.options.snapping })} />
      <OcButton size="sm" iconOnly icon="mdiFlipHorizontal" testID="cde-flip"
        accessibilityLabel={t('editorUi.flip')} onPress={props.flip} />
    </View>
    {props.status ? <View style={[{ pointerEvents: 'none', padding: 5, backgroundColor: theme.color('bg-raised') }, flash.style()]}>
      <OcText testID="cde-status" size="sm">{props.status}</OcText>
    </View> : null}
  </View>;
}
