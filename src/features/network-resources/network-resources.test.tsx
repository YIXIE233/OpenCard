import { expect, open, test } from 'nsh/test';
import { parseHttpsUrl } from './httpsUrl';
import { commitHostDrafts, isRemoteResourceAllowed, normalizeAllowedHost } from './networkPolicy';
import type { RemoteResourcePolicy } from './networkPolicy';
import { normalizeNetworkResourceUrl, networkResourceExtension } from './networkResourceCache';
import { planCachePrune } from './cachePrune';
import type { NetworkResourceCacheIndex } from './networkResourceCache';

const allowlist: RemoteResourcePolicy = { mode: 'allowlist', allowedHosts: ['example.com', '*.cdn.test'] };

test('host normalization accepts bare and wildcard hosts only', () => {
  expect(normalizeAllowedHost(' Example.COM. ')).toBe('example.com');
  expect(normalizeAllowedHost('*.CDN.Test')).toBe('*.cdn.test');
  expect(normalizeAllowedHost('https://example.com')).toBeNull();
  expect(normalizeAllowedHost('example.com:8080')).toBeNull();
  expect(normalizeAllowedHost('exam ple.com')).toBeNull();
  expect(normalizeAllowedHost('')).toBeNull();
  expect(commitHostDrafts(['a.com', 'A.COM', '*.b.com'])).toEqual(['a.com', '*.b.com']);
  expect(commitHostDrafts(['a.com', 'bad host'])).toBeNull();
});

test('policy allows https exactly, wildcards only subdomains, deny blocks all', () => {
  expect(isRemoteResourceAllowed('https://example.com/a.png', allowlist)).toBe(true);
  expect(isRemoteResourceAllowed('http://example.com/a.png', allowlist)).toBe(false);
  expect(isRemoteResourceAllowed('https://x.cdn.test/a.png', allowlist)).toBe(true);
  expect(isRemoteResourceAllowed('https://cdn.test/a.png', allowlist)).toBe(false);
  expect(isRemoteResourceAllowed('https://other.com/a.png', allowlist)).toBe(false);
  expect(isRemoteResourceAllowed('https://example.com/a.png', undefined)).toBe(false);
  expect(isRemoteResourceAllowed('https://example.com/a.png', { mode: 'deny' })).toBe(false);
  expect(isRemoteResourceAllowed('https://anything.test/a.png', { mode: 'allow-all' })).toBe(true);
});

test('https parsing strips fragment and default port, cache ext follows URL then mime', () => {
  expect(parseHttpsUrl('https://EXAMPLE.com:443/a.png#frag')?.href).toBe('https://example.com/a.png#frag');
  expect(normalizeNetworkResourceUrl('https://EXAMPLE.com:443/a.png#frag'))
    .toBe('https://example.com/a.png');
  expect(normalizeNetworkResourceUrl('http://example.com/a.png')).toBeNull();
  expect(networkResourceExtension('https://x.test/pic.PNG?v=1')).toBe('.png');
  expect(networkResourceExtension('https://x.test/pic', 'image/webp')).toBe('.webp');
  expect(networkResourceExtension('https://x.test/pic', null)).toBe('.bin');
});

function entry(bytes: number, lastUsedAt: string): NetworkResourceCacheIndex['projects'][string] {
  return {
    lastUsedAt,
    resources: {
      'https://x.test/a.png': {
        uid: '11111111-1111-4111-8111-111111111111', extension: '.png', bytes,
        refreshedAt: '2026-01-01T00:00:00.000Z',
      },
    },
  };
}

test('prune removes orphans, drops missing, evicts oldest projects over limit', () => {
  const index: NetworkResourceCacheIndex = {
    projects: {
      old: entry(80, '2026-01-01T00:00:00.000Z'),
      mid: entry(80, '2026-02-01T00:00:00.000Z'),
      gone: entry(10, '2026-03-01T00:00:00.000Z'),
    },
  };
  const plan = planCachePrune(index, ['old', 'mid', 'orphan'], 100);
  expect(plan.orphanDirs).toEqual(['orphan']);
  expect(plan.missingProjects).toEqual(['gone']);
  expect(plan.evictedProjects).toEqual(['old']);
  expect(plan.removeDirs).toEqual(['orphan', 'old']);
  expect(Object.keys(plan.nextIndex.projects)).toEqual(['mid']);
  expect(plan.totalBytes).toBe(80);
});

test('policy dialog blocks save with invalid draft and saves normalized hosts', async () => {
  const app = await open('./NetworkTestApp.tsx', { width: 720, height: 520 });
  expect(app.shows('network-policy-badge')).toBe(true);
  await app.press('Edit policy');
  await app.waitFor('network-policy-mode');
  expect(app.enabled('network-policy-save')).toBe(true);
  await app.press('network-host-add');
  await app.waitFor('network-host-1');
  expect(app.enabled('network-policy-save')).toBe(false);
  await app.press('network-host-remove-1');
  expect(app.enabled('network-policy-save')).toBe(true);
  await app.press('network-policy-save');
  await app.waitFor('saved');
  const saved = app.texts('saved')[0] ?? '';
  expect(saved).toContain('"mode":"allowlist"');
  expect(saved).toContain('example.com');
});
