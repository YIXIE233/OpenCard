import { cleanup, Clipboard, computed, effect, signal, View } from 'nsh';
import { FileDialog } from 'nsh/desktop';
import { OpenCardNative } from 'opencard-native';
import type { OcTransposedGridHandle } from 'opencard-native';
import { OcDialog } from '../components';
import { t } from '../foundation/i18n';
import { CardDesignEditor } from '../features/card-designer/CardDesignEditor';
import type { CardDesignerPorts, DesignerProjection, DesignerIntent, LayerSummary } from '../features/card-designer/designerPorts';
import { BLUEPRINT_CARD_ID as master } from '../features/card-designer/gridModel';
import { afterDeletion } from '../features/card-designer/instanceTree';
import { designerName } from '../features/card-designer/layerModel';
import type { CardFace, CellAddress, GridColumn, GridRow, GridField } from '../features/card-designer/gridModel';
import { OcCardStage } from '../features/card-rendering/OcCardStage';
import { OcRichTextEditor } from '../features/card-rendering/OcRichTextEditor';
import { fieldTitle, getFieldDefinitions, optionTitle, resolveUnknownFieldDefinitions } from '../features/card-properties/fieldDefinitions';
import type { CardFieldProjection } from '../features/card-properties/types';
import type { EditorSlot } from '../features/shell/ports';
import type { ShellController } from '../features/shell/controller';
import type { Sessions } from './sessions';
import { configureSelection, selectedFields, toggleWorkbookColumn, workbookIds } from './nativeGridSelection';
import { AdditionalFieldDialog } from '../features/card-designer/dialogs/AdditionalFieldDialog';
import type { AdditionalFieldPort, AdditionalFieldDefinition } from '../features/card-designer/dialogs/ports';
import { DEFAULT_ADDITIONAL_FIELD_TYPES } from '../features/card-designer/dialogs/ports';
import { categoryTitle, isNonOverridableFieldKey, parseAdditionalFieldDefinitions } from '../features/card-properties/fieldDefinitions';
import { relativeWorkspacePath } from '../features/workspace/workspacePaths';

interface Layer extends LayerSummary { additionalFieldDefinition?: Record<string, AdditionalFieldDefinition> }
interface Summary extends DesignerProjection {
  fields: Record<string, string[]>;
  parents: Record<string, string>;
  layers: readonly Layer[];
}
const definitionsFor = (layer?: Layer) => getFieldDefinitions(layer?.type, parseAdditionalFieldDefinitions(layer));
interface Row { kind: string; faceId: CardFace; blockId: string; fieldKey: string; multiline: boolean }
interface Cell { value: unknown; state: 'readonly' | 'overridden' | 'inherited'; inheritedFrom?: string }

