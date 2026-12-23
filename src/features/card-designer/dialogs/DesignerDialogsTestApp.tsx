import { mount, signal, View } from 'nsh';
import { OcButton } from '../../../components/base/OcButton';
import { OcText } from '../../../components/base/OcText';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { DesignerDialogs } from './DesignerDialogs';
import type { DesignerDialogKind, DesignerDialogPorts } from './ports';

export function DesignerDialogsTestApp() {
  const active = signal<DesignerDialogKind | null>(null);
  const last = signal('');
  const record = (value: string) => last.set(value);
  const ports: DesignerDialogPorts = {
    combination: {
      instances: [
        { id: 'a', name: 'Alpha' },
        { id: 'b', name: 'Beta' },
        { id: 'c', name: 'Gamma' },
        { id: 'd', name: 'Delta', extends: ['a', 'b'] },
      ],
      initialCards: ['a'],
      onSubmit: (request) => record(JSON.stringify(request)),
    },
    workbook: {
      result: {
        updateCount: 3,
        blockRenames: [{ blockId: 'block-1', previousName: '旧块', nextName: '新块' }],
        newInstances: [{ id: 'n1', name: '新卡' }],
        warnings: ['注意：存在空单元格。'],
      },
      onConfirm: () => record('confirmed'),
    },
    customBlock: {
      fields: [
        { key: 'alpha', title: 'Alpha' },
        { key: 'beta', title: 'Beta' },
      ],
      onSubmit: (request) => record(request.fieldKeys.join(',')),
    },
    additional: {
      mode: 'create',
      fieldTypes: [
        { value: 'string', label: '文本' },
        { value: 'number', label: '数字' },
      ],
      reservedKeys: ['id', 'name'],
      onSubmit: (request) => record(`${request.fieldKey}:${request.definition.fieldType}`),
    },
    dimensions: {
      width: 63,
      height: 88,
      onApply: (request) => record(`${request.width}x${request.height}:${request.presetId}`),
    },
  };
  const openKind = (kind: DesignerDialogKind) => () => active.set(kind);

  return (
    <ThemeProvider>
      <View style={{ padding: 16, flexDirection: 'column', gap: 8 }}>
        <OcButton label="Open combination" onPress={openKind('combination')} />
        <OcButton label="Open workbook" onPress={openKind('workbook')} />
        <OcButton label="Open custom block" onPress={openKind('customBlock')} />
        <OcButton label="Open additional" onPress={openKind('additional')} />
        <OcButton label="Open dimensions" onPress={openKind('dimensions')} />
        <OcText testID="last">{last()}</OcText>
        {active() ? (
          <DesignerDialogs active={active()!} ports={ports} onClose={() => active.set(null)} />
        ) : null}
      </View>
    </ThemeProvider>
  );
}

mount(DesignerDialogsTestApp);
