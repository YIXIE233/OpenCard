import { computed, effect, linkedSignal, Scroll, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcFieldFrame } from '../base/OcFieldFrame';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { OcVisual } from '../base/OcVisual';
import type { OcViewProps } from '../base/control';

export type FilePathFilter = { target?: 'file' | 'directory' | 'both'; pattern?: string };
export type FilePathDirectoryEntry = {
  name: string; label?: string; isDirectory?: boolean; icon?: string;
};
export type FilePathScope = {
  key: string; label: string; prefix: string;
  outputDirectory?: string;
  readDirectory: (relativeDirectory: string) => Promise<readonly FilePathDirectoryEntry[]>;
};

const BACKSLASH = String.fromCharCode(92);

export function normalizePath(path: string): string {
  return path.split(BACKSLASH).join('/').replace(/\/+$/, '');
}
export function getPathBasename(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? normalized : normalized.slice(index + 1);
}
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
      source += '.+^$()|[]'.includes(ch) || ch === BACKSLASH ? BACKSLASH + ch : ch;
    }
    return new RegExp('^' + source + '$', caseInsensitive ? 'i' : '').test(value);
  } catch { return false; }
}
export function matchesFilePathPattern(path: string, pattern: string | undefined): boolean {
  if (!pattern?.trim()) return true;
  const trimmed = pattern.trim();
  const normalized = normalizePath(path);
  const target = trimmed.includes('/') ? normalized : getPathBasename(normalized);
  return globMatches(target, trimmed, true);
}
export function matchesFilePathFilter(
  entry: { name: string; isDirectory?: boolean }, filter: FilePathFilter | undefined,
): boolean {
  const target = filter?.target ?? 'both';
  const isDirectory = Boolean(entry.isDirectory);
  if (target === 'file' && isDirectory) return false;
  if (target === 'directory' && !isDirectory) return false;
  return matchesFilePathPattern(entry.name, filter?.pattern);
}

export interface OcDirectorySelectorProps extends OcViewProps {
  scope: FilePathScope;
  root?: string;
  modelValue?: readonly string[];
  filter?: FilePathFilter;
  multiple?: boolean;
  view?: 'grid' | 'list';
  resolveThumbnailSrc?: (path: string) => string | null | undefined;
  importable?: boolean;
  refreshKey?: number;
  searchPlaceholder?: string;
  emptyText?: string;
  importLabel?: string;
  rootLabel?: string;
  disabled?: boolean;
  toolbarEnd?: JSX.Element;
  onUpdateModelValue?: (paths: string[]) => void;
  onNavigate?: (dir: string) => void;
  onActivate?: (path: string) => void;
  onImportRequest?: (dir: string) => void;
}

type VisibleItem = { path: string; label: string; isDirectory: boolean; entry: FilePathDirectoryEntry };

