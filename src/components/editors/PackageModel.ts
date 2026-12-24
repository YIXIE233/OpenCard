/**
 * Native, typed models for .ocpack v3 resource packages.
 *
 * This module is pure: it owns no document store and performs no I/O.
 * Rust projects archive contents as read-only projections (archive +
 * manifest + fingerprint); the shell intents emitted by the editors are
 * structured values consumed by the host (FINAL_ARCHITECTURE section 2.2).
 */

export const RESOURCE_PACKAGE_TYPE = 'opencard-resource-package';
export const RESOURCE_PACKAGE_EXTENSION = 'ocpack';
export const OCPACK_FORMAT_VERSION = 3;
/** Fingerprint domain separator (NUL + version line), see FINAL_ARCH 3.8. */
export const OCPACK_FINGERPRINT_DOMAIN = 'opencard-resource-package-content\0v3\n';
export const OCPACK_MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const OCPACK_MAX_UNPACKED_BYTES = 256 * 1024 * 1024;
export const OCPACK_MAX_ENTRIES = 10_000;
export const OCPACK_MAX_DEPTH = 32;
export const OCPACK_MAX_COMPRESSION_RATIO = 200;
/** Extensions stored without recompression inside the archive. */
export const OCPACK_STORED_EXTENSIONS: readonly string[] = [
  'png', 'jpg', 'jpeg', 'webp', 'avif', 'woff2',
];

export interface PackageFontEntry { key: string; title: string }
export interface PackageIconSeriesEntry { key: string; title: string; count: number }
export interface PackageBlockCollectionEntry { key: string; title: string; count: number }

export interface PackageManifestPublic {
  fonts: readonly PackageFontEntry[];
  iconSeries: readonly PackageIconSeriesEntry[];
  blockCollections: readonly PackageBlockCollectionEntry[];
}

export interface PackageManifest {
  type: typeof RESOURCE_PACKAGE_TYPE;
  author: string;
  name: string;
  version: string;
  title: string;
  cover?: string;
  public: PackageManifestPublic;
}

export interface PackageCoordinate { author: string; name: string; version: string }

/** Read-only projection of one archive file, produced by the native side. */
export interface PackageArchiveProjection {
  archivePath: string;
  coordinate?: PackageCoordinate | null;
  manifest?: PackageManifest | null;
  fingerprint?: string;
  coverPath?: string;
  /** Data/src the host resolved for the cover; undefined means unresolved. */
  coverSrc?: string | number | null;
}

export interface PackageListEntry extends PackageArchiveProjection {
  coordinate: PackageCoordinate;
  manifest: PackageManifest;
  fingerprint: string;
}

export interface UnreadablePackage { archivePath: string; reason: string }

/** The manager and the management tree read the same project directory snapshot. */
export interface ProjectPackageCatalog {
  readonly packages: readonly PackageListEntry[];
  readonly unreadable: readonly UnreadablePackage[];
}

export interface PackageBuildProgress { done: number; total: number }

export type PackageCandidateKind =
  | 'font-family' | 'font-composition' | 'icon-series' | 'custom-block' | 'other-file';

export interface PackageBuildCandidate {
  id: string;
  kind: PackageCandidateKind;
  label: string;
  subtitle?: string;
  /** Project-relative path for other-file candidates. */
  path?: string;
}

export interface PackageBuilderInitial {
  name?: string;
  title?: string;
  author?: string;
  version?: string;
  /**
   * Remembered selection (candidate ids). Undefined selects every
   * candidate; an array (possibly empty) is intersected with candidates.
   */
  selectedIds?: readonly string[] | null;
}

export interface PackageBuildRequest {
  outputPath: string;
  author: string;
  name: string;
  version: string;
  title: string;
  cover?: string;
  fontFamilyKeys: readonly string[];
  fontCompositionKeys: readonly string[];
  iconSeriesKeys: readonly string[];
  customBlockKeys: readonly string[];
  otherPaths: readonly string[];
  selectedIds: readonly string[];
}

