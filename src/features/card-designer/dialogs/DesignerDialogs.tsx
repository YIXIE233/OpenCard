import type { DesignerDialogKind, DesignerDialogPorts } from './ports';
import { AdditionalFieldDialog } from './AdditionalFieldDialog';
import { CardCombinationDialog } from './CardCombinationDialog';
import { CardDimensionPresetPicker } from './CardDimensionPresetPicker';
import { DataTableWorkbookImportDialog } from './DataTableWorkbookImportDialog';
import { ExportCustomBlockDialog } from './ExportCustomBlockDialog';

export interface DesignerDialogsProps {
  active: DesignerDialogKind;
  ports: DesignerDialogPorts;
  onClose: () => void;
}

// Mounts exactly one designer dialog. The editor owns `active` and should
// only mount this component while a dialog is open; a missing port slice
// for the active kind renders nothing.
export function DesignerDialogs(props: DesignerDialogsProps) {
  switch (props.active) {
    case 'combination': {
      const port = props.ports.combination;
      return port ? <CardCombinationDialog port={port} onClose={props.onClose} /> : null;
    }
    case 'workbook': {
      const port = props.ports.workbook;
      return port ? <DataTableWorkbookImportDialog port={port} onClose={props.onClose} /> : null;
    }
    case 'customBlock': {
      const port = props.ports.customBlock;
      return port ? <ExportCustomBlockDialog port={port} onClose={props.onClose} /> : null;
    }
    case 'additional': {
      const port = props.ports.additional;
      return port ? <AdditionalFieldDialog port={port} onClose={props.onClose} /> : null;
    }
    case 'dimensions': {
      const port = props.ports.dimensions;
      return port ? <CardDimensionPresetPicker port={port} onClose={props.onClose} /> : null;
    }
  }
}
