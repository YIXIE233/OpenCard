/**
 * Workspace path helpers (port of shared/model/filePath + copyIntoDirectory
 * identity rules from the Vue baseline). Pure string functions: every path
 * that crosses the native bridge is normalized to slash separators first.
 */
export function normalizeWorkspacePath(path: string): string {
  // std::fs::canonicalize returns Windows verbatim paths, while file dialogs
  // return ordinary drive/UNC paths. Both must refer to one workspace.
  const slashed = path.replace(/\\/g, '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\/(?=[A-Za-z]:\/)/, '');
  const isUnc = slashed.startsWith('//');
  const collapsed = slashed.replace(/\/{2,}/g, '/');
  const restored = isUnc && !collapsed.startsWith('//') ? '//' + collapsed.replace(/^\//, '') : collapsed;
  if (/^[A-Za-z]:\/$/.test(restored)) return restored;
  return restored.length > 1 ? restored.replace(/\/+$/, '') : restored;
}

export function isAbsoluteWorkspacePath(path: string): boolean {
  const normalized = normalizeWorkspacePath(path);
  return normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized);
}

/** Windows drive paths and UNC paths compare case-insensitively; POSIX paths do not. */
export function isWindowsLikePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  return /^[A-Za-z]:\//.test(normalized) || normalized.startsWith('//');
}

export function joinWorkspacePath(directory: string, name: string): string {
  const dir = normalizeWorkspacePath(directory);
  const child = normalizeWorkspacePath(name).replace(/^\/+/, '');
  if (!dir) return child;
  if (!child) return dir;
  return dir.endsWith('/') ? dir + child : dir + '/' + child;
}

export function getPathBasename(path: string): string {
  const normalized = normalizeWorkspacePath(path);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? normalized : normalized.slice(index + 1);
}

export function getPathDirectory(path: string): string {
  const normalized = normalizeWorkspacePath(path);
  const index = normalized.lastIndexOf('/');
  if (index === -1) return '';
  if (index === 0) return '/';
  if (index === 2 && normalized[1] === ':') return normalized.slice(0, 3);
  return normalized.slice(0, index);
}

/** Extension without the dot, lower-cased; empty for dotfiles and trailing dots (baseline rule). */
export function getPathExtension(path: string): string {
  const baseName = getPathBasename(path);
  const dotIndex = baseName.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === baseName.length - 1) return '';
  return baseName.slice(dotIndex + 1).trim().toLowerCase();
}

export function splitEntryName(name: string): { stem: string; suffix: string } {
  const dotIndex = name.lastIndexOf('.');
  if (dotIndex <= 0) return { stem: name, suffix: '' };
  return { stem: name.slice(0, dotIndex), suffix: name.slice(dotIndex) };
}

