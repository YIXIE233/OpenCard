import { cleanup, computed, keymap, View } from 'nsh';
import type { ViewRef } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { OcRow } from '../../components/standard/OcRow';
import { getLocale, t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import {
  resolveProjectTemplateDescription,
  resolveProjectTemplateName,
} from './projectTemplate';
import type { ProjectTemplate } from './projectTemplate';
import { groupTemplates } from './templateCatalog';

export interface TemplateSelectorProps {
  templates: readonly ProjectTemplate[];
  selectedKey: string | null;
  busy?: boolean;
  testID?: string;
  onSelect: (key: string) => void;
  /** Enter on a focused row; defaults to selection when omitted. */
  onConfirm?: (template: ProjectTemplate) => void;
  onImport?: () => void;
  /** Rendered only on user templates; the host shows confirmation. */
  onDelete?: (template: ProjectTemplate) => void;
}

/** Two-section template listbox with arrow-key navigation and Enter confirm. */
export function TemplateSelector(props: TemplateSelectorProps) {
  const theme = useOcTheme();
  const groups = computed(() => groupTemplates(props.templates, getLocale()));
  const flat = computed(() => [...groups().builtin, ...groups().user]);
  const refs = new Map<string, ViewRef>();

  const selectAt = (index: number) => {
    if (props.busy) return;
    const template = flat()[index];
    if (template) {
      props.onSelect(template.key);
      refs.get(template.key)?.focus();
    }
  };
  let unbind: (() => void) | undefined;
  const leave = () => { unbind?.(); unbind = undefined; };
  cleanup(leave);
  const focus = (index: number) => {
    leave();
    unbind = keymap.bind({
      down: () => selectAt(Math.min(index + 1, flat().length - 1)),
      up: () => selectAt(Math.max(index - 1, 0)),
      home: () => selectAt(0),
      end: () => selectAt(flat().length - 1),
      enter: () => {
        const template = flat()[index];
        if (template && !props.busy && props.onConfirm) props.onConfirm(template);
        else selectAt(index);
      },
    }, { forFocus: true, when: 'notEditing', repeat: true });
  };

  const row = (template: ProjectTemplate, index: number) => (
    <OcRow
      as="button"
      focusable
      disabled={props.busy}
      ref={node => { if (node) refs.set(template.key, node); else refs.delete(template.key); }}
      onFocus={() => focus(index)} onBlur={leave}
      testID={'template-option-' + template.key.replace(':', '-')}
      selected={props.selectedKey === template.key}
      accessibilityLabel={resolveProjectTemplateName(template, getLocale())}
      onPress={() => selectAt(index)}
      leading={<OcIcon name="mdiCardsOutline" size="sm" tone="muted" />}
      title={<OcText truncate>{resolveProjectTemplateName(template, getLocale())}</OcText>}
      subtitle={resolveProjectTemplateDescription(template, getLocale()) || undefined}
      append={template.source === 'user' && props.onDelete ? (
        <OcButton
          variant="ghost" size="sm" iconOnly icon="mdiTrashCanOutline"
          accessibilityLabel={t('projectTemplates.actions.delete')}
          label={t('projectTemplates.actions.delete')}
          testID={'template-delete-' + template.key.replace(':', '-')}
          onPress={() => props.onDelete?.(template)}
        />
      ) : undefined}
    />
  );

  const section = (labelKey: string, items: ProjectTemplate[], offset: number) => (
    <View style={{ gap: theme.number('space-2xs') }}>
      <OcText size="xs" tone="muted" bold>{t(labelKey)}</OcText>
      {items.map((template, i) => row(template, offset + i))}
    </View>
  );

  return (
    <View
      testID={props.testID ?? 'template-selector'}
      accessibilityLabel={t('projectTemplates.catalogLabel')}
      style={{ gap: theme.number('space-md'), minWidth: 0 }}
    >
      {props.onImport ? (
        <View>
          <OcButton
            variant="outline" size="sm" icon="mdiImport"
            label={t('projectTemplates.actions.import')}
            testID="template-import"
            disabled={props.busy}
            onPress={() => props.onImport?.()}
          />
        </View>
      ) : null}
      {groups().builtin.length > 0
        ? section('projectTemplates.sections.builtinTemplates', groups().builtin, 0)
        : null}
      {groups().user.length > 0 ? (
        section('projectTemplates.sections.userTemplates', groups().user, groups().builtin.length)
      ) : (
        <View style={{ gap: theme.number('space-2xs') }}>
          <OcText size="xs" tone="muted" bold>{t('projectTemplates.sections.userTemplates')}</OcText>
          <OcText size="sm" tone="muted" testID="template-no-user">{t('projectTemplates.status.noUserTemplates')}</OcText>
        </View>
      )}
    </View>
  );
}
