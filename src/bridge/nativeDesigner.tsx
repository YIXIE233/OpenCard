import { cleanup, computed, signal, View } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import type { OcTransposedGridHandle } from 'opencard-native';
import { OcButton, OcDialog } from '../components';
import { t } from '../foundation/i18n';
import { CardDesignEditor } from '../features/card-designer/CardDesignEditor';
import type { CardDesignerPorts, DesignerProjection, DesignerIntent } from '../features/card-designer/designerPorts';
import { BLUEPRINT_CARD_ID as master } from '../features/card-designer/gridModel';
import type { CardFace, CellAddress, GridColumn, GridRow, GridField } from '../features/card-designer/gridModel';
import { OcCardStage } from '../features/card-rendering/OcCardStage';
import { OcRichTextEditor } from '../features/card-rendering/OcRichTextEditor';
import { fieldTitle, getFieldDefinitions, optionTitle, resolveUnknownFieldDefinitions } from '../features/card-properties/fieldDefinitions';
import type { CardFieldProjection, RichTextSlotProps } from '../features/card-properties/types';
import type { EditorSlot } from '../features/shell/ports';
import type { ShellController } from '../features/shell/controller';
import type { Sessions } from './sessions';

interface Summary extends DesignerProjection { fields: Record<string, string[]> }
interface Row { kind: string; faceId: CardFace; blockId: string; fieldKey: string; multiline: boolean }
interface Cell { value: unknown; state: 'readonly' | 'overridden' | 'inherited'; inheritedFrom?: string }

function RichSheet(props: RichTextSlotProps & { root: string }) {
  let value = props.value;
  return <View style={{ padding: 16, gap: 16 }}>
    <OcRichTextEditor source={value} testID="markup-editor" projectRoot={props.root}
      widthMm={148} heightMm={76} fontSizeMm={7} onChange={next => { value = next; }} />
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
      <OcButton testID="rich-cancel" label={t('propertyEditor.richText.cancel')} onPress={props.onCancel} />
      <OcButton testID="rich-apply" variant="solid" label={t('propertyEditor.richText.save')} onPress={() => props.onSave(value)} />
    </View>
  </View>;
}

