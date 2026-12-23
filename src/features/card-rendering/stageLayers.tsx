import { createAnimatedValue, effect, Easing, signal, View } from 'nsh';
import type { ViewStyle } from 'nsh';
import { OcNativeImage, OcNativeNearestImage } from 'opencard-native';
import { pxPerMm } from './cameraMath';
import type { Camera, TileRect } from './cameraMath';
import { FLIP_BREAKPOINT, flipAngleSamples } from './faceFlip';
import { centerOf } from './stageGeometry';
import type { CornerTuple } from './stageGeometry';

export interface RasterBatch {
  frames: number[];
  tiles: (TileRect & { nearest?: boolean })[];
  generation: number;
  zoom: number;
  dpr: number;
  split: boolean;
  face: string;
}

const fill: ViewStyle = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' };
const sample = flipAngleSamples(61);
const range = [0, FLIP_BREAKPOINT, 0.5, 1];

function tiles(batch: RasterBatch, plane: number) {
  return batch.tiles.map((tile, i) => {
    const frame = batch.frames[plane * batch.tiles.length + i];
    const { dpr } = batch;
    return <View style={{ position: 'absolute', left: tile.x / dpr, top: tile.y / dpr,
      width: tile.w / dpr, height: tile.h / dpr }}>
      {tile.nearest ? <OcNativeNearestImage frame={frame} /> : <OcNativeImage frame={frame} />}
    </View>;
  });
}

// Native animator graph. Neither camera motion nor active-layer transforms
// change the tile list. A raster batch always carries its own sample zoom.
export function stageLayers(camera: () => Camera, card: () => { width: number; height: number }) {
  const current = signal<RasterBatch | null>(null);
  const incoming = signal<RasterBatch | null>(null);
  const x = createAnimatedValue(), y = createAnimatedValue(), zoom = createAnimatedValue(1);
  const clock = createAnimatedValue(), angle = clock.interpolate({ inputRange: sample.input, outputRange: sample.output });
  const outOpacity = clock.interpolate({ inputRange: range, outputRange: [1, 1, 0, 0] });
  const inOpacity = clock.interpolate({ inputRange: range, outputRange: [0, 0, 1, 1] });
  const dx = createAnimatedValue(), dy = createAnimatedValue(), rot = createAnimatedValue();
  const pivotX = createAnimatedValue(), pivotY = createAnimatedValue(), basis = createAnimatedValue();
  const sx = createAnimatedValue(1), sy = createAnimatedValue(1);
  const cameraStyle: ViewStyle = {
    ...fill, pointerEvents: 'none', transformOrigin: [0, 0],
    transform: [{ translateX: x }, { translateY: y }, { scale: zoom }],
  };
  const active: ViewStyle = {
    ...fill, transformOrigin: [0, 0],
    transform: [
      { translateX: dx }, { translateY: dy }, { translateX: pivotX }, { translateY: pivotY },
      { rotate: rot.add(basis) }, { scaleX: sx }, { scaleY: sy }, { rotate: basis.mul(-1) },
      { translateX: pivotX.mul(-1) }, { translateY: pivotY.mul(-1) },
    ],
  };
  effect(() => {
    const cam = camera();
    x.set(cam.panX);
    y.set(cam.panY);
    zoom.set(cam.zoom);
  });

  function pose(before: CornerTuple | null, after: CornerTuple | null, degrees: number, orientation: number) {
    if (!before || !after) return;
    const from = centerOf(before), to = centerOf(after), cam = camera();
    const size = (c: CornerTuple, i: 1 | 3) => Math.max(0.01, Math.hypot(c[i].x - c[0].x, c[i].y - c[0].y));
    dx.set((to.x - from.x) / cam.zoom);
    dy.set((to.y - from.y) / cam.zoom);
    pivotX.set((from.x - cam.panX) / cam.zoom);
    pivotY.set((from.y - cam.panY) / cam.zoom);
    rot.set(degrees);
    basis.set(orientation);
    sx.set(size(after, 1) / size(before, 1));
    sy.set(size(after, 3) / size(before, 3));
  }

  function draw(batch: RasterBatch | null, next: boolean) {
    if (!batch) return null;
    const width = card().width * pxPerMm(1), height = card().height * pxPerMm(1);
    const raster: ViewStyle = { ...fill, transformOrigin: [0, 0], transform: [{ scale: 1 / batch.zoom }] };
    return <View testID={next ? 'stage-incoming' : 'stage-visible'} style={{
      position: 'absolute', left: 0, top: 0, width, height, opacity: next ? inOpacity : outOpacity,
      transform: [{ perspective: 3 * width }, { rotateY: next ? angle.sub(180) : angle }],
    }}>
      <View testID={(next ? 'incoming-' : 'painted-') + batch.face} style={raster}>{tiles(batch, 0)}</View>
      {batch.split ? <>
        <View style={active}><View style={raster}>{tiles(batch, 1)}</View></View>
        <View style={raster}>{tiles(batch, 2)}</View>
      </> : null}
    </View>;
  }

  function show(batch: RasterBatch | null) {
    current.set(batch);
    incoming.set(null);
    clock.set(0);
  }
  async function flip(batch: RasterBatch, duration: number) {
    if (duration > 0 && current()) {
      clock.set(0);
      incoming.set(batch);
      const result = await clock.timing(1, { duration, easing: Easing.linear });
      if (!result.finished || incoming() !== batch) return;
    }
    show(batch);
  }

  return {
    show, flip, pose,
    render: () => <View style={cameraStyle}>{draw(current(), false)}{draw(incoming(), true)}</View>,
  };
}
