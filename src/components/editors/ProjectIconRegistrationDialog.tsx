import { cleanup, Image, signal, View } from 'nsh';
import type { JSX } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcText } from '../base/OcText';
import { OcAlbum } from '../standard/OcAlbum';
import { OcDialog } from '../standard/OcDialog';
import { OcOptionGroup } from '../standard/OcOptionGroup';
import { OcSelect } from '../standard/OcSelect';
import type { OcNode, OcNodeCollection } from '../standard/ocNode';
import {
  createAvailableProjectIconSeriesKey,
  deriveFileIcons,
  deriveSpriteIcons,
  fileNameOf,
  guessProjectIconGridCell,
  PROJECT_ICON_FILE_EXTENSIONS,
  projectIconGridCellSizes,
  projectIconKeyPattern,
  projectIconSourcePattern,
} from './ProjectIconModel';
import type {
  ProjectIconFilePort,
  ProjectIconImport,
  ProjectIconRegistrationRequest,
  ProjectIconSeries,
} from './ProjectIconModel';

export type { ProjectIconImport, ProjectIconRegistrationRequest };

export interface ProjectIconRegistrationDialogProps {
  open: boolean;
  filePort: ProjectIconFilePort;
  series?: readonly ProjectIconSeries[];
  defaultOpenPath?: string;
  targetSeries?: ProjectIconSeries;
  testID?: string;
  onClose?: () => void;
  onSubmit?: (request: ProjectIconRegistrationRequest) => void;
}

type SpriteSheet = { path: string; width: number; height: number };
type CutMode = 'size' | 'grid';

/**
 * Import dialog (port of ProjectIconRegistrationDialog.vue): pick files, a
 * folder, or cut one raster sheet into a grid. The dialog derives names/keys
 * only; copying files and probing them is the owner's job, via the port.
 */
export function ProjectIconRegistrationDialog(props: ProjectIconRegistrationDialogProps) {
  return <>{props.open ? <IconImportForm {...props} /> : null}</>;
}

