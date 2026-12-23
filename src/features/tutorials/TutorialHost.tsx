import type { Signal, ViewRef } from 'nsh';
import { OcTutorial } from '../../components/standard/OcTutorial';
import type { TutorialSession } from '../../components/standard/tutorial';

export interface TutorialHostStore {
  session: Signal<TutorialSession | null>;
  completeStep(id: string, stepId: string, expectedRun?: number): boolean;
  exit(): void;
}

export interface TutorialCompletion {
  tutorialId: string;
  stepId: string;
  run: number;
}

export interface TutorialHostProps {
  store: TutorialHostStore;
  targetRefs?: Readonly<Record<string, ViewRef | undefined>>;
  viewportSize?: { width: number; height: number };
  testID?: string;
  onComplete?: (event: TutorialCompletion) => void;
  onExit?: () => void;
}

/**
 * Shell-side host for the shared OcTutorial card. UI completions only
 * advance manual steps of the live run; non-manual steps advance when
 * native/editor code calls store.completeStep, exactly like the original.
 */
export function TutorialHost(props: TutorialHostProps) {
  const store = props.store;
  const complete = (event: TutorialCompletion) => {
    const current = store.session();
    if (!current || current.run !== event.run || current.step.id !== event.stepId) return;
    if (!current.step.manual) return;
    if (store.completeStep(event.tutorialId, event.stepId, event.run)) props.onComplete?.(event);
  };
  const exit = () => {
    store.exit();
    props.onExit?.();
  };
  return <OcTutorial
    session={() => store.session()}
    targetRefs={props.targetRefs}
    viewportSize={props.viewportSize}
    testID={props.testID}
    onComplete={complete}
    onExit={exit}
  />;
}
