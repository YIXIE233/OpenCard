/**
 * Object/entity inspector for the .ocstate studio.
 *
 * Face, rotation and slot edits are structured intents dispatched through
 * the callback the editor wires to OcstateStudioPorts. Rejected acks are
 * shown inline; the inspector keeps no document copy, only the rotation
 * text draft and the last rejection message.
 */
import { linkedSignal, signal, View } from 'nsh';
import { OcButton } from '../../components/base/OcButton';
import { OcEmpty } from '../../components/base/OcEmpty';
import { OcFieldInput } from '../../components/base/OcFieldInput';
import { OcText } from '../../components/base/OcText';
import { OcOptionGroup } from '../../components/standard/OcOptionGroup';
import { OcSelect } from '../../components/standard/OcSelect';
import { OcSlider } from '../../components/standard/OcSlider';
import { useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import type {
  OcstateArrange,
  OcstateEntityProjection,
  OcstateIntent,
  OcstateIntentAck,
  OcstateProjection,
  OcstateSlotContentsProjection,
} from './ocstateTypes';

export interface OcstateInspectorProps {
  projection: OcstateProjection;
  selectedEntityId: string | null;
  onIntent: (intent: OcstateIntent) => OcstateIntentAck;
}

type SendIntent = (intent: OcstateIntent) => OcstateIntentAck;

const normalizeDegrees = (degrees: number): number => {
  if (!Number.isFinite(degrees)) return 0;
  const next = ((degrees % 360 + 540) % 360) - 180;
  return next === -180 ? 180 : next;
};

function SectionTitle(props: { text: string }) {
  return (
    <OcText size="sm" tone="muted" bold>
      {props.text}
    </OcText>
  );
}

interface SlotEditorProps {
  ownerId: string;
  contents: OcstateSlotContentsProjection;
  entity: OcstateEntityProjection;
  projection: OcstateProjection;
  send: SendIntent;
  reportError: (message: string) => void;
}

function OcstateSlotEditor(props: SlotEditorProps) {
  const theme = useOcTheme();
  const draft = signal('');
  const contents = props.contents;
  const rootId = props.projection.root?.id;
  const candidates = props.projection.entities
    .filter((item) => item.id !== props.ownerId && item.id !== rootId)
    .filter((item) => !contents.entityIds.includes(item.id))
    .map((item) => ({
      value: item.id,
      label: item.object ? item.id + ' · ' + item.object : item.id,
    }));
  const send = (intent: OcstateIntent): void => {
    const ack = props.send(intent);
    if (ack.status === 'rejected') props.reportError(ack.message);
  };
  const add = (): void => {
    const id = draft();
    if (!id) return;
    send({ type: 'move-entity', entityId: id, toOwnerId: props.ownerId, slot: contents.name });
    draft.set('');
  };
  const arrangeOptions = [
    { value: 'stack', label: 'Stack' },
    { value: 'row', label: 'Row' },
  ];
  const setArrange = (value: string): void => {
    const objectName = props.entity.object;
    const face = props.entity.resolvedFace;
    if (!objectName || !face) return;
    send({
      type: 'set-slot-arrange', object: objectName, face, slot: contents.name,
      arrange: value as OcstateArrange,
    });
  };
  return (
    <View
      testID={'ocstate-slot-editor-' + props.ownerId + '-' + contents.name}
      style={{ gap: theme.number('space-2xs'), minWidth: 0 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}>
        <OcText bold size="sm">{contents.name}</OcText>
        {contents.hidden ? (
          <OcText size="xs" tone="warning">{t('ocstateEditor.slotHidden')}</OcText>
        ) : null}
      </View>
      <OcOptionGroup
        testID={'ocstate-arrange-' + props.ownerId + '-' + contents.name}
        accessibilityLabel={contents.name + ' arrangement'}
        semantics="radio"
        size="sm"
        options={arrangeOptions.map(option => ({ ...option, label: contents.name + ': ' + option.label, shortLabel: option.label }))}
        value={contents.arrange}
        disabled={contents.hidden || !props.entity.resolvedFace}
        onChange={setArrange}
      />
      {contents.entityIds.map((entityId, index) => (
        <View
          style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}
        >
          <OcText size="sm" style={{ flex: 1 }}>{entityId}</OcText>
          <OcButton
            testID={'ocstate-slot-up-' + props.ownerId + '-' + contents.name + '-' + entityId}
            label="↑" size="sm" variant="ghost"
            accessibilityLabel={'Move ' + entityId + ' up'}
            disabled={index === 0}
            onPress={() => send({
              type: 'reorder-slot-entity', ownerId: props.ownerId, slot: contents.name,
              entityId, direction: 'up',
            })}
          />
          <OcButton
            testID={'ocstate-slot-down-' + props.ownerId + '-' + contents.name + '-' + entityId}
            label="↓" size="sm" variant="ghost"
            accessibilityLabel={'Move ' + entityId + ' down'}
            disabled={index >= contents.entityIds.length - 1}
            onPress={() => send({
              type: 'reorder-slot-entity', ownerId: props.ownerId, slot: contents.name,
              entityId, direction: 'down',
            })}
          />
          <OcButton
            testID={'ocstate-slot-remove-' + props.ownerId + '-' + contents.name + '-' + entityId}
            label="Remove" size="sm" variant="ghost"
            accessibilityLabel={'Remove ' + entityId + ' from ' + contents.name}
            onPress={() => send({
              type: 'remove-from-slot', ownerId: props.ownerId, slot: contents.name, entityId,
            })}
          />
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}>
        <OcSelect
          testID={'ocstate-slot-select-' + props.ownerId + '-' + contents.name}
          style={{ flex: 1, minWidth: 0 }}
          accessibilityLabel={contents.name}
          options={candidates}
          modelValue={draft()}
          placeholder={t('ocstateEditor.pickEntity')}
          onChange={(value) => draft.set(value)}
        />
        <OcButton
          testID={'ocstate-slot-add-' + props.ownerId + '-' + contents.name}
          label="Add" size="sm" variant="solid"
          accessibilityLabel={'Add to ' + contents.name}
          disabled={!draft()}
          onPress={add}
        />
      </View>
    </View>
  );
}

export function OcstateInspector(props: OcstateInspectorProps) {
  const selected = () => props.projection.entities.filter(item => item.id === props.selectedEntityId);
  return <View>
    {!selected().length ? <OcEmpty icon="mdiCursorDefaultClickOutline" label={t('ocstateEditor.selectHint')} fill /> : null}
    <Each of={selected()}>{item =>
      <SelectedInspector entity={item()} projection={props.projection} onIntent={props.onIntent} />
    }</Each>
  </View>;
}

function SelectedInspector(props: Omit<OcstateInspectorProps, 'selectedEntityId'> & { entity: OcstateEntityProjection }) {
  const theme = useOcTheme();
  const error = signal('');
  const send: SendIntent = (intent) => {
    const ack = props.onIntent(intent);
    error.set(ack.status === 'rejected' ? ack.message : '');
    return ack;
  };
  const selected = props.entity;
  const rotationDraft = linkedSignal(() => String(props.entity.rotation ?? 0));
  const objectProjection = () => props.projection.objects.find(item => item.name === selected.object);
  const commitRotation = (degrees: number): void => {
    send({ type: 'set-rotation', entityId: selected.id, degrees: normalizeDegrees(degrees) });
  };
  const commitDraft = (): void => {
    const text = rotationDraft().trim();
    if (!text) { commitRotation(0); return; }
    const value = Number(text);
    if (!Number.isFinite(value)) {
      error.set(t('ocstateEditor.errors.rotation-invalid'));
      return;
    }
    commitRotation(value);
  };
  const faceOptions = (objectProjection()?.faces ?? []).map((face) => ({
    value: face.name, label: face.name,
  }));
  const stepButtons = [-45, -15, 15, 45];
  return (
    <View
      testID="ocstate-inspector"
      style={{ gap: theme.number('space-md'), padding: theme.number('space-sm'), minWidth: 0 }}
    >
      <View style={{ gap: theme.number('space-2xs') }}>
        <SectionTitle text={t('ocstateEditor.categories.entity')} />
        <OcText bold>{selected.id}</OcText>
        <OcText size="sm" tone="muted">
          {t('ocstateEditor.fields.object') + ': ' + String(selected.object ?? '—')}
        </OcText>
      </View>
      <View style={{ gap: theme.number('space-2xs') }}>
        <SectionTitle text={t('ocstateEditor.fields.face')} />
        <OcOptionGroup
          testID="ocstate-face-switcher"
          accessibilityLabel={t('ocstateEditor.fields.face')}
          semantics="tabs"
          size="sm"
          options={faceOptions}
          value={selected.resolvedFace ?? selected.face ?? ''}
          disabled={faceOptions.length < 2}
          onChange={(face) => send({ type: 'set-face', entityId: selected.id, face })}
        />
      </View>
      <View style={{ gap: theme.number('space-2xs') }}>
        <SectionTitle text={t('ocstateEditor.fields.rotation')} />
        <OcSlider
          testID="ocstate-rotation-slider"
          accessibilityLabel={t('ocstateEditor.fields.rotation')}
          min={-180} max={180} step={1}
          value={selected.rotation}
          valueText={String(selected.rotation) + '°'}
          onCommit={commitRotation}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-2xs') }}>
          <OcFieldInput
            testID="ocstate-rotation-input"
            style={{ flex: 1, minWidth: 46 }}
            accessibilityLabel={t('ocstateEditor.fields.rotation')}
            value={rotationDraft()}
            invalid={Boolean(error())}
            onChange={(value) => rotationDraft.set(value)}
            onBlur={commitDraft}
          />
          {stepButtons.map((step) => (
            <OcButton
              testID={'ocstate-rotation-step-' + String(step)}
              label={(step > 0 ? '+' : '') + String(step) + '°'}
              size="sm" variant="ghost"
              onPress={() => commitRotation(selected.rotation + step)}
            />
          ))}
          <OcButton
            testID="ocstate-rotation-reset"
            label="0°" size="sm" variant="outline"
            accessibilityLabel="Reset rotation (0 deletes the field)"
            onPress={() => commitRotation(0)}
          />
        </View>
        <OcText size="xs" tone="muted">
          {'0° removes the rotation field'}
          {selected.hasRotationField ? '' : ' (no rotation field)'}
        </OcText>
      </View>
      <View style={{ gap: theme.number('space-sm') }}>
        <SectionTitle text={t('ocstateEditor.categories.slots')} />
        {selected.slots.map((contents) => (
          <OcstateSlotEditor
            ownerId={selected.id}
            contents={contents}
            entity={selected}
            projection={props.projection}
            send={send}
            reportError={(message) => error.set(message)}
          />
        ))}
      </View>
      {error() ? (
        <OcText testID="ocstate-inspector-error" tone="danger" size="sm">{error()}</OcText>
      ) : null}
    </View>
  );
}