/** Lexically resolve dot and dot-dot segments (drive and UNC prefixes are kept intact). */
export function resolveDotSegments(path: string): string {
  const normalized = normalizeWorkspacePath(path);
  let prefix = '';
  let rest = normalized;
  if (normalized.startsWith('//')) {
    const parts = normalized.slice(2).split('/').filter(Boolean);
    prefix = '//' + parts.slice(0, 2).join('/');
    rest = parts.slice(2).join('/');
  } else if (/^[A-Za-z]:\//.test(normalized)) {
    prefix = normalized.slice(0, 3);
    rest = normalized.slice(3);
  } else if (normalized.startsWith('/')) {
    prefix = '/';
    rest = normalized.slice(1);
  }
  const segments: string[] = [];
  for (const segment of rest.split('/').filter(Boolean)) {
    if (segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  const joined = segments.join('/');
  if (!prefix) return joined;
  return joined ? joinWorkspacePath(prefix, joined) : prefix;
}

export function resolveWorkspacePath(base: string, path: string): string {
  if (isAbsoluteWorkspacePath(path)) return resolveDotSegments(path);
  return resolveDotSegments(joinWorkspacePath(base, path));
}

/** Windows drive paths and UNC paths compare case-insensitively, others as-is (baseline pathIdentity). */
export function pathIdentity(path: string): string {
  const normalized = normalizeWorkspacePath(path);
  return isWindowsLikePath(normalized) ? normalized.toLowerCase() : normalized;
}

export function isSameOrDescendantIdentity(path: string, ancestor: string): boolean {
  const target = pathIdentity(path);
  const root = pathIdentity(ancestor);
  return target === root || target.startsWith(root.endsWith('/') ? root : root + '/');
}

/** Project-relative path of path under root, or null when path is outside root. */
export function relativeWorkspacePath(root: string, path: string): string | null {
  const normalizedRoot = normalizeWorkspacePath(root);
  const normalizedPath = normalizeWorkspacePath(path);
  if (pathIdentity(normalizedPath) === pathIdentity(normalizedRoot)) return '';
  const prefix = normalizedRoot.endsWith('/') ? normalizedRoot : normalizedRoot + '/';
  if (isWindowsLikePath(normalizedRoot)) {
    return normalizedPath.toLocaleLowerCase().startsWith(prefix.toLocaleLowerCase())
      ? normalizedPath.slice(prefix.length)
      : null;
  }
  return normalizedPath.startsWith(prefix) ? normalizedPath.slice(prefix.length) : null;
}

export function isDotPath(path: string): boolean {
  return normalizeWorkspacePath(path).split('/').some(part => part.startsWith('.') && part.length > 1);
}

export const PROJECT_INTERNAL_DIRECTORY_NAME = '.opencard';
export const PROJECT_PACKAGE_DIRECTORY = 'packages';

/** Project-root-relative index exclusions. Package archives and nested user folders stay searchable. */
export function isProjectIndexSkippedPath(relative: string): boolean {
  const path = normalizeWorkspacePath(relative).toLowerCase();
  return ['.git', '.opencard/fonts', '.opencard/icons', '.opencard/blocks']
    .some(dir => path === dir || path.startsWith(dir + '/'));
}

/**
 * Whether a project-relative path is application-managed (baseline
 * isProjectInternalRelativePath). The .opencard/packages/ subtree is NOT managed:
 * those are the user own .ocpack archives and stay renameable/draggable.
 */
export function isProjectInternalRelativePath(path: string): boolean {
  const normalized = normalizeWorkspacePath(path).replace(/^\/+/, '');
  if (normalized.startsWith('.opencard/packages/')) return false;
  return normalized === '.opencard' || normalized.startsWith('.opencard/');
}

export function isManagedWorkspacePath(rootPath: string, path: string): boolean {
  const relative = relativeWorkspacePath(rootPath, path);
  return !!relative && isProjectInternalRelativePath(isWindowsLikePath(rootPath) ? relative.toLowerCase() : relative);
}

export function isValidEntryName(name: string): boolean {
  if (!name || name === '.' || name === '..') return false;
  if (/[<>:"/\\|?*\u0000-\u001F]/.test(name) || /[. ]$/.test(name)) return false;
  return !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name);
}

/** Natural, case-insensitive name ordering (card2 before card10). */
export function compareNaturalNames(left: string, right: string): number {
  // QuickJS builds without Intl ignore numeric localeCompare options.
  const a = left.toLowerCase().match(/\d+|\D+/g) ?? [];
  const b = right.toLowerCase().match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const l = a[i]!;
    const r = b[i]!;
    if (l === r) continue;
    if (/^\d/.test(l) && /^\d/.test(r)) {
      const x = l.replace(/^0+/, '');
      const y = r.replace(/^0+/, '');
      if (x !== y) return x.length - y.length || x.localeCompare(y);
    } else return l.localeCompare(r);
  }
  return a.length - b.length || left.localeCompare(right);
}

/** Glob match for star patterns, double-star deep patterns and brace groups (baseline globMatches). */
export function globMatches(value: string, pattern: string, caseInsensitive = true): boolean {
  try {
    let source = '';
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === '*' && pattern[i + 1] === '*') { source += '.*'; i++; continue; }
      if (ch === '*') { source += '[^/]*'; continue; }
      if (ch === '?') { source += '[^/]'; continue; }
      if (ch === '{') {
        const end = pattern.indexOf('}', i + 1);
        if (end > i) {
          const group = pattern.slice(i + 1, end).split(',').map(c => c.trim()).join('|');
          source += '(?:' + group + ')';
          i = end;
          continue;
        }
      }
      source += '.+^$()|[]'.includes(ch) || ch === '\\' ? '\\' + ch : ch;
    }
    return new RegExp('^' + source + '$', caseInsensitive ? 'i' : '').test(value);
  } catch { return false; }
}
