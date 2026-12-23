import { Clipboard, signal, View } from 'nsh';
import { OcContextMenu, useOcContextMenu } from '../../components/standard/OcContextMenu';
import { t } from '../../foundation/i18n';
import { OcButton } from '../../components/base/OcButton';
import { OcIcon } from '../../components/base/OcIcon';
import type { IconToken } from '../../components/base/OcIcon';
import { OcText } from '../../components/base/OcText';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import type { OcTheme } from '../../theme/ThemeProvider';
import { FieldControl } from './controls';
import { categoryIcon, categoryTitle } from './fieldDefinitions';
import type {
  CardFieldProjection,
  CardPropertiesProps,
  CardPropertyIntent,
  PropertyCategoryId,
} from './types';
import { PROPERTY_CATEGORY_IDS } from './types';

export type { CardPropertiesProps };
export type { CardPropertyIntent };

interface CategoryGroup {
  id: PropertyCategoryId;
  title: string;
  fields: CardFieldProjection[];
}

function originBadge(
  projection: CardFieldProjection,
  labels: CardPropertiesProps['labels'],
): { text: string; tone: 'subtle' | 'accent' | 'warning' | 'muted' } | null {
  switch (projection.origin) {
    case 'inherited':
      return { text: labels?.inherited ?? t('propertyEditor.richText.inherited'), tone: 'subtle' };
    case 'overridden':
      return { text: labels?.overridden ?? t('editorUi.override'), tone: 'accent' };
    case 'null-cleared':
      return { text: labels?.nullCleared ?? t('editorUi.cleared'), tone: 'warning' };
    case 'mixed':
      return { text: labels?.mixed ?? t('propertyEditor.richText.mixed'), tone: 'muted' };
    default:
      return null;
  }
}

function isResettable(projection: CardFieldProjection, disabled: boolean): boolean {
  const def = projection.definition;
  if (disabled || def.readonly) return false;
  if (def.resettable === false) return false;
  return projection.origin === 'overridden'
    || projection.origin === 'null-cleared'
    || projection.origin === 'mixed'
    || projection.triState === 'explicit-null';
}

