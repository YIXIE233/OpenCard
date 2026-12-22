export type PlatformName = 'windows' | 'macos' | 'linux' | 'unknown';

export function detectPlatform(userAgent: string, platformHint = ''): PlatformName {
  const value = `${platformHint} ${userAgent}`.toLowerCase();
  if (/macintosh|mac os x|macintel|darwin/.test(value)) return 'macos';
  if (/windows|win32|win64/.test(value)) return 'windows';
  if (/linux|x11|wayland/.test(value)) return 'linux';
  return 'unknown';
}

export function isMacPlatform(userAgent = '', platformHint = ''): boolean {
  return detectPlatform(userAgent, platformHint) === 'macos';
}

export function shortcutModLabel(platform: PlatformName): '⌘' | 'Ctrl' {
  return platform === 'macos' ? '⌘' : 'Ctrl';
}
