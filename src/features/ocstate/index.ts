/**
 * .ocstate Board Studio public surface.
 *
 * The editor consumes OcstateProjection + OcstateStudioPorts from the
 * native shell; buildOcstateProjection/applyOcstateIntent are the pure
 * harness-side counterparts used by tests.
 */
export { OcstateEditor } from './OcstateEditor';
export type { OcstateEditorProps } from './OcstateEditor';
export { OcstateInspector } from './OcstateInspector';
export type { OcstateInspectorProps } from './OcstateInspector';
export { OcstateStage } from './OcstateStage';
export type { OcstateStageProps } from './OcstateStage';
export { applyOcstateIntent, hasOcstateSlot } from './ocstateIntents';
export type { OcstateIntentResult } from './ocstateIntents';
export {
  buildOcstateProjection,
  hitTestOcstateScene,
  OFF_TABLE_KEY,
  OBJECT_TREE_PREFIX,
  slotTreeKey,
} from './ocstateScene';
export type { OcstateProjectionOptions } from './ocstateScene';
export {
  OCSTATE_NAME_PATTERN,
  hasOwn,
  isOcstateName,
  ownEntry,
} from './ocstateTypes';
export type {
  OcstateArrange,
  OcstateDocument,
  OcstateEntity,
  OcstateEntityProjection,
  OcstateFace,
  OcstateFaceProjection,
  OcstateIntent,
  OcstateIntentAck,
  OcstateIntentErrorCode,
  OcstateIssueProjection,
  OcstateIssueSeverity,
  OcstateLayoutSlot,
  OcstateLayoutSlotProjection,
  OcstateObject,
  OcstateObjectProjection,
  OcstateProjection,
  OcstateReadErrorProjection,
  OcstateSceneNodeProjection,
  OcstateSceneSlotProjection,
  OcstateSlotContentsProjection,
  OcstateStudioPorts,
  OcstateTreeProjection,
} from './ocstateTypes';
