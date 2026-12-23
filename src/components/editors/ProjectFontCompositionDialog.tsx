import { signal, View } from 'nsh';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcDialog } from '../standard/OcDialog';
import { OcSelect } from '../standard/OcSelect';
import {
  createAvailableFontKey,
  formatUnicodeRanges,
  moveCompositionMember,
  normalizeUnicodeRanges,
  parseUnicodeRanges,
  rangesFromCharacters,
  UNICODE_RANGE_PRESETS,
  validateCompositionDraft,
} from './ProjectFontRegistryModel';
import type {
  ProjectFontComposition,
  ProjectFontCompositionMember,
  ProjectFontCompositionRequest,
  ProjectFontFamily,
  UnicodeRange,
} from './ProjectFontRegistryModel';

export type { ProjectFontCompositionRequest };
export interface ProjectFontCompositionDialogProps {
  open: boolean;
  families?: readonly ProjectFontFamily[];
  compositions?: readonly ProjectFontComposition[];
  originalKey?: string;
  onClose?: () => void;
  onSubmit?: (request: ProjectFontCompositionRequest) => void;
}
export function ProjectFontCompositionDialog(props: ProjectFontCompositionDialogProps) {
  return <>{props.open ? <CompositionForm {...props} /> : null}</>;
}

function CompositionForm(props: ProjectFontCompositionDialogProps) {
  const theme = useOcTheme();
  const found = props.compositions?.find(item => item.key === props.originalKey);
  const initial = found?.members ?? [];
  const name = signal(found?.name ?? '');
  const keyDraft = signal(found?.key ?? '');
  const members = signal<ProjectFontCompositionMember[]>([...initial]);
  const advanced = signal(initial.some(member => !!member.ranges?.length));
  const invalid = signal<readonly number[]>([]);
  const characterInputs = signal<readonly string[]>(initial.map(() => ''));
  const rangeTexts = signal<readonly string[]>(initial.map(member => formatUnicodeRanges(member.ranges)));
  const candidate = signal('');
  const editing = () => !!props.originalKey;
  const taken = () => [...(props.families ?? []), ...(props.compositions ?? [])]
    .map(item => item.key)
    .filter(key => key.toLowerCase() !== props.originalKey?.toLowerCase());
  const generatedKey = () => createAvailableFontKey(name() || 'font set', taken(), 'font-set');
  const effectiveKey = () => keyDraft() || generatedKey();
  const validation = () => {
    if (invalid().length) return 'Invalid unicode ranges';
    return validateCompositionDraft(
      { key: effectiveKey(), name: name(), members: members() }, taken(), props.originalKey);
  };
  const canSubmit = () => !validation();
  const familyLabel = (fontKey: string) => (props.families ?? [])
    .find(item => item.key === fontKey)?.name ?? fontKey;
  const available = () => (props.families ?? []).filter(family =>
    !members().some(member => member.fontKey.toLowerCase() === family.key.toLowerCase()));
  const addCandidate = () => {
    const key = candidate();
    if (!key || members().some(m => m.fontKey === key)) return;
    members.set([...members(), { fontKey: key }]);
    characterInputs.set([...characterInputs(), '']);
    rangeTexts.set([...rangeTexts(), '']);
    candidate.set('');
  };
  const move = (index: number, toIndex: number) => {
    const target = Math.max(0, Math.min(members().length - 1, toIndex));
    members.set(moveCompositionMember(members(), index, target));
    characterInputs.set(moveCompositionMember(characterInputs(), index, target));
    rangeTexts.set(moveCompositionMember(rangeTexts(), index, target));
    invalid.set(invalid().map(item => {
      if (item === index) return target;
      if (index < target && item > index && item <= target) return item - 1;
      if (target < index && item >= target && item < index) return item + 1;
      return item;
    }));
  };
  const removeAt = (index: number) => {
    members.set(members().filter((_, i) => i !== index));
    characterInputs.set(characterInputs().filter((_, i) => i !== index));
    rangeTexts.set(rangeTexts().filter((_, i) => i !== index));
    invalid.set(invalid().filter(i => i !== index)
      .map(i => (i > index ? i - 1 : i)));
  };
  const setRanges = (index: number, ranges: readonly UnicodeRange[] | undefined) => {
    members.set(members().map((member, i) => (i === index
      ? { fontKey: member.fontKey, ...(ranges?.length ? { ranges } : {}) } : member)));
  };
  const setInvalid = (index: number, bad: boolean) => {
    const current = new Set(invalid());
    if (bad) current.add(index); else current.delete(index);
    invalid.set([...current]);
  };
  const updateRangeText = (index: number, text: string) => {
    rangeTexts.set(rangeTexts().map((v, i) => (i === index ? text : v)));
    const parsed = parseUnicodeRanges(text);
    if (!parsed.ok) { setInvalid(index, true); return; }
    setInvalid(index, false);
    setRanges(index, parsed.ranges.length ? parsed.ranges : undefined);
  };
  const updateCharacters = (index: number, text: string) => {
    characterInputs.set(characterInputs().map((v, i) => (i === index ? text : v)));
    const ranges = rangesFromCharacters(text);
    setRanges(index, ranges.length ? ranges : undefined);
    rangeTexts.set(rangeTexts().map((v, i) => (i === index
      ? formatUnicodeRanges(ranges) : v)));
    setInvalid(index, false);
  };
  const applyPreset = (index: number, preset: readonly UnicodeRange[]) => {
    const normalized = normalizeUnicodeRanges([...preset]);
    if (normalized) {
      setRanges(index, normalized);
      rangeTexts.set(rangeTexts().map((v, i) => (i === index
        ? formatUnicodeRanges(normalized) : v)));
      setInvalid(index, false);
    }
  };
  const submit = () => {
    if (!canSubmit()) return;
    props.onSubmit?.({
      ...(props.originalKey ? { originalKey: props.originalKey } : {}),
      key: effectiveKey().trim(), name: name().trim(),
      members: members().map(member => ({
        fontKey: member.fontKey,
        ...(member.ranges?.length ? { ranges: [...member.ranges] } : {}),
      })),
    });
  };
  const memberRow = (member: ProjectFontCompositionMember, index: number) => (
    <View style={{ gap: theme.number('space-xs'),
      paddingVertical: theme.number('space-xs') }}>
      <View style={{ flexDirection: 'row', gap: theme.number('space-2xs'),
        alignItems: 'center', flexWrap: 'wrap' }}>
        <OcText size="sm" bold style={{ flex: 1, minWidth: 120 }}>
          {familyLabel(member.fontKey)}
        </OcText>
        <OcButton size="sm" variant="ghost" label="Move to top" disabled={index === 0}
          accessibilityLabel={'Move to top ' + member.fontKey}
          onPress={() => move(index, 0)} />
        <OcButton size="sm" variant="ghost" label="Move up" disabled={index === 0}
          accessibilityLabel={'Move up ' + member.fontKey}
          onPress={() => move(index, index - 1)} />
        <OcButton size="sm" variant="ghost" label="Move down"
          disabled={index === members().length - 1}
          accessibilityLabel={'Move down ' + member.fontKey}
          onPress={() => move(index, index + 1)} />
        <OcButton size="sm" variant="ghost" label="Move to bottom"
          disabled={index === members().length - 1}
          accessibilityLabel={'Move to bottom ' + member.fontKey}
          onPress={() => move(index, members().length - 1)} />
        <OcButton size="sm" variant="ghost" label="Remove member"
          accessibilityLabel={'Remove member ' + member.fontKey}
          onPress={() => removeAt(index)} />
      </View>
      {advanced() ? (
        <View style={{ gap: theme.number('space-2xs') }}>
          <View style={{ flexDirection: 'row', gap: theme.number('space-2xs'),
            flexWrap: 'wrap' }}>
            {UNICODE_RANGE_PRESETS.map(preset => (
              <OcButton size="sm" variant="soft" label={preset.label}
                accessibilityLabel={'Preset ' + preset.label + ' ' + member.fontKey}
                onPress={() => applyPreset(index, preset.ranges)} />
            ))}
          </View>
          <OcFieldInput fullWidth value={characterInputs()[index] ?? ''}
            placeholder="Type characters to include"
            accessibilityLabel={'Characters for ' + member.fontKey}
            onChange={value => updateCharacters(index, value)} />
          <OcFieldInput fullWidth mono value={rangeTexts()[index] ?? ''}
            placeholder="U+0000-00FF, U+4E00-9FFF"
            accessibilityLabel={'Unicode ranges for ' + member.fontKey}
            invalid={invalid().includes(index)}
            onChange={value => updateRangeText(index, value)} />
        </View>
      ) : null}
    </View>
  );
  return (
    <OcDialog
      open={props.open}
      title={editing() ? 'Configure font set' : 'Add font set'}
      as="form"
      closeOnBackdrop
      onRequestClose={() => props.onClose?.()}
      onSubmit={submit}
      footer={(
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs') }}>
          <OcButton label="Cancel" onPress={() => props.onClose?.()} />
          <OcButton label="Save" variant="solid" disabled={!canSubmit()} onPress={submit} />
        </View>
      )}
    >
      <View style={{ gap: theme.number('space-sm') }}>
        <View>
          <OcText size="sm">Name</OcText>
          <OcFieldInput fullWidth value={name()} accessibilityLabel="Composition name"
            invalid={!name().trim()} onChange={name.set} />
        </View>
        <View>
          <OcText size="sm">Key</OcText>
          <OcFieldInput fullWidth mono value={keyDraft()} placeholder={generatedKey()}
            accessibilityLabel="Composition key" invalid={!!keyDraft() && !!validation()}
            onChange={keyDraft.set} />
        </View>
        <OcText size="sm" bold>Members</OcText>
        <View style={{ flexDirection: 'row', gap: theme.number('space-xs'),
          alignItems: 'center' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <OcSelect
              modelValue={candidate()}
              options={available().map(family => ({
                value: family.key, label: family.name,
              }))}
              placeholder="Search members"
              accessibilityLabel="Member to add"
              onChange={candidate.set}
            />
          </View>
          <OcButton size="sm" variant="soft" label="Add member" icon="mdiPlus"
            disabled={!candidate()} onPress={addCandidate} />
        </View>
        <View>
          <OcButton size="sm" variant="ghost" label="Advanced ranges"
            onPress={() => advanced.set(!advanced())} />
        </View>
        {members().length ? members().map(memberRow) : (
          <OcText size="sm" tone="muted">No members</OcText>
        )}
        {validation() ? <OcText size="sm" tone="danger">{validation()}</OcText> : null}
      </View>
    </OcDialog>
  );
}
