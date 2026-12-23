// Host-injected native port for font specimen rendering and inspection.
//
// Iron rule (FINAL_ARCHITECTURE 3.7): same-name fonts must stay isolated.
// The implementation behind this port must rasterize from the physical bytes
// identified by FontFaceIdentity (scope + byte digest + face index + variation
// axes) inside a private font context, and must never register a font into any
// global/system font registry keyed by family name. Family name collisions are
// expected and must not merge identities.

import type {
  FontFaceIdentity,
  FontVariationAxis,
  SystemFontFamily,
} from './FontSpecimenModel';

export interface FontSpecimenRequest {
  identity: FontFaceIdentity;
  sample: string;
  baseSizePx: number;
  sizes: readonly number[];
  grid: { text: string; columns: 8; rows: 4 };
  dark?: boolean;
  plain?: boolean;
  widthPx?: number;
}

export interface FontSpecimenImage {
  frame?: number;
  src: string;
  width: number;
  height: number;
  familyName: string;
  physicalKey: string;
}

export interface FontFaceMetadata {
  familyName: string;
  styleName?: string;
  weightClass?: number;
  italic?: boolean;
  unitsPerEm?: number;
  glyphCount?: number;
  axes: FontVariationAxis[];
}

export interface FontSpecimenPort {
  renderSpecimen(request: FontSpecimenRequest): Promise<FontSpecimenImage>;
  inspectFace?(identity: FontFaceIdentity): Promise<FontFaceMetadata>;
  listSystemFonts?(): Promise<SystemFontFamily[]>;
}

export interface FontEditorPorts {
  specimen: FontSpecimenPort;
  repairFont?(identity: FontFaceIdentity): Promise<FontFaceIdentity>;
}
