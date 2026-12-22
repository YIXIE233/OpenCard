export default {
  tutorial: {
    start: 'Start guide',
    later: 'Skip for now',
    next: 'Next',
    finish: 'Done',
    exit: 'End guide',
    retry: 'Find targets again',
    progress: '{current} / {total}',
    targetMissing:
      'Some areas are not visible. Return to the relevant page, expand the si' + 'debar, or adjust scrolling.',
    workbench: {
      title: 'Working in a project',
      overview: {
        title: 'Overview',
        description:
          'Your project is open. Next, meet the file tree and project management,' +
          ' then take a look at collaboration.',
      },
      files: {
        title: 'File tree',
        description: 'This folder is your project. Images and fonts you put here can be used' + ' in any card.',
      },
      management: {
        title: 'Project management',
        description: 'Fonts, icons, dictionaries, and other project settings live here. Open' + ' one to edit it.',
      },
      collaboration: {
        title: 'Collaboration',
        description:
          'Collaboration saves and compares past versions of your project.[br]Now' +
          ', [icon:mdiMouseLeftClick] click [icon:mdiAccountGroup] [code]Collabor' +
          'ation[/code].',
      },
    },
    blueprint: {
      title: 'Card documents',
      focusCard: 'Blue 4',
      compareCard: 'Red 3',
      overview: {
        title: 'Overview',
        description: 'This tutorial uses a deck of UNO cards to show you the master and card' + 's in a card document.',
      },
      document: {
        title: 'Card document',
        description:
          'You are editing a card document (.ocdocument). It makes a whole set of' +
          ' cards with the same layout and different content, such as UNO cards.',
      },
      openCard: { title: 'Look at a card', description: 'Now, [icon:mdiMouseLeftClick] click [code]Blue 4[/code].' },
      cardResult: {
        title: 'Card',
        description:
          'This is a card. Each card only records how it differs from the master;' +
          ' Blue 4 only records blue and the number 4.',
      },
      openMaster: {
        title: 'Look at the master',
        description: 'Now, [icon:mdiMouseLeftClick] click [code]Master[/code] at the top.',
      },
      masterResult: {
        title: 'Master',
        description:
          'This is the master, the design the whole deck shares. The oval and the' +
          ' position and font of the corner marks are all drawn here.',
      },
      pickCorner: {
        title: 'Select the corner mark',
        description: 'Now, [icon:mdiMouseLeftClick] click [code]Top-left corner[/code] in th' + 'e structure tree.',
      },
      resize: {
        title: 'Properties',
        description:
          'These are the properties of the top-left corner mark. Each element on ' +
          'the card is a block.[br]Now, set [code]font size[/code] to [code]14mm[' +
          '/code].',
      },
      backToCard: { title: 'Back to Blue 4', description: 'Now, [icon:mdiMouseLeftClick] click [code]Blue 4[/code].' },
      inherit: {
        title: 'Following the master',
        description:
          'The corner mark on Blue 4 grew too. Properties a card has not changed ' +
          'follow the master, so changing the master once updates all 8 cards.',
      },
      override: {
        title: 'Change just this one',
        description: 'Now, set [code]font color[/code] to [code]#000000[/code].',
      },
      overrideResult: {
        title: 'Override',
        description:
          'The corner mark on Blue 4 turned black. A property changed on one card' +
          ' is an override and affects only that card.',
      },
      compare: {
        title: 'Compare with other cards',
        description: 'Now, [icon:mdiMouseLeftClick] click [code]Red 3[/code].',
      },
      compareResult: {
        title: 'Only one card changed',
        description:
          'The corner mark on Red 3 is still white: the override only affects Blu' +
          'e 4. Both cards still follow the master for font size.',
      },
      return: { title: 'Back to Blue 4', description: 'Now, [icon:mdiMouseLeftClick] click [code]Blue 4[/code].' },
      reset: {
        title: 'Reset the override',
        description:
          'An overridden property shows [icon:mdiUndoVariant] on its right.[br]No' +
          'w, [icon:mdiMouseLeftClick] click [icon:mdiUndoVariant] next to font c' +
          'olor.',
      },
      resetResult: {
        title: 'Following the master again',
        description: 'The corner mark on Blue 4 is white again and matches the other cards.',
      },
      summary: {
        title: 'Summary',
        description:
          'The master holds the shared design, cards hold their own differences, ' +
          'and overrides can be reset any time.',
      },
    },
    initializeVersionControl: {
      title: 'Initialize repository',
      description:
        'You only need to do this once.[br]Now, [icon:mdiMouseLeftClick] click ' +
        '[icon:mdiSourceBranch] [code]Initialize repository[/code].',
      overview: {
        title: 'Overview',
        description:
          'This project has no repository yet. Once initialized, you can save and' + ' compare past versions.',
      },
    },
    versionControl: {
      title: 'Using the version manager',
      overview: {
        title: 'Overview',
        description: 'The repository is ready. Next, meet the version graph, the changes tre' + 'e, and checkpoints.',
      },
      sidebar: { title: 'Version control', description: 'Version control actions and lists live in the sidebar.' },
      graph: {
        title: 'Version graph',
        description: 'All versions are listed here over time. Expand one to see which files ' + 'it changed.',
      },
      changes: { title: 'Changes tree', description: 'Files changed since the last version are listed here.' },
      commit: {
        title: 'Create checkpoint',
        description:
          'When you finish a batch of changes, click [icon:mdiRocketLaunchOutline' +
          '] [code]Create checkpoint[/code] to save them as a version.',
      },
    },
    exportProject: {
      title: 'Exporting a project',
      overview: {
        title: 'Overview',
        description:
          'Exporting turns the cards in your project into images or PDFs. Next, m' +
          'eet export profiles, the preview, and the export button.',
      },
      profiles: {
        title: 'Export profiles',
        description:
          'Each profile decides what to export and how, such as a PDF for printin' + 'g and images for sharing.',
      },
      preview: { title: 'Export preview', description: 'This shows what the export will look like, live.' },
      properties: {
        title: 'Profile properties',
        description: 'Choose documents, format, paper, and more here. The preview updates as' + ' you go.',
      },
      submit: {
        title: 'Start exporting',
        description: 'When everything looks right, [icon:mdiMouseLeftClick] click [code]Expo' + 'rt[/code].',
      },
    },
    overview: {
      title: 'Interface tour',
      start: 'Show me around',
      welcome: {
        title: 'Welcome to OpenCard',
        description:
          'OpenCard helps you design cards, manage resources, and export your wor' + 'k. Would you like a quick tour?',
      },
      interaction: {
        title: 'Following the guide',
        description: 'When a highlighted area shows [icon:mdiMouseLeftClick] at its corner, ' + 'you can click it.',
      },
      navigation: {
        title: 'Feature navigation',
        description:
          'Switch between [icon:mdiPencilRuler] Workbench, [icon:mdiCheckerboard]' +
          ' Test, [icon:mdiCog] Settings, and other pages here.',
      },
      sidebar: { title: 'Sidebar', description: 'Shows actions and lists for the current page.' },
      content: { title: 'Main content', description: 'Shows the main content of the current page.' },
      titlebarMenus: { title: 'Menus', description: 'Common actions such as save and undo are here.' },
      titlebarTasks: {
        title: 'Task progress',
        description: 'Running tasks show up here. [icon:mdiMouseOutline] Hover for details.',
      },
      titlebarNotices: {
        title: 'Instant messages',
        description: 'Results and tips show up here. [icon:mdiMouseOutline] Hover for detail' + 's.',
      },
      bottomPanel: { title: 'Bottom panel', description: 'Check problems and output logs here.' },
      sidebarToggle: {
        title: 'Hide the sidebar',
        description:
          '[icon:mdiMouseLeftClick] Click [icon:mdiArrowCollapseLeft] to hide the' +
          ' sidebar and make room for editing.',
      },
      newProject: {
        title: 'New project',
        description:
          "Let's create your first project.[br]Now, [icon:mdiMouseLeftClick] cli" +
          'ck [icon:mdiPlus] [code]New project[/code].',
      },
    },
    createProject: {
      title: 'Create your first project',
      overview: {
        title: 'Overview',
        description: 'Next, you will pick a template, enter a name and location, and create ' + 'your first project.',
      },
      completed: 'Your first project is created and open. You are ready to start creatin' + 'g!',
      template: {
        title: 'Choose a template',
        description:
          'A template is the starting point of a new project. For your first one,' +
          ' Tutorial Project comes with a sample deck.[br]Now, [icon:mdiMouseLeft' +
          'Click] choose [code]Tutorial Project[/code].',
      },
      packages: {
        title: 'Choose packages',
        description:
          'Packages are ready-made icons, fonts, and other resources. Click [icon' +
          ':mdiPlus] to preinstall one, or skip this.',
      },
      name: {
        title: 'Project name',
        description: '[icon:mdiKeyboard] Enter a project name. It is also the name of the pr' + 'oject folder.',
      },
      location: {
        title: 'Save location',
        description:
          '[icon:mdiMouseLeftClick] Click [icon:mdiFolderOpenOutline] [code]Brows' +
          'e[/code] to choose where the project goes.',
      },
      create: {
        title: 'Create the project',
        description:
          'All set.[br]Now, [icon:mdiMouseLeftClick] click [icon:mdiFolderPlusOut' +
          'line] [code]Create project[/code].',
      },
    },
  },
  tips: {
    fourRingLogo: 'The four rings in the OpenCard icon are O-P-C-D.',
    welcomeCoverWall: 'The cover wall on the Welcome page randomly embeds your project covers' + '.',
    customLanguagePack: 'You can make your own language pack.',
    replayTutorial: 'To watch a tutorial again, just remove the matching tag under Viewed t' + 'utorials in Settings.',
  },
  resourcePackage: {
    builderTitle: 'Create package',
    buildTitle: 'Create package',
    contents: 'Package contents',
    contentsDescription:
      'Choose the fonts, icons, and custom blocks provided by the package, pl' + 'us project images to carry with it.',
    packagePreview: 'Package summary',
    packagePreviewDescription: 'Review the package identity and content counts before creating it.',
    noCandidates: 'This project has no packageable resources.',
    fonts: 'Fonts',
    projectFonts: 'Project fonts',
    fontCompositions: 'Font compositions',
    icons: 'Icons',
    customBlocks: 'Custom block collections',
    blockCount: '{count} custom blocks',
    images: 'Images',
    otherFiles: 'Other files',
    select: 'Add to package',
    deselect: 'Remove from package',
    build: 'Create package',
    building: 'Building…',
    built: 'Package {name} was created.',
    name: 'Package name',
    displayName: 'Display name',
    author: 'Author',
    version: 'Version',
    cancel: 'Cancel',
    fileType: 'Package',
    cover: 'Cover',
    coverNone: 'No cover',
    identityHint: "Author, package name and version must form author/package{'@'}version.",
  },
  packageManager: {
    add: 'Add package…',
    added: 'Added {name}.',
    title: 'Packages',
    empty: 'No packages installed yet.',
    unreadable: 'Files that cannot be read',
    reveal: 'Show in file manager',
    remove: 'Remove package',
    confirmRemove: 'Move {name} to Trash',
  },
  packageManifest: {
    description: 'View package information and the resources it provides.',
    unavailable: 'This package is no longer available.',
    information: 'Package information',
    name: 'Display name',
    coordinate: 'Coordinate',
    fingerprint: 'Content fingerprint',
    copyRow: 'Copy {label}: {value}',
    cover: 'Cover',
    coverAlt: 'Package cover preview',
    fonts: 'Fonts',
    noFonts: 'No public fonts.',
    iconSeries: 'Icon sets',
    noIconSeries: 'No public icon sets.',
    iconCount: '{count} icons',
    blocks: 'Custom block collections',
    noBlocks: 'No public custom block collections.',
    blockCount: '{count} custom blocks',
  },
};
