import { View } from 'nsh';
import { hairline, useOcTheme } from '../../theme/ThemeProvider';
import { OcButton } from '../base/OcButton';
import { OcGlassSurface } from '../base/OcGlassSurface';
import { OcIcon } from '../base/OcIcon';
import { OcText } from '../base/OcText';
import { OcCover } from '../standard/OcCover';

// Ported path rules from projectCover.ts: segments joined with '/', no
// absolute paths, no empty/dot/dot-dot segments, no control characters.
export const COVER_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg'] as const;

export function normalizeCoverRelativePath(value: string): string | null {
  const normalized = value.trim().replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || /^[a-z]:/i.test(normalized)) return null;
  const segments = normalized.split('/');
  if (segments.some((segment) => (
    !segment || segment === '.' || segment === '..' || /[\u0000-\u001f\u007f]/.test(segment)
  ))) return null;
  return segments.join('/');
}

// Extension (lowercase, no dot) when the file name ends in a supported cover
// image type; null for anything else. A leading dot (".png") is not an ext.
export function coverImageExtension(relativePath: string): string | null {
  const fileName = relativePath.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return null;
  const extension = fileName.slice(dot + 1).toLocaleLowerCase();
  return (COVER_IMAGE_EXTENSIONS as readonly string[]).includes(extension) ? extension : null;
}

export function isSupportedCoverPath(value: string): boolean {
  const normalized = normalizeCoverRelativePath(value);
  return normalized !== null && coverImageExtension(normalized) !== null;
}

export interface ProjectCoverFieldProps {
  relativePath: string;
  previewSrc?: string | null;
  disabled?: boolean;
  onChange: (relativePath: string) => void;
  onPickRequest: () => void;
}

const COVER_HEIGHT = 180;

// Glass cover picker: banner press requests a native pick from the host;
// the remove button clears the path. The preview src is host-provided.
export function ProjectCoverField(props: ProjectCoverFieldProps) {
  const theme = useOcTheme();
  const path = () => props.relativePath.trim();
  const hasPath = () => path() !== '';
  const supported = () => isSupportedCoverPath(path());
  const preview = () => props.previewSrc ?? null;
  const showImage = () => hasPath() && supported() && preview() !== null;
  const pickLabel = () => (hasPath() ? 'Replace cover image' : 'Choose a cover image');
  return (
    <View style={{ gap: theme.number('space-2xs') }}>
      <View
        role="button"
        focusable={!props.disabled}
        disabled={props.disabled}
        accessibilityLabel={pickLabel()}
        accessibilityState={{ disabled: props.disabled }}
        onPress={() => { if (!props.disabled) props.onPickRequest(); }}
        style={{
          height: COVER_HEIGHT, borderRadius: theme.number('radius-surface'),
          borderWidth: hairline(), borderColor: theme.color('border-muted'),
          backgroundColor: theme.color('bg-raised'), overflow: 'hidden',
        }}
      >
        {showImage() ? (
          <OcCover visual={{ type: 'image', src: preview()!, fit: 'cover' }} />
        ) : (
          <View style={{
            flex: 1, alignItems: 'center', justifyContent: 'center',
            gap: theme.number('space-2xs'),
          }}>
            <OcIcon name="mdiFileImageOutline" tone="muted" />
            <OcText size="sm" tone="muted">{pickLabel()}</OcText>
          </View>
        )}
        {hasPath() ? (
          <OcGlassSurface
            style={{
              position: 'absolute', left: 0, right: 0, bottom: 0,
              flexDirection: 'row', alignItems: 'center',
              gap: theme.number('space-2xs'), paddingHorizontal: theme.number('space-sm'),
              paddingVertical: theme.number('space-2xs'),
            }}
          >
            <OcText size="sm" mono truncate>{path()}</OcText>
            <View style={{ flex: 1 }} />
            <OcButton
              iconOnly size="sm" variant="ghost" icon="mdiImageMinusOutline"
              label="Remove cover" disabled={props.disabled}
              onPress={() => props.onChange('')}
            />
          </OcGlassSurface>
        ) : null}
      </View>
      {hasPath() && !supported() ? (
        <OcText size="sm" tone="warning">{'Unsupported cover image: ' + path()}</OcText>
      ) : null}
      {hasPath() && supported() && !preview() ? (
        <OcText size="sm" tone="muted">{'Cover image is unavailable: ' + path()}</OcText>
      ) : null}
    </View>
  );
}
