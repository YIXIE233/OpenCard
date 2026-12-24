import { host, mount, signal, View } from 'nsh';
import { OcButton } from '../base/OcButton';
import { OcText } from '../base/OcText';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { GitignoreEditor } from './GitignoreEditor';
import { PackageBuilderDialog } from './PackageBuilderDialog';
import { PackageManagerEditor } from './PackageManagerEditor';
import {
  formatGitignoreRule, joinGitignoreLines, splitGitignoreLines,
} from './GitignoreModel';
import type {
  PackageBuildCandidate, PackageListEntry, PackagePort, UnreadablePackage,
} from './PackageModel';

const MANIFEST_A = {
  type: 'opencard-resource-package' as const, author: 'acme', name: 'demo',
  version: '1.2.0', title: 'Demo',
  public: {
    fonts: [{ key: 'demo-font', title: 'Demo Font' }],
    iconSeries: [{ key: 'demo-icons', title: 'Demo Icons', count: 3 }],
    blockCollections: [{ key: 'demo-blocks', title: 'Demo Blocks', count: 2 }],
  },
};
const PACKAGES: PackageListEntry[] = [
  {
    archivePath: 'C:/pkgs/a.ocpack', fingerprint: 'fp-1',
    coordinate: { author: 'acme', name: 'demo', version: '1.2.0' }, manifest: MANIFEST_A,
  },
  {
    archivePath: 'C:/pkgs/b.ocpack', fingerprint: 'fp-1',
    coordinate: { author: 'acme', name: 'demo', version: '1.2.0' },
    manifest: { ...MANIFEST_A, title: 'Demo B' },
  },
];
const BAD: UnreadablePackage[] = [{ archivePath: 'C:/pkgs/bad.ocpack', reason: 'corrupt header' }];
const CANDIDATES: PackageBuildCandidate[] = [
  { id: 'font-a', kind: 'font-family', label: 'Font A' },
  { id: 'comp-a', kind: 'font-composition', label: 'Composition A' },
  { id: 'icons-a', kind: 'icon-series', label: 'Icons A' },
  { id: 'blocks-a', kind: 'custom-block', label: 'Blocks A' },
  { id: 'img/a.png', kind: 'other-file', label: 'a.png', path: 'img/a.png' },
];

export function PackageEditorsTestApp() {
  const section = signal<'manager' | 'gitignore'>('manager');
  const builderOpen = signal(false);
  const intent = signal('');
  const remembered = signal('');
  const buildRequest = signal('');
  const built = signal('');
  const gitignore = signal('*.tmp\nnode_modules/\n!node_modules/keep.txt\n');
  let pickCalls = 0;
  const empty = host.params.empty === true;
  const probe = host.params.coverProbe === true;
  const packages = empty ? [] : !probe ? PACKAGES : PACKAGES.map(file => ({
    ...file, manifest: { ...file.manifest, cover: 'cover.svg' },
  }));
  let reads = 0;
  let releases = 0;
  let finish: (() => void) | undefined;
  const port: PackagePort = {
    async readCover() {
      ++reads;
      if (reads === 1) await new Promise<void>(resolve => { finish = resolve; });
      return { frame: () => 0, dispose() { intent.set('covers:' + reads + ':' + ++releases); } };
    },
    pickSavePath: async () => {
      pickCalls += 1;
      return pickCalls === 1 ? null : 'C:/out/demo.ocpack';
    },
    buildPackage: async (req, onProgress) => {
      onProgress?.({ done: 3, total: 4 });
      return { outputPath: req.outputPath, fingerprint: 'fp-built' };
    },
  };
  const applyGitignore = (next: string) => gitignore.set(next);
  return <ThemeProvider>
    <View style={{ padding: 16, gap: 12, width: 1000, height: 720 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <OcButton label="show-manager" onPress={() => section.set('manager')} />
        <OcButton label="show-gitignore" onPress={() => section.set('gitignore')} />
        <OcButton label="open-builder" onPress={() => builderOpen.set(true)} />
        {probe && <OcButton label="finish-cover" onPress={() => finish?.()} />}
      </View>
      <OcText testID="intent">{intent()}</OcText>
      <OcText testID="remembered">{remembered()}</OcText>
      <OcText testID="build-request">{buildRequest()}</OcText>
      <OcText testID="built">{built()}</OcText>
      {section() === 'manager'
        ? <PackageManagerEditor packages={packages} unreadable={empty ? [] : BAD} port={port}
          onIntent={i => intent.set(i.kind === 'add-package' ? 'add-package'
            : `${i.kind}:${i.path}`)}
          onManifestIntent={i => intent.set(`copy:${i.text}`)} />
        : <GitignoreEditor content={gitignore()}
          onIntent={i => {
            const lines = splitGitignoreLines(gitignore());
            if (i.kind === 'update-content') { applyGitignore(i.content); intent.set('update-content'); }
            else if (i.kind === 'add-rule') {
              applyGitignore(joinGitignoreLines([...lines, i.pattern]));
              intent.set(`add-rule:${i.pattern}`);
            } else if (i.kind === 'set-rule') {
              lines[i.line] = formatGitignoreRule(i.rule);
              applyGitignore(joinGitignoreLines(lines));
              intent.set(`set-rule:${i.line}`);
            } else {
              applyGitignore(joinGitignoreLines(lines.filter((_, n) => n !== i.line)));
              intent.set(`remove-rule:${i.line}`);
            }
          }} />}
      <PackageBuilderDialog open={builderOpen()} candidates={CANDIDATES}
        initial={{
          name: 'demo', title: 'Demo', author: 'acme', version: '1.0.0',
          selectedIds: ['font-a', 'comp-a', 'icons-a'],
        }}
        port={port}
        onClose={() => builderOpen.set(false)}
        onRemember={c => remembered.set(`remembered:${c.selectedIds.join(',')}`)}
        onBuildRequest={r => buildRequest.set(`build:${r.outputPath}:${r.author}/${r.name}@${r.version}`)}
        onBuilt={r => built.set(`built:${r.fingerprint}`)} />
    </View>
  </ThemeProvider>;
}
mount(PackageEditorsTestApp);
