export default {
  tutorial: {
    start: '开始引导',
    later: '暂时跳过',
    next: '下一步',
    finish: '完成',
    exit: '结束引导',
    retry: '重新定位',
    progress: '{current} / {total}',
    targetMissing: '部分区域暂不可见，请返回对应页面、展开侧栏或调整滚动位置。',
    workbench: {
      title: '在项目中工作',
      overview: { title: '概述', description: '项目已经打开。接下来认识文件树和项目管理，再去看看协作。' },
      files: { title: '文件树', description: '这个文件夹就是你的项目。放进来的图片、字体，卡牌里都能直接用。' },
      management: { title: '项目管理', description: '项目的字体、图标、字典等设置都在这里，点开就能编辑。' },
      collaboration: {
        title: '项目协作',
        description:
          '协作用来存档和对比项目的历史版本。[br]现在，[icon:mdiMouseLeftClick] 点击 [icon:mdiAccountGr' +
          'oup] [code]协作[/code]。',
      },
    },
    blueprint: {
      title: '认识卡牌文档',
      focusCard: '蓝 4',
      compareCard: '红 3',
      overview: { title: '概述', description: '接下来用一套 UNO 牌，带你认识卡牌文档里的母版和卡牌。' },
      document: {
        title: '卡牌文档',
        description: '你正在编辑的是一个卡牌文档（.ocdocument），用来做一整套版式相同、内容不同的卡牌，比如 UNO 牌。',
      },
      openCard: { title: '看一张牌', description: '现在，[icon:mdiMouseLeftClick] 点击[code]蓝 4[/code]。' },
      cardResult: {
        title: '卡牌',
        description: '这是一张卡牌。每张卡牌只记自己和母版不同的地方，比如蓝 4 只记了蓝色和数字 4。',
      },
      openMaster: { title: '看看母版', description: '现在，[icon:mdiMouseLeftClick] 点击最上面的[code]母版[/code]。' },
      masterResult: { title: '母版', description: '这是母版，整套牌共用的设计。椭圆、角标的位置和字体都画在这里。' },
      pickCorner: {
        title: '选中角标',
        description: '现在，[icon:mdiMouseLeftClick] 在结构树里点击[code]左上角标[/code]。',
      },
      resize: {
        title: '属性',
        description:
          '这里是左上角标的属性，卡面上的每个元素都叫一个块。[br]现在，将[code]字号[/code]改为 [code]14mm[/code]。',
      },
      backToCard: { title: '回到蓝 4', description: '现在，[icon:mdiMouseLeftClick] 点击[code]蓝 4[/code]。' },
      inherit: {
        title: '跟随母版',
        description: '蓝 4 的角标也变大了。没单独改过的属性都跟随母版，所以改一次母版，8 张牌一起变。',
      },
      override: { title: '只改这一张', description: '现在，将[code]字体颜色[/code]改为 [code]#000000[/code]。' },
      overrideResult: { title: '覆写', description: '蓝 4 的角标变黑了。在单张牌上改的属性叫覆写，只影响这一张。' },
      compare: { title: '对比其他卡牌', description: '现在，[icon:mdiMouseLeftClick] 点击[code]红 3[/code]。' },
      compareResult: {
        title: '覆写只影响一张',
        description: '红 3 的角标还是白色，覆写只影响蓝 4；两张牌的字号都还跟着母版。',
      },
      return: { title: '回到蓝 4', description: '现在，[icon:mdiMouseLeftClick] 点击[code]蓝 4[/code]。' },
      reset: {
        title: '重置覆写',
        description:
          '被覆写的属性右侧有 [icon:mdiUndoVariant]。[br]现在，[icon:mdiMouseLeftClick] 点击字体颜色' +
          '右侧的 [icon:mdiUndoVariant]。',
      },
      resetResult: { title: '恢复跟随母版', description: '蓝 4 的角标变回白色，又和其他牌一致了。' },
      summary: { title: '小结', description: '母版管共同的设计，卡牌管各自的不同，覆写随时可以重置。' },
    },
    initializeVersionControl: {
      title: '初始化版本库',
      description:
        '初始化只需要做一次。[br]现在，[icon:mdiMouseLeftClick] 点击 [icon:mdiSourceBranch] [c' +
        'ode]初始化版本库[/code]。',
      overview: { title: '概述', description: '这个项目还没有版本库。初始化之后，就能存档和对比项目的历史版本。' },
    },
    versionControl: {
      title: '使用版本管理器',
      overview: { title: '概述', description: '版本库已就绪。接下来认识版本图表、更改树和存档点。' },
      sidebar: { title: '版本管理', description: '版本管理的操作和列表都在侧边栏里。' },
      graph: { title: '版本图表', description: '这里按时间列出所有版本，点开能看到每次改了哪些文件。' },
      changes: { title: '更改树', description: '这里列出自上个版本以来改过的文件。' },
      commit: {
        title: '创建存档点',
        description: '改完一批，点击 [icon:mdiRocketLaunchOutline] [code]创建存档点[/code]，就存成了一个版本。',
      },
    },
    exportProject: {
      title: '导出项目',
      overview: {
        title: '概述',
        description: '导出会把项目里的卡牌生成图片或 PDF。接下来认识导出配置、预览和导出按钮。',
      },
      profiles: {
        title: '导出配置',
        description: '每份配置决定导出什么、导出成什么样，比如一份打印用 PDF、一份分享用图片。',
      },
      preview: { title: '导出预览', description: '这里实时显示导出后的样子。' },
      properties: { title: '配置属性', description: '在这里选择文档、格式、纸张等，预览会同步更新。' },
      submit: { title: '开始导出', description: '确认无误后，[icon:mdiMouseLeftClick] 点击[code]导出[/code]。' },
    },
    overview: {
      title: '界面介绍',
      start: '介绍一下',
      welcome: {
        title: '欢迎来到 OpenCard',
        description: 'OpenCard 帮你设计卡牌、管理资源、导出作品。需要先介绍一下界面吗？',
      },
      interaction: {
        title: '跟着引导操作',
        description: '高亮区域右下角有 [icon:mdiMouseLeftClick] 时，可以直接点击操作。',
      },
      navigation: {
        title: '功能导航',
        description:
          '在这里切换 [icon:mdiPencilRuler] 工作台、[icon:mdiCheckerboard] 测试台、[icon:mdiCo' + 'g] 设置等页面。',
      },
      sidebar: { title: '侧边栏', description: '显示当前页面的操作和列表。' },
      content: { title: '主内容区', description: '显示当前页面的主要内容。' },
      titlebarMenus: { title: '菜单', description: '保存、撤销等常用操作在这里。' },
      titlebarTasks: {
        title: '任务进度',
        description: '正在进行的任务显示在这里，[icon:mdiMouseOutline] 悬浮查看详情。',
      },
      titlebarNotices: {
        title: '即时消息',
        description: '操作结果和提示显示在这里，[icon:mdiMouseOutline] 悬浮查看详情。',
      },
      bottomPanel: { title: '底部面板', description: '查看问题提示和输出记录。' },
      sidebarToggle: {
        title: '收起侧边栏',
        description: '[icon:mdiMouseLeftClick] 点击 [icon:mdiArrowCollapseLeft] 收起侧边栏，腾出编辑空间。',
      },
      newProject: {
        title: '新建项目',
        description:
          '来创建第一个项目吧。[br]现在，[icon:mdiMouseLeftClick] 点击 [icon:mdiPlus] [code]新建项目' + '[/code]。',
      },
    },
    createProject: {
      title: '创建第一个项目',
      overview: { title: '概述', description: '接下来带你选好模板、填写名称和位置，创建第一个项目。' },
      completed: '第一个项目已创建并打开，可以开始创作了！',
      template: {
        title: '选择模板',
        description:
          '模板决定新项目的起点。第一次使用推荐新手教程，自带一套示例卡牌。[br]现在，[icon:mdiMouseLeftClick] 选择[cod' +
          'e]新手教程[/code]。',
      },
      packages: {
        title: '选择包',
        description: '包是现成的图标、字体等资源，点击 [icon:mdiPlus] 可以预装到新项目，不需要可以跳过。',
      },
      name: { title: '项目名称', description: '[icon:mdiKeyboard] 填写项目名称，它也是项目文件夹的名字。' },
      location: {
        title: '保存位置',
        description:
          '[icon:mdiMouseLeftClick] 点击 [icon:mdiFolderOpenOutline] [code]浏览[/code' + ']，选择项目放在哪里。',
      },
      create: {
        title: '创建项目',
        description:
          '一切就绪。[br]现在，[icon:mdiMouseLeftClick] 点击 [icon:mdiFolderPlusOutline] [c' + 'ode]创建项目[/code]。',
      },
    },
  },
  tips: {
    fourRingLogo: 'OpenCard 的四环图标是 O-P-C-D。',
    welcomeCoverWall: '欢迎页的背景墙会随机嵌入你的项目封面。',
    customLanguagePack: '你可以自制语言包。',
    replayTutorial: '想再看一遍教程，只需要去设置里把对应的“看过的教程”叉掉。',
  },
  resourcePackage: {
    builderTitle: '制作包',
    buildTitle: '制作包',
    contents: '包内容',
    contentsDescription: '选择包对外提供的字体、图标、自定义块，以及要随包携带的项目图片。',
    packagePreview: '包摘要',
    packagePreviewDescription: '制作前检查包的基本信息和内容数量。',
    noCandidates: '当前项目没有可制作的资源。',
    fonts: '字体',
    projectFonts: '项目字体',
    fontCompositions: '字体组合',
    icons: '图标',
    customBlocks: '自定义块集合',
    blockCount: '{count} 个自定义块',
    images: '图片',
    otherFiles: '其他文件',
    select: '加入包',
    deselect: '移出包',
    build: '制作包',
    building: '正在构建…',
    built: '包 {name} 已创建。',
    name: '包名',
    displayName: '显示名称',
    author: '作者',
    version: '版本',
    cancel: '取消',
    fileType: '包',
    cover: '封面',
    coverNone: '未设置封面',
    identityHint: "作者、包名与版本要能拼成 作者/包名{'@'}版本。",
  },
  packageManager: {
    add: '添加包…',
    added: '已加入 {name}。',
    title: '包',
    empty: '还没有装任何包。',
    unreadable: '读不出来的文件',
    reveal: '在文件管理器里显示',
    remove: '移除包',
    confirmRemove: '将 {name} 移到回收站',
  },
  packageManifest: {
    description: '查看包信息和对外提供的资源。',
    unavailable: '这个包已不可用。',
    information: '包信息',
    name: '显示名称',
    coordinate: '坐标',
    fingerprint: '内容特征码',
    copyRow: '复制{label}：{value}',
    cover: '封面',
    coverAlt: '包封面预览',
    fonts: '字体',
    noFonts: '没有公开字体。',
    iconSeries: '图标集',
    noIconSeries: '没有公开图标集。',
    iconCount: '{count} 个图标',
    blocks: '自定义块集合',
    noBlocks: '没有公开自定义块集合。',
    blockCount: '{count} 个自定义块',
  },
};
