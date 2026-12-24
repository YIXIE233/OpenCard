import { signal } from 'nsh';
import type { OcWorkspaceSession } from 'opencard-native';
import { manifestCoordinate, normalizePackageManifest, parsePackageCoordinate, RESOURCE_PACKAGE_TYPE } from '../components/editors/PackageModel';
import type { PackageListEntry, ProjectPackageCatalog } from '../components/editors/PackageModel';
import { joinWorkspacePath as join } from '../features/workspace/workspacePaths';
import { publishAppOutput } from '../features/logging/appOutput';

export async function inspectPackage(ws: OcWorkspaceSession, archivePath: string): Promise<PackageListEntry> {
  const raw = archivePath.endsWith('.json') ? { manifest: JSON.parse(ws.readFile(archivePath)) }
    : JSON.parse(await ws.packInspect(archivePath));
  const manifest = normalizePackageManifest(raw.manifest);
  const coordinate = manifest && manifestCoordinate(manifest);
  if (!manifest || !coordinate) throw new Error('Invalid package manifest');
  return { archivePath, manifest, coordinate, fingerprint: raw.fingerprint ?? '' };
}

/** Project the Rust mount snapshot. Do not re-open archives to discover names or public resources. */
export function projectPackageCatalog(ws: Pick<OcWorkspaceSession, 'projectPackages'>) {
  const empty: ProjectPackageCatalog = { packages: [], unreadable: [] };
  const snapshot = signal(empty);
  let generation = 0;
  function clear() {
    ++generation;
    snapshot.set(empty);
  }
  async function reload(root: string, refresh: boolean) {
    if (!root) return clear();
    const owner = ++generation;
    try {
      const listing = await ws.projectPackages(refresh);
      if (owner !== generation) return;
      const unreadable = listing.unreadable.map(file => ({ archivePath: join(root, file.relative), reason: file.reason }));
      const packages: PackageListEntry[] = [];
      for (const file of listing.packages) {
        const archivePath = join(root, file.relative);
        const coordinate = parsePackageCoordinate(file.coordinate);
        const manifest = coordinate && normalizePackageManifest({
          ...coordinate, type: RESOURCE_PACKAGE_TYPE, title: file.title, cover: file.cover, public: file,
        });
        if (coordinate && manifest) packages.push({ archivePath, coordinate, manifest, fingerprint: file.fingerprint });
        else unreadable.push({ archivePath, reason: 'Invalid package manifest' });
      }
      snapshot.set({ packages, unreadable });
    } catch (error) {
      if (owner !== generation) return;
      clear();
      publishAppOutput({ severity: 'error', message: 'OC-E2005 ' + root + '/.opencard/packages: ' + String(error) });
    }
  }
  return { snapshot, reload, clear };
}
