import { computed, Image, linkedSignal, PanResponder, signal, View } from 'nsh';
import type { GestureResponderEvent, KeyEvent, ViewProps, WheelEvent } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcText } from '../base/OcText';
import { OcOverlayToolbar } from '../standard/OcOverlayToolbar';
import type { OcActionBarItem } from '../standard/actionTypes';
import {
  projectIconOwnSize,
} from './ProjectIconModel';
import type { ProjectIconCatalogEntry, ProjectIconSize } from './ProjectIconModel';

const MIN_SCALE = 0.1;
const MAX_SCALE = 16;
const VIEWPORT_PADDING = 32;
const UNMEASURED_BOX = 128;
const ZOOM_STEP = 1.25;
const KEY_PAN_STEP = 32;
const WHEEL_MAX_DELTA = 240;
const WHEEL_SENSITIVITY = 0.0015;

export interface ProjectIconPreviewProps {
  entry: ProjectIconCatalogEntry;
  testID?: string;
  style?: ViewProps['style'];
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function entryFileSize(entry: ProjectIconCatalogEntry): ProjectIconSize | undefined {
  if (entry.fileSize) return entry.fileSize;
  return entry.imageWidth && entry.imageHeight
    ? { width: entry.imageWidth, height: entry.imageHeight }
    : undefined;
}

/**
 * Pan/zoom canvas for one catalog icon (port of ProjectIconPreview.vue).
 * A cropped icon draws its whole file with the crop framed and the rest
 * dimmed; zoom is relative to the fitted view, and the toolbar label shows
 * the real ratio to the icon's own pixels.
 */
export function ProjectIconPreview(props: ProjectIconPreviewProps) {
  const theme = useOcTheme();
  const viewportW = signal(0);
  const viewportH = signal(0);
  const identity = computed(() => [props.entry.seriesKey, props.entry.iconKey, props.entry.src].join('\u0000'));
  const scale = linkedSignal(() => { identity(); return 1; });
  const panX = linkedSignal(() => { identity(); return 0; });
  const panY = linkedSignal(() => { identity(); return 0; });
  let panStartX = 0;
  let panStartY = 0;
  let panFromX = 0;
  let panFromY = 0;

  const naturalSize = () => projectIconOwnSize(props.entry, entryFileSize(props.entry));
  const sheetSize = () => (props.entry.crop ? entryFileSize(props.entry) : undefined);
  const rendered = () => {
    const base = measureFit();
    return base === null ? null : base * scale();
  };

  const measureFit = (): number | null => {
    const size = naturalSize();
    const w = viewportW();
    const h = viewportH();
    if (!size || w <= 0 || h <= 0) return null;
    return Math.min(
      Math.max(1, w - VIEWPORT_PADDING * 2) / size.width,
      Math.max(1, h - VIEWPORT_PADDING * 2) / size.height,
    );
  };

  const refit = () => {
    scale.set(1);
    panX.set(0);
    panY.set(0);
  };

  const setScale = (next: number) => scale.set(clamp(next, MIN_SCALE, MAX_SCALE));
  const zoomBy = (factor: number) => setScale(scale() * factor);
  const panBy = (dx: number, dy: number) => {
    panX.set(panX() + dx);
    panY.set(panY() + dy);
  };

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      panStartX = e.pageX;
      panStartY = e.pageY;
      panFromX = panX();
      panFromY = panY();
    },
    onPanResponderMove: (e: GestureResponderEvent) => {
      panX.set(panFromX + (e.pageX - panStartX));
      panY.set(panFromY + (e.pageY - panStartY));
    },
    onPanResponderRelease: () => undefined,
    onPanResponderEnd: () => undefined,
    onPanResponderTerminate: () => undefined,
  });

  const onWheel = (e: WheelEvent) => {
    const delta = e.delta.y * (e.deltaMode === 'lines' ? 30 : 1);
    if (!delta) return;
    zoomBy(Math.exp(-clamp(delta, -WHEEL_MAX_DELTA, WHEEL_MAX_DELTA) * WHEEL_SENSITIVITY));
  };

  const onKeyDown = (e: KeyEvent) => {
    if (e.key === '+' || e.key === '=') zoomBy(ZOOM_STEP);
    else if (e.key === '-') zoomBy(1 / ZOOM_STEP);
    else if (e.key === '0') refit();
    else if (e.key === 'ArrowLeft') panBy(KEY_PAN_STEP, 0);
    else if (e.key === 'ArrowRight') panBy(-KEY_PAN_STEP, 0);
    else if (e.key === 'ArrowUp') panBy(0, KEY_PAN_STEP);
    else if (e.key === 'ArrowDown') panBy(0, -KEY_PAN_STEP);
  };

  const scaleLabel = () => {
    const value = rendered();
    return value === null ? '…' : Math.round(value * 100) + '%';
  };

  const handleToolbar = (payload: { key: string; value?: string }) => {
    if (payload.key === 'viewport.zoom-out') zoomBy(1 / ZOOM_STEP);
    else if (payload.key === 'viewport.zoom-in') zoomBy(ZOOM_STEP);
    else if (payload.key === 'viewport.fit') refit();
    else if (payload.key === 'viewport.scale') {
      const percent = Number.parseFloat(payload.value ?? '');
      const current = rendered();
      if (current && percent > 0) zoomBy(percent / 100 / current);
    }
  };

  const toolbarItems = (): OcActionBarItem[] => [
    { key: 'viewport.zoom-out', icon: 'mdiMagnifyMinusOutline', title: t('cardDesigner.shortcuts.zoomOut') },
    {
      type: 'input', key: 'viewport.scale', value: scaleLabel(),
      title: t('app.menu.zoomLevel'), width: 7,
    },
    { key: 'viewport.fit', icon: 'mdiFitToScreenOutline', title: t('cardDesigner.shortcuts.fitViewport') },
    { key: 'viewport.zoom-in', icon: 'mdiMagnifyPlusOutline', title: t('cardDesigner.shortcuts.zoomIn') },
  ];

  const sheet = () => {
    const crop = props.entry.crop;
    const size = sheetSize();
    const zoom = rendered();
    if (!crop || !size || zoom === null) return null;
    return {
      width: size.width * zoom,
      height: size.height * zoom,
      translateX: panX() - (crop.x + crop.w / 2) * zoom,
      translateY: panY() - (crop.y + crop.h / 2) * zoom,
      left: `${(crop.x / size.width) * 100}%` as const,
      top: `${(crop.y / size.height) * 100}%` as const,
      widthPct: `${(crop.w / size.width) * 100}%` as const,
      heightPct: `${(crop.h / size.height) * 100}%` as const,
      rightPct: `${((size.width - crop.x - crop.w) / size.width) * 100}%` as const,
      bottomPct: `${((size.height - crop.y - crop.h) / size.height) * 100}%` as const,
    };
  };

  const plainBox = () => {
    const zoom = rendered();
    const size = naturalSize();
    const maxSide = size ? Math.max(size.width, size.height) : 0;
    const box = zoom === null || !size ? UNMEASURED_BOX * scale() : maxSide * zoom;
    return size && maxSide > 0
      ? { width: (box * size.width) / maxSide, height: (box * size.height) / maxSide }
      : { width: box, height: box };
  };

  const dimColor = theme.color('bg-modal-backdrop');
  const sheetView = () => {
    const value = sheet();
    if (!value) return null;
    const strip = (extra: object) => ({
      position: 'absolute' as const, backgroundColor: dimColor, ...extra,
    });
    return (
      <View
        testID="project-icon-preview-sheet"
        accessibilityLabel={t('projectConfig.icons.cellInSheet')}
        style={[{
          position: 'absolute', left: '50%', top: '50%',
          width: value.width, height: value.height, overflow: 'hidden',
          transform: [{ translateX: value.translateX }, { translateY: value.translateY }],
        }]}
      >
        <Image src={props.entry.src} testID="project-icon-preview-sheet-image"
          style={{ width: '100%', height: '100%', objectFit: 'contain', imageRendering: props.entry.pixelated ? 'pixelated' : 'auto' }} />
        <View style={strip({ left: 0, top: 0, width: value.left, height: '100%' })} />
        <View style={strip({ right: 0, top: 0, width: value.rightPct, height: '100%' })} />
        <View style={strip({ left: value.left, top: 0, width: value.widthPct, height: value.top })} />
        <View style={strip({
          left: value.left, bottom: 0, width: value.widthPct, height: value.bottomPct,
        })} />
        <View
          testID="project-icon-preview-cell"
          style={[{
            position: 'absolute', left: value.left, top: value.top,
            width: value.widthPct, height: value.heightPct,
            borderWidth: 1, borderColor: theme.color('border-accent'),
          }]}
        />
      </View>
    );
  };

  const iconView = () => {
    const box = plainBox();
    return (
      <View style={{
        transform: [{ translateX: panX() }, { translateY: panY() }],
      }}>
        <Image
          src={props.entry.src} testID="project-icon-preview-image"
          accessibilityLabel={props.entry.name}
          style={{ width: box.width, height: box.height, objectFit: 'contain',
            tintColor: props.entry.tint === 'context' ? theme.staticColor('fg-default') : undefined,
            imageRendering: props.entry.pixelated ? 'pixelated' : 'auto' }}
        />
      </View>
    );
  };

  return (
    <View
      testID={props.testID ?? 'project-icon-preview'}
      accessibilityLabel={t('projectConfig.icons.previewLabel', { name: props.entry.name })}
      focusable
      captureKeys={['up', 'down', 'left', 'right', 'home', 'end', 'enter', 'space', 'escape']}
      onLayout={e => {
        viewportW.set(e.bounds.size.width);
        viewportH.set(e.bounds.size.height);
      }}
      onKeyDown={onKeyDown}
      onWheel={onWheel}
      onPress={e => { if (e.clickCount >= 2) refit(); }}
      {...pan.panHandlers}
      style={[{
        position: 'relative', flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: theme.color('bg-raised'),
      }, props.style]}
    >
      {sheet() ? sheetView() : iconView()}
      <View style={{
        position: 'absolute', left: 0, right: 0, bottom: theme.number('space-xs'),
        alignItems: 'center',
      }}>
        <OcOverlayToolbar
          label={t('projectConfig.icons.previewControls')}
          items={toolbarItems()}
          onSelect={handleToolbar}
          onChange={handleToolbar}
        />
      </View>
      <View style={{ position: 'absolute', top: 6, right: 6, backgroundColor: theme.color('bg-raised'), padding: 4 }}>
        <OcText testID="project-icon-preview-scale" size="xs">{scaleLabel()}</OcText>
      </View>
    </View>
  );
}
