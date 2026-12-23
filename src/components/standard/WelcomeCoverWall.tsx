import { cleanup, computed, createAnimatedValue, effect, Easing, Image, lifecycle, signal, View } from 'nsh';
import type { ViewProps } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { useOcMotion } from '../../theme/OcMotion';
import {
  buildCoverSlots, buildPattern, coverSourceKey, MAX_ROW_COUNT, parseAspectRatio,
  ROW_VARIANTS, TILES_PER_ROW,
} from './coverWall';
import type { WelcomeCoverWallCover, WelcomeCoverWallTile } from './coverWall';
import { WELCOME_COVER_ARTWORK } from './welcomeCoverArtwork';
export type { WelcomeCoverWallCover };
export interface WelcomeCoverWallProps {
  covers?: readonly WelcomeCoverWallCover[];
  highlightKeys?: readonly string[];
  seed?: number;
  paused?: boolean;
  testID?: string;
  style?: ViewProps['style'];
}
export function WelcomeCoverWall(props: WelcomeCoverWallProps) {
  const theme = useOcTheme();
  const motion = useOcMotion();
  const seed = props.seed ?? Math.floor(Math.random() * 0xffffffff);
  const pattern = buildPattern(WELCOME_COVER_ARTWORK, seed);
  const sources = new Set(pattern.flat().map(tile => coverSourceKey(tile.src)));
  const size = signal({ width: 0, height: 0 });
  const loaded = signal<ReadonlySet<string>>(new Set());
  const readyCovers = signal<ReadonlySet<string>>(new Set());
  const phase = createAnimatedValue(0);
  const tileWidth = () => theme.number('welcome-cover-tile-width');
  const gap = () => theme.number('space-lg');
  const tileHeight = () => tileWidth() / parseAspectRatio(theme.token('welcome-cover-tile-aspect-ratio'));
  const pitch = () => tileHeight() + gap();
  const advance = () => tileWidth() + gap();
  const slots = computed(() => buildCoverSlots(
    props.covers ?? [], WELCOME_COVER_ARTWORK.length, seed,
  ));
  const highlighted = computed(() => new Set(props.highlightKeys ?? []));
  const artworkReady = computed(() => loaded().size === sources.size);
  const rowCount = computed(() => {
    const current = size();
    const pitchValue = pitch();
    if (!pitchValue || !current.height) return ROW_VARIANTS * 2;
    const needed = Math.min(MAX_ROW_COUNT, Math.ceil(current.height / pitchValue) + ROW_VARIANTS);
    return needed % 2 === 0 ? needed : Math.min(MAX_ROW_COUNT, needed + 1);
  });
  const copies = computed(() => {
    const copyWidth = TILES_PER_ROW * advance();
    return copyWidth && size().width ? Math.ceil(size().width / copyWidth) + 1 : 2;
  });
  const rows = computed(() => Array.from({ length: rowCount() }, (_, rowIndex) =>
    pattern[rowIndex % ROW_VARIANTS]!.map((tile) => {
      const slot = slots().get(tile.key);
      return slot
        ? { ...tile, coverSrc: slot.cover.src, projectKey: slot.cover.projectKey, coverDelay: slot.fadeStep }
        : tile;
    })));
  effect(() => {
    phase.set(0);
    const duration = motion.duration('welcome-cover-wall-drift');
    if (duration && !props.paused && lifecycle() !== 'background' && artworkReady()) {
      void phase.keyframes([0, 1], { duration, easing: Easing.linear, iterations: 'infinite' });
      return () => phase.set(0);
    }
  });
  const markLoaded = (tile: WelcomeCoverWallTile) => {
    const key = coverSourceKey(tile.src);
    if (!loaded().has(key)) loaded.set(new Set([...loaded(), key]));
  };
  const pending = new Map<string, number>();
  cleanup(() => { pending.forEach(id => cancelAnimationFrame(id)); pending.clear(); });
  const markCoverReady = (src: string) => {
    if (pending.has(src) || readyCovers().has(src)) return;
    const reveal = () => {
      pending.delete(src);
      readyCovers.set(new Set([...readyCovers(), src]));
    };
    if (theme.reduced()) reveal();
    else pending.set(src, requestAnimationFrame(() => pending.set(src, requestAnimationFrame(reveal))));
  };
  const isHighlighted = (tile: WelcomeCoverWallTile) =>
    Boolean(tile.projectKey) && highlighted().has(tile.projectKey!);
  const isCoverReady = (tile: WelcomeCoverWallTile) =>
    tile.coverSrc !== undefined && readyCovers().has(tile.coverSrc);
  const blurPx = () => theme.number('welcome-cover-wall-blur');
  const renderTile = (tile: WelcomeCoverWallTile) => {
    const emphasized = isHighlighted(tile);
    const coverIn = motion.duration('welcome-cover-wall-cover-in');
    return <View style={{
      width: tileWidth(), height: tileHeight(),
      borderRadius: theme.number('radius-control'),
      borderWidth: hairline(), borderColor: theme.color('border-muted'),
      backgroundColor: theme.color('bg-surface'), overflow: 'hidden',
      visibility: artworkReady() ? 'visible' : 'hidden',
      filter: emphasized ? undefined : `blur(${blurPx()}px)`,
      opacity: emphasized
        ? theme.number('welcome-cover-tile-emphasis-opacity')
        : theme.number('welcome-cover-wall-opacity'),
      transform: emphasized ? [{ scale: theme.number('welcome-cover-tile-emphasis-scale') }] : undefined,
      boxShadow: emphasized ? theme.token('shadow-lg') : undefined,
    }}>
      <Image src={tile.src} fadeDuration={0} onLoad={() => markLoaded(tile)} onError={() => markLoaded(tile)}
        style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: tile.artworkPosition }} />
      {tile.coverSrc !== undefined && <Image src={tile.coverSrc} fadeDuration={0}
        onLoad={() => markCoverReady(tile.coverSrc!)}
        style={[{
          position: 'absolute', top: 0, bottom: 0, right: 0, left: 0,
          width: '100%', height: '100%', objectFit: 'cover',
          opacity: isCoverReady(tile) ? 1 : 0,
        }, coverIn > 0 ? {
          transitionProperty: 'opacity', transitionDuration: coverIn,
          transitionTimingFunction: 'cubic-bezier(0.2, 0, 0, 1)', transitionDelay: ((tile.coverDelay ?? 0) * motion.duration(100)) / 8,
        } : undefined]} />}
    </View>;
  };
  const plane = () => ({
    position: 'absolute' as const, top: 0, left: -TILES_PER_ROW * advance(),
    gap: gap(), flexDirection: 'column' as const,
    transform: [
      { translateX: phase.mul(TILES_PER_ROW * advance()) },
      { translateY: phase.mul(-ROW_VARIANTS * pitch()) },
    ],
  });
  return <View testID={props.testID} accessibilityElementsHidden
    onLayout={(event) => size.set({
      width: event.bounds.size.width, height: event.bounds.size.height,
    })}
    style={[{
      position: 'absolute', top: 0, bottom: 0, right: 0, left: 0, overflow: 'hidden', pointerEvents: 'none',
    }, props.style]}>
    <View style={{
      position: 'absolute', top: 0, bottom: 0, right: 0, left: 0,
      transform: [
        { perspective: theme.number('welcome-cover-wall-perspective') },
        { rotateX: theme.token('welcome-cover-wall-rotate-x') },
        { rotateY: theme.token('welcome-cover-wall-rotate-y') },
        { scale: theme.number('welcome-cover-wall-scale') },
      ],
    }}>
      <View style={plane()}>
        {rows().map((row) => <View style={{ flexDirection: 'row', gap: gap() }}>
          {Array.from({ length: copies() }, () => row).flat().map(renderTile)}
        </View>)}
      </View>
    </View>
  </View>;
}
