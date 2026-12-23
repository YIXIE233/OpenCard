export interface ParsedHttpsUrl {
  protocol: 'https:';
  hostname: string;
  port: string;
  pathname: string;
  search: string;
  hash: string;
  href: string;
}

/**
 * Minimal HTTPS URL parser (avoids the URL global, which the headless
 * runtime does not guarantee). Only https URLs with a non-empty host parse.
 */
export function parseHttpsUrl(value: string): ParsedHttpsUrl | null {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const schemeMatch = /^https:\/\//i.exec(trimmed);
  if (!schemeMatch) return null;
  let rest = trimmed.slice(schemeMatch[0].length);
  let hash = '';
  const hashIndex = rest.indexOf('#');
  if (hashIndex >= 0) { hash = rest.slice(hashIndex); rest = rest.slice(0, hashIndex); }
  let search = '';
  const searchIndex = rest.indexOf('?');
  if (searchIndex >= 0) { search = rest.slice(searchIndex); rest = rest.slice(0, searchIndex); }
  let authority = rest;
  let pathname = '';
  const slashIndex = rest.indexOf('/');
  if (slashIndex >= 0) { authority = rest.slice(0, slashIndex); pathname = rest.slice(slashIndex); }
  let userinfo = '';
  const atIndex = authority.lastIndexOf('@');
  if (atIndex >= 0) { userinfo = authority.slice(0, atIndex + 1); authority = authority.slice(atIndex + 1); }
  let hostname = authority;
  let port = '';
  const colonIndex = authority.lastIndexOf(':');
  if (colonIndex >= 0) {
    const rawPort = authority.slice(colonIndex + 1);
    if (!/^\d+$/.test(rawPort)) return null;
    hostname = authority.slice(0, colonIndex);
    port = rawPort === '443' ? '' : rawPort;
  }
  hostname = hostname.toLowerCase();
  if (!hostname) return null;
  const path = pathname || '/';
  const href = 'https://' + userinfo + hostname + (port ? ':' + port : '') + path + search + hash;
  return { protocol: 'https:', hostname, port, pathname: path, search, hash, href };
}

export function isHttpsUrl(value: string): boolean {
  return parseHttpsUrl(value) !== null;
}
