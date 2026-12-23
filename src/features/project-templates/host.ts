import type {
  CreateProjectFromTemplateRequest,
  CreatedProject,
  ExportProjectTemplateRequest,
  ProjectTemplate,
  TemplateCatalogSnapshot,
  TemplateProjectInspection,
} from './projectTemplate';

/**
 * Host operations the shell implements (pickers, storage, Tauri/native IO).
 * Feature components never touch the filesystem or dialogs directly.
 */
export interface ProjectTemplateHost {
  packages?(): readonly { key: string; name: string }[];
  importResourcePackage?(): Promise<void>;
  loadCatalog(): Promise<TemplateCatalogSnapshot>;
  pickParentDirectory(title: string): Promise<string | null>;
  pickTemplatePackage(title: string): Promise<string | null>;
  importTemplate(sourcePath: string): Promise<ProjectTemplate>;
  createProject(request: CreateProjectFromTemplateRequest): Promise<CreatedProject>;
  deleteTemplate(template: ProjectTemplate): Promise<void>;
  inspectProject(sourcePath: string): Promise<TemplateProjectInspection>;
  pickExportPath(fileName: string, title: string): Promise<string | null>;
  exportTemplate(request: ExportProjectTemplateRequest): Promise<string>;
}

/** Failure sink: the shell shows the immediate notice and logs the detail. */
export type TemplateErrorHandler = (message: string, detail: string) => void;
