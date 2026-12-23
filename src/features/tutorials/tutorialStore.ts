import { createOcTutorialStore } from '../../components/standard/tutorial';
import type {
  OcTutorialStore, TutorialDefinition, TutorialSession, TutorialStep,
} from '../../components/standard/tutorial';
import { tutorials } from './tutorials';
import type { TutorialId } from './tutorials';

export interface TutorialStoreOptions {
  /** Override the built-in definitions (tests, host-provided catalogs). */
  definitions?: Readonly<Record<string, TutorialDefinition>>;
  /** Shell persistence hook: called once per successful start (original: tutorials.seen). */
  onSeen?: (id: string) => void;
  /** Fired once when the last step completes and the session closes. */
  onCompleted?: (id: string) => void;
}

export interface TutorialStore extends OcTutorialStore {
  readonly definitions: Readonly<Record<string, TutorialDefinition>>;
  readonly ids: readonly string[];
  /** True while the current step is a manual (user-advanced) step. */
  canCompleteManually(): boolean;
  /** Advance a manual step for the live run; non-manual steps wait for completeStep. */
  completeCurrent(expectedRun?: number): boolean;
  start(id: TutorialId | string): boolean;
}

/** Step-level blockInteraction wins over the definition level, as in OcTutorial. */
export function resolveBlockInteraction(definition: TutorialDefinition, step: TutorialStep): boolean {
  return step.blockInteraction ?? definition.blockInteraction ?? false;
}

export function sessionBlocksInteraction(session: TutorialSession | null): boolean {
  return session ? resolveBlockInteraction(session.definition, session.step) : false;
}

/**
 * Feature tutorial store over the shared OcTutorial flow state. Owns no
 * settings or shell state: the shell persists seen through onSeen, and
 * native/editor code drives non-manual steps through completeStep.
 */
export function createTutorialStore(options: TutorialStoreOptions = {}): TutorialStore {
  const definitions = options.definitions ?? tutorials;
  const flow = createOcTutorialStore(definitions, id => options.onCompleted?.(id));
  return {
    session: flow.session,
    definitions,
    ids: Object.keys(definitions),
    start(id: string): boolean {
      if (!flow.start(id)) return false;
      options.onSeen?.(id);
      return true;
    },
    completeStep: (id, stepId, expectedRun) => flow.completeStep(id, stepId, expectedRun),
    exit: () => flow.exit(),
    canCompleteManually(): boolean {
      return flow.session()?.step.manual === true;
    },
    completeCurrent(expectedRun?: number): boolean {
      const current = flow.session();
      if (!current || !current.step.manual) return false;
      return flow.completeStep(current.tutorialId, current.step.id, expectedRun ?? current.run);
    },
  };
}
