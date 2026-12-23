/**
 * .ocstate Board Studio shell.
 *
 * Lane contract (FINAL_ARCHITECTURE section 2.2): the native shell owns the
 * document and hands this component narrow read-only projections plus
 * OcstateStudioPorts. Every edit leaves as a structured OcstateIntent; the
 * editor keeps only ephemeral UI state (selection, tree expansion, object
 * focus, last rejection) and never mirrors the document.
 */
import { computed, signal, View } from 'nsh';
import { Scroll } from 'nsh';
import { OcPanel } from '../../components/base/OcPanel';
import { OcButton } from '../../components/base/OcButton';
import { OcText } from '../../components/base/OcText';
import { OcTree } from '../../components/standard/OcTree';
import type { JSX } from 'nsh';
import type { OcNode, OcNodeCollection } from '../../components/standard/ocNode';
import { useOcTheme } from '../../theme/ThemeProvider';
import { t } from '../../foundation/i18n';
import { OcstateInspector } from './OcstateInspector';
import { OcstateStage } from './OcstateStage';
import type { OcstateStageProps } from './OcstateStage';
import { OFF_TABLE_KEY, OBJECT_TREE_PREFIX, hitTestOcstateScene } from './ocstateScene';
import { useStageHost } from '../card-rendering/stageHost';
import type { StageControls, StageHost } from '../card-rendering/stageHost';
import { zoomAtPoint } from '../card-rendering/cameraMath';
import type {
  OcstateIntent,
  OcstateIntentAck,
  OcstateProjection,
  OcstateStudioPorts,
} from './ocstateTypes';

export interface OcstateEditorProps {
  stage?: (props: OcstateStageProps) => JSX.Element;
  projection: OcstateProjection;
  ports: OcstateStudioPorts;
  selectedEntityId?: string | null;
  onSelectionChange?: (entityId: string | null) => void;
}

const adaptTree = (projection: OcstateProjection): OcNodeCollection => {
  const entityIds = new Set(projection.entities.map((item) => item.id));
  const items = new Map<string, OcNode>();
  for (const [key, entry] of Object.entries(projection.tree.items)) {
    const isObjectKey = key.startsWith(OBJECT_TREE_PREFIX);
    const isSlotKey = !isObjectKey && key.includes('/');
    items.set(key, {
      label: entry.label,
      tail: entry.tail,
      tone: isSlotKey || key === OFF_TABLE_KEY || isObjectKey ? 'muted' : 'default',
      visual: entry.imageSrc
        ? { type: 'image', src: entry.imageSrc, fit: 'contain' }
        : {
            type: 'icon',
            icon: entityIds.has(key) ? 'mdiShapeOutline'
              : key === OFF_TABLE_KEY ? 'mdiPackageVariantClosed'
                : isObjectKey ? 'mdiCubeOutline' : 'mdiSelection',
          },
    });
  }
  const children = new Map<string, readonly string[]>();
  for (const [key, kids] of Object.entries(projection.tree.children)) {
    children.set(key, kids);
  }
  return { rootKeys: projection.tree.rootKeys, items, children };
};