export interface PackageCoverLease { frame(): number; dispose(): void }

/** Native capabilities the editors may use; every member is optional. */
export interface PackagePort {
  inspectPackage?: (path: string) => Promise<PackageArchiveProjection>;
  readCover?: (path: string, mimeType: string) => Promise<PackageCoverLease | null>;
  unpackPackage?: (path: string, fingerprint: string) => Promise<string>;
  pickSavePath?: () => Promise<string | null>;
  buildPackage?: (
    request: PackageBuildRequest, onProgress?: (p: PackageBuildProgress) => void,
  ) => Promise<{ outputPath: string; fingerprint: string }>;
}

export type PackageManagerIntent =
  | { kind: 'add-package' }
  | { kind: 'open-file'; path: string }
  | { kind: 'reveal'; path: string }
  | { kind: 'trash-file'; path: string };

export type PackageManifestIntent = { kind: 'copy-text'; text: string; label: string };

const SLUG_RE = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
// Strict semver core with optional prerelease/build (leading v stripped first).
const IDENT = '(?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*)';
const SEMVER_RE = new RegExp(
  '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)'
  + `(?:-${IDENT}(?:\\.${IDENT})*)?` + '(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$',
);

export function isPackageSlug(value: string): boolean { return SLUG_RE.test(value); }

export function normalizePackageVersion(raw: string): string | null {
  const trimmed = raw.trim().replace(/^v/i, '');
  return SEMVER_RE.test(trimmed) ? trimmed : null;
}

export function parsePackageCoordinate(raw: string): PackageCoordinate | null {
  const match = /^([^/\s]+)\/([^/@\s]+)@(.+)$/.exec(raw.trim());
  if (!match) return null;
  const [, author, name, rawVersion] = match;
  if (!isPackageSlug(author) || !isPackageSlug(name)) return null;
  const version = normalizePackageVersion(rawVersion);
  return version ? { author, name, version } : null;
}

export function formatPackageCoordinate(c: PackageCoordinate): string {
  return `${c.author}/${c.name}@${c.version}`;
}

export function manifestCoordinate(m: Pick<PackageManifest, 'author' | 'name' | 'version'>): PackageCoordinate | null {
  return parsePackageCoordinate(formatPackageCoordinate(m));
}

