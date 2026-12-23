import { signal, View } from 'nsh';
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
  slotKey: ProjectFontSlotKey;
  sourcePath: string;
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
  const advanced = signal(editing());
  const generatedKey = () => createAvailableFontKey(name() || 'font', taken(), 'font');
  const effectiveKey = () => keyDraft() || generatedKey();
  const validation = () => validateFontFamilyDraft(
    { key: effectiveKey(), name: name(), slots: slots() }, taken(), props.originalKey);
  const canSubmit = () => mode() === 'system'
    ? selectedSystem().length > 0 : !validation() && !!Object.values(slots()).filter(Boolean).length;
  const setSlot = (slotKey: ProjectFontSlotKey, source: string) => {
    slots.set({ ...slots(), [slotKey]: source });
  };
  const pickSlot = (slotKey: ProjectFontSlotKey) => {
    void picker.run<string>(() => props.onPickSlot?.(slotKey), path => { if (path) setSlot(slotKey, path); });
  };
  const pickFiles = () => {
    mode.set('files');
    void picker.run<readonly ProjectFontSlotPickAssignment[]>(() => props.onPickFiles?.(), assignments => {
      if (!assignments.length) return;
      const next = { ...slots() };
      for (const item of assignments) {
        if (!next[item.slotKey]) next[item.slotKey] = item.sourcePath;
        if (!name()) name.set(nameFromPath(item.sourcePath));
      }
      slots.set(next);
      advanced.set(true);
    });
  };
  const submit = () => {
    if (picker.busy() || !canSubmit() || mode() === 'choose') return;
    if (mode() === 'system') {
      const used = [...taken()];
      const families = (props.systemFamilies ?? [])
        .filter(item => selectedSystem().includes(item.name))
        .map(item => {
          const key = createAvailableFontKey(item.name, used, 'font');
          used.push(key);
          const slotRequests: ProjectFontFamilyRegistrationRequest['families'][number]['slots'] = {};
          for (const slotKey of PROJECT_FONT_SLOT_KEYS) {
            const source = item.slots[slotKey];
            if (source) slotRequests[slotKey] = { sourcePath: source };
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
        ...(original ? { originalSource: original } : {}) };
    }
    props.onSubmit?.({ families: [{
      ...(props.originalKey ? { originalKey: props.originalKey } : {}),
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
        <OcText bold>{Object.values(slots()).filter(Boolean).length} files selected</OcText>
        {!editing() ? (
          <OcButton size="sm" variant="ghost" label="Choose again" disabled={picker.busy()}
            onPress={() => { mode.set('choose'); slots.set({}); name.set(''); keyDraft.set(''); }} />
        ) : null}
        <OcButton size="sm" variant="outline" label="Choose files" disabled={picker.busy()}
          onPress={pickFiles} />
        <OcButton size="sm" variant="ghost" disabled={picker.busy()}
          label={advanced() ? 'Simple settings' : 'Advanced'}
          onPress={() => advanced.set(!advanced())} />
      </View>
      {advanced() ? (
        <View style={{ gap: theme.number('space-sm') }}>
          <View style={fieldGap}>
            <OcText size="sm">Name</OcText>
            <OcFieldInput fullWidth value={name()} accessibilityLabel="Font name"
              invalid={!name().trim()} onChange={name.set} />
          </View>
          <View style={fieldGap}>
            <OcText size="sm">Key</OcText>
            <OcFieldInput fullWidth mono value={keyDraft()} placeholder={generatedKey()}
              accessibilityLabel="Font key"
              invalid={!!keyDraft() && !!validation()}
              onChange={keyDraft.set} />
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
      {(props.systemFamilies ?? []).length ? (props.systemFamilies ?? []).map(item => (
        <OcCheckbox
          label={item.name}
          checked={selectedSystem().includes(item.name)}
          disabled={picker.busy()}
          onChange={checked => toggleSystem(item.name, checked)}
        />
      )) : <OcText tone="muted">No system fonts provided by host</OcText>}
    </View>
  );
  const chooseBody = (
    <View style={{ gap: theme.number('space-sm') }}>
      <OcButton label="Import font files" variant="soft" block disabled={picker.busy()}
        onPress={pickFiles} />
      <OcButton label="Import system fonts" variant="soft" block disabled={picker.busy()}
        onPress={() => mode.set('system')} />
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
