import { t } from '../../foundation/i18n';
import type { OcActionDefinition } from '../../components/standard/actionTypes';
import { getFieldDefinitions, optionTitle } from '../card-properties/fieldDefinitions';
import type { LayerSummary } from './designerPorts';
import { BLUEPRINT_CARD_ID } from './gridModel';
import type { GridChoice, GridColumn, GridField, GridRow } from './gridModel';

const msg = (id: string) => t('cardDesigner.dataTable.' + id);

export function schemaRows(rows: readonly GridRow[], layers: readonly LayerSummary[]): GridRow[] {
  const types = new Map(layers.map(l => [l.id, l.type]));
  const defs = new Map<string, ReturnType<typeof getFieldDefinitions>>();
  return rows.map((row): GridRow => {
    if (row.kind !== 'field-row' || row.control !== 'string') return row;
    const type = types.get(row.blockId);
    if (!type) return row;
    if (!defs.has(type)) defs.set(type, getFieldDefinitions(type));
    const d = defs.get(type)?.find(f => f.key === row.fieldKey);
    if (!d) return row;
    const control: GridField['control'] = d.options?.length ? 'enum'
      : ['imageSource', 'filePath', 'customBlockSource'].includes(d.fieldType) ? 'resource'
      : d.fieldType === 'number' || d.fieldType === 'boolean' || d.fieldType === 'color' || d.fieldType === 'richText'
        ? d.fieldType : row.control;
    return { ...row, control, options: d.options?.map(value => ({ value, label: d.optionLabels?.[value] ?? optionTitle(d.key, value) })) };
  });
}

export function columnMenu(column: GridColumn): OcActionDefinition[] {
  const master = column.cardId === BLUEPRINT_CARD_ID;
  return [
    { key: 'rename', title: msg('renameInstance'), icon: 'mdiPencilOutline', disabled: master },
    { key: 'duplicate', title: msg(master ? 'duplicateBlueprint' : 'duplicateInstance'), icon: 'mdiContentCopy' },
    { key: 'exclude', title: msg(column.excludeFromExport ? 'includeInstanceInExport' : 'excludeInstanceFromExport'),
      disabled: master, icon: 'mdiFileExcelOutline' },
    { key: 'delete', title: msg('deleteInstance'), icon: 'mdiTrashCanOutline', disabled: master },
  ];
}

export function rowMenu(row: GridRow, choices: readonly GridChoice[], mode = 'category'): OcActionDefinition[] {
  const items: OcActionDefinition[] = [], categories = new Map<string, OcActionDefinition[]>();
  for (const { key, label, category, active } of choices) {
    const item = { key: 'choice:' + key, title: label, active, icon: active ? 'mdiCheck' : undefined };
    if (mode === 'expanded' || !category) { items.push(item); continue; }
    if (!categories.has(category)) {
      const children: OcActionDefinition[] = [];
      items.push({ key: 'category:' + category, title: category, children });
      categories.set(category, children);
    }
    categories.get(category)!.push(item);
  }
  if (row.kind === 'block-header') items.push({ key: 'create', title: msg('createField'), icon: 'mdiPlus' });
  if (row.kind === 'field-row' && row.custom) items.push({ key: 'edit', title: msg('editFieldDefinition'), icon: 'mdiPencil' });
  if (row.kind !== 'face-header') items.push({ key: 'remove', icon: 'mdiMinus',
    title: msg(row.kind === 'field-row' ? 'stopEditingField' : 'stopEditingBlock') });
  return items;
}
