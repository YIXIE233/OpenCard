import { linkedSignal, Scroll, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { OcOptionGroup } from '../standard/OcOptionGroup';
import {
  allowedHostsOf, isValidAllowedHost, normalizeRemoteHosts, parseDefaultDpi,
  PROJECT_DPI_MAX, PROJECT_DPI_MIN, remoteModeOf,
} from './ProjectConfigModel';
import type {
  ProjectConfigIntent, ProjectConfigProjection, ProjectRemoteMode,
  ProjectSectionKey, ProjectTextField,
} from './ProjectConfigModel';
import { ProjectConfigSection } from './ProjectConfigSection';
import { ProjectCoverField } from './ProjectCoverField';

export type { ProjectSectionKey } from './ProjectConfigModel';

export interface ProjectConfigEditorProps {
  // Null means the config did not parse; only the diagnostic + raw text show.
  projection: ProjectConfigProjection | null;
  rawText?: string;
  coverPreviewSrc?: string | null;
  collapsedSections?: readonly string[];
  disabled?: boolean;
  onIntent: (intent: ProjectConfigIntent) => void;
  onToggleSection?: (section: ProjectSectionKey, collapsed: boolean) => void;
}

const REMOTE_OPTIONS = [
  { value: 'deny', label: 'Deny' },
  { value: 'allowlist', label: 'Allowlist' },
  { value: 'allow-all', label: 'Allow all' },
];

// Draft-backed text field: local typing, one set-field intent on Enter
// (single-line only) or blur; Escape restores the projection value.
function ConfigTextField(props: {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  mono?: boolean;
  invalid?: (value: string) => boolean;
  disabled?: boolean;
  onCommit: (value: string) => void;
}) {
  const draft = signal<string | null>(null);
  const composing = signal(false);
  const value = () => draft() ?? props.value;
  const commit = () => {
    const next = draft();
    if (next === null || composing() || props.invalid?.(next)) return;
    draft.set(null);
    if (next !== props.value) props.onCommit(next);
  };
  return (
    <OcFieldInput
      accessibilityLabel={props.label}
      size="sm"
      fullWidth
      mono={props.mono}
      invalid={props.invalid?.(value())}
      as={props.multiline ? 'textarea' : 'input'}
      placeholder={props.placeholder}
      disabled={props.disabled}
      value={value()}
      onChange={(v) => draft.set(v)}
      onCompositionChange={(e) => composing.set(e.composing)}
      onKeyDown={(e) => {
        if (composing()) return;
        if (e.key === 'Escape') draft.set(null);
        else if (e.key === 'Enter' && !props.multiline) commit();
      }}
      onBlur={commit}
    />
  );
}

function FieldRow(props: {
  label: string;
  children: JSX.Element;
}) {
  const theme = useOcTheme();
  return (
    <View style={{ gap: theme.number('space-2xs') }}>
      <OcText size="sm" tone="muted">{props.label}</OcText>
      {props.children}
    </View>
  );
}

export function ProjectConfigEditor(props: ProjectConfigEditorProps) {
  const theme = useOcTheme();
  const activeSection = signal<ProjectSectionKey>('information');
  const hostDrafts = linkedSignal<readonly string[]>(() => props.projection ? [...allowedHostsOf(props.projection)] : []);
  const dpiInvalid = signal(false);
  const busy = () => !!props.disabled;
  const emit = (intent: ProjectConfigIntent) => { if (!busy()) props.onIntent(intent); };
  const isCollapsed = (section: ProjectSectionKey) => (
    (props.collapsedSections ?? []).includes(section)
  );
  const toggleSection = (section: ProjectSectionKey, collapsed: boolean) => {
    props.onToggleSection?.(section, collapsed);
  };
  const openSection = (section: ProjectSectionKey) => {
    activeSection.set(section);
    if (isCollapsed(section)) toggleSection(section, false);
  };

  const commitHosts = (hosts: readonly string[]) => {
    const normalized = normalizeRemoteHosts(hosts.filter((h) => h.trim() !== ''));
    if (normalized === null) return;
    hostDrafts.set(normalized);
    emit({ type: 'set-remote-hosts', hosts: normalized });
  };
  const addHost = () => {
    hostDrafts.set([...hostDrafts(), '']);
  };
  const removeHost = (index: number) => {
    const next = hostDrafts().filter((_, i) => i !== index);
    hostDrafts.set(next);
    commitHosts(next);
  };

  const textField = (field: ProjectTextField, label: string, extra?: {
    placeholder?: string; multiline?: boolean; mono?: boolean;
  }) => {
    const projection = props.projection!;
    return (
      <FieldRow label={label}>
        <ConfigTextField
          label={label}
          value={projection[field]}
          placeholder={extra?.placeholder}
          multiline={extra?.multiline}
          mono={extra?.mono}
          disabled={busy()}
          onCommit={(value) => emit({ type: 'set-field', field, value })}
        />
      </FieldRow>
    );
  };

  const dpiField = () => {
    const projection = props.projection!;
    const commit = (text: string) => {
      const parsed = parseDefaultDpi(text);
      if (!parsed.ok) { dpiInvalid.set(true); return; }
      dpiInvalid.set(false);
      emit({ type: 'set-default-dpi', dpi: parsed.dpi });
    };
    return (
      <FieldRow label="Default DPI">
        <View style={{ gap: theme.number('space-2xs') }}>
          <ConfigTextField
            label="Default DPI"
            mono
            disabled={busy()}
            placeholder="300"
            value={projection.defaultDpi === null ? '' : String(projection.defaultDpi)}
            onCommit={commit}
          />
          {dpiInvalid() ? (
            <OcText size="sm" tone="danger">
              {'Enter a DPI between ' + PROJECT_DPI_MIN + ' and ' + PROJECT_DPI_MAX
                + ', or leave empty for 300.'}
            </OcText>
          ) : null}
        </View>
      </FieldRow>
    );
  };

  const informationSection = () => {
    const projection = props.projection!;
    return (
      <ProjectConfigSection
        sectionId="information"
        heading="Information"
        collapsed={isCollapsed('information')}
        expandLabel="Expand Information"
        collapseLabel="Collapse Information"
        onToggle={(collapsed) => toggleSection('information', collapsed)}
      >
        <FieldRow label="Cover">
          <ProjectCoverField
            relativePath={projection.cover}
            previewSrc={props.coverPreviewSrc ?? null}
            disabled={busy()}
            onChange={(relativePath) => emit({ type: 'set-cover', relativePath })}
            onPickRequest={() => emit({ type: 'pick-cover' })}
          />
        </FieldRow>
        {textField('name', 'Project name', { placeholder: 'Untitled project' })}
        {textField('description', 'Description', { multiline: true, placeholder: 'Short description' })}
        {textField('author', 'Author')}
        {textField('version', 'Version', { mono: true, placeholder: '1.0.0' })}
        {textField('openCardVersion', 'OpenCard version', { mono: true })}
        {dpiField()}
      </ProjectConfigSection>
    );
  };

  const remoteSection = () => {
    const projection = props.projection!;
    const mode = remoteModeOf(projection);
    return (
      <ProjectConfigSection
        sectionId="remote-resources"
        heading="Remote resources"
        description="Controls whether cards may load remote images and other resources."
        collapsed={isCollapsed('remote-resources')}
        expandLabel="Expand Remote resources"
        collapseLabel="Collapse Remote resources"
        onToggle={(collapsed) => toggleSection('remote-resources', collapsed)}
      >
        <FieldRow label="Remote resource policy">
          <OcOptionGroup
            value={mode}
            options={REMOTE_OPTIONS}
            appearance="sliding-outline"
            disabled={busy()}
            onChange={(value) => emit({
              type: 'set-remote-mode', mode: value as ProjectRemoteMode,
            })}
          />
        </FieldRow>
        {mode === 'allowlist' ? (
          <View style={{ gap: theme.number('space-xs') }}>
            {hostDrafts().map((host, index) => (
              <View style={{
                flexDirection: 'row', alignItems: 'center',
                gap: theme.number('space-2xs'),
              }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <ConfigTextField label={'Allowed host ' + (index + 1)} mono disabled={busy()}
                    invalid={value => value.trim() !== '' && !isValidAllowedHost(value)}
                    placeholder="*.example.com" value={host}
                    onCommit={value => commitHosts(hostDrafts().map((item, i) => index === i ? value : item))} />
                </View>
                <OcButton
                  iconOnly size="sm" variant="ghost" icon="mdiTrashCanOutline"
                  iconTone="danger" label="Remove allowed host"
                  disabled={busy()}
                  onPress={() => removeHost(index)}
                />
              </View>
            ))}
            <View>
              <OcButton
                size="sm" variant="ghost" icon="mdiPlus" label="Add host"
                disabled={busy()}
                onPress={addHost}
              />
            </View>
          </View>
        ) : null}
      </ProjectConfigSection>
    );
  };

  const outlineButton = (section: ProjectSectionKey, label: string) => (
    <OcButton
      size="sm" variant="outline" block
      active={activeSection() === section}
      label={label}
      onPress={() => openSection(section)}
    />
  );

  const invalidView = () => (
    <View style={{ padding: theme.number('space-lg'), gap: theme.number('space-sm') }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.number('space-sm') }}>
        <OcIcon name="mdiAlertCircleOutline" tone="danger" />
        <View style={{ gap: theme.number('space-2xs') }}>
          <OcText bold>This project config is invalid.</OcText>
          <OcText tone="muted" size="sm">
            Fix the JSON source; recognized fields are name, description, cover,
            version, author, openCardVersion, defaultDpi and remoteResources.
          </OcText>
        </View>
      </View>
      {props.rawText ? (
        <View style={{
          padding: theme.number('space-md'), borderWidth: hairline(),
          borderColor: theme.color('border-muted'), borderRadius: theme.number('radius-control'),
          backgroundColor: theme.color('bg-raised'),
        }}>
          <OcText size="sm" mono>{props.rawText}</OcText>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{
      flex: 1, minHeight: 0, backgroundColor: theme.color('bg-base'),
    }}>
      {props.projection ? (
        <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
          <Scroll style={{ flex: 1, minHeight: 0 }}>
            <View style={{
              padding: theme.number('space-md'), gap: theme.number('space-sm'),
            }}>
              {informationSection()}
              {remoteSection()}
            </View>
          </Scroll>
          <View style={{
            width: 168, flexShrink: 0, padding: theme.number('space-sm'),
            gap: theme.number('space-2xs'), borderLeftWidth: hairline(),
            borderColor: theme.color('border-muted'),
          }}>
            <OcText size="sm" tone="muted" bold>Outline</OcText>
            {outlineButton('information', 'Information')}
            {outlineButton('remote-resources', 'Remote resources')}
          </View>
        </View>
      ) : invalidView()}
    </View>
  );
}
