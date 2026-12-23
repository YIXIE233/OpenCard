import { parseHttpsUrl } from './httpsUrl';

export type RemoteResourcePolicyMode = 'deny' | 'allowlist' | 'allow-all';

export type RemoteResourcePolicy =
  | { mode: 'deny' }
  | { mode: 'allowlist'; allowedHosts: readonly string[] }
  | { mode: 'allow-all' };

/** Backwards-compatible alias matching the original project metadata name. */
export type ProjectRemoteResourcePolicy = RemoteResourcePolicy;

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * Normalizes one allowed-host entry: trims, lowercases, strips a trailing
 * dot, and keeps an optional '*.' wildcard prefix. Schemes, paths, and
 * ports make the value invalid (null).
 */
export function normalizeAllowedHost(value: string): string | null {
  const host = value.trim().toLowerCase().replace(/\.$/, '');
  const wildcard = host.startsWith('*.');
  const baseHost = wildcard ? host.slice(2) : host;
  if (!baseHost || baseHost.length > 253 || !HOST_LABEL.test(baseHost)) return null;
  return wildcard ? '*.' + baseHost : baseHost;
}

export function normalizeProjectAllowedHost(value: string): string | null {
  return normalizeAllowedHost(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Strict policy parsing: unknown shapes or hosts invalidate the whole policy. */
export function parseRemoteResourcePolicy(value: unknown): RemoteResourcePolicy | null {
  if (!isRecord(value)) return null;
  if (Object.keys(value).some(key => key !== 'mode' && key !== 'allowedHosts')) return null;
  if (value.mode === 'deny' || value.mode === 'allow-all') {
    if (value.allowedHosts !== undefined) return null;
    return { mode: value.mode };
  }
  if (value.mode !== 'allowlist' || !Array.isArray(value.allowedHosts)) return null;
  const allowedHosts = normalizeAllowedHosts(value.allowedHosts);
  return allowedHosts ? { mode: 'allowlist', allowedHosts } : null;
}

/** Normalizes + dedupes hosts preserving order; null if any entry is invalid. */
export function normalizeAllowedHosts(values: readonly unknown[]): string[] | null {
  const allowedHosts: string[] = [];
  for (const candidate of values) {
    if (typeof candidate !== 'string') return null;
    const host = normalizeAllowedHost(candidate);
    if (!host) return null;
    if (!allowedHosts.includes(host)) allowedHosts.push(host);
  }
  return allowedHosts;
}

/** Missing policy is deny. Wildcards match subdomains only, never the bare host. */
export function isRemoteResourceAllowed(
  source: string,
  policy: RemoteResourcePolicy | undefined | null,
): boolean {
  const url = parseHttpsUrl(source);
  if (!url || !policy || policy.mode === 'deny') return false;
  if (policy.mode === 'allow-all') return true;
  const hostname = url.hostname.replace(/\.$/, '');
  return policy.allowedHosts.some(candidate => {
    const allowedHost = candidate.toLowerCase().replace(/\.$/, '');
    if (!allowedHost.startsWith('*.')) return hostname === allowedHost;
    const suffix = allowedHost.slice(1);
    return hostname.endsWith(suffix) && hostname.length > suffix.length;
  });
}

export function policyForMode(
  mode: RemoteResourcePolicyMode,
  allowedHosts: readonly string[] = [],
): RemoteResourcePolicy {
  if (mode === 'allowlist') return { mode: 'allowlist', allowedHosts: [...allowedHosts] };
  return { mode };
}

/** Draft rows are committable only when every row normalizes; duplicates dedupe. */
export function commitHostDrafts(drafts: readonly string[]): string[] | null {
  return normalizeAllowedHosts(drafts);
}

export function isHostDraftValid(draft: string): boolean {
  return normalizeAllowedHost(draft) !== null;
}