export function OcstateEditor(props: OcstateEditorProps) {
  const Stage = props.stage ?? OcstateStage;
  const theme = useOcTheme();
  const localSelection = signal<string | null>(props.selectedEntityId ?? null);
  const expanded = signal<string[]>(Object.keys(props.projection.tree.children));
  const objectFocus = signal('');
  const lastError = signal('');
  const cam = signal({ zoom: 1, panX: 0, panY: 0 }), size = signal({ width: 0, height: 0 });
  let api: StageControls | null = null;
  const host: StageHost = { role: 'board', register: value => { api = value; }, camera: cam.set,
    hitBoard: (x, y) => hitTestOcstateScene(props.projection.root, x, y) };
  const zoom = (value: number) => api?.setCamera(zoomAtPoint(cam(), size().width / 2, size().height / 2, value));

  const selectedEntityId = (): string | null =>
    (props.selectedEntityId !== undefined ? props.selectedEntityId : localSelection());

  const send = (intent: OcstateIntent): OcstateIntentAck => {
    const ack = props.ports.dispatch(intent);
    lastError.set(ack.status === 'rejected' ? ack.message : '');
    return ack;
  };

  const select = (entityId: string | null): void => {
    localSelection.set(entityId);
    props.onSelectionChange?.(entityId);
    send({ type: 'select-entity', entityId });
  };

  const rotate = (entityId: string, degrees: number): void => {
    send({ type: 'set-rotation', entityId, degrees });
  };

  const treeData = computed(() => adaptTree(props.projection));

  const onTreeSelection = (triggerKey: string): void => {
    if (!triggerKey || triggerKey === OFF_TABLE_KEY) return;
    if (triggerKey.startsWith(OBJECT_TREE_PREFIX)) {
      objectFocus.set(triggerKey.slice(OBJECT_TREE_PREFIX.length).split('/')[0] ?? '');
      return;
    }
    const owner = triggerKey.split('/')[0] ?? triggerKey;
    if (props.projection.entities.some((item) => item.id === owner)) select(owner);
  };

  const focusedObject = (): OcstateProjection['objects'][number] | undefined =>
    props.projection.objects.find((item) => item.name === objectFocus());

  const selectedKeys = (): string[] => {
    const id = selectedEntityId();
    return id ? [id] : [];
  };

  return (
    <View
      testID="ocstate-editor"
      style={{
        flex: 1, flexDirection: 'row', minWidth: 0, minHeight: 0,
        backgroundColor: theme.color('bg-base'),
      }}
    >
      <OcPanel
        tone="surface" border="muted" radius="none" padding="2" gap="2"
        style={{ width: 260, flexShrink: 0 }}
      >
        <OcText bold size="sm">{t('ocstateEditor.structure')}</OcText>
        <OcTree
          testID="ocstate-tree"
          data={treeData()}
          virtualized style={{ flex: 1 }}
          selectedKeys={selectedKeys()}
          expandedKeys={expanded()}
          selectionMode="single"
          selectionExpansionMode="expand"
          scrollToSelection
          onSelectionChange={(e) => onTreeSelection(e.triggerKey)}
          onExpansionChange={e => expanded.set(e.expanded ? [...expanded(), e.key] : expanded().filter(id => id !== e.key))}
          onExpansionSync={(e) => expanded.set([...e.expandedKeys])}
        />
        {focusedObject() ? (
          <View testID="ocstate-object-focus" style={{ gap: theme.number('space-2xs') }}>
            <OcText size="sm" bold>{focusedObject()?.name}</OcText>
            <OcText size="xs" tone="muted">
              {t('ocstateEditor.fields.face') + ': ' +
                (focusedObject()?.faces.map((face) => face.name).join(', ') ?? '')}
            </OcText>
            <OcText size="xs" tone="muted">
              {t('ocstateEditor.categories.slots') + ': ' +
                (focusedObject()?.slots.join(', ') ?? '')}
            </OcText>
          </View>
        ) : null}
      </OcPanel>

      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        {props.stage && <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
          <OcButton size="sm" iconOnly icon="mdiMagnifyMinusOutline" accessibilityLabel={t('cardDesigner.shortcuts.zoomOut')}
            onPress={() => zoom(cam().zoom / 1.25)} />
          <OcButton size="sm" iconOnly icon="mdiFitToScreenOutline" accessibilityLabel={t('cardDesigner.shortcuts.fitViewport')}
            onPress={() => api?.resetView()} />
          <OcButton size="sm" label="100%" onPress={() => zoom(1)} />
          <OcButton size="sm" iconOnly icon="mdiMagnifyPlusOutline" accessibilityLabel={t('cardDesigner.shortcuts.zoomIn')}
            onPress={() => zoom(cam().zoom * 1.25)} />
          <OcText testID="ocstate-zoom">{Math.round(cam().zoom * 100) + '%'}</OcText>
        </View>}
        <View focusable={!!props.stage} style={{ flex: 1, minHeight: 0 }} onLayout={e => size.set(e.bounds.size)}
          onPress={e => { if (e.clickCount === 2) api?.resetView(); }}
          onKeyDown={e => {
            if (!props.stage || e.isComposing || e.modifiers.alt) return;
            if (e.key === 'Escape') select(null);
            if (e.key === '0') api?.resetView();
            if (e.key === '+' || e.key === '=') zoom(cam().zoom * 1.25);
            if (e.key === '-') zoom(cam().zoom / 1.25);
            const x = e.key === 'ArrowLeft' ? 32 : e.key === 'ArrowRight' ? -32 : 0;
            const y = e.key === 'ArrowUp' ? 32 : e.key === 'ArrowDown' ? -32 : 0;
            if (x || y) api?.setCamera({ ...cam(), panX: cam().panX + x, panY: cam().panY + y });
          }}>
        <useStageHost.Provider value={host}><Stage
          projection={props.projection}
          selectedEntityId={selectedEntityId()}
          onSelect={select}
          onRotate={rotate}
        /></useStageHost.Provider>
        </View>
        {props.projection.issues.length ? (
          <View
            testID="ocstate-issues"
            accessibilityLabel="Issues"
            style={{
              flexDirection: 'row', flexWrap: 'wrap', gap: theme.number('space-2xs'),
              padding: theme.number('space-2xs'), alignItems: 'center',
              borderTopWidth: 1, borderColor: theme.color('border-muted'),
              backgroundColor: theme.color('bg-surface'),
            }}
          >
            {props.projection.issues.map((issue) => (
              <OcButton
                testID={'ocstate-issue-' + issue.code}
                label={issue.message}
                size="sm" variant="soft"
                icon={issue.severity === 'error' ? 'mdiAlertCircleOutline' : 'mdiAlertOutline'}
                onPress={() => { if (issue.entity) select(issue.entity); }}
              />
            ))}
          </View>
        ) : null}
        {lastError() ? (
          <OcText testID="ocstate-editor-error" tone="danger" size="sm">
            {lastError()}
          </OcText>
        ) : null}
      </View>

      <OcPanel
        tone="surface" border="muted" radius="none" padding="none"
        style={{ width: 320, flexShrink: 0 }}
      >
        <OcText bold size="sm" style={{ padding: theme.number('space-sm') }}>
          {t('ocstateEditor.properties')}
        </OcText>
        <Scroll style={{ flex: 1 }}>
          <OcstateInspector
            projection={props.projection}
            selectedEntityId={selectedEntityId()}
            onIntent={send}
          />
        </Scroll>
      </OcPanel>
    </View>
  );
}
