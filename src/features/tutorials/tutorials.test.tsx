import { expect, open, test } from 'nsh/test';
import { setLocale, t } from '../../foundation/i18n';
import type { TutorialDefinition, TutorialStep } from '../../components/standard/tutorial';
import { tutorials } from './tutorials';
import { createTutorialStore, sessionBlocksInteraction } from './tutorialStore';

const stepOf = (id: keyof typeof tutorials, stepId: string): TutorialStep =>
  tutorials[id].steps.find(step => step.id === stepId)! as TutorialStep;

test('built-in definitions keep every tutorial, step order and blueprint guard', () => {
  expect(Object.keys(tutorials)).toEqual([
    'overview', 'welcome', 'workbench', 'blueprint',
    'initializeVersionControl', 'versionControl', 'exportProject',
  ]);
  expect(tutorials.blueprint.steps.map(step => step.id)).toEqual([
    'overview', 'document', 'open-card', 'card-result', 'open-master', 'master-result',
    'pick-corner', 'resize', 'back-to-card', 'inherit', 'override', 'override-result',
    'compare', 'compare-result', 'return', 'reset', 'reset-result', 'summary',
  ]);
  for (const definition of Object.values(tutorials) as TutorialDefinition[]) {
    const ids = definition.steps.map(step => step.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(definition.steps.length).toBeGreaterThan(0);
  }
  // Action steps in blueprint are interactive and business-driven; result
  // steps are manual explanations over the preview with interaction locked off.
  expect(stepOf('blueprint', 'open-card').manual).toBeUndefined();
  expect(stepOf('blueprint', 'open-card').targets[0]!.interactive).toBe(true);
  expect(stepOf('blueprint', 'card-result').manual).toBe(true);
  expect(stepOf('blueprint', 'card-result').targets[0]!.interactive).toBe(false);
  expect(stepOf('blueprint', 'overview').message).toBeTruthy();
  expect(stepOf('blueprint', 'summary').message).toBeTruthy();
});

test('every tutorial copy key resolves in both built-in locales', () => {
  const keys = new Set<string>();
  for (const definition of Object.values(tutorials) as TutorialDefinition[]) {
    keys.add(definition.title);
    for (const step of definition.steps) {
      if (step.message) { keys.add(step.message.title); keys.add(step.message.desc); }
      if (step.nextLabel) keys.add(step.nextLabel);
      if (step.exitLabel) keys.add(step.exitLabel);
      for (const target of step.targets) { keys.add(target.title); keys.add(target.desc); }
    }
  }
  for (const locale of ['zh-CN', 'en-US']) {
    setLocale(locale);
    for (const key of keys) expect(t(key)).not.toBe(key);
  }
  setLocale('zh-CN');
});

test('blocking guards resolve step over definition like the original', () => {
  expect(stepOf('overview', 'navigation').blockInteraction).toBe(true);
  expect(stepOf('overview', 'titlebar-menus').blockInteraction).toBe(false);
  expect(stepOf('overview', 'sidebar-toggle').blockInteraction).toBe(false);
  expect(stepOf('overview', 'new-project').blockInteraction).toBe(false);
  expect(stepOf('workbench', 'files').blockInteraction).toBeUndefined();
  expect(stepOf('workbench', 'collaboration').blockInteraction).toBe(false);
  const seen: string[] = [];
  const store = createTutorialStore({ onSeen: id => seen.push(id) });
  store.start('workbench');
  expect(sessionBlocksInteraction(store.session())).toBe(true);
});

test('store guard progression: manual UI steps, business steps, stale runs', () => {
  const seen: string[] = [];
  const completed: string[] = [];
  const store = createTutorialStore({ onSeen: id => seen.push(id), onCompleted: id => completed.push(id) });
  expect(store.start('missing')).toBe(false);
  expect(seen).toEqual([]);
  expect(store.start('welcome')).toBe(true);
  expect(store.start('workbench')).toBe(false);
  expect(seen).toEqual(['welcome']);
  // overview is manual; template is not, so the UI cannot advance it.
  expect(store.canCompleteManually()).toBe(true);
  expect(store.completeStep('welcome', 'template')).toBe(false);
  expect(store.completeCurrent()).toBe(true);
  expect(store.session()?.step.id).toBe('template');
  expect(store.canCompleteManually()).toBe(false);
  expect(store.completeCurrent()).toBe(false);
  expect(store.session()?.step.id).toBe('template');
  expect(store.completeStep('welcome', 'template')).toBe(true);
  // Stale run results are rejected even after restarting the same tutorial.
  const run = store.session()!.run;
  store.exit();
  expect(store.completeStep('welcome', 'packages', run)).toBe(false);
  expect(store.start('welcome')).toBe(true);
  const freshRun = store.session()!.run;
  expect(freshRun).not.toBe(run);
  expect(store.completeStep('welcome', 'overview', run)).toBe(false);
  expect(store.session()?.step.id).toBe('overview');
  // Drain the tutorial: completion fires exactly once at the end.
  let guard = 0;
  while (store.session() && guard++ < 20) {
    const current = store.session()!;
    const advanced = current.step.manual
      ? store.completeCurrent()
      : store.completeStep(current.tutorialId, current.step.id);
    expect(advanced).toBe(true);
  }
  expect(store.session()).toBeNull();
  expect(completed).toEqual(['welcome']);
  expect(store.completeCurrent()).toBe(false);
});

test('host advances manual steps from Next and closes on finish', async () => {
  const app = await open('./TutorialTestApp.tsx', { width: 800, height: 640 });
  await app.press('Start tour');
  await app.waitFor('oc-tutorial-card');
  expect(app.texts('seen')).toEqual(['demo']);
  await app.press('role:button[下一步]');
  await app.waitFor('2 / 2');
  await app.press('role:button[完成]');
  expect(app.shows('oc-tutorial-card')).toBe(false);
  expect(app.texts('done')).toEqual(['demo']);
});

test('host exits with Escape without completing', async () => {
  const app = await open('./TutorialTestApp.tsx', { width: 800, height: 640 });
  await app.press('Start tour');
  await app.waitFor('oc-tutorial-card');
  await app.keyboard.press('Escape');
  expect(app.shows('oc-tutorial-card')).toBe(false);
  expect(app.texts('done')).toEqual(['']);
});
