import type {
  ExportFaces,
  ExportPaper,
  ExportProfile,
  ExportSelection,
  ExportWatermark,
} from './exportTypes';

/**
 * Narrow bridge between the TSX export studio and the native host.
 * TSX sends structured intents and renders narrow projections only;
 * the native host owns plan computation, rendering, PDF imposition,
 * progress events and every file write (including profiles as
 * .opencard/exports/<id>.json with one trailing LF).
 */
export interface ExportPlanIssue {
  code: string;
  path?: string;
  message?: string;
}

export interface ExportPlanSummary {
  /** Native plan entry count (images/objects) or imposed sheet count (PDF). */
  previewCount?: number;
  unavailable?: boolean;
  documentCount: number;
  cardCount: number;
  fileCount: number;
  pageCount: number;
  dpi: number;
  outputPath: string;
  samplePaths: readonly string[];
  issues: readonly ExportPlanIssue[];
}

export type ExportJobPhase =
  | 'queued' | 'rendering' | 'writing' | 'done' | 'failed' | 'cancelled';

export interface ExportJobProgress {
  jobId: string;
  phase: ExportJobPhase;
  current: number;
  total: number;
  currentPath?: string;
  message?: string;
}

interface ExportIntentBase {
  profileId: string;
  profileName: string;
  documents: readonly string[];
  selection: ExportSelection;
  output: ExportProfile['output'];
  errorPolicy: ExportProfile['errorPolicy'];
  watermark: ExportWatermark;
}

export interface ExportImagesIntent extends ExportIntentBase {
  kind: 'images';
  fileName: string;
  format: 'png' | 'jpeg';
  quality: number;
  dpi: number;
  faces: ExportFaces;
  /** null = each document's own bleed; a number is the mm override. */
  bleedMm: number | null;
}

export interface ExportObjectsIntent extends ExportIntentBase {
  kind: 'objects';
  fileName: string;
  format: 'png' | 'jpeg';
  quality: number;
  dpi: number;
  /** Objects always export both faces (front + back). */
  faces: 'both';
  /** Objects are trimmed finished goods: bleed is forced to 0 mm. */
  bleedOverrideMm: 0;
}

export interface ExportPdfIntent extends ExportIntentBase {
  kind: 'pdf';
  fileName: string;
  /** Imposed print PDF is fixed at 300 DPI. */
  dpi: 300;
  faces: ExportFaces;
  useAmount: boolean;
  paper: ExportPaper;
}

export type ExportIntent = ExportImagesIntent | ExportObjectsIntent | ExportPdfIntent;

export interface ExportPreviewPage {
  widthMm: number;
  heightMm: number;
  items: readonly {
    sessionId: string; instanceId?: string | null; face: 'front' | 'back';
    xMm: number; yMm: number; widthMm: number; heightMm: number;
  }[];
}

export interface ExportStudioPorts {
  previewPage?(intent: ExportIntent, index: number): Promise<ExportPreviewPage>;
  revealProfile?(id: string): void;
  /** Project document paths (projection for the documents field). */
  listDocuments(): Promise<readonly string[]>;
  /** Load every .opencard/exports/*.json profile (one per file). */
  listProfiles(): Promise<readonly ExportProfile[]>;
  /** Allocate the immutable file-stem id for a new profile. */
  createProfileId(): string;
  /** Write one profile file atomically (native owns the exact bytes). */
  saveProfile(profile: ExportProfile): Promise<void>;
  /** Delete the profile file for the given id. */
  deleteProfile(id: string): Promise<void>;
  /** Live plan for a draft intent; native computes counts and issues. */
  planPreview(intent: ExportIntent): Promise<ExportPlanSummary>;
  /** Start the native export of a frozen intent; resolves the job id. */
  startExport(intent: ExportIntent): Promise<string>;
  /** Cancel a running job; native cleans up partial outputs. */
  cancelExport(jobId: string): Promise<void>;
  /** Subscribe to latest-frame progress; returns the unsubscribe fn. */
  subscribeProgress(
    jobId: string,
    handler: (progress: ExportJobProgress) => void,
  ): () => void;
}