export function NativeDesigner(props: { slot: EditorSlot; docs: Sessions; shell: ShellController }) {
  const { slot, docs, shell } = props;
  const { ws } = docs;
  const doc = docs.get(slot.tab);
  const face = signal<CardFace>('front');
  const selection = signal<readonly string[]>([master]);
  const selected = signal<readonly string[]>([]);
  const editing = signal<CellAddress | null>(null);
  function projection(side: CardFace): Summary {
    doc.info();
    const view: Summary = JSON.parse(ws.designer(doc.id, side));
    const labels = JSON.parse(ws.dictionaryValues(shell.store.state().settings.language));
    return { ...view, layers: view.layers.map(l => {
      const { name, rawName, missingName } = designerName(l.label.trim() || l.id, labels);
      return { ...l, label: name, rawName, missingName };
    }), instances: view.instances.map(i => ({ ...i, ...designerName(i.name.trim() || i.id, labels) })) };
  }
  const summary = computed(() => projection(face()));
  const instanceIds = computed(() => summary().instances.map(i => i.id));
  const selectedCards = computed(() => {
    const requested = selection();
    const ids = new Set(instanceIds());
    const kept = requested.filter(id => id === master || ids.has(id));
    if (kept.length === requested.length) return requested;
    return kept.length ? kept : [master];
  });
  // A reload or Undo can remove the selected cards outside a tree command.
  // Forget those keys so Redo cannot silently reselect a deleted batch.
  effect(() => {
    const kept = selectedCards();
    if (kept === selection()) return;
    let stale = false;
    queueMicrotask(() => { if (!stale && kept === selectedCards()) selection.set(kept); });
    return () => { stale = true; };
  });
  const card = () => selectedCards()[0] ?? master;
  const selectedLayer = () => summary().layers.find(l => selected().includes(l.id));
  const settings = () => shell.store.state().settings;
  const spacing = (): 0 | 2.5 | 5 | 10 => {
    const n = settings().cdeDotGridSpacingMm;
    return n === 2.5 || n === 5 || n === 10 ? n : 0;
  };
  let handle: OcTransposedGridHandle | undefined;
  let review: OcTransposedGridHandle | undefined;
  const table = computed(() => { doc.info(); return doc.field('dataTable', true); });
  const selectedRows = computed(() => selectedFields(table()));
  const additional = signal<AdditionalFieldPort | null>(null);
  const otherFace = computed(() => projection(face() === 'front' ? 'back' : 'front'));
  const allLayers = () => [...summary().layers, ...otherFace().layers];
  const create = () => OpenCardNative.createGrid(ws, doc.id, JSON.stringify(selectedRows()), 260);
  const grid = () => {
    const rev = doc.info()!.rev;
    if (handle && handle.revision() !== rev) { handle.dispose(); handle = undefined; }
    return handle ??= create();
  };
  let closed = false;
  cleanup(() => { closed = true; handle?.dispose(); review?.dispose(); });
  function commit(h: OcTransposedGridHandle) {
    OpenCardNative.commitGrid(ws, h);
    doc.refresh();
  }
  function edit(action: object) {
    ws.designEdit(doc.id, doc.info()!.rev, JSON.stringify({ face: face(), ...action }));
    doc.refresh();
  }
  async function dispatch(intent: DesignerIntent) {
    switch (intent.type) {
      case 'flip': face.set(intent.face); selected.set([]); return;
      case 'selectCard': selection.set(intent.keys ?? [intent.cardId]); return;
      case 'selectBlocks': selected.set(intent.ids); return;
      case 'export': shell.command('export'); return;
      case 'layer': {
        if (intent.action === 'paste') {
          const rev = doc.info()!.rev, side = face();
          const payload = await Clipboard.readText();
          if (!payload || closed || rev !== doc.info()!.rev || side !== face()) return;
          ws.setLayerClipboardText(payload);
        }
        edit(intent);
        if (intent.action === 'copy') await Clipboard.writeText(ws.layerClipboardText());
        if (intent.action === 'delete') selected.set([]);
        return;
      }
      case 'addInstance':
      case 'instance': {
        const old = instanceIds();
        const keys = selectedCards();
        edit(intent);
        if (intent.type === 'instance' && intent.action === 'delete') {
          selection.set(afterDeletion(old, keys, intent.ids ?? [intent.id]));
        } else {
          const existing = new Set(old);
          selection.set(instanceIds().filter(id => !existing.has(id)));
        }
        return;
      }
      case 'moveInstances':
        edit(intent);
        selection.set(intent.ids);
        return;
      case 'rename':
      case 'extends': {
        const h = grid();
        if (intent.type === 'extends') h.setCombination(intent.id, JSON.stringify(intent.parents));
        else if (intent.target === 'block') h.renameBlock(intent.id, intent.name);
        else h.renameInstance(intent.id, intent.name);
        return commit(h);
      }
      case 'navigateIssue': {
        const cell = summary().issues.find(i => i.id === intent.id)?.cell;
        if (cell) { selection.set([cell.cardId]); selected.set([cell.blockId]); }
        return;
      }
      default:
        edit(intent);
        return;
    }
  }
  const cell = (c: CellAddress): Cell => JSON.parse(grid().cellProjection(c.cardId, c.blockId, c.fieldKey));
  const text = (target: CellAddress) => String(cell(target).value ?? '');
  function richLayout(target: CellAddress) {
    const s = summary();
    const read = (id: string, key: string) => s.fields[id]?.includes(key)
      ? text({ cardId: target.cardId, blockId: id, fieldKey: key }) : '';
    const chain: string[] = [];
    // The table can open a block on the opposite face. Follow its actual container chain.
    for (let id = target.blockId; id && !chain.includes(id); id = s.parents[id]) chain.push(id);
    let { widthMm, heightMm } = s;
    for (const id of chain.reverse()) {
      widthMm = OpenCardNative.resolveLength(read(id, 'width'), widthMm, widthMm);
      heightMm = OpenCardNative.resolveLength(read(id, 'height'), heightMm, heightMm);
    }
    const field = (key: string) => read(target.blockId, key);
    const fontSizeMm = OpenCardNative.resolveLength(field('fontSize'), heightMm, 3.5);
    return { widthMm, heightMm, fontSizeMm, fontFamily: field('fontFamily'), fontWeight: field('fontWeight') || 'normal',
      color: field('color') || '#000000', lineHeightMm: OpenCardNative.resolveLength(field('lineHeight'), fontSizeMm, fontSizeMm * 1.5) };
  }
  function update(target: CellAddress, value?: unknown) {
    const h = grid();
    const { cardId, blockId, fieldKey } = target;
    if (value === undefined) h.reset(cardId, blockId, fieldKey);
    else h.edit(cardId, blockId, fieldKey, JSON.stringify(value));
    commit(h);
  }
  const rows = computed(() => {
    const raw: Row[] = JSON.parse(grid().rows());
    const layers = new Map(allLayers().map(l => [l.id, l]));
    return raw.map((r): GridRow => {
      if (r.kind === 'faceHeader') return { kind: 'face-header', face: r.faceId, label: t('cardDesigner.info.' + r.faceId) };
      const { blockId, fieldKey } = r;
      const layer = layers.get(blockId);
      if (r.kind === 'blockHeader') return { kind: 'block-header', blockId, label: layer?.label ?? blockId };
      const d = definitionsFor(layer).find(f => f.key === fieldKey);
      const kind = d?.fieldType;
      const control: GridField['control'] = d?.options?.length ? 'enum'
        : kind === 'imageSource' || kind === 'filePath' || kind === 'customBlockSource' ? 'resource'
        : kind === 'number' || kind === 'boolean' || kind === 'color' || kind === 'richText' ? kind : 'string';
      return { kind: 'field-row', blockId, fieldKey, label: d?.title ?? fieldTitle(fieldKey), control, multiline: r.multiline,
        custom: !!layer?.additionalFieldDefinition?.[fieldKey],
        options: d?.options?.map(value => ({ value, label: d.optionLabels?.[value] ?? optionTitle(fieldKey, value) })) };
    });
  });
  const columns = computed(() => {
    const list: GridColumn[] = JSON.parse(grid().columns());
    const exported = new Set(workbookIds(table(), instanceIds()));
    const cards = new Map(summary().instances.map(i => [i.id, i]));
    return list.map(c => {
      const instance = cards.get(c.cardId);
      return { ...c, excludeFromExport: c.cardId !== master && !exported.has(c.cardId), renameValue: instance?.rawName,
        label: c.cardId === master ? t('cardDesigner.dataTable.blueprint') : instance?.name ?? c.cardId };
    });
  });
  function fieldDialog(id: string, include: boolean, key?: string): AdditionalFieldPort {
    const layer = allLayers().find(l => l.id === id);
    const reserved = [...definitionsFor(layer).map(f => f.key), ...(summary().fields[id] ?? [])];
    return { mode: key ? 'edit' : 'create', reservedKeys: reserved.filter(k => k !== key),
      initialFieldKey: key, initialDefinition: key ? layer?.additionalFieldDefinition?.[key] : undefined,
      fieldTypes: DEFAULT_ADDITIONAL_FIELD_TYPES.map(({ value }) => ({ value, label: t('propertyEditor.fieldTypes.' + value) })),
      onSubmit: ({ fieldKey, definition }) => void shell.run(() => {
        const h = grid();
        h.setAdditionalFieldDefinition(id, fieldKey, JSON.stringify(definition));
        commit(h);
        if (include && !selectedRows()[id]?.includes(fieldKey)) {
          doc.set(['dataTable'], configureSelection(table(), { kind: 'block-header', blockId: id, label: id }, 'field:' + fieldKey));
        }
      }),
    };
  }
  const ports: CardDesignerPorts = {
    read: () => ({ ...summary(), cardId: card(), selectedCardKeys: selectedCards(), selected: selected() }),
    dispatch: intent => void shell.run(() => dispatch(intent)),
    viewport: view => <OcCardStage projectRoot={slot.project} workspace={ws} sessionId={doc.id}
      zoom={view.options.zoom} fitRequest={view.options.fitRequest} snapping={view.options.snapping} guides={view.options.guides}
      face={() => view.face} instanceId={() => view.cardId === master ? '' : view.cardId} selectedIds={() => [...view.selected]}
      revision={() => doc.info()!.rev} interactiveViewport={view.interactiveViewport} readOnlyDocument={view.readOnlyDocument}
      onSelectionChange={ids => view.onSelect(ids)}
      onMoveSelection={(id, x, y) => void shell.run(() =>
        edit({ action: 'move', ids: view.selected.includes(id) ? view.selected : [id], x, y }))}
      onResizeSelection={(id, edge, x, y, modifiers) => void shell.run(() =>
        edit({ action: 'resize', ids: [id], edge, x, y, ...modifiers }))}
      onRotateSelection={(id, delta) => void shell.run(() => edit({ action: 'rotate', ids: [id], delta }))}
      onCameraChange={cam => view.onZoom(cam.zoom)} />,
    grid: {
      rows, columns,
      columnAction: ({ cardId: id }, action, name) => void shell.run(() => {
        if (id === master) return action === 'duplicate' ? dispatch({ type: 'addInstance' }) : undefined;
        if (action === 'exclude') return doc.set(['dataTable'], toggleWorkbookColumn(table(), instanceIds(), id));
        if (action === 'rename') return name ? dispatch({ type: 'rename', target: 'instance', id, name }) : undefined;
        const keys = selectedCards();
        return dispatch({ type: 'instance', id, action, ids: keys.length > 1 ? keys : [id] });
      }),
      rowChoices(row) {
        const configured = selectedRows();
        if (row.kind === 'face-header') {
          const side = row.face === face() ? summary() : otherFace();
          const hidden = new Set<string>();
          return side.layers.flatMap(layer => {
            const nested = !!layer.parentId && hidden.has(layer.parentId);
            if (layer.packaged || nested) hidden.add(layer.id);
            return nested ? [] : [{ key: layer.id, label: layer.label, active: Object.hasOwn(configured, layer.id) }];
          });
        }
        if (row.kind !== 'block-header') return [];
        const layer = allLayers().find(l => l.id === row.blockId);
        return definitionsFor(layer)
          .filter(f => f.key !== 'name' && !f.hidden && !f.readonly && !isNonOverridableFieldKey(f.key) && f.fieldType !== 'object')
          .map(f => ({ key: 'field:' + f.key, label: f.title, category: categoryTitle(f.category),
            active: configured[row.blockId]?.includes(f.key) }));
      },
      configureRow: (row, key) => void shell.run(() => {
        if (row.kind === 'block-header' && key === 'create') { additional.set(fieldDialog(row.blockId, true)); return; }
        if (row.kind === 'field-row' && key === 'edit') { additional.set(fieldDialog(row.blockId, false, row.fieldKey)); return; }
        doc.set(['dataTable'], configureSelection(table(), row, key));
      }),
      clearCell: c => void shell.run(() => update(c, null)),
      pickResource: c => void shell.run(async () => {
        const path = await FileDialog.openFile({ directory: slot.project });
        if (path) update(c, relativeWorkspacePath(slot.project, path) ?? path);
      }),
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
          if (path && !closed) {
            const exporting = create();
            try { await exporting.exportCardWorkbook(path); } finally { exporting.dispose(); }
            if (settings().openCdeWorkbookAfterExport) await ws.openPath(path);
          }
        }
      }),
    },
    inspector() {
      const layer = selectedLayer();
      if (!layer) {
        const keys = ['name', 'notes', 'width', 'height'];
        const fields: CardFieldProjection[] = getFieldDefinitions('card-document').filter(d => keys.includes(d.key)).map(definition => {
          const value = doc.field(definition.key, true);
          return { definition, value, triState: value === undefined ? 'absent' : value === null ? 'explicit-null' : 'present',
            origin: value === undefined ? 'default' : 'overridden' };
        });
        return { recordType: 'card-document', recordKey: doc.id, title: summary().title, fields, testID: 'card-properties',
          onIntent: i => void shell.run(() => {
            if (i.type === 'set-value') doc.set([i.fieldKey], i.value);
            if (i.type === 'reset-value' || i.type === 'remove-field') doc.set([i.fieldKey], undefined);
          }) };
      }
      const keys = summary().fields[layer.id] ?? [];
      const definitions = definitionsFor(layer);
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
        richTextSlot: p => <View style={{ flex: 1, minHeight: 0 }}>
          <OcRichTextEditor testID="markup-editor" projectRoot={slot.project} source={p.value}
            {...richLayout(target(p.fieldKey))} onSave={p.onSave} onCancel={p.onCancel} />
        </View>,
        onIntent: i => void shell.run(async () => {
          if (i.type === 'jump-to-source') { selection.set([i.readAt.readOrigin]); return; }
          if (i.type === 'preview-value' || i.type === 'cancel-preview') return;
          const c = target('fieldKey' in i ? i.fieldKey : i.definition.key);
          if (i.type === 'set-value') update(c, i.value);
          else if (i.type === 'request-resource-picker') {
            const path = await FileDialog.openFile();
            if (path) update(c, relativeWorkspacePath(slot.project, path) ?? path);
          } else if (i.type === 'add-field') update(c, definitions.find(f => f.key === i.fieldKey)?.defaultValue ?? '');
          else if ('definition' in i) {
            const h = grid();
            h.setAdditionalFieldDefinition(layer.id, c.fieldKey, JSON.stringify(i.definition));
            commit(h);
          }
          else update(c);
        }),
      };
    },
    async prepareDialog(kind, blockId) {
      const s = summary();
      if (kind === 'dimensions') return { dimensions: { width: s.widthMm, height: s.heightMm,
        onApply({ width, height }) { doc.set(['width'], String(width)); doc.set(['height'], String(height)); } } };
      if (kind === 'combination') return { combination: { instances: s.instances,
        initialCards: instanceIds().filter(id => selectedCards().includes(id)),
        onSubmit(req) { const h = grid(); h.createCombinations(JSON.stringify(req.columns), req.excludeFromExport); commit(h); } } };
      if (kind === 'workbook') {
        const path = await FileDialog.openFile({ title: 'Import Excel workbook' });
        if (!path || closed) return null;
        review?.dispose();
        review = undefined;
        const staged = create();
        try {
          const { updatedCells, warnings, newInstances, blockRenames } = JSON.parse(await staged.importCardWorkbook(path));
          if (closed || s.rev !== doc.info()!.rev || review) return null;
          review = staged;
          return { workbook: { result: { updateCount: updatedCells, warnings, newInstances, blockRenames },
            onConfirm() {
              if (!closed && staged === review) commit(staged);
            } } };
        } finally { if (staged !== review) staged.dispose(); }
      }
      const id = blockId ?? selectedLayer()?.id;
      if (!id) return null;
      const keys = s.fields[id] ?? [];
      if (kind === 'additional') return { additional: fieldDialog(id, false) };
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
    {additional() && <AdditionalFieldDialog port={additional()!} onClose={() => additional.set(null)} />}
    <CardDesignEditor ports={ports} editText={summary().layers.some(l => l.type === 'text-block') ? openText : undefined}
      initialPreviewBackground={doc.view.previewBackground} onPreviewBackgroundChange={value => { doc.view.previewBackground = value; }}
      dotGridSpacingMm={spacing()} alignmentSnappingEnabledByDefault={settings().alignmentSnappingEnabledByDefault}
      structureTreeSelectionBehavior={settings().structureTreeSelectionBehavior}
      structureTreeScrollToSelection={settings().structureTreeScrollToSelection} dataTableFieldMenuMode={settings().dataTableFieldMenuMode}
      showSelectionPositionOnMove={settings().showSelectionPositionOnMove}
      showSelectionSizeOnResize={settings().showSelectionSizeOnResize} />
    {editing() && <OcDialog open size="xl" heightMode="fixed" height="workspace" scrollable={false} padded={false}
      title={t('propertyEditor.fields.content')} onRequestClose={() => editing.set(null)}>
      <View style={{ flex: 1, minHeight: 0 }}>
        <OcRichTextEditor testID="markup-editor" projectRoot={slot.project} source={text(editing()!)} {...richLayout(editing()!)}
          onCancel={() => editing.set(null)} onSave={value => void shell.run(() => { update(editing()!, value); editing.set(null); })} />
      </View>
    </OcDialog>}
  </View>;
}
