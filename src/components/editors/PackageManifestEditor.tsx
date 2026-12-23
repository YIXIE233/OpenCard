import { Scroll, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { PackageManifestContent } from './PackageManifestContent';
import { packageFileName } from './PackageModel';
import type {
  PackageArchiveProjection, PackageManifestIntent, PackagePort,
} from './PackageModel';

export interface PackageManifestEditorProps {
  path: string;
  archive?: PackageArchiveProjection | null;
  port?: PackagePort;
  onIntent?: (intent: PackageManifestIntent) => void;
  onCoordinateChange?: (coordinateText: string) => void;
}

export interface PackageManifestPresentation { title: string; description: string }

/** Editor presentation derived from the path and the resolved coordinate. */
export function packageManifestPresentation(
  path: string, coordinateText?: string,
): PackageManifestPresentation {
  return {
    title: packageFileName(path),
    description: coordinateText?.trim() ? coordinateText : t('packageManifest.description'),
  };
}

export function PackageManifestEditor(props: PackageManifestEditorProps) {
  return <Scroll style={{ flex: 1 }}>
    <View style={{ padding: 16, gap: 12 }}>
      <PackageManifestContent path={props.path} archive={props.archive} port={props.port}
        onIntent={props.onIntent} onCoordinateChange={props.onCoordinateChange} />
    </View>
  </Scroll>;
}
