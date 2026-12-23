import { signal } from 'nsh';
import type { JSX } from 'nsh';
import type { OcViewProps } from '../base/control';
import { ProjectFontRegistryWorkbench } from './ProjectFontRegistryWorkbench';
import type { ProjectFontLoadErrorRow } from './ProjectFontRegistryWorkbench';
import { buildFontRegistryRows, projectFontFileEntries } from './ProjectFontRegistryModel';
import { ProjectFontInspector } from './ProjectFontInspector';
import { ProjectFontSpecimen } from './ProjectFontSpecimen';
import type { FontSpecimenPort } from './FontSpecimenPort';
import type { FontFaceIdentity } from './FontSpecimenModel';
import type {
  ProjectFontComposition,
  ProjectFontFamily,
  ProjectFontRegistryIntent,
  ProjectFontRegistryDocument,
  ProjectFontSelection,
} from './ProjectFontRegistryModel';

export const PROJECT_FONT_PREVIEW_TEXT_DEFAULT = 'AaBbCc 0123';
export interface RegistrySpecimenPort {
  specimen: FontSpecimenPort;
  resolveFace(source: string): FontFaceIdentity | null;
}
export interface ProjectFontRegistryEditorProps extends OcViewProps {
  document: ProjectFontRegistryDocument;
  preview?: RegistrySpecimenPort;
  error?: string;
  loadErrors?: readonly ProjectFontLoadErrorRow[];
  busy?: boolean;
  renderSpecimen?: (selection: ProjectFontSelection | null, sample: string, size: number) => JSX.Element;
  renderInspector?: (selection: ProjectFontSelection | null) => JSX.Element;
  onRegisterFamily?: () => void;
  onConfigureFamily?: (key: string) => void;
  onRemoveFamily?: (key: string) => void;
  onAddComposition?: () => void;
  onConfigureComposition?: (key: string) => void;
  onRemoveComposition?: (key: string) => void;
  onIntent?: (intent: ProjectFontRegistryIntent) => void;
}
export function ProjectFontRegistryEditor(props: ProjectFontRegistryEditorProps) {
  const selectedKind = signal<'family' | 'composition'>('family');
  const selectedKey = signal('');
  const previewText = signal(PROJECT_FONT_PREVIEW_TEXT_DEFAULT);
  const previewSize = signal(48);
  const families = () => props.document.families ?? [];
  const compositions = () => props.document.compositions ?? [];
  const selection = (): ProjectFontSelection | null => {
    if ((selectedKind() === 'composition' && compositions().length > 0) || families().length === 0) {
      const found = compositions().find(item => item.key === selectedKey());
      const composition = found ?? compositions()[0];
      return composition ? { kind: 'composition', key: composition.key, composition } : null;
    }
    const found = families().find(item => item.key === selectedKey());
    const family = found ?? families()[0];
    return family ? { kind: 'family', key: family.key, family } : null;
  };
  const rows = () => buildFontRegistryRows(props.document);
  const emit = (intent: ProjectFontRegistryIntent) =>
    props.onIntent?.(intent);
  const current = () => selection();
  const inspect = (item: ProjectFontSelection | null) => {
    if (props.renderInspector) return props.renderInspector(item);
    if (!item) return null;
    const available = families().map(f => ({ key: f.key, name: f.name, faces: projectFontFileEntries(f) }));
    return <ProjectFontInspector families={available}
      family={item.kind === 'family' ? available.find(f => f.key === item.key) : null}
      composition={item.kind === 'composition' ? item.composition : null} />;
  };
  const preview = (item: ProjectFontSelection | null) => {
    if (props.renderSpecimen) return props.renderSpecimen(item, previewText(), previewSize());
    const port = props.preview;
    if (!item || !port) return null;
    const sources = item.kind === 'family' ? [item.family] : item.composition.members.flatMap(member =>
      families().filter(family => family.key === member.fontKey));
    const faces = sources.flatMap(projectFontFileEntries).flatMap(file => {
      const identity = port.resolveFace(file.source);
      return identity ? [{ file, identity }] : [];
    });
    return <ProjectFontSpecimen faces={faces} sample={previewText()} baseSizePx={previewSize()} specimen={port.specimen} />;
  };
  return (
    <ProjectFontRegistryWorkbench
      testID={props.testID}
      style={props.style}
      families={rows().families}
      compositions={rows().compositions}
      selectedKind={current()?.kind}
      selectedKey={current()?.key ?? ''}
      error={props.error}
      loadErrors={props.loadErrors}
      busy={props.busy}
      previewText={previewText()}
      previewSize={previewSize()}
      specimen={preview(current())}
      inspector={inspect(current())}
      onSelect={(kind, key) => { selectedKind.set(kind); selectedKey.set(key); }}
      onAddFamily={() => { props.onRegisterFamily?.(); emit({ type: 'register-family' }); }}
      onAddComposition={() => {
        props.onAddComposition?.(); emit({ type: 'add-composition' });
      }}
      onConfigureFamily={key => {
        props.onConfigureFamily?.(key); emit({ type: 'configure-family', key });
      }}
      onConfigureComposition={key => {
        props.onConfigureComposition?.(key); emit({ type: 'configure-composition', key });
      }}
      onRemoveFamily={key => {
        props.onRemoveFamily?.(key); emit({ type: 'remove-family', key });
      }}
      onRemoveComposition={key => {
        props.onRemoveComposition?.(key); emit({ type: 'remove-composition', key });
      }}
      onPreviewTextChange={previewText.set}
      onPreviewSizeChange={previewSize.set}
    />
  );
}
export type { ProjectFontComposition, ProjectFontFamily };
