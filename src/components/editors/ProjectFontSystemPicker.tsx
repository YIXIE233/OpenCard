import { effect, signal, View } from 'nsh';
import { t } from '../../foundation/i18n';
import { useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcEmpty } from '../base/OcEmpty';
import { OcFieldInput } from '../base/OcFieldInput';
import { OcSwitch } from '../base/OcSwitch';
import { OcText } from '../base/OcText';
import { OcRow } from '../standard/OcRow';
import type {
  SystemFontFace,
  SystemFontFamily,
} from './FontSpecimenModel';
import {
  matchedSystemFamilies,
  systemPreviewFace,
} from './FontSpecimenModel';
import type { FontSpecimenPort } from './FontSpecimenPort';

export interface ProjectFontSystemPickerProps {
  families?: SystemFontFamily[];
  selectedNames?: string[];
  loading?: boolean;
  error?: string | null;
  specimen?: FontSpecimenPort;
  onSelect?: (family: SystemFontFamily) => void;
  onSelectFace?: (family: SystemFontFamily, face: SystemFontFace) => void;
  onDeselect?: (family: SystemFontFamily) => void;
  testID?: string;
}

function faceDetail(face: SystemFontFace): string {
  const weight = face.weightClass ? String(face.weightClass) : '400';
  const style = face.italic
    ? t('projectConfig.fonts.styleItalic')
    : t('projectConfig.fonts.styleNormal');
  const index = face.collectionIndex ?? face.faceIndex;
  return face.faceName + ' · ' + weight + ' · ' + style + (index == null ? '' : ' · #' + index);
}

// System font picker. Toggle happens only through the tail action button;
// pressing a row never toggles. No font is registered here: preview faces are
// rendered later by the injected specimen port from physical bytes.
export function ProjectFontSystemPicker(props: ProjectFontSystemPickerProps) {
  const theme = useOcTheme();
  const query = signal('');
  const onlySelected = signal(false);
  const remote = signal<SystemFontFamily[] | null>(null);
  const remoteError = signal('');
  effect(() => {
    if (props.families || !props.specimen?.listSystemFonts || remote()) return;
    let stale = false;
    props.specimen.listSystemFonts()
      .then(families => { if (!stale) remote.set(families); })
      .catch((error: unknown) => {
        if (!stale) {
          remoteError.set(error instanceof Error ? error.message : String(error));
        }
      });
    return () => { stale = true; };
  });
  const families = () => props.families ?? remote() ?? [];
  const selectedNames = () => props.selectedNames ?? [];
  const visible = () => matchedSystemFamilies(
    families(), query(), onlySelected(), selectedNames(),
  );
  const errorText = () => props.error ?? (remoteError() || null);
  const noneSelected = () => onlySelected() && selectedNames().length === 0;
  return <View testID={props.testID} style={{ gap: theme.number('space-sm') }}>
    <OcFieldInput
      testID="system-search"
      accessibilityLabel={t('projectConfig.fonts.searchSystemFonts')}
      placeholder={t('projectConfig.fonts.searchSystemFonts')}
      value={query()}
      fullWidth
      onChange={value => query.set(value)}
    />
    <OcSwitch
      testID="system-only-selected"
      label={t('projectConfig.fonts.systemFontOnlySelected')}
      checked={onlySelected()}
      onChange={value => onlySelected.set(value)}
    />
    {props.loading ? <OcText tone="muted">
      {t('projectConfig.fonts.systemFontsLoading')}
    </OcText> : null}
    {errorText() ? <OcText tone="danger">
      {t('projectConfig.fonts.systemFontsFailed', { message: errorText() ?? '' })}
    </OcText> : null}
    {!props.loading && !errorText() && visible().length === 0
      ? <OcEmpty label={noneSelected()
        ? t('projectConfig.fonts.systemFontsNoneSelected')
        : t('projectConfig.fonts.systemFontsEmpty')} />
      : null}
    {visible().map(family => {
      const selected = selectedNames().includes(family.name);
      const preview = systemPreviewFace(family);
      const subtitle = t('projectConfig.fonts.faceCount', {
        count: family.faces.length,
      }) + (preview ? ' \u00b7 ' + preview.faceName : '');
      return <View style={{ gap: theme.number('space-2xs') }}>
        <OcRow
          testID={'system-family-' + family.name}
          selected={selected}
          title={<OcText truncate>{family.name}</OcText>}
          subtitle={subtitle}
          append={<OcButton
            testID={'toggle-' + family.name}
            size="sm"
            variant="soft"
            label={selected
              ? t('projectConfig.fonts.systemFontDeselect')
              : t('projectConfig.fonts.systemFontSelect')}
            onPress={() => {
              if (selected) props.onDeselect?.(family);
              else props.onSelect?.(family);
            }}
          />}
        />
        {family.faces.map(face => <OcButton
          testID={'select-face-' + family.name + '-' + (face.collectionIndex ?? face.faceIndex ?? 0)}
          size="sm" variant="ghost" label={faceDetail(face)}
          onPress={() => props.onSelectFace ? props.onSelectFace(family, face) : props.onSelect?.({ ...family, faces: [face] })}
        />)}
      </View>;
    })}
  </View>;
}