function compareIdentifiers(a: string, b: string): number {
  const an = /^\d+$/.test(a); const bn = /^\d+$/.test(b);
  if (an && bn) { const d = Number(a) - Number(b); return d === 0 ? 0 : d < 0 ? -1 : 1; }
  if (an !== bn) return an ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Semver precedence; build metadata is ignored. */
export function comparePackageVersions(a: string, b: string): number {
  const pa = normalizePackageVersion(a)?.split('+')[0] ?? a;
  const pb = normalizePackageVersion(b)?.split('+')[0] ?? b;
  const [coreA, preA] = pa.split('-', 2); const [coreB, preB] = pb.split('-', 2);
  const numsA = coreA.split('.').map(Number); const numsB = coreB.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (numsA[i] ?? 0) - (numsB[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  if (!preA && !preB) return 0;
  if (!preA) return 1;
  if (!preB) return -1;
  const partsA = preA.split('.'); const partsB = preB.split('.');
  for (let i = 0; i < Math.max(partsA.length, partsB.length); i += 1) {
    if (partsA[i] === undefined) return -1;
    if (partsB[i] === undefined) return 1;
    const d = compareIdentifiers(partsA[i], partsB[i]);
    if (d !== 0) return d;
  }
  return 0;
}

export function packageFileName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function sortPackagesByFileName<T extends { archivePath: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => packageFileName(a.archivePath).localeCompare(packageFileName(b.archivePath)));
}

/** Extension-based MIME for cover reads (SVG must not be sniffed as an image). */
export function coverMimeType(coverPath: string): string {
  const ext = coverPath.split(/[?#]/)[0]?.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'svg': return 'image/svg+xml';
    case 'png': return 'image/png';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'webp': return 'image/webp';
    case 'avif': return 'image/avif';
    case 'gif': return 'image/gif';
    default: return 'application/octet-stream';
  }
}

function isRecord(v: unknown): v is Record<string, unknown> { return typeof v === 'object' && v !== null; }
function str(v: unknown): string { return typeof v === 'string' ? v : ''; }
function num(v: unknown): number { return typeof v === 'number' && Number.isFinite(v) ? v : 0; }

function dedupeEntries<T extends { key: string }>(list: unknown, map: (e: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>(); const out: T[] = [];
  for (const raw of list) {
    if (!isRecord(raw)) continue;
    const entry = map(raw);
    if (!entry.key || seen.has(entry.key)) continue;
    seen.add(entry.key); out.push(entry);
  }
  return out;
}

/** Lenient manifest normalization; returns null when identity is unusable. */
export function normalizePackageManifest(raw: unknown): PackageManifest | null {
  if (!isRecord(raw) || raw.type !== RESOURCE_PACKAGE_TYPE) return null;
  const author = str(raw.author).trim(); const name = str(raw.name).trim();
  const version = normalizePackageVersion(str(raw.version));
  if (!isPackageSlug(author) || !isPackageSlug(name) || !version) return null;
  const pub = isRecord(raw.public) ? raw.public : {};
  return {
    type: RESOURCE_PACKAGE_TYPE, author, name, version,
    title: str(raw.title).trim() || name,
    cover: str(raw.cover).trim() || undefined,
    public: {
      fonts: dedupeEntries(pub.fonts, e => ({ key: str(e.key), title: str(e.title).trim() || str(e.key) })),
      iconSeries: dedupeEntries(pub.iconSeries, e => ({
        key: str(e.key), title: str(e.title).trim() || str(e.key), count: num(e.count),
      })),
      blockCollections: dedupeEntries(pub.blockCollections, e => ({
        key: str(e.key), title: str(e.title).trim() || str(e.key), count: num(e.count),
      })),
    },
  };
}

export function candidateGroup(kind: PackageCandidateKind): 'fonts' | 'icons' | 'customBlocks' | 'other' {
  if (kind === 'icon-series') return 'icons';
  if (kind === 'custom-block') return 'customBlocks';
  if (kind === 'other-file') return 'other';
  return 'fonts';
}

/** Resolve the effective selection: undefined = all, otherwise intersect. */
export function resolveCandidateSelection(
  candidates: readonly PackageBuildCandidate[], remembered: readonly string[] | null | undefined,
): ReadonlySet<string> {
  if (remembered === undefined || remembered === null) return new Set(candidates.map(c => c.id));
  const known = new Set(candidates.map(c => c.id));
  return new Set(remembered.filter(id => known.has(id)));
}

export function buildSelection(
  candidates: readonly PackageBuildCandidate[], selected: ReadonlySet<string>,
): Omit<PackageBuildRequest, 'outputPath' | 'author' | 'name' | 'version' | 'title' | 'cover'> {
  const picked = candidates.filter(c => selected.has(c.id));
  const byKind = (kind: PackageCandidateKind) => picked.filter(c => c.kind === kind);
  return {
    fontFamilyKeys: byKind('font-family').map(c => c.id.trim()).filter(Boolean),
    fontCompositionKeys: byKind('font-composition').map(c => c.id),
    iconSeriesKeys: byKind('icon-series').map(c => c.id),
    customBlockKeys: byKind('custom-block').map(c => c.id),
    otherPaths: byKind('other-file').map(c => (c.path ?? c.id).replace(/\\/g, '/')),
    selectedIds: picked.map(c => c.id),
  };
}

/** Remembered builder state persisted by the host, keyed by candidate id. */
export interface PackageBuilderCache {
  name: string; title: string; author: string; version: string;
  selectedIds: readonly string[];
}

export function builderCacheOf(
  identity: { name: string; title: string; author: string; version: string },
  selected: ReadonlySet<string>,
): PackageBuilderCache {
  return { ...identity, selectedIds: [...selected] };
}