export function OcDirectorySelector(props: OcDirectorySelectorProps) {
  const theme = useOcTheme();
  const baseRoot = () => normalizePath(props.root ?? '');
  const currentDir = linkedSignal(baseRoot);
  const entries = signal<readonly FilePathDirectoryEntry[]>([]);
  const query = linkedSignal<string>(() => { currentDir(); return ''; });
  let generation = 0;

  effect(() => {
    const scope = props.scope;
    const dir = currentDir();
    void props.refreshKey;
    const gen = ++generation;
    void scope.readDirectory(dir)
      .then(next => { if (gen === generation) entries.set(next); })
      .catch(() => { if (gen === generation) entries.set([]); });
    return () => { generation++; };
  });

  const navigate = (dir: string) => {
    if (props.disabled || dir === currentDir()) return;
    currentDir.set(dir);
    props.onNavigate?.(dir);
  };

  const crumbs = () => {
    const root = baseRoot();
    const rest = currentDir().slice(root.length).replace(/^\//, '');
    const result = [{ label: props.rootLabel ?? 'Root', path: root }];
    let path = root;
    for (const segment of rest ? rest.split('/') : []) {
      path = path ? path + '/' + segment : segment;
      result.push({ label: segment, path });
    }
    return result;
  };

  const relativePathOf = (entry: FilePathDirectoryEntry): string => {
    const name = normalizePath(entry.name);
    const parent = currentDir();
    return !parent || name === parent || name.startsWith(parent + '/') ? name : parent + '/' + name;
  };

  const visibleEntries = (): VisibleItem[] => {
    const needle = query().trim().toLocaleLowerCase();
    return entries()
      .map(entry => {
        const path = relativePathOf(entry);
        return {
          entry, path,
          label: entry.label ?? (getPathBasename(path) || path),
          isDirectory: Boolean(entry.isDirectory),
        };
      })
      .filter(item => item.path && item.label
        && (item.isDirectory || matchesFilePathFilter({ name: item.path, isDirectory: false }, props.filter))
        && (!needle || item.label.toLocaleLowerCase().includes(needle)))
      .sort((a, b) => a.isDirectory !== b.isDirectory
        ? (a.isDirectory ? -1 : 1)
        : a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  };

  const isSelectable = (path: string, isDirectory: boolean): boolean => isDirectory
    ? props.filter?.target !== 'file' && matchesFilePathFilter({ name: path, isDirectory: true }, props.filter)
    : props.filter?.target !== 'directory';

  const select = (item: VisibleItem) => {
    if (props.disabled || !isSelectable(item.path, item.isDirectory)) return;
    const current = props.modelValue ?? [];
    let next: string[];
    if (props.multiple) {
      next = current.includes(item.path)
        ? current.filter(p => p !== item.path)
        : [...current, item.path];
    } else {
      next = [item.path];
    }
    props.onUpdateModelValue?.(next.filter(p => {
      const found = visibleEntries().find(i => i.path === p);
      return found ? isSelectable(found.path, found.isDirectory) : true;
    }));
  };

  const activate = (item: VisibleItem) => {
    if (props.disabled) return;
    if (item.isDirectory) navigate(item.path);
    else if (isSelectable(item.path, false)) props.onActivate?.(item.path);
  };

  const onItemPress = (item: VisibleItem, clickCount: number) => {
    if (props.disabled) return;
    if (clickCount === 2) activate(item);
    else select(item);
  };

  const selected = (path: string) => (props.modelValue ?? []).includes(path);
  const items = computed(visibleEntries);

  const tile = (item: VisibleItem) => {
    const src = item.isDirectory ? null : props.resolveThumbnailSrc?.(item.path);
    const isSel = selected(item.path) && isSelectable(item.path, item.isDirectory);
    return (
      <View
        role="button" focusable={!props.disabled}
        accessibilityLabel={item.label}
        accessibilityState={{ selected: isSel, disabled: props.disabled }}
        onPress={e => onItemPress(item, e.clickCount)}
        style={{
          width: 104, padding: theme.number('space-xs'), gap: theme.number('space-2xs'),
          alignItems: 'center', borderRadius: theme.number('radius-control'),
          borderWidth: hairline(),
          borderColor: isSel ? theme.color('border-accent') : 'transparent',
          backgroundColor: isSel ? theme.color('bg-selected') : 'transparent',
          opacity: props.disabled ? theme.number('opacity-disabled') : 1,
        }}
      >
        {src ? (
          <OcVisual visual={{ type: 'image', src, label: item.path }} size="lg" />
        ) : (
          <OcIcon
            name={item.entry.icon ?? (item.isDirectory ? 'mdiFolderOutline' : 'mdiFileOutline')}
            size="lg"
          />
        )}
        <OcText size="sm" truncate>{item.label}</OcText>
      </View>
    );
  };

  const listRow = (item: VisibleItem) => {
    const isSel = selected(item.path) && isSelectable(item.path, item.isDirectory);
    return (
      <View
        role="button" focusable={!props.disabled}
        accessibilityLabel={item.label}
        accessibilityState={{ selected: isSel, disabled: props.disabled }}
        onPress={e => onItemPress(item, e.clickCount)}
        style={{
          flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs'),
          height: theme.number('size-md'), paddingHorizontal: theme.number('space-sm'),
          borderRadius: theme.number('radius-control'),
          backgroundColor: isSel ? theme.color('bg-selected') : 'transparent',
          opacity: props.disabled ? theme.number('opacity-disabled') : 1,
        }}
      >
        <OcIcon
          name={item.entry.icon ?? (item.isDirectory ? 'mdiFolderOutline' : 'mdiFileOutline')}
          size="sm"
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <OcText size="sm" truncate>{item.label}</OcText>
        </View>
        {item.isDirectory ? <OcIcon name="mdiChevronRight" size="sm" tone="muted" /> : null}
      </View>
    );
  };

  return (
    <View
      testID={props.testID} accessibilityLabel={props.accessibilityLabel} ref={props.ref}
      style={[{
        flexDirection: 'column', width: '100%', height: '100%',
        minWidth: 0, minHeight: 0, gap: theme.number('space-sm'),
        opacity: props.disabled ? theme.number('opacity-disabled') : 1,
      }, props.style]}
    >
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-sm'), minWidth: 0,
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, overflow: 'hidden' }}>
          {crumbs().map((crumb, index) => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {index > 0 ? <OcIcon name="mdiChevronRight" size="sm" tone="muted" /> : null}
              <OcButton
                size="sm" variant="ghost"
                disabled={props.disabled || crumb.path === currentDir()}
                label={crumb.label}
                onPress={() => navigate(crumb.path)}
              />
            </View>
          ))}
        </View>
        <View style={{ flex: '0 1 192px', minWidth: 96 }}>
          <OcFieldFrame disabled={props.disabled}>
            <OcFieldInput
              variant="plain" fullWidth value={query()} disabled={props.disabled}
              placeholder={props.searchPlaceholder ?? 'Search'}
              accessibilityLabel={props.searchPlaceholder ?? 'Search'}
              onChange={v => query.set(v)}
            />
          </OcFieldFrame>
        </View>
        {props.toolbarEnd}
        {props.importable ? (
          <OcButton
            size="sm" variant="soft" icon="mdiPlus" disabled={props.disabled}
            label={props.importLabel ?? 'Import'}
            onPress={() => { if (!props.disabled) props.onImportRequest?.(currentDir()); }}
          />
        ) : null}
      </View>
      <Scroll style={{ flex: 1, minHeight: 0 }}>
        {items().length === 0 ? (
          <OcEmpty icon="mdiFolderOutline" label={props.emptyText ?? 'Empty folder'} fill />
        ) : props.view === 'list' ? (
          <View>{items().map(listRow)}</View>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-2xs') }}>
            {items().map(tile)}
          </View>
        )}
      </Scroll>
    </View>
  );
}