function IconImportForm(props: ProjectIconRegistrationDialogProps) {
  const theme = useOcTheme();
  const advancedOpen = signal(false);
  const draftName = signal('');
  const draftKey = signal('');
  const keyEdited = signal(false);
  const selectedPaths = signal<readonly string[]>([]);
  const localError = signal('');
  const sprite = signal<SpriteSheet | null>(null);
  const cellWidth = signal('');
  const cellHeight = signal('');
  const cutMode = signal<CutMode>('size');
  let generation = 0;
  const picking = signal(false);

  const appendMode = () => props.targetSeries !== undefined;
  const reserved = () => props.targetSeries?.icons ?? [];
  const cellSize = () => ({ width: Number(cellWidth()), height: Number(cellHeight()) });

  const icons = (): readonly ProjectIconImport[] => {
    const sheet = sprite();
    if (sheet) return deriveSpriteIcons(sheet.path, sheet, cellSize(), reserved());
    return deriveFileIcons(selectedPaths(), reserved());
  };
  const hasSelection = () => selectedPaths().length > 0;
  const generatedKey = () => createAvailableProjectIconSeriesKey(draftName(), props.series ?? []);
  const effectiveKey = () => draftKey() || generatedKey();
  const validName = () => appendMode() || draftName().trim().length > 0;
  const validKey = () => appendMode() || projectIconKeyPattern.test(effectiveKey());
  const uniqueKey = () => appendMode()
    || !(props.series ?? []).some(s => s.key.toLocaleLowerCase() === effectiveKey().toLocaleLowerCase());
  const canSubmit = () => !picking() && hasSelection() && icons().length > 0 && validName() && validKey() && uniqueKey();
  const validationMessage = () => {
    if (!hasSelection()) return '';
    if (!validName()) return t('projectConfig.icons.invalidIconSetName');
    if (!validKey()) return t('projectConfig.icons.invalidIconSetKey');
    if (!uniqueKey()) return t('projectConfig.icons.iconSetKeyExists');
    return '';
  };

  cleanup(() => { generation++; });

  const assignDerivedName = (name: string) => {
    const stem = name.replace(projectIconSourcePattern, '');
    draftName.set(stem);
    if (!keyEdited()) draftKey.set(createAvailableProjectIconSeriesKey(stem, props.series ?? []));
  };

  const updateName = (value: string) => {
    draftName.set(value);
    if (!keyEdited()) draftKey.set(createAvailableProjectIconSeriesKey(value, props.series ?? []));
  };

  const updateKey = (value: string) => {
    keyEdited.set(Boolean(value));
    draftKey.set(value || createAvailableProjectIconSeriesKey(draftName(), props.series ?? []));
  };

  const pickFiles = async (id: number) => {
    const paths = await props.filePort.pickFiles({
      title: t('projectConfig.icons.pickFilesTitle'),
      fileTypeName: t('projectConfig.icons.fileType'),
      extensions: [...PROJECT_ICON_FILE_EXTENSIONS],
      defaultPath: props.defaultOpenPath,
    });
    if (id !== generation || paths.length === 0) return;
    localError.set('');
    assignDerivedName(fileNameOf(paths[0] ?? ''));
    selectedPaths.set(paths);
  };

  const pickFolder = async (id: number) => {
    const directory = await props.filePort.pickDirectory(t('projectConfig.icons.pickFolderTitle'));
    if (!directory || id !== generation) return;
    const base = directory.replace(/[\\/]+$/, '');
    const separator = directory.includes('\\') ? '\\' : '/';
    const paths = (await props.filePort.readDirectory(base))
      .filter(entry => entry.isFile && projectIconSourcePattern.test(entry.name))
      .map(entry => base + separator + entry.name);
    if (id !== generation) return;
    if (paths.length === 0) {
      localError.set(t('projectConfig.icons.noIconsInFolder'));
      return;
    }
    localError.set('');
    assignDerivedName(fileNameOf(base));
    selectedPaths.set(paths);
  };

  const pickSprite = async (id: number) => {
    const path = await props.filePort.pickFile({
      title: t('projectConfig.icons.pickSpriteTitle'),
      fileTypeName: t('projectConfig.icons.fileType'),
      extensions: PROJECT_ICON_FILE_EXTENSIONS.filter(ext => ext !== 'svg'),
      defaultPath: props.defaultOpenPath,
    });
    if (!path || id !== generation) return;
    const size = await props.filePort.loadRasterDimensions(path);
    if (id !== generation) return;
    if (!size) {
      localError.set(t('projectConfig.icons.spriteUnreadable'));
      return;
    }
    localError.set('');
    assignDerivedName(fileNameOf(path));
    sprite.set({ path, width: size.width, height: size.height });
    const guess = guessProjectIconGridCell(size);
    cellWidth.set(String(guess.width));
    cellHeight.set(String(guess.height));
    selectedPaths.set([path]);
  };

  const pickSource = (key: string) => {
    if (picking()) return;
    picking.set(true);
    const id = ++generation;
    const run = key === 'folder' ? pickFolder(id) : key === 'sprite' ? pickSprite(id) : pickFiles(id);
    void run.catch(error => { if (id === generation) localError.set(String(error)); })
      .finally(() => { if (id === generation) picking.set(false); });
  };

  const chooseAgain = () => {
    sprite.set(null);
    selectedPaths.set([]);
    localError.set('');
    advancedOpen.set(false);
  };

  const submit = () => {
    if (!canSubmit()) return;
    props.onSubmit?.({
      name: appendMode() ? props.targetSeries!.name : draftName().trim(),
      key: appendMode() ? props.targetSeries!.key : effectiveKey(),
      icons: icons(),
    });
  };

  const sourceOption = (key: string, title: string, description: string): JSX.Element => (
    <View
      testID={'registration-source-' + key} role="button" focusable
      accessibilityLabel={title} onPress={() => pickSource(key)}
      style={{
        gap: theme.number('space-2xs'), padding: theme.number('space-sm'),
        borderWidth: 1, borderColor: theme.color('border-muted'),
        borderRadius: theme.number('radius-control'),
      }}
    >
      <OcText bold>{title}</OcText>
      <OcText size="sm" tone="muted">{description}</OcText>
    </View>
  );

  const field = (label: string, control: JSX.Element) => (
    <View style={{ gap: theme.number('space-xs') }}>
      <OcText size="sm" tone="muted">{label}</OcText>
      {control}
    </View>
  );

  const cutAxes = () => {
    const sheet = sprite();
    if (!sheet) return [];
    const grid = cutMode() === 'grid';
    const axis = (side: 'width' | 'height', cell: typeof cellWidth) => {
      const length = sheet[side];
      const sizes = projectIconGridCellSizes(length);
      const toValue = (size: number) => String(grid ? length / size : size);
      return {
        side,
        label: t('projectConfig.icons.' + (grid
          ? (side === 'width' ? 'spriteColumns' : 'spriteRows')
          : (side === 'width' ? 'spriteCellWidth' : 'spriteCellHeight'))),
        value: toValue(Number(cell())),
        options: (grid ? [...sizes].reverse() : sizes).map(size => ({ value: toValue(size), label: toValue(size) })),
        set: (value: string) => cell.set(String(grid ? length / Number(value) : Number(value))),
      };
    };
    return [axis('width', cellWidth), axis('height', cellHeight)];
  };

  const sheetView = () => {
    const sheet = sprite();
    if (!sheet) return null;
    const { width, height } = cellSize();
    const columns = width > 0 ? Math.floor(sheet.width / width) : 0;
    const rows = height > 0 ? Math.floor(sheet.height / height) : 0;
    const lineV = (i: number) => ({
      position: 'absolute' as const, top: 0, bottom: 0, width: 1,
      left: `${(i * width / sheet.width) * 100}%` as const,
      backgroundColor: theme.color('border-accent'),
    });
    const lineH = (i: number) => ({
      position: 'absolute' as const, left: 0, right: 0, height: 1,
      top: `${(i * height / sheet.height) * 100}%` as const,
      backgroundColor: theme.color('border-accent'),
    });
    const verticals = Array.from({ length: columns + 1 }, (_, i) => i)
      .filter(i => i * width <= columns * width);
    const horizontals = Array.from({ length: rows + 1 }, (_, i) => i)
      .filter(i => i * height <= rows * height);
    return (
      <View testID="registration-sprite-sheet" style={{
        padding: theme.number('space-xs'), borderWidth: 1,
        borderColor: theme.color('border-muted'),
        borderRadius: theme.number('radius-control'),
      }}>
        <View style={{ position: 'relative', width: '100%', aspectRatio: sheet.width / sheet.height }}>
          <Image src={props.filePort.resolveAssetSrc(sheet.path)} testID="registration-sprite-image"
            accessibilityLabel={fileNameOf(sheet.path)}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          {verticals.map(i => <View style={lineV(i)} />)}
          {horizontals.map(i => <View style={lineH(i)} />)}
        </View>
      </View>
    );
  };

  const previewData = (): OcNodeCollection => ({
    rootKeys: icons().map(icon => icon.iconKey),
    items: new Map(icons().map((icon): [string, OcNode] => [icon.iconKey, {
      label: icon.name,
      cover: {
        type: 'image' as const,
        src: props.filePort.resolveAssetSrc(icon.sourcePath),
        fit: 'contain' as const,
        label: icon.name,
      },
    }])),
    children: new Map(),
  });

  const title = () => appendMode()
    ? t('projectConfig.icons.addIconsToSet', { name: props.targetSeries?.name ?? '' })
    : t('projectConfig.icons.createCollection');

  return (
    <OcDialog
      open={props.open} testID={props.testID} title={title()} as="form" size="md"
      closeOnBackdrop onRequestClose={() => props.onClose?.()} onSubmit={submit}
      footer={<>
        <OcButton onPress={() => props.onClose?.()}>{t('projectConfig.icons.cancel')}</OcButton>
        {hasSelection() ? (
          <OcButton testID="registration-submit" variant="solid" disabled={!canSubmit()} onPress={submit}>
            {appendMode() ? t('projectConfig.icons.addIcons') : t('projectConfig.icons.createCollection')}
          </OcButton>
        ) : null}
      </>}
    >
      <View style={{ gap: theme.number('space-sm') }}>
        {!hasSelection() ? <>
          {sourceOption('files', t('projectConfig.icons.chooseFiles'), t('projectConfig.icons.chooseFilesHint'))}
          {sourceOption('folder', t('projectConfig.icons.chooseFolder'), t('projectConfig.icons.chooseFolderHint'))}
          {sourceOption('sprite', t('projectConfig.icons.chooseSprite'), t('projectConfig.icons.chooseSpriteHint'))}
        </> : <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.number('space-xs') }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <OcText bold>{t('projectConfig.icons.selectedIconsCount', { count: icons().length })}</OcText>
            </View>
            <OcButton size="sm" variant="ghost" icon="mdiArrowLeft" onPress={chooseAgain}>
              {t('projectConfig.icons.chooseAgain')}
            </OcButton>
            {!appendMode() ? (
              <OcButton size="sm" variant="ghost" icon="mdiCogOutline"
                onPress={() => advancedOpen.set(!advancedOpen())}>
                {advancedOpen() ? t('projectConfig.icons.simpleSettings') : t('projectConfig.icons.advancedSettings')}
              </OcButton>
            ) : null}
          </View>
          {!appendMode() ? field(t('projectConfig.icons.packName'), (
            <OcFieldInput fullWidth value={draftName()} invalid={!validName()}
              accessibilityLabel={t('projectConfig.icons.packName')}
              onChange={updateName} />
          )) : null}
          {advancedOpen() && !appendMode() ? field(t('projectConfig.icons.packKey'), (
            <OcFieldInput fullWidth mono value={draftKey()} placeholder={generatedKey()}
              invalid={Boolean(draftKey()) && (!validKey() || !uniqueKey())}
              accessibilityLabel={t('projectConfig.icons.packKey')}
              onChange={updateKey} />
          )) : null}
          {sprite() ? <>
            <OcText tone="muted" size="sm">
              {t('projectConfig.icons.spriteSize', { width: sprite()!.width, height: sprite()!.height })}
            </OcText>
            <OcOptionGroup
              modelValue={cutMode()} fill appearance="sliding-outline"
              options={[
                { value: 'size', label: t('projectConfig.icons.spriteBySize') },
                { value: 'grid', label: t('projectConfig.icons.spriteByGrid') },
              ]}
              onChange={value => cutMode.set(value === 'grid' ? 'grid' : 'size')}
              onUpdateModelValue={value => cutMode.set(value === 'grid' ? 'grid' : 'size')}
            />
            {cutAxes().map(axis => field(axis.label, (
              <OcSelect fullWidth modelValue={axis.value} options={axis.options}
                accessibilityLabel={axis.label} onChange={axis.set} onUpdateModelValue={axis.set} />
            )))}
            <OcText tone="muted" size="sm">
              {t('projectConfig.icons.spriteGrid', {
                columns: Math.floor(sprite()!.width / cellSize().width),
                rows: Math.floor(sprite()!.height / cellSize().height),
                count: icons().length,
              })}
            </OcText>
            {sheetView()}
          </> : (
            <OcAlbum data={previewData()} layout="tile" selectionMode="none" activationMode="none" />
          )}
        </>}
        {localError() ? <OcText tone="danger" size="sm">{localError()}</OcText> : null}
        {validationMessage() ? <OcText tone="danger" size="sm">{validationMessage()}</OcText> : null}
      </View>
    </OcDialog>
  );
}
