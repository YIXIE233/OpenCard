import { t } from '../../foundation/i18n';
import type { OcActionDefinition, OcActionMenuEntry } from '../../components/standard/actionTypes';
import { getFieldDefinitions, optionTitle } from '../card-properties/fieldDefinitions';
import type { BasePropertyFieldType } from '../card-properties/types';
import type { LayerSummary } from './designerPorts';
import { BLUEPRINT_CARD_ID } from './gridModel';
import type { GridChoice, GridColumn, GridField, GridRow } from './gridModel';

const msg = (id: string) => t('cardDesigner.dataTable.' + id);

const fieldIcons: Record<BasePropertyFieldType | GridField['control'], string> = {
  string: 'mdiFormatText', richText: 'mdiFormatTextVariantOutline', filePath: 'mdiFileOutline', imageSource: 'mdiImageOutline',
  fontFamily: 'mdiFormatFont', customBlockSource: 'mdiToyBrickOutline', anchorPosition: 'mdiCompassOutline',
  alignPosition: 'mdiFormatListBulletedSquare', verticalAlignPosition: 'mdiLayersOutline', flowDirection: 'mdiArrowRight',
  number: 'mdiNumeric', boolean: 'mdiToggleSwitchOutline', color: 'mdiPaletteOutline', object: 'mdiCodeBraces',
  enum: 'mdiFormatText', binding: 'mdiFormatText', resource: 'mdiFileOutline',
};

export function schemaRows(rows: readonly GridRow[], layers: readonly LayerSummary[]): GridRow[] {
  const types = new Map(layers.map(l => [l.id, l.type]));
  const defs = new Map<string, ReturnType<typeof getFieldDefinitions>>();
  return rows.map((row): GridRow => {
    if (row.kind === 'face-header') return row;
    const type = types.get(row.blockId);
    if (row.kind === 'block-header') return { ...row, blockType: type ?? row.blockType };
    if (type && !defs.has(type)) defs.set(type, getFieldDefinitions(type));
    const d = type && defs.get(type)?.find(f => f.key === row.fieldKey);
    const icon = row.icon ?? d?.icon ?? fieldIcons[d ? d.fieldType.split('[')[0] as BasePropertyFieldType : row.control];
    if (!d || row.control !== 'string') return { ...row, icon };
    const control: GridField['control'] = d.options?.length ? 'enum'
      : ['imageSource', 'filePath', 'customBlockSource'].includes(d.fieldType) ? 'resource'
      : d.fieldType === 'number' || d.fieldType === 'boolean' || d.fieldType === 'color' || d.fieldType === 'richText'
        ? d.fieldType : row.control;
    return { ...row, control, icon, multiline: row.multiline ?? d.multiline,
      options: d.options?.map(value => ({ value, label: d.optionLabels?.[value] ?? optionTitle(d.key, value) })) };
  });
}

export function columnMenu(column: GridColumn): OcActionDefinition[] {
  if (column.cardId === BLUEPRINT_CARD_ID) return [{ key: 'duplicate', title: msg('duplicateBlueprint'), icon: 'mdiPlus' }];
  return [
    { key: 'rename', title: msg('renameInstance'), icon: 'mdiPencilOutline' },
    { key: 'duplicate', title: msg('duplicateInstance'), icon: 'mdiNumeric2BoxMultipleOutline' },
    { key: 'delete', title: msg('deleteInstance'), icon: 'mdiTrashCanOutline', iconTone: 'danger' },
  ];
}

export function columnCommands(column: GridColumn): OcActionMenuEntry[] {
  const actions: OcActionMenuEntry[] = [];
  for (const action of columnMenu(column)) {
    if (action.key === 'delete') actions.push({ type: 'divider', key: 'column-danger-divider' });
    actions.push(action);
  }
  return actions;
}

export function rowMenu(row: GridRow, choices: readonly GridChoice[], mode = 'category'): OcActionDefinition[] {
  const items: OcActionDefinition[] = [], categories = new Map<string, OcActionDefinition[]>();
  for (const { key, label, category, active } of choices) {
    if (active) continue;
    const item = { key: 'choice:' + key, title: label };
    if (mode === 'expanded' || !category) { items.push(item); continue; }
    if (!categories.has(category)) {
      const children: OcActionDefinition[] = [];
      items.push({ key: 'category:' + category, title: category, children });
      categories.set(category, children);
    }
    categories.get(category)!.push(item);
  }
  if (row.kind === 'block-header') items.push({ key: 'create', title: msg('createField'), icon: 'mdiPlus' });
  if (row.kind === 'field-row' && row.custom) items.push({ key: 'edit', title: msg('editFieldDefinition'), icon: 'mdiPencilOutline' });
  if (row.kind !== 'face-header') items.push({ key: 'remove', icon: 'mdiClose',
    title: msg(row.kind === 'field-row' ? 'stopEditingField' : 'stopEditingBlock') });
  return items;
}
