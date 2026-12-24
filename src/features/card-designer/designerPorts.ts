import type { JSX } from 'nsh';
import type { OcNodeMoveEvent } from '../../components/standard/ocNode';
import type { CardBlockType, CardPropertiesProps } from '../card-properties/types';
import type { DesignerDialogKind, DesignerDialogPorts } from './dialogs/ports';
import type { CardFace, CellAddress, GridPorts } from './gridModel';

export interface InstanceSummary {
  readonly id: string;
  readonly name: string;
  readonly rawName?: string;
  readonly missingName?: boolean;
  readonly amount: number;
  readonly excludeFromExport?: boolean;
  readonly extends?: readonly string[];
}

export interface LayerSummary {
  readonly id: string;
  readonly rawName?: string;
  readonly missingName?: boolean;
  readonly parentId?: string;
  readonly label: string;
  readonly type: CardBlockType;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly packaged?: boolean;
  readonly source?: string;
  readonly change?: 'added' | 'removed' | 'changed';
}

export interface DesignerIssue {
  readonly id: string;
  readonly message: string;
  readonly severity: 'error' | 'warning';
  readonly cell?: CellAddress;
  readonly characterOffset?: number;
}

export interface RevisionPair {
  readonly before: string;
  readonly after: string;
  readonly fields?: readonly { label: string; before?: string; after?: string }[];
}

// Summary of one active face. No blocks, raw JSON, text runs or cell matrix cross this boundary.
export interface DesignerProjection {
  readonly rev: string;
  readonly title: string;
  readonly fileName?: string;
  readonly version?: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly face: CardFace;
  readonly cardId: string;
  readonly selectedCardKeys?: readonly string[];
  readonly instances: readonly InstanceSummary[];
  readonly layers: readonly LayerSummary[];
  readonly selected: readonly string[];
  readonly issues: readonly DesignerIssue[];
  readonly comparison?: RevisionPair;
  readonly readonly?: boolean;
}

export type LayerOperation = 'visibility' | 'lock' | 'package' | 'duplicate' | 'delete' | 'copy' | 'paste'
  | 'bring-forward' | 'send-backward' | 'fill-parent' | 'center' | 'inset' | 'outset' | 'fill-cross-axis' | 'center-cross-axis';

export type DesignerIntent =
  | { type: 'flip'; face: CardFace; durationMs: number }
  | { type: 'selectCard'; cardId: string; keys?: readonly string[] }
  | { type: 'addInstance'; parents?: readonly string[] }
  | { type: 'export' }
  | { type: 'instance'; id: string; ids?: readonly string[]; action: 'duplicate' | 'delete' }
  | { type: 'moveInstances'; ids: readonly string[]; before: string | null }
  | { type: 'inherit'; changes: readonly { id: string; parents: readonly string[] }[] }
  | { type: 'amount'; id: string; amount: number }
  | { type: 'excludeFromExport'; id: string; ids?: readonly string[]; exclude: boolean }
  | { type: 'extends'; id: string; parents: readonly string[] }
  | { type: 'rename'; target: 'instance' | 'block'; id: string; name: string }
  | { type: 'addBlock'; blockType: CardBlockType; parentId?: string }
  | { type: 'selectBlocks'; ids: readonly string[] }
  | { type: 'layer'; ids: readonly string[]; action: LayerOperation }
  | { type: 'moveBlocks'; move: OcNodeMoveEvent }
  | { type: 'navigateIssue'; id: string };

export interface ViewportOptions {
  readonly zoom: number;
  readonly fitRequest: number;
  readonly grid: boolean;
  readonly guides: boolean;
  readonly snapping: boolean;
  readonly slotFrames: boolean;
  readonly background: 'checker' | 'white' | 'black';
}

export interface ViewportSlotProps {
  readonly side: 'current' | 'before' | 'after';
  readonly revision: string;
  readonly face: CardFace;
  readonly cardId: string;
  readonly selected: readonly string[];
  readonly readonly: boolean;
  readonly options: ViewportOptions;
  readonly miniature?: boolean;
  readonly interactiveViewport?: boolean;
  readonly readOnlyDocument?: boolean;
  onZoom(zoom: number): void;
  onSelect(ids: readonly string[]): void;
  onStatus(message: string): void;
}
export type ViewportSlot = (props: ViewportSlotProps) => JSX.Element;

export type DialogOpener = (kind: DesignerDialogKind, blockId?: string) => void;
export interface CardDesignerPorts {
  read(): DesignerProjection;
  // Host adapter attaches session epoch, base revision and sequence; queues against its last Ack.
  dispatch(intent: DesignerIntent): void;
  grid: GridPorts;
  inspector(): CardPropertiesProps;
  viewport: ViewportSlot;
  // Workbook review is only opened once the native file picker and validation have completed.
  prepareDialog(kind: DesignerDialogKind, blockId?: string): DesignerDialogPorts | null | Promise<DesignerDialogPorts | null>;
}

export interface DesignerApi {
  revealCell(cell: CellAddress, characterOffset?: number): void;
  shortcut(scope: 'canvas' | 'instance-tree' | 'structure-tree', key: string, mod?: boolean, shift?: boolean): boolean;
}

export interface CardDesignEditorProps {
  initialPreviewBackground?: ViewportOptions['background'];
  onPreviewBackgroundChange?(background: ViewportOptions['background']): void;
  editText?: () => void;
  ports: CardDesignerPorts;
  registerApi?: (api: DesignerApi | null) => void;
  dotGridSpacingMm?: 0 | 2.5 | 5 | 10;
  alignmentSnappingEnabledByDefault?: boolean;
  structureTreeScrollToSelection?: boolean;
  structureTreeSelectionBehavior?: 'none' | 'expand' | 'expand-exclusive';
  showSelectionPositionOnMove?: boolean;
  showSelectionSizeOnResize?: boolean;
  interactiveViewport?: boolean;
  readOnlyDocument?: boolean;
  dataTableFieldMenuMode?: 'category' | 'expanded';
}
