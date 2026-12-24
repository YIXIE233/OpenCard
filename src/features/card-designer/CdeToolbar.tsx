import { platform, View } from 'nsh';
import { OcIcon } from '../../components/base/OcIcon';
import { OcPanel } from '../../components/base/OcPanel';
import { OcText } from '../../components/base/OcText';
import { OcOverlayToolbar } from '../../components/standard/OcOverlayToolbar';
import type { OcActionBarItem } from '../../components/standard/actionTypes';
import { t } from '../../foundation/i18n';
import { formatShortcut, getShortcut } from '../../foundation/shortcuts';
import { useOcEntryMotion } from '../../theme/OcMotion';
import { useOcTheme } from '../../theme/ThemeProvider';
import type { CardFace } from './gridModel';

export interface ToolbarProps {
  face: CardFace;
  snapping: boolean;
  status: string;
  statusIcon: string;
  statusSeq: number;
  insets?: { left: number; right: number };
  snap(): void;
  fit(): void;
  flip(): void;
  scale: number;
  zoomBy(factor: number): void;
}

function title(key: string, shortcut: string) {
  const definition = getShortcut(shortcut)!;
  const parts = formatShortcut(definition, platform.os === 'macos' ? 'macos' : 'windows');
  // '+' is already the shifted glyph in the original shortcut label.
  const keys = shortcut === 'viewport.zoom-in' ? parts.filter(part => part !== 'Shift') : parts;
  return t('cardDesigner.' + key) + ' ' + keys.join(' + ');
}

export function CdeToolbar(props: ToolbarProps) {
  const theme = useOcTheme();
  const flash = useOcEntryMotion('card-viewport-status-flash', () => props.statusSeq);
  const items: Exclude<OcActionBarItem, string>[] = [
    { key: 'viewport.zoom-out', testID: 'cde-zoom-out', icon: 'mdiMagnifyMinusOutline',
      get title() { return title('shortcuts.zoomOut', this.key); } },
    { type: 'input', key: 'viewport.scale', testID: 'cde-zoom', width: 7, commitOnBlur: false,
      get title() { return t('app.menu.zoomLevel'); }, get value() { return Math.round(props.scale * 100) + '%'; } },
    { key: 'viewport.fit', testID: 'cde-fit', icon: 'mdiFitToScreenOutline',
      get title() { return title('shortcuts.fitViewport', this.key); } },
    { key: 'viewport.zoom-in', testID: 'cde-zoom-in', icon: 'mdiMagnifyPlusOutline',
      get title() { return title('shortcuts.zoomIn', this.key); } },
    { type: 'divider', key: 'viewport-actions' },
    { key: 'view.toggle-snapping', testID: 'cde-snap', get active() { return props.snapping; },
      get icon() { return props.snapping ? 'mdiMagnetOn' : 'mdiMagnet'; },
      get title() { return title(props.snapping ? 'view.disableAlignmentSnapping' : 'view.enableAlignmentSnapping', this.key); } },
    { key: 'view.switch-face', testID: 'cde-flip', get icon() { return props.face === 'front' ? 'mdiFlipToFront' : 'mdiFlipToBack'; },
      get title() { return title(props.face === 'front' ? 'view.switchToBack' : 'view.switchToFront', this.key); } },
  ];
  const select = ({ key }: { key: string }) => {
    if (key === 'viewport.zoom-out') props.zoomBy(1 / 1.25);
    else if (key === 'viewport.zoom-in') props.zoomBy(1.25);
    else if (key === 'viewport.fit') props.fit();
    else if (key === 'view.toggle-snapping') props.snap();
    else if (key === 'view.switch-face') props.flip();
  };
  const commitZoom = ({ value }: { value: string }) => {
    const next = Number.parseFloat(value);
    if (Number.isFinite(next) && next > 0 && props.scale) props.zoomBy(next / 100 / props.scale);
  };
  const size = theme.number('viewport-status-size');
  return <>
    <View style={{ pointerEvents: 'box-none', position: 'absolute', left: props.insets?.left, right: props.insets?.right,
      bottom: theme.number('space-xs'), alignItems: 'center' }}>
      <OcOverlayToolbar testID="cde-toolbar" items={items} label={t('cardDesigner.canvas.controls')}
        style={{ padding: theme.number('space-sm'), boxShadow: theme.token('shadow-md'), borderColor: theme.color('border-muted') }}
        onSelect={select} onChange={commitZoom} />
    </View>
    {props.status ? <View style={{ position: 'absolute', width: '100%', height: '100%', pointerEvents: 'none',
      alignItems: 'center', justifyContent: 'center' }}>
      <OcPanel tone="surface" shadow="md" border="muted" padding="lg" gap="sm" align="center"
        style={[{ width: size, height: size, justifyContent: 'center' }, flash.style()]}>
        {props.statusIcon ? <OcIcon name={props.statusIcon} size="display" /> : null}
        <OcText testID="cde-status" size="sm">{props.status}</OcText>
      </OcPanel>
    </View> : null}
  </>;
}
