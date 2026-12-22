import type { ImageAsset } from 'nsh';
export type CoverSource = string | ImageAsset;
export function coverSourceKey(src: CoverSource): string {
  return typeof src === 'string' ? src : src.url;
}
export interface WelcomeCoverWallCover {
  readonly projectKey: string;
  readonly src: string;
}
export interface CoverArtworkEntry {
  readonly key: string;
  readonly src: CoverSource;
}
export interface WelcomeCoverWallTile {
  readonly key: string;
  readonly src: CoverSource;
  readonly artworkPosition?: string;
  readonly coverSrc?: string;
  readonly coverDelay?: number;
  readonly projectKey?: string;
}
export const TILES_PER_ROW = 10;
export const ROW_VARIANTS = 6;
export const MAX_ROW_COUNT = 20;
export const COVER_SLOT_STRIDE = 2;
export const COVER_FADE_STAGGER_STEPS = 8;
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let result = Math.imul(state ^ (state >>> 15), 1 | state);
    result = (result + Math.imul(result ^ (result >>> 7), 61 | result)) ^ result;
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashText(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function wrapIndex(value: number, size: number): number {
  return ((value % size) + size) % size;
}
export function buildPattern(
  pool: readonly CoverArtworkEntry[], seed: number,
): readonly (readonly WelcomeCoverWallTile[])[] {
  const random = createSeededRandom(seed);
  const pattern: (WelcomeCoverWallTile | null)[][] = Array.from(
    { length: ROW_VARIANTS }, () => Array.from({ length: TILES_PER_ROW }, () => null),
  );
  const sourceAt = (row: number, column: number): string | null => {
    const tile = pattern[wrapIndex(row, ROW_VARIANTS)]![wrapIndex(column, TILES_PER_ROW)];
    return tile ? coverSourceKey(tile.src) : null;
  };
  const neighbours = (row: number, column: number): (string | null)[] => {
    const sources: (string | null)[] = [];
    for (const rowOffset of [-1, 0, 1]) {
      for (const columnOffset of [-1, 0, 1]) {
        if (rowOffset === 0 && columnOffset === 0) continue;
        sources.push(sourceAt(row + rowOffset, column + columnOffset));
      }
    }
    return sources;
  };
  const pick = (row: number, column: number): WelcomeCoverWallTile => {
    const taken = new Set(neighbours(row, column).filter((src): src is string => Boolean(src)));
    const allowed = pool.filter(entry => !taken.has(coverSourceKey(entry.src)));
    const candidates = allowed.length > 0 ? allowed : pool;
    const entry = candidates[Math.floor(random() * candidates.length)]!;
    return {
      key: `tile-${row}-${column}`,
      src: entry.src,
      artworkPosition: `${Math.round(random() * 100)}% ${Math.round(random() * 100)}%`,
    };
  };
  for (let row = 0; row < ROW_VARIANTS; row += 1) {
    for (let column = 0; column < TILES_PER_ROW; column += 1) {
      pattern[row]![column] = pick(row, column);
    }
  }
  for (let pass = 0; pass < 4; pass += 1) {
    let repaired = false;
    for (let row = 0; row < ROW_VARIANTS; row += 1) {
      for (let column = 0; column < TILES_PER_ROW; column += 1) {
        const current = pattern[row]![column]!;
        if (!neighbours(row, column).includes(coverSourceKey(current.src))) continue;
        pattern[row]![column] = pick(row, column);
        repaired = true;
      }
    }
    if (!repaired) break;
  }
  return pattern as readonly (readonly WelcomeCoverWallTile[])[];
}
export interface CoverSlot { cover: WelcomeCoverWallCover; fadeStep: number }
export function buildCoverSlots(
  covers: readonly WelcomeCoverWallCover[], artworkCount: number, seed: number,
): ReadonlyMap<string, CoverSlot> {
  if (covers.length === 0) return new Map();
  const lattice: string[] = [];
  for (let row = 0; row < ROW_VARIANTS; row += COVER_SLOT_STRIDE) {
    for (let column = 0; column < TILES_PER_ROW; column += COVER_SLOT_STRIDE) {
      lattice.push(`tile-${row}-${column}`);
    }
  }
  const patternTileCount = ROW_VARIANTS * TILES_PER_ROW;
  const wanted = Math.min(lattice.length, Math.max(
    covers.length,
    Math.round(patternTileCount * covers.length / (covers.length + Math.max(artworkCount, 1))),
  ));
  const random = createSeededRandom(
    hashText(covers.map(cover => cover.projectKey).join('|')) ^ seed,
  );
  for (let index = lattice.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const held = lattice[index]!;
    lattice[index] = lattice[swap]!;
    lattice[swap] = held;
  }
  return new Map(lattice.slice(0, wanted).map((key, index) => [key, {
    cover: covers[index % covers.length]!,
    fadeStep: index % COVER_FADE_STAGGER_STEPS,
  }]));
}
export function parseAspectRatio(token: string, fallback = 1.4142): number {
  const parts = token.split('/').map(part => parseFloat(part));
  const [w, h] = parts;
  return w && h && Number.isFinite(w) && Number.isFinite(h) && h !== 0 ? w / h : fallback;
}
