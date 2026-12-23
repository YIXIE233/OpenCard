import { cleanup, effect, PanResponder, signal, View } from 'nsh';
import type { GestureResponderEvent } from 'nsh';
import { OcNativeImage, OpenCardNative } from 'opencard-native';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import {
  buildMinimapRequest, hunkMarkerGeom, minimapGeom, resolveValue,
} from './codeModel';
import type {
  OcCodeFold, OcCodeHunk, OcCodeHunkBounds, OcMinimapScrollSync, OcValue,
} from './codeModel';

export interface OcCodeMinimapProps {
  text?: OcValue<string>;
  language?: OcValue<string>;
  dark?: OcValue<boolean>;
  folds?: OcValue<readonly OcCodeFold[]>;
  hunks?: OcValue<readonly OcCodeHunk[]>;
  hunkBounds?: OcValue<readonly OcCodeHunkBounds[]>;
  sync: OcMinimapScrollSync;
  height?: number;
  testID?: string;
}

export function OcCodeMinimap(props: OcCodeMinimapProps) {
  const theme = useOcTheme();
  const handle = OpenCardNative.createCodeMinimap();
  const frameId = signal(0);
  const failed = signal(false);
  const dragging = signal(false);
  const scrollTick = signal(0);
  const unsubscribe = props.sync.subscribe(() => scrollTick.set(scrollTick() + 1));

  cleanup(() => {
    unsubscribe();
    handle.dispose();
  });

  effect(() => {
    const text = resolveValue(props.text, '');
    const language = resolveValue(props.language, 'text');
    const dark = resolveValue(props.dark, theme.id() === 'dark');
    const background = theme.staticColor('bg-raised');
    const folds = resolveValue(props.folds, []);
    const hunks = resolveValue(props.hunks, []);
    let stale = false;
    const frame = requestAnimationFrame(() => {
      const request = buildMinimapRequest({
        text, language, dark,
        folds: folds.map(f => ({ startLine: f.startLine, endLine: f.endLine })),
        hunks: hunks.map(h => ({
          oldStart: h.oldStart, oldLines: h.oldLines, newStart: h.newStart, newLines: h.newLines,
        })),
        background,
      });
      void handle.render(request).then(id => {
        if (stale || !id) return;
        frameId.set(id);
        failed.set(false);
      }).catch(() => {
        if (!stale) failed.set(true);
      });
    });
    return () => { stale = true; cancelAnimationFrame(frame); };
  });

  const geom = () => { scrollTick(); return minimapGeom(props.sync.state); };
  const heightNow = () => props.height ?? geom().mapHeight;
  const thumb = () => {
    const g = geom();
    const map = heightNow();
    const scaled = {
      ...g,
      mapHeight: map,
      thumbHeight: Math.min(map, Math.max(8, (map * g.viewHeight) / g.totalHeight)),
    };
    const top = g.limit > 0 ? ((map - scaled.thumbHeight) * props.sync.state.y) / g.limit : 0;
    return { top, height: scaled.thumbHeight, geom: scaled };
  };
  const seekAt = (y: number) => {
    props.sync.seek(y, thumb().geom);
  };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e: GestureResponderEvent) => {
      dragging.set(true);
      seekAt(e.locationY);
    },
    onPanResponderMove: (e: GestureResponderEvent) => { if (dragging()) seekAt(e.locationY); },
    onPanResponderRelease: () => dragging.set(false),
    onPanResponderTerminate: () => dragging.set(false),
  });

  const markers = () => {
    scrollTick();
    const bounds = resolveValue(props.hunkBounds, []);
    const total = props.sync.state.totalHeight;
    const map = heightNow();
    return bounds.map(b => ({ key: b.index, ...hunkMarkerGeom(b.bounds, total, map) }));
  };

  return (
    <View
      testID={props.testID ?? 'oc-code-minimap'}
      style={{
        width: 98, backgroundColor: theme.color('bg-raised'),
        borderLeftWidth: hairline(), borderLeftColor: theme.staticColor('border-default'),
        paddingHorizontal: 3,
      }}
    >
      <View
        {...pan.panHandlers}
        testID="oc-code-minimap-track"
        onWheel={(e) => {
          const s = props.sync.state;
          props.sync.seekTo(s.y + e.delta.y * (e.deltaMode === 'lines' ? 40 : 1));
        }}
        style={{
          position: 'relative', width: '100%', height: heightNow(),
          cursor: 'pointer', overflow: 'hidden',
        }}
      >
        {failed() ? (
          <View testID="oc-code-minimap-unavailable" style={{ width: '100%', height: '100%' }} />
        ) : (
          <View testID={frameId() ? 'oc-code-minimap-frame' : 'oc-code-minimap-pending'}
            style={{ position: 'absolute', top: 0, left: 0, width: 92, height: heightNow() }}>
            <OcNativeImage frame={frameId()} />
          </View>
        )}
        {markers().map(m => (
          <View testID="oc-code-minimap-hunk"
            style={{
              position: 'absolute', left: 0, right: 0, top: m.top, height: m.height,
              backgroundColor: theme.color('diff-added-border'), opacity: 0.55,
              pointerEvents: 'none',
            }}
          />
        ))}
        <View
          testID="oc-code-minimap-viewport"
          style={{
            position: 'absolute', top: thumb().top, height: thumb().height, left: 0, right: 0,
            borderWidth: hairline(), borderRadius: 3,
            borderColor: theme.color('border-strong'), backgroundColor: theme.color('bg-active'),
            opacity: 0.55, pointerEvents: 'none',
          }}
        />
      </View>
    </View>
  );
}
