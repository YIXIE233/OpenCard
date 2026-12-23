// Native project-profile contracts (§2.2): a narrow projection of
// .opencard/project.json in, structured intents out. Empty strings and a
// null DPI mean "field absent" in the projection; the host deletes the key
// rather than writing an empty value (old parseProjectMetadata semantics).

export type ProjectTextField =
  | 'name' | 'description' | 'version' | 'author' | 'openCardVersion';

export type ProjectRemoteMode = 'deny' | 'allowlist' | 'allow-all';

export type ProjectRemoteResources =
  | { mode: 'deny' }
  | { mode: 'allow-all' }
  | { mode: 'allowlist'; allowedHosts: readonly string[] };

export interface ProjectConfigProjection {
  rev: string;
  cover: string;
  name: string;
  description: string;
  version: string;
  author: string;
  openCardVersion: string;
  defaultDpi: number | null;
  remoteResources: ProjectRemoteResources;
}

export type ProjectConfigIntent =
  | { type: 'set-field'; field: ProjectTextField; value: string }
  | { type: 'set-cover'; relativePath: string }
  | { type: 'pick-cover' }
  | { type: 'set-default-dpi'; dpi: number | null }
  | { type: 'set-remote-mode'; mode: ProjectRemoteMode }
  | { type: 'set-remote-hosts'; hosts: readonly string[] };

export type ProjectSectionKey = 'information' | 'remote-resources';

export const PROJECT_SECTION_KEYS: readonly ProjectSectionKey[] = [
  'information', 'remote-resources',
];

// The old model declares defaultDpi but never parses or edits it; the host
// defaults rendering/export to 300 DPI when the field is absent.
export const DEFAULT_PROJECT_DPI = 300;
export const PROJECT_DPI_MIN = 1;
export const PROJECT_DPI_MAX = 2400;

export function remoteModeOf(projection: ProjectConfigProjection): ProjectRemoteMode {
  return projection.remoteResources.mode;
}

export function allowedHostsOf(projection: ProjectConfigProjection): readonly string[] {
  const remote = projection.remoteResources;
  return remote.mode === 'allowlist' ? remote.allowedHosts : [];
}

// Ported from normalizeProjectAllowedHost: trim, lowercase, strip one
// trailing dot, keep an optional "*." wildcard prefix, then require a
// dot-separated sequence of DNS labels.
export function normalizeAllowedHost(value: string): string | null {
  const host = value.trim().toLowerCase().replace(/\.$/, '');
  const baseHost = host.startsWith('*.') ? host.slice(2) : host;
  if (!baseHost || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(baseHost)) {
    return null;
  }
  return host.startsWith('*.') ? '*.' + baseHost : baseHost;
}

export function isValidAllowedHost(value: string): boolean {
  return normalizeAllowedHost(value) !== null;
}

// All hosts must normalize; duplicates collapse case-insensitively via the
// normalized form. Returns null while any draft is still invalid.
export function normalizeRemoteHosts(hosts: readonly string[]): string[] | null {
  const normalized: string[] = [];
  for (const candidate of hosts) {
    const host = normalizeAllowedHost(candidate);
    if (!host) return null;
    if (!normalized.includes(host)) normalized.push(host);
  }
  return normalized;
}

export type DefaultDpiParse =
  | { ok: true; dpi: number | null }
  | { ok: false };

// Empty text clears the field (host falls back to DEFAULT_PROJECT_DPI).
export function parseDefaultDpi(text: string): DefaultDpiParse {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, dpi: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const dpi = Number.parseInt(trimmed, 10);
  if (dpi < PROJECT_DPI_MIN || dpi > PROJECT_DPI_MAX) return { ok: false };
  return { ok: true, dpi };
}
