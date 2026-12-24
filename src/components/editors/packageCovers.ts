import { computed, effect, signal } from 'nsh';
import { coverMimeType } from './PackageModel';
import type { PackageArchiveProjection, PackageCoverLease, PackagePort } from './PackageModel';

const identity = (entry: PackageArchiveProjection) => entry.fingerprint || entry.archivePath;
const frame = () => signal<number | null>(null);

/** One image per distinct archive in the current listing. The inspector borrows the album's frame. */
export function packageCovers(files: () => readonly PackageArchiveProjection[], port: () => PackagePort | undefined) {
  const requests = computed(() => {
    const pending = new Map<string, { path: string; mime: string; value: ReturnType<typeof frame> }>();
    for (const entry of files()) {
      const path = entry.manifest?.cover ?? entry.coverPath;
      if (!path || entry.coverSrc !== undefined || pending.has(identity(entry))) continue;
      pending.set(identity(entry), { path: entry.archivePath, mime: coverMimeType(path), value: frame() });
    }
    return pending;
  });
  effect(() => {
    const api = port();
    if (!api?.readCover) return;
    const pending = requests();
    const leases: PackageCoverLease[] = [];
    let stale = false;
    // Decode serially: opening a large directory must not allocate every decoder's buffer at once.
    const read = async () => {
      for (const { path, mime, value } of pending.values()) {
        if (stale) return;
        const lease = await api.readCover!(path, mime).catch(() => null);
        if (!lease) continue;
        if (stale) { lease.dispose(); return; }
        leases.push(lease);
        value.set(lease.frame() || null);
      }
    };
    void read();
    return () => {
      stale = true;
      for (const lease of leases) lease.dispose();
    };
  });
  return (entry: PackageArchiveProjection) => entry.coverSrc !== undefined
    ? entry.coverSrc : requests().get(identity(entry))?.value() ?? null;
}