function FieldRow(props: {
  compact?: boolean; deleteMode?: boolean; editDefinition?: CardPropertiesProps['editDefinition'];
  projection: CardFieldProjection;
  disabled?: boolean;
  showReadAt: boolean;
  labels?: CardPropertiesProps['labels'];
  bindingCandidates?: CardPropertiesProps['bindingCandidates'];
  richTextSlot?: CardPropertiesProps['richTextSlot'];
  onIntent: (intent: CardPropertyIntent) => void;
  recordKey: string;
}) {
  const theme = useOcTheme();
  const def = props.projection.definition;
  const disabled = () => props.disabled || def.readonly;
  const badge = () => originBadge(props.projection, props.labels);
  const customField = def.category === 'customFields';
  const menu = useOcContextMenu();
  const removable = () => !disabled() && !def.unremovable;
  const remove = () => props.onIntent({ type: customField ? 'remove-custom-field' : 'remove-field',
    key: props.recordKey, fieldKey: def.key });
  const reset = () => props.onIntent({ type: 'reset-value', key: props.recordKey, fieldKey: def.key });
  const readAt = () => props.showReadAt ? props.projection.readAt : undefined;
  const jump = () => {
    const at = readAt();
    if (at) props.onIntent({ type: 'jump-to-source', key: props.recordKey, fieldKey: def.key, readAt: at });
  };
  return (
    <View style={{ gap: theme.number('space-2xs'), minWidth: 0,
      flexDirection: props.compact ? 'row' : 'column', alignItems: props.compact ? 'center' : 'stretch' }}
      onContextMenu={e => menu.trigger(e, () => [
        { key: 'copy', title: t('propertyEditor.actions.copyFieldKey', { key: def.key }) },
        { key: 'reset', title: t('propertyEditor.actions.reset'), disabled: !isResettable(props.projection, !!props.disabled) },
        { key: 'delete', title: t('propertyEditor.actions.delete'), disabled: !removable() },
        ...(customField && props.editDefinition ? [{ key: 'edit', title: t('propertyEditor.customFields.edit'),
          disabled: disabled() }] : []),
      ], key => {
        if (key === 'copy') void Clipboard.writeText(def.key);
        if (key === 'reset') reset();
        if (key === 'delete') remove();
        if (key === 'edit') props.editDefinition?.(props.projection);
      })}>
      <OcContextMenu menu={menu} />
      <View style={{
        width: props.compact ? '36%' : undefined,
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
      }}>
        {props.compact && <OcIcon name={def.fieldType === 'number' ? 'mdiNumeric' : 'mdiFormatText'} size="sm" />}
        <OcText size="sm" truncate tone={def.readonly ? 'muted' : 'default'}>{def.title}</OcText>
        {!props.compact && badge() ? (
          <OcText size="xs" tone={badge()!.tone}>{badge()!.text}</OcText>
        ) : null}
        {props.projection.invalid ? <OcText size="xs" tone="danger">{t('editorUi.invalid')}</OcText> : null}
        <View style={{ flex: 1 }} />
        {!props.compact && isResettable(props.projection, !!props.disabled) ? (
          <OcButton
            variant="ghost"
            iconOnly
            icon="mdiUndoVariant"
            accessibilityLabel={(props.labels?.reset ?? t('propertyEditor.actions.reset')) + ' ' + def.title}
            disabled={disabled()}
            onPress={() => props.onIntent({
              type: 'reset-value', key: props.recordKey, fieldKey: def.key,
            })}
          />
        ) : null}
        {!props.compact && customField && !def.unremovable ? (
          <OcButton
            variant="ghost"
            iconOnly
            icon="mdiTrashCanOutline"
            accessibilityLabel={(props.labels?.removeField ?? t('propertyEditor.actions.delete')) + ' ' + def.title}
            disabled={disabled()}
            onPress={() => props.onIntent({
              type: 'remove-custom-field', key: props.recordKey, fieldKey: def.key,
            })}
          />
        ) : null}
      </View>
      {readAt() ? <View role="button" focusable testID={'source:' + def.key} onPress={jump}>
        <OcText size="xs" tone="accent" truncate>
          {readAt()!.readOrigin + ' → ' + readAt()!.writeTarget + ' · ' + readAt()!.resourceScope}
        </OcText>
      </View> : null}
      <View style={{ flex: props.compact ? 1 : undefined, minWidth: 0 }}>
      <FieldControl
        projection={props.projection}
        disabled={disabled()}
        bindingCandidates={props.bindingCandidates}
        richTextSlot={props.richTextSlot}
        browseLabel={props.labels?.browse}
        mixedLabel={props.labels?.mixed}
        onSet={(value) => props.onIntent({
          type: 'set-value', key: props.recordKey, fieldKey: def.key, value,
        })}
        onPreview={(value) => props.onIntent({
          type: 'preview-value', key: props.recordKey, fieldKey: def.key, value,
        })}
        onCancelPreview={() => props.onIntent({
          type: 'cancel-preview', key: props.recordKey, fieldKey: def.key,
        })}
        onRequestPicker={(kind, index) => props.onIntent({
          type: 'request-resource-picker', key: props.recordKey, fieldKey: def.key, kind, index,
        })}
      />
      </View>
      {props.compact && <OcButton size="sm" iconOnly variant="ghost"
        icon={props.deleteMode ? 'mdiTrashCanOutline' : 'mdiUndoVariant'}
        accessibilityLabel={t('propertyEditor.actions.' + (props.deleteMode ? 'delete' : 'reset')) + ' ' + def.title}
        disabled={props.deleteMode ? !removable() : !isResettable(props.projection, !!props.disabled)}
        onPress={() => props.deleteMode ? remove() : reset()} />}
    </View>
  );
}

