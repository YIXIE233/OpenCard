import { signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcCheckbox } from '../base/OcCheckbox';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcDialog } from '../standard/OcDialog';
import {
  createAvailableFontKey,
  fontSlotKey,
  parseFontSlotKey,
  PROJECT_FONT_SLOT_KEYS,
  PROJECT_FONT_STYLES,
  PROJECT_FONT_WEIGHTS,
  slotFallbackSource,
  validateFontFamilyDraft,
} from './ProjectFontRegistryModel';
import type {
  ProjectFontFamily,
  ProjectFontFamilyRegistrationRequest,
  ProjectFontSlotKey,
  ProjectFontSystemFamilySource,
} from './ProjectFontRegistryModel';

import { registryPicker } from './RegistryPicker';
import type { PickerResult } from './RegistryPicker';

export interface ProjectFontSlotPickAssignment {
  slotKey?: ProjectFontSlotKey;
  sourcePath: string;
  collectionIndex?: number;
}
export interface ProjectFontRegistrationDialogProps {
  open: boolean;
  families?: readonly ProjectFontFamily[];
  takenKeys?: readonly string[];
  reservedKeys?: readonly string[];
  originalKey?: string;
  busy?: boolean;
  error?: string;
  systemFamilies?: readonly ProjectFontSystemFamilySource[];
  loadSystemFamilies?: () => Promise<readonly ProjectFontSystemFamilySource[]>;
  onPickSlot?: (slotKey: ProjectFontSlotKey) => PickerResult<string>;
  onPickFiles?: () => PickerResult<readonly ProjectFontSlotPickAssignment[]>;
  onClose?: () => void;
  onSubmit?: (request: ProjectFontFamilyRegistrationRequest) => void;
}
type SlotSources = Partial<Record<ProjectFontSlotKey, string>>;
function baseName(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() ?? path;
}
function nameFromPath(path: string): string {
  return baseName(path).replace(/\.(?:woff2?|ttf|otf|ttc|otc)$/i, '');
}
export function ProjectFontRegistrationDialog(props: ProjectFontRegistrationDialogProps) {
  return <>{props.open ? <RegistrationForm {...props} /> : null}</>;
}

