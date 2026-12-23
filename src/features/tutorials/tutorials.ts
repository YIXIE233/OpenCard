import type { TutorialDefinition } from '../../components/standard/tutorial';

const overviewMessageNames: Record<string, string> = {
  'titlebar-menus': 'titlebarMenus', 'titlebar-tasks': 'titlebarTasks', 'titlebar-notices': 'titlebarNotices',
  'bottom-panel': 'bottomPanel', 'sidebar-toggle': 'sidebarToggle',
};

/** Every tutorial first overviews what it will show, then focuses one place at a time. */
const overviewStep = (section: string) => ({ id: 'overview', manual: true, targets: [],
  message: { title: `tutorial.${section}.overview.title`, desc: `tutorial.${section}.overview.description` } });

/** All built-in tutorials live here only; business code starts them through the store. */
export const tutorials = {
  overview: {
    title: 'tutorial.overview.title',
    blockInteraction: true,
    steps: [
      {
        id: 'welcome', manual: true, targets: [], nextLabel: 'tutorial.overview.start', exitLabel: 'tutorial.later',
        message: { title: 'tutorial.overview.welcome.title', desc: 'tutorial.overview.welcome.description' },
      },
      {
        id: 'interaction', manual: true, targets: [],
        message: { title: 'tutorial.overview.interaction.title', desc: 'tutorial.overview.interaction.description' },
      },
      // One place per step. Titlebar menus/tasks/notices need hover and the sidebar
      // toggle needs a click, so those steps do not lock the background.
      ...['navigation', 'sidebar', 'content', 'titlebar-menus', 'titlebar-tasks',
        'titlebar-notices', 'bottom-panel', 'sidebar-toggle'].map(key => {
        const name = overviewMessageNames[key] ?? key;
        return { id: key, manual: true, blockInteraction: !key.startsWith('titlebar') && key !== 'sidebar-toggle',
          targets: [{ key: `shell.${key}`, title: `tutorial.overview.${name}.title`,
            desc: `tutorial.overview.${name}.description`,
            interactive: key !== 'titlebar-menus' }] };
      }),
      {
        id: 'new-project', manual: true, blockInteraction: false,
        targets: [{ key: 'welcome.new-project', title: 'tutorial.overview.newProject.title',
          desc: 'tutorial.overview.newProject.description' }],
      },
    ],
  },
  welcome: {
    title: 'tutorial.createProject.title',
    steps: [
      overviewStep('createProject'),
      {
        id: 'template',
        targets: [{ key: 'create-project.templates', title: 'tutorial.createProject.template.title',
          desc: 'tutorial.createProject.template.description' }],
      },
      {
        id: 'packages', manual: true,
        targets: [{ key: 'create-project.packages', title: 'tutorial.createProject.packages.title',
          desc: 'tutorial.createProject.packages.description' }],
      },
      ...['name', 'location'].map(key => ({
        id: key, manual: true,
        targets: [{ key: `create-project.${key}`, title: `tutorial.createProject.${key}.title`,
          desc: `tutorial.createProject.${key}.description` }],
      })),
      {
        id: 'create-project',
        targets: [{ key: 'create-project.submit', title: 'tutorial.createProject.create.title',
          desc: 'tutorial.createProject.create.description' }],
      },
    ],
  },
  workbench: {
    title: 'tutorial.workbench.title',
    blockInteraction: true,
    steps: [
      overviewStep('workbench'),
      ...['files', 'management'].map(key => ({
        id: key, manual: true,
        targets: [{ key: `workbench.${key}`, title: `tutorial.workbench.${key}.title`, desc: `tutorial.workbench.${key}.description` }],
      })),
      {
        id: 'collaboration', blockInteraction: false,
        targets: [{ key: 'shell.collaboration', title: 'tutorial.workbench.collaboration.title',
          desc: 'tutorial.workbench.collaboration.description' }],
      },
    ],
  },
  blueprint: {
    title: 'tutorial.blueprint.title',
    // Action steps only say what to do; the result step right after highlights
    // what changed, then explains it.
    steps: ([
      ['overview', null, true], ['document', 'shell.page-heading', true],
      ['open-card', 'card-designer.cards'], ['card-result', 'card-designer.preview', true],
      ['open-master', 'card-designer.cards'], ['master-result', 'card-designer.preview', true],
      ['pick-corner', 'card-designer.structure'], ['resize', 'card-designer.properties'],
      ['back-to-card', 'card-designer.cards'], ['inherit', 'card-designer.preview', true],
      ['override', 'card-designer.properties'], ['override-result', 'card-designer.preview', true],
      ['compare', 'card-designer.cards'], ['compare-result', 'card-designer.preview', true],
      ['return', 'card-designer.cards'], ['reset', 'card-designer.properties'], ['reset-result', 'card-designer.preview', true],
      ['summary', null, true],
    ] as const).map(([id, key, manual]) => {
      const name = id.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
      const text = { title: `tutorial.blueprint.${name}.title`, desc: `tutorial.blueprint.${name}.description` };
      return key ? { id, manual, targets: [{ key, interactive: !manual, ...text }] } : { id, manual, targets: [], message: text };
    }),
  },
  initializeVersionControl: {
    title: 'tutorial.initializeVersionControl.title',
    steps: [
      overviewStep('initializeVersionControl'),
      {
        id: 'initialize',
        targets: [{ key: 'collaboration.initialize', title: 'tutorial.initializeVersionControl.title',
          desc: 'tutorial.initializeVersionControl.description' }],
      },
    ],
  },
  versionControl: {
    title: 'tutorial.versionControl.title',
    blockInteraction: true,
    steps: [
      overviewStep('versionControl'),
      ...['sidebar', 'graph', 'changes', 'commit'].map(key => ({
        id: key, manual: true,
        targets: [{ key: key === 'sidebar' ? 'shell.sidebar' : `collaboration.${key}`,
          title: `tutorial.versionControl.${key}.title`, desc: `tutorial.versionControl.${key}.description` }],
      })),
    ],
  },
  exportProject: {
    title: 'tutorial.exportProject.title',
    blockInteraction: true,
    steps: [overviewStep('exportProject'), ...['profiles', 'preview', 'properties', 'submit'].map(key => ({
      id: key, manual: true,
      targets: [{ key: `export.${key}`, title: `tutorial.exportProject.${key}.title`, desc: `tutorial.exportProject.${key}.description` }],
    }))],
  },
} satisfies Record<string, TutorialDefinition>;

export type TutorialId = keyof typeof tutorials;
