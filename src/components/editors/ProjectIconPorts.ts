import type {
  ProjectIconCatalogEntry, ProjectIconRegistrationRequest, ProjectIconRegistryDocument, ProjectIconSeries, ProjectIconSize,
} from './ProjectIconModel';

export type ProjectIconPickOptions = {
  title: string;
  fileTypeName: string;
  extensions: readonly string[];
  defaultPath?: string;
};
export type ProjectIconDirectoryEntry = { name: string; isFile: boolean };

export interface ProjectIconFilePort {
  pickFiles(options: ProjectIconPickOptions): Promise<readonly string[]>;
  pickFile(options: ProjectIconPickOptions): Promise<string | null>;
  pickDirectory(title: string): Promise<string | null>;
  readDirectory(path: string): Promise<readonly ProjectIconDirectoryEntry[]>;
  loadRasterDimensions(path: string): Promise<ProjectIconSize | null>;
  resolveAssetSrc(path: string): string;
}

// The native session owns the transaction: inspect sources, copy each unique
// sprite once, apply registry changes and publish the next projection together.
// Never transfer binary files or per-pixel data through QuickJS.
export interface ProjectIconRegistryPort {
  resolveAssetSrc(source: string): string;
  resolveProjectPath(relative: string): string;
  register(request: ProjectIconRegistrationRequest, append: boolean,
    progress: (completed: number, total: number) => void): Promise<ProjectIconNavigationToken>;
  confirmAndRemoveSeries(seriesKey: string): Promise<void>;
  catalogEntries(series: readonly ProjectIconSeries[]): readonly ProjectIconCatalogEntry[];
}

export interface ProjectIconRegistrySessionPort {
  readonly content: string;
  /** A directly opened icon-set.json has one fixed folder key and set-relative files. */
  readonly singleSet?: boolean;
  readRegistry?(): ProjectIconRegistryDocument | null;
  updateSeries?(series: readonly ProjectIconSeries[]): void;
  updateContent(text: string): void;
  save(): Promise<void>;
}

export type ProjectIconIssue = {
  id: string;
  type: string;
  severity: 'error';
  locationText: string;
  description: string;
  navigationToken: ProjectIconNavigationToken;
};

export type ProjectIconNavigationToken = {
  protocol: 'icon-registry';
  version: 1;
  target:
    | { kind: 'series-key'; seriesIndex: number; key: string }
    | { kind: 'icon-key'; seriesIndex: number; iconIndex: number; key: string };
};
