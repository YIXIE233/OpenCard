import { signal } from 'nsh';
import type { OcWorkspaceSession } from 'opencard-native';
import { localeKeyPaths, registerProjectLocaleOverlay, setLocale, unregisterProjectLocale } from '../foundation/i18n';
import type { LocaleBase, LocaleMessage, LocaleMessages } from '../foundation/i18n';
import type { SettingsLocaleOption } from '../features/settings/model';

interface LocaleScan {
  locales: { id: string; base: LocaleBase; messages: Record<string, unknown> }[];
  problems: { file: string; reason: string }[];
}

// A user file may replace known string leaves only, never whole sections or unknown keys.
function overrides(messages: Record<string, unknown>, keys: Set<string>, prefix = ''): LocaleMessages {
  const result: Record<string, LocaleMessage> = {};
  for (const [name, value] of Object.entries(messages)) {
    if (name.includes('.') || name === '__proto__') continue;
    const path = prefix + name;
    if (typeof value === 'string' && keys.has(path)) result[name] = value;
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const children = overrides(value as Record<string, unknown>, keys, path + '.');
      if (Object.keys(children).length) result[name] = children;
    }
  }
  return result;
}

export function createUserLocales(ws: Pick<OcWorkspaceSession, 'scanUserLocales'>, directory: string, language: () => string) {
  const files = signal<string[]>([]);
  function dispose() {
    for (const id of files()) unregisterProjectLocale(id);
  }
  function refresh() {
    const scan: LocaleScan = JSON.parse(ws.scanUserLocales(directory));
    const selected = language();
    dispose();
    const keys = new Set(localeKeyPaths('en-US'));
    for (const file of scan.locales) {
      registerProjectLocaleOverlay(file.id, overrides(file.messages, keys), file.base);
    }
    files.set(scan.locales.map(file => file.id));
    if (selected.endsWith('.json')) setLocale(selected);
    for (const problem of scan.problems) console.warn(problem.file + ': ' + problem.reason);
  }
  function options() {
    const selected = language();
    const result: SettingsLocaleOption[] = files().map(id => ({ id, label: id.slice(0, -5) }));
    if (selected.endsWith('.json') && !files().includes(selected)) {
      result.push({ id: selected, label: selected.slice(0, -5), missing: true });
    }
    return result;
  }
  return { refresh, options, dispose };
}