export function NativeDesigner(props: { slot: EditorSlot; docs: Sessions; shell: ShellController }) {
  const { slot, docs, shell } = props;
  const { ws } = docs;
  const doc = docs.get(slot.tab);
  const face = signal<CardFace>('front');
  const card = signal(master);
  const selected = signal<readonly string[]>([]);
  const editing = signal<CellAddress | null>(null);
  const summary = computed<Summary>(() => {
    doc.info();
    const view: Summary = JSON.parse(ws.designer(doc.id, face()));
    const labels = JSON.parse(ws.dictionaryValues(shell.store.state().settings.language));
    const label = (s: string) => s.replace(/\{\{dictionary:([^}]+)\}\}/g, (_, key) => labels[key] ?? key);
    return { ...view, layers: view.layers.map(l => ({ ...l, label: label(l.label) })),
      instances: view.instances.map(i => ({ ...i, name: label(i.name) })) };
  });
  const selectedLayer = () => summary().layers.find(l => selected().includes(l.id))
    ?? summary().layers.find(l => l.type === 'text-block') ?? summary().layers[0];
  let handle: OcTransposedGridHandle | undefined;
  let review: OcTransposedGridHandle | undefined;
  const create = () => OpenCardNative.createGrid(ws, doc.id, JSON.stringify(summary().fields), 115);
  const grid = () => {
    const rev = doc.info()!.rev;
    if (handle && handle.revision() !== rev) { handle.dispose(); handle = undefined; }
    return handle ??= create();
  };
  cleanup(() => { handle?.dispose(); review?.dispose(); });
  function commit(h: OcTransposedGridHandle) {
    OpenCardNative.commitGrid(ws, h);
    doc.refresh();
  }
  function edit(action: object) {
    ws.designEdit(doc.id, doc.info()!.rev, JSON.stringify({ face: face(), ...action }));
    doc.refresh();
  }
  function dispatch(intent: DesignerIntent) {
    switch (intent.type) {
      case 'flip': face.set(intent.face); selected.set([]); return;
      case 'selectCard': card.set(intent.cardId); return;
      case 'selectBlocks': selected.set(intent.ids); return;
      case 'export': shell.command('export'); return;
      case 'addInstance':
      case 'rename':
      case 'extends': {
        const h = grid();
        if (intent.type === 'extends') h.setCombination(intent.id, JSON.stringify(intent.parents));
        else if (intent.type !== 'rename') h.addInstance(t('propertyEditor.sources.instance') + ' ' + (summary().instances.length + 1));
        else if (intent.target === 'block') h.renameBlock(intent.id, intent.name);
        else h.renameInstance(intent.id, intent.name);
        return commit(h);
      }
      case 'navigateIssue': {
        const cell = summary().issues.find(i => i.id === intent.id)?.cell;
        if (cell) { card.set(cell.cardId); selected.set([cell.blockId]); }
        return;
      }
      default: edit(intent); return;
    }
  }
  const cell = (c: CellAddress): Cell => JSON.parse(grid().cellProjection(c.cardId, c.blockId, c.fieldKey));
  const text = (target: CellAddress) => String(cell(target).value ?? '');
  function update(target: CellAddress, value?: unknown) {
    const h = grid();
    const { cardId, blockId, fieldKey } = target;
    if (value === undefined) h.reset(cardId, blockId, fieldKey);
    else h.edit(cardId, blockId, fieldKey, JSON.stringify(value));
    commit(h);
  }
  const rows = computed(() => {
    const raw: Row[] = JSON.parse(grid().rows());
    const labels = new Map(summary().layers.map(l => [l.id, l.label]));
    return raw.map((r): GridRow => {
      if (r.kind === 'faceHeader') return { kind: 'face-header', face: r.faceId, label: t('cardDesigner.info.' + r.faceId) };
      const { blockId, fieldKey } = r;
      if (r.kind === 'blockHeader') return { kind: 'block-header', blockId, label: labels.get(blockId) ?? blockId };
      const control: GridField['control'] = fieldKey === 'content' ? 'richText' :
        /color|fill|background/i.test(fieldKey) ? 'color' : 'string';
      return { kind: 'field-row', blockId, fieldKey, label: fieldTitle(fieldKey), control, multiline: r.multiline };
    });
  });
  const columns = computed(() => {
    const list: GridColumn[] = JSON.parse(grid().columns());
    return list.map(c => ({ ...c, label: c.cardId === master ? t('cardDesigner.dataTable.blueprint')
      : summary().instances.find(i => i.id === c.cardId)?.name ?? c.cardId }));
  });
  const ports: CardDesignerPorts = {
    read: () => ({ ...summary(), cardId: card(), selected: selected() }),
    dispatch: intent => void shell.run(() => dispatch(intent)),
    viewport: view => <OcCardStage projectRoot={slot.project} workspace={ws} sessionId={doc.id}
      zoom={view.options.zoom} fitRequest={view.options.fitRequest} snapping={view.options.snapping} guides={view.options.guides}
      face={face} instanceId={() => card() === master ? '' : card()} selectedIds={() => [...selected()]}
      revision={() => doc.info()!.rev} interactive={() => !view.readonly} onSelectionChange={ids => view.onSelect(ids)}
      onBlockClick={id => view.onSelect([id])} onBlankClick={() => view.onSelect([])}
      onMoveSelection={(id, x, y) => edit({ action: 'move', ids: [id], x, y })}
      onResizeSelection={(id, edge, x, y) => edit({ action: 'resize', ids: [id], edge, x, y })}
      onRotateSelection={(id, delta) => edit({ action: 'rotate', ids: [id], delta })}
      onCameraChange={cam => view.onZoom(cam.zoom)} />,
    grid: {
      rows, columns,
      readCell(c) {
        const v = cell(c);
        const value = String(v.value ?? '');
        return { value, preview: optionTitle(c.fieldKey, value), origin: c.cardId === master ? 'blueprint' : v.value === null ? 'cleared'
          : v.state === 'overridden' ? 'overridden' : 'inherited', readonly: v.state === 'readonly',
          resettable: c.cardId !== master && v.state === 'overridden' };
      },
      dispatch: intent => void shell.run(async () => {
        if (intent.type === 'write') update(intent.cell, intent.value);
        if (intent.type === 'reset') update(intent.cell);
        if (intent.type === 'richText') editing.set(intent.cell);
        if (intent.type === 'exportWorkbook') {
          const path = await FileDialog.saveFile({ fileName: summary().title + '.xlsx' });
          if (path) await grid().exportCardWorkbook(path);
        }
      }),
    },
    inspector() {
      const layer = selectedLayer();
      if (!layer) return { fields: [], onIntent(i) { if (i.type === 'set-value') doc.set([i.fieldKey], i.value); } };
      const keys = summary().fields[layer.id] ?? [];
      const definitions = getFieldDefinitions(layer.type);
      const known = [...definitions.filter(f => keys.includes(f.key)), ...resolveUnknownFieldDefinitions(keys, definitions)];
      const target = (fieldKey: string) => ({ cardId: card(), blockId: layer.id, fieldKey });
      const fields: CardFieldProjection[] = known.map(definition => {
        const c = cell(target(definition.key));
        const inherited = c.state === 'inherited' && card() !== master;
        return { definition, value: c.value, triState: inherited ? 'absent' : c.value === null ? 'explicit-null' : 'present',
          origin: inherited ? 'inherited' : 'overridden', inheritedFrom: c.inheritedFrom };
      });
      return {
        title: layer.label, recordKey: layer.id, recordType: layer.type, fields, testID: 'card-properties',
        addableFields: definitions.filter(f => !keys.includes(f.key) && !f.readonly),
        richTextSlot: p => <RichSheet {...p} root={slot.project} />,
        onIntent: i => void shell.run(async () => {
          if (i.type === 'jump-to-source') { card.set(i.readAt.readOrigin); return; }
          if (i.type === 'preview-value' || i.type === 'cancel-preview') return;
          const c = target('fieldKey' in i ? i.fieldKey : i.definition.key);
          if (i.type === 'set-value') update(c, i.value);
          else if (i.type === 'request-resource-picker') {
            const path = await FileDialog.openFile();
            if (path) update(c, path);
          } else if (i.type === 'add-field') update(c, definitions.find(f => f.key === i.fieldKey)?.defaultValue ?? '');
          else if ('definition' in i) update(c, i.definition.defaultValue ?? '');
          else update(c);
        }),
      };
    },
    async prepareDialog(kind, blockId) {
      const s = summary();
      if (kind === 'dimensions') return { dimensions: { width: s.widthMm, height: s.heightMm,
        onApply({ width, height }) { doc.set(['width'], String(width)); doc.set(['height'], String(height)); } } };
      if (kind === 'combination') return { combination: { instances: s.instances,
        onSubmit(req) { const h = grid(); h.createCombinations(JSON.stringify(req.columns), req.excludeFromExport); commit(h); } } };
      if (kind === 'workbook') {
        const path = await FileDialog.openFile({ title: 'Import Excel workbook' });
        if (!path) return null;
        review?.dispose();
        const staged = review = create();
        const changes = JSON.parse(await staged.importCardWorkbook(path)).changes;
        return { workbook: { result: { updateCount: changes.length, warnings: [], newInstances: [], blockRenames: [] },
          onConfirm() { commit(staged); } } };
      }
      const id = blockId ?? selectedLayer()?.id;
      if (!id) return null;
      const keys = s.fields[id] ?? [];
      if (kind === 'additional') return { additional: { mode: 'create', reservedKeys: keys,
        fieldTypes: ['string', 'richText', 'boolean', 'color', 'number'].map(value => ({
          value, label: t('propertyEditor.fieldTypes.' + value),
        })),
        onSubmit({ fieldKey, definition }) { update({ cardId: card(), blockId: id, fieldKey }, definition.defaultValue ?? ''); },
      } };
      return { customBlock: { fields: keys.map(key => ({ key })), onSubmit: req => void shell.run(async () => {
        const path = await FileDialog.saveFile({ fileName: id + '.ocblock' });
        if (path) edit({ type: 'exportBlock', path, id, ...req });
      }) } };
    },
  };
  const openText = () => {
    const id = selectedLayer()?.type === 'text-block' ? selectedLayer()?.id : summary().layers.find(l => l.type === 'text-block')?.id;
    if (id) editing.set({ cardId: card(), blockId: id, fieldKey: 'content' });
  };
  return <View style={{ flex: 1, minHeight: 0 }}>
    <CardDesignEditor ports={ports} editText={summary().layers.some(l => l.type === 'text-block') ? openText : undefined} />
    {editing() && <OcDialog open size="lg" title={summary().title} onRequestClose={() => editing.set(null)}>
      <RichSheet root={slot.project} title={summary().title} fieldKey={editing()!.fieldKey} value={text(editing()!)}
        onCancel={() => editing.set(null)} onSave={value => { update(editing()!, value); editing.set(null); }} />
    </OcDialog>}
  </View>;
}