function CategorySection(props: {
  compact?: boolean; deleteMode?: boolean; editDefinition?: CardPropertiesProps['editDefinition'];
  group: CategoryGroup;
  theme: OcTheme;
  disabled?: boolean;
  showReadAt: boolean;
  labels?: CardPropertiesProps['labels'];
  bindingCandidates?: CardPropertiesProps['bindingCandidates'];
  richTextSlot?: CardPropertiesProps['richTextSlot'];
  addableFields?: CardPropertiesProps['addableFields'];
  collapsed: boolean;
  onToggle: (id: PropertyCategoryId) => void;
  onIntent: (intent: CardPropertyIntent) => void;
  recordKey: string;
}) {
  const theme = props.theme;
  const group = () => props.group;
  const adding = signal(false);
  const addable = () => (props.addableFields ?? []).filter((f) => f.category === group().id);
  return (
    <View style={{ gap: props.compact ? 3 : theme.number('space-xs') }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs'),
        paddingBottom: theme.number('space-2xs'),
        borderBottomWidth: hairline(), borderBottomColor: theme.staticColor('border-default'),
      }}>
        <OcIcon name={categoryIcon(group().id) as IconToken} size="sm" />
        <OcButton
          variant="ghost"
          icon={props.collapsed ? 'mdiChevronDown' : 'mdiChevronUp'}
          label={group().title}
          accessibilityLabel={t('projectConfig.sections.' + (props.collapsed ? 'expand' : 'collapse'), { section: group().title })}
          onPress={() => props.onToggle(group().id)}
        />
        <View style={{ flex: 1 }} />
        {addable().length > 0 ? (
          <OcButton
            variant="ghost"
            iconOnly
            icon="mdiPlus"
            accessibilityLabel={t('propertyEditor.actions.addField') + ' · ' + group().title}
            disabled={props.disabled}
            onPress={() => adding.set(!adding())}
          />
        ) : null}
      </View>
      {adding() ? (
        <View style={{ gap: theme.number('space-2xs') }}>
          {addable().map((f) => (
            <OcButton
              variant="soft"
              label={f.title}
              accessibilityLabel={(props.labels?.addField ?? t('propertyEditor.actions.addField')) + ' ' + f.title}
              disabled={props.disabled}
              onPress={() => {
                props.onIntent({ type: 'add-field', key: props.recordKey, fieldKey: f.key });
                adding.set(false);
              }}
            />
          ))}
        </View>
      ) : null}
      {props.collapsed ? null : (
        <Each of={group().fields} key={(f) => props.recordKey + ':' + f.definition.key + ':' + f.definition.fieldType}>
          {(field) => (
            <FieldRow
              compact={props.compact} deleteMode={props.deleteMode} editDefinition={props.editDefinition}
              projection={field()}
              disabled={props.disabled}
              showReadAt={props.showReadAt}
              labels={props.labels}
              bindingCandidates={props.bindingCandidates}
              richTextSlot={props.richTextSlot}
              onIntent={props.onIntent}
              recordKey={props.recordKey}
            />
          )}
        </Each>
      )}
    </View>
  );
}

function groupFields(
  fields: readonly CardFieldProjection[],
  sortMode: CardPropertiesProps['sortMode'],
): CategoryGroup[] {
  const sorted = sortMode === 'alphabetical'
    ? [...fields].sort((a, b) => a.definition.title.localeCompare(b.definition.title))
    : [...fields];
  const byId = new Map<PropertyCategoryId, CardFieldProjection[]>();
  for (const f of sorted) {
    const list = byId.get(f.definition.category) ?? [];
    list.push(f);
    byId.set(f.definition.category, list);
  }
  const ordered = sortMode === 'alphabetical'
    ? [...byId.entries()].sort((a, b) => categoryTitle(a[0]).localeCompare(categoryTitle(b[0])))
    : PROPERTY_CATEGORY_IDS.filter((id) => byId.has(id)).map((id) => [id, byId.get(id) ?? []] as const);
  return ordered.map(([id, list]) => ({ id, title: categoryTitle(id), fields: list }));
}

// Card property inspector: grouped collapsible sections of field controls.
// Renders read-only projections and emits structured intents; the host owns
// evaluation, persistence and scrolling (this is a plain column).
export function CardProperties(props: CardPropertiesProps) {
  const theme = useOcTheme();
  const visible = () => props.fields.filter((f) => props.showHidden || !f.definition.hidden);
  const groups = () => groupFields(visible(), props.sortMode);
  const collapsed = signal<PropertyCategoryId[]>([...(props.collapsedCategories ?? [])]);
  const toggle = (id: PropertyCategoryId) => {
    const cur = collapsed();
    collapsed.set(cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id]);
  };
  const showReadAt = () => props.showReadAt !== false;
  const recordKey = () => props.recordKey ?? '';
  return (
    <View
      testID={props.testID}
      style={{ gap: theme.number('space-md'), minWidth: 0 }}
    >
      {props.title ? <OcText bold size="lg">{props.title}</OcText> : null}
      {groups().length === 0 ? (
        <OcText tone="muted">{props.labels?.empty ?? t('propertyEditor.emptySelection')}</OcText>
      ) : null}
      <Each of={groups()} key={(g) => g.id}>
        {(group) => (
          <CategorySection
            compact={props.compact} deleteMode={props.deleteMode} editDefinition={props.editDefinition}
            group={group()}
            theme={theme}
            disabled={props.disabled}
            showReadAt={showReadAt()}
            labels={props.labels}
            bindingCandidates={props.bindingCandidates}
            richTextSlot={props.richTextSlot}
            addableFields={props.addableFields}
            collapsed={collapsed().includes(group().id)}
            onToggle={toggle}
            onIntent={props.onIntent}
            recordKey={recordKey()}
          />
        )}
      </Each>
    </View>
  );
}
