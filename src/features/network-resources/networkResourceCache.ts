import { parseHttpsUrl } from './httpsUrl';

export type NetworkResourceCacheEntry = {
  uid: string;
  extension: string;
  /** Expected bytes; authoritative size lives on disk, this drives eviction. */
  bytes: number;
  refreshedAt: string;
};

export type NetworkResourceProjectEntry = {
  lastUsedAt: string;
  resources: Record<string, NetworkResourceCacheEntry>;
};

export type NetworkResourceCacheIndex = {
  projects: Record<string, NetworkResourceProjectEntry>;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXTENSION_PATTERN = /^\.[a-z0-9]{1,10}$/i;
const EPOCH = new Date(0).toISOString();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeNetworkResourceProjectPath(path: string): string | null {
  const normalized = path.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized || (!/^[a-z]:\//i.test(normalized) && !normalized.startsWith('/'))) return null;
  return /^[a-z]:\//i.test(normalized) || normalized.startsWith('//')
    ? normalized.toLowerCase()
    : normalized;
}

/** HTTPS only; the fragment never distinguishes cached resources. */
export function normalizeNetworkResourceUrl(source: string): string | null {
  const parsed = parseHttpsUrl(source);
  if (!parsed) return null;
  return 'https://' + parsed.href.slice('https://'.length).split('#')[0];
}

export function projectCacheBytes(entry: NetworkResourceProjectEntry): number {
  return Object.values(entry.resources).reduce((total, r) => total + r.bytes, 0);
}

export function indexCacheBytes(index: NetworkResourceCacheIndex): number {
  return Object.values(index.projects).reduce((total, p) => total + projectCacheBytes(p), 0);
}

function parseCacheEntry(value: unknown): NetworkResourceCacheEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.uid !== 'string' || !UUID_PATTERN.test(value.uid)) return null;
  if (typeof value.extension !== 'string' || !EXTENSION_PATTERN.test(value.extension)) return null;
  if (typeof value.refreshedAt !== 'string' || !Number.isFinite(Date.parse(value.refreshedAt))) return null;
  const bytes = typeof value.bytes === 'number' && Number.isFinite(value.bytes) && value.bytes >= 0
    ? Math.floor(value.bytes)
    : 0;
  return {
    uid: value.uid,
    extension: value.extension.toLowerCase(),
    bytes,
    refreshedAt: new Date(value.refreshedAt).toISOString(),
  };
}

function parseProjectEntry(value: unknown): NetworkResourceProjectEntry {
  const resources: Record<string, NetworkResourceCacheEntry> = {};
  if (isRecord(value) && isRecord(value.resources)) {
    for (const [source, candidate] of Object.entries(value.resources)) {
      const url = normalizeNetworkResourceUrl(source);
      const entry = parseCacheEntry(candidate);
      if (url && entry) resources[url] = entry;
    }
  }
  const lastUsedAt = isRecord(value) && typeof value.lastUsedAt === 'string'
    && Number.isFinite(Date.parse(value.lastUsedAt))
      ? new Date(value.lastUsedAt).toISOString()
      : EPOCH;
  return { lastUsedAt, resources };
}

/** An unreadable index is an empty one: cache loss only means re-download. */
export function parseNetworkResourceCacheIndex(value: unknown): NetworkResourceCacheIndex {
  const projects: Record<string, NetworkResourceProjectEntry> = {};
  if (!isRecord(value) || !isRecord(value.projects)) return { projects };
  for (const [key, candidate] of Object.entries(value.projects)) {
    if (key) projects[key] = parseProjectEntry(candidate);
  }
  return { projects };
}

const CONTENT_TYPE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/svg+xml': '.svg',
  'image/webp': '.webp',
  'font/otf': '.otf',
  'font/ttf': '.ttf',
  'font/woff': '.woff',
  'font/woff2': '.woff2',
  'application/font-woff': '.woff',
};

function extensionFromPathname(pathname: string): string | null {
  const base = pathname.slice(pathname.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return null;
  const suffix = base.slice(dot);
  return EXTENSION_PATTERN.test(suffix) ? suffix.toLowerCase() : null;
}

export function networkResourceExtension(url: string, contentType?: string | null): string {
  const normalized = normalizeNetworkResourceUrl(url);
  if (normalized) {
    const parsed = parseHttpsUrl(normalized);
    const fromPath = parsed ? extensionFromPathname(parsed.pathname) : null;
    if (fromPath) return fromPath;
  }
  const mime = contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  return CONTENT_TYPE_EXTENSIONS[mime] ?? '.bin';
}
