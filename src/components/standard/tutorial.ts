import { signal } from 'nsh';
import type { Signal } from 'nsh';
export interface TutorialTarget {
  key: string;
  title: string;
  desc: string;
  interactive?: boolean;
}
export interface TutorialStep {
  id: string;
  targets: readonly TutorialTarget[];
  message?: { title: string; desc: string };
  nextLabel?: string;
  exitLabel?: string;
  blockInteraction?: boolean;
  manual?: boolean;
}
export interface TutorialDefinition {
  title: string;
  blockInteraction?: boolean;
  steps: readonly TutorialStep[];
}
export interface TutorialSession {
  tutorialId: string;
  run: number;
  index: number;
  definition: TutorialDefinition;
  step: TutorialStep;
}
export interface OcTutorialStore {
  session: Signal<TutorialSession | null>;
  start(id: string): boolean;
  completeStep(id: string, stepId: string, expectedRun?: number): boolean;
  exit(): void;
}
export function createOcTutorialStore(
  definitions: Readonly<Record<string, TutorialDefinition>>,
  onCompleted: (id: string) => void = () => {},
): OcTutorialStore {
  const session = signal<TutorialSession | null>(null);
  let run = 0;
  return {
    session,
    start(id: string): boolean {
      const definition = Object.prototype.hasOwnProperty.call(definitions, id) ? definitions[id] : undefined;
      if (session() || !definition?.steps.length) return false;
      session.set({ tutorialId: id, run: ++run, index: 0, definition, step: definition.steps[0]! });
      return true;
    },
    completeStep(id: string, stepId: string, expectedRun = session()?.run): boolean {
      const current = session();
      if (!current || current.tutorialId !== id || current.step.id !== stepId || current.run !== expectedRun) return false;
      const index = current.index + 1;
      const step = current.definition.steps[index];
      session.set(step ? { ...current, index, step } : null);
      if (!step) onCompleted(id);
      return true;
    },
    exit(): void {
      session.set(null);
    },
  };
}