function RegistrationForm(props: ProjectFontRegistrationDialogProps) {
  const theme = useOcTheme();
  const picker = registryPicker(() => props.busy);
  const selectedSystem = signal<readonly string[]>([]);
  const loadedSystem = signal<readonly ProjectFontSystemFamilySource[]>([]);
  const systemFamilies = () => props.systemFamilies ?? loadedSystem();
  const systemQuery = signal('');
  const pickSystem = () => {
    mode.set('system');
    if (systemFamilies().length || !props.loadSystemFamilies) return;
    void picker.run<readonly ProjectFontSystemFamilySource[]>(props.loadSystemFamilies, loadedSystem.set);
  };
  const editing = () => !!props.originalKey;
  const existing = () => (props.families ?? []).find(f => f.key === props.originalKey);
  const taken = () => [...(props.takenKeys ?? []), ...(props.reservedKeys ?? [])];
  const original = existing();
  const initial: SlotSources = {};
  for (const slotKey of PROJECT_FONT_SLOT_KEYS) {
    const parsed = parseFontSlotKey(slotKey);
    if (!parsed) continue;
    const source = original?.files[parsed.weight]?.[parsed.style];
    if (source) initial[slotKey] = source;
  }
  const mode = signal<'choose' | 'files' | 'system'>(editing() ? 'files' : 'choose');
  const name = signal(original?.name ?? '');
  const keyDraft = signal(original?.key ?? '');
  const slots = signal<SlotSources>(initial);
  const indices = new Map<ProjectFontSlotKey, number>();
  const autoSources = signal<readonly string[]>([]);
  const selectedFiles = () => new Set([...autoSources(), ...Object.values(slots()).filter(Boolean)]).size;
  let automaticName = false;
  const advanced = signal(editing());
  const generatedKey = () => createAvailableFontKey(name() || 'font', taken(), 'font');
  const effectiveKey = () => keyDraft() || generatedKey();
  const validation = () => validateFontFamilyDraft(
    { key: effectiveKey(), name: name(), slots: slots(), autoSources: autoSources() }, taken(), props.originalKey);
  const canSubmit = () => mode() === 'system'
    ? selectedSystem().length > 0 : !validation();
  const setSlot = (slotKey: ProjectFontSlotKey, source: string) => {
    indices.delete(slotKey);
    slots.set({ ...slots(), [slotKey]: source });
  };
  const pickSlot = (slotKey: ProjectFontSlotKey) => {
    void picker.run<string>(() => props.onPickSlot?.(slotKey), path => { if (path) setSlot(slotKey, path); });
  };
  const pickFiles = () => {
    void picker.run<readonly ProjectFontSlotPickAssignment[]>(() => props.onPickFiles?.(), assignments => {
      if (!assignments.length) return;
      const next: SlotSources = {};
      const automatic: string[] = [];
      indices.clear();
      for (const item of assignments) {
        if (!item.slotKey) automatic.push(item.sourcePath);
        else if (!next[item.slotKey]) {
          next[item.slotKey] = item.sourcePath;
          if (item.collectionIndex != null) indices.set(item.slotKey, item.collectionIndex);
        }
      }
      automaticName = !editing() && !!automatic.length;
      if (!editing()) {
        name.set(nameFromPath(assignments[0]!.sourcePath));
        keyDraft.set('');
      }
      autoSources.set(automatic);
      slots.set(next);
      advanced.set(true);
      mode.set('files');
    });
  };
  const submit = () => {
    if (picker.busy() || !canSubmit() || mode() === 'choose') return;
    if (mode() === 'system') {
      const used = [...taken()];
      const families = systemFamilies()
        .filter(item => selectedSystem().includes(item.name))
        .map(item => {
          const key = createAvailableFontKey(item.name, used, 'font');
          used.push(key);
          const slotRequests: ProjectFontFamilyRegistrationRequest['families'][number]['slots'] = {};
          for (const slotKey of PROJECT_FONT_SLOT_KEYS) {
            const source = item.slots[slotKey];
            if (source) slotRequests[slotKey] = typeof source === 'string' ? { sourcePath: source } : source;
          }
          return { key, name: item.name, slots: slotRequests };
        });
      props.onSubmit?.({ families });
      return;
    }
    const family = existing();
    const slotRequests: ProjectFontFamilyRegistrationRequest['families'][number]['slots'] = {};
    for (const slotKey of PROJECT_FONT_SLOT_KEYS) {
      const source = slots()[slotKey];
      if (!source) continue;
      const parsed = parseFontSlotKey(slotKey);
      if (!parsed) continue;
      const original = family?.files[parsed.weight]?.[parsed.style];
      slotRequests[slotKey] = { sourcePath: source,
        ...(indices.has(slotKey) ? { collectionIndex: indices.get(slotKey) } : {}),
        ...(original ? { originalSource: original } : {}) };
    }
    props.onSubmit?.({ families: [{
      ...(props.originalKey ? { originalKey: props.originalKey } : {}),
      ...(autoSources().length ? {
        autoSources: autoSources(), useFamilyName: automaticName, generateKey: !editing() && !keyDraft(),
      } : {}),
      key: effectiveKey(), name: name().trim(), slots: slotRequests,
    }] });
  };
  const toggleSystem = (itemName: string, checked: boolean) => {
    selectedSystem.set(checked
      ? [...selectedSystem(), itemName]
      : selectedSystem().filter(value => value !== itemName));
  };
  const fieldGap = { marginBottom: theme.number('space-sm') };
  const slotCell = (slotKey: ProjectFontSlotKey) => {
    const source = slots()[slotKey] ?? '';
    const fallback = source ? '' : slotFallbackSource(slots(), slotKey);
    return (
      <View style={{ flex: 1, minWidth: 0, gap: theme.number('space-2xs') }}>
        <OcText size="xs" tone="muted">{slotKey}</OcText>
        <OcFieldInput
          fullWidth
          mono
          value={source}
          placeholder={fallback || 'Choose font file'}
          accessibilityLabel={'Font file ' + slotKey}
          disabled={picker.busy()}
          onChange={value => setSlot(slotKey, value)}
        />
        <View style={{ flexDirection: 'row', gap: theme.number('space-2xs') }}>
          <OcButton size="sm" variant="ghost" label={'Pick ' + slotKey}
            disabled={picker.busy()} onPress={() => pickSlot(slotKey)} />
          {source ? (
            <OcButton size="sm" variant="ghost" icon="mdiTrashCanOutline" iconOnly
              accessibilityLabel={'Remove ' + slotKey}
              disabled={picker.busy()}
              onPress={() => setSlot(slotKey, '')} />
          ) : null}
        </View>
      </View>
    );
  };
  const filesBody = (
    <View style={{ gap: theme.number('space-sm') }}>
      <View style={{ flexDirection: 'row', gap: theme.number('space-xs'),
        alignItems: 'center' }}>
        <OcText bold>{selectedFiles()} files selected</OcText>
        {!editing() ? (
          <OcButton size="sm" variant="ghost" label="Choose again" disabled={picker.busy()}
            onPress={() => {
              mode.set('choose'); slots.set({}); indices.clear(); autoSources.set([]); name.set(''); keyDraft.set('');
            }} />
        ) : null}
        <OcButton size="sm" variant="outline" label="Choose files" disabled={picker.busy()}
          onPress={pickFiles} />
        <OcButton size="sm" variant="ghost" disabled={picker.busy()}
          label={advanced() ? 'Simple settings' : 'Advanced'}
          onPress={() => advanced.set(!advanced())} />
      </View>
      {autoSources().length ? <OcText size="sm" tone="muted" truncate>
        {t('projectConfig.fonts.faces') + ': ' + autoSources().map(baseName).join(', ')}
      </OcText> : null}
      {advanced() ? (
        <View style={{ gap: theme.number('space-sm') }}>
          <View style={fieldGap}>
            <OcText size="sm">Name</OcText>
            <OcFieldInput fullWidth value={name()} accessibilityLabel="Font name"
              disabled={picker.busy()} invalid={!name().trim()} onChange={value => { automaticName = false; name.set(value); }} />
          </View>
          <View style={fieldGap}>
            <OcText size="sm">Key</OcText>
            <OcFieldInput fullWidth mono value={keyDraft()} placeholder={generatedKey()}
              accessibilityLabel="Font key"
              invalid={!!keyDraft() && !!validation()}
              disabled={picker.busy()} onChange={keyDraft.set} />
          </View>
          {PROJECT_FONT_WEIGHTS.map(weight => (
            <View style={{ flexDirection: 'row', gap: theme.number('space-sm'),
              alignItems: 'flex-start' }}>
              <OcText size="sm" bold style={{ width: 56 }}>{weight}</OcText>
              {PROJECT_FONT_STYLES.map(style => slotCell(fontSlotKey(weight, style)))}
            </View>
          ))}
          {validation() ? <OcText size="sm" tone="danger">{validation()}</OcText> : null}
        </View>
      ) : null}
    </View>
  );
  const systemBody = (
    <View style={{ gap: theme.number('space-xs') }}>
      <OcButton size="sm" variant="ghost" label="Back to source choice" disabled={picker.busy()}
        onPress={() => mode.set('choose')} />
      <OcFieldInput fullWidth value={systemQuery()} placeholder={t('projectConfig.fonts.searchSystemFonts')} onChange={systemQuery.set} />
      {systemFamilies().length ? systemFamilies()
        .filter(item => item.name.toLowerCase().includes(systemQuery().trim().toLowerCase())).map(item => (
        <OcCheckbox
          label={item.name}
          checked={selectedSystem().includes(item.name)}
          disabled={picker.busy()}
          onChange={checked => toggleSystem(item.name, checked)}
        />
      )) : <OcText tone="muted">
        {t(picker.busy() ? 'projectConfig.fonts.systemFontsLoading' : 'projectConfig.fonts.systemFontsEmpty')}
      </OcText>}
    </View>
  );
  const chooseBody = (
    <View style={{ gap: theme.number('space-sm') }}>
      <OcButton label="Import font files" variant="soft" block disabled={picker.busy()}
        onPress={pickFiles} />
      <OcButton label="Import system fonts" variant="soft" block disabled={picker.busy()}
        onPress={pickSystem} />
    </View>
  );
  return (
    <OcDialog
      open={props.open}
      title={editing() ? 'Configure font' : 'Register font'}
      as="form"
      closeOnBackdrop
      dismissible={!picker.busy()}
      onRequestClose={() => { if (!picker.busy()) props.onClose?.(); }}
      onSubmit={submit}
      footer={(
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
          <OcButton label="Cancel" disabled={picker.busy()} onPress={() => props.onClose?.()} />
          {mode() !== 'choose' ? (
            <OcButton label={editing() ? 'Save' : 'Register'} variant="solid"
              disabled={!canSubmit() || picker.busy()} onPress={submit} />
          ) : null}
        </View>
      )}
    >
      {mode() === 'files' ? filesBody : mode() === 'system' ? systemBody : chooseBody}
      {props.error || picker.error() ? <OcText size="sm" tone="danger">{props.error || picker.error()}</OcText> : null}
    </OcDialog>
  );
}
