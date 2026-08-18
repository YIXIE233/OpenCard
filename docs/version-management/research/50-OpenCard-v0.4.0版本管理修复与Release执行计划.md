# OpenCard v0.4.0 版本管理修复与 Release 执行计划

文档状态：仅计划，尚未执行修复

日期：2026-08-10

## 1. 目标和基线

目标是在 OpenCard v0.4.0 最新本地上游基线之上，把版本管理 fork 收敛成一个：

- PRD 功能闭环完整；
- 真实用户操作可达；
- 数据与历史一致；
- 普通 OpenCard 功能无退行；
- Dev、release 二进制和安装包均通过验证；
- 可作为单一 PR 审查；
- 可在本地生成完整 release candidate 的工作树。

当前固定基线：

```text
上游工作树：D:/opencard/main
上游提交：main@182bb8c
上游版本：v0.4.0-2-g182bb8c

功能工作树：D:/opencard/version-management
当前分支：integration/version-management-v0.4.0-upstream-182bb8c
当前提交：64fcff7
功能分支：feat/version-management -> 64fcff7
差异规模：103 files changed, +12772/-230
```

`main` 继续作为干净 golden baseline。所有修复、测试和 release 收口都在版本管理工作树的新稳定化分支进行，不修改 `main`。

## 2. 对“完整有效、无 bug、无退行”的工程解释

“零 bug”不是可穷尽证明的命题。本计划把它转换为可验证的 release 合同：

1. PRD 中每个功能有可执行测试和真实用户证据。
2. 当前已知故障都有修复前红灯和修复后绿灯。
3. 所有数据写入验证 UI、状态、磁盘/sidecar 和重启四个平面。
4. v0.4.0 原有功能运行同一回归套件并进行普通模式视觉对照。
5. release 二进制、NSIS、MSI 不使用 Dev 结果替代。
6. 未发现 P0/P1；P2 必须有明确影响、证据和维护者决定。
7. 没有未解释的范围外功能、协议、依赖或架构改动。

权威测试合同为：

- `47-版本管理系统测试与视觉验收标准.md`
- `44-OpenCard版本管理系统开发版PRD.md`

## 3. 当前实现分类

### 3.1 已有实现，但真实链路已确认故障

- “更改”中的 commit/Local History 点击后打开 Diff。
- `version_prepare_compare` 失败时，前端只留下统一 `OC-E7005`，内部 `phase/diagnosticId` 未进入有效诊断证据。
- 原编辑器仍留在屏幕，用户缺少明确的 compare 失败结果。

### 3.2 已有实现和单元测试，但尚缺部署版闭环

- 项目历史初始化与 white-list snapshot。
- 普通保存回执和 Local History。
- 保存版本与自动版本号。
- 保存并发布只形成一个 commit。
- 版本列表、版本信息、发布和发布说明。
- 单文件恢复、项目整体恢复和事务收尾。
- Monaco、Dictionary、Project、Fonts、Icons、图片、字体、自定义块 Diff。
- 历史卡牌的字体、图标、Custom Block 和资源隔离。
- observe-only 写命令门禁。

这些能力当前有 model/component/native 测试，不能直接标记为 release 完成；必须逐项进入桌面和安装包用户流程。

### 3.3 与最终 PRD 仍有明确形态差距

当前 `SnapshotCardDiffEditor` 是两个完整 `CardDesignEditor` 并排。它证明了两侧快照和资源环境，但还没有达到最终卡牌 Diff：

- 一套卡牌树；
- 一套结构树；
- 一套属性面板；
- 一次选择同时驱动两侧；
- 对象、组件和字段真实增删改标记；
- 左右/上下/单侧布局；
- 同步或独立的 pan/zoom；
- Diff 控制并入原画布右下角控件。

该差距属于正式功能补齐，不应与当前点击故障一起做成一个大补丁。

### 3.4 已确认保持的首期边界

- `.ocblock` 使用完整包查看器比较，不增加 ZIP 内部逐文件 Diff 引擎。
- “更改”单击历史条目打开 Diff；首期不新增任意 A/B 选择器。
- 右键只验证当前已有 action；是否增加“查看 Diff”不纳入本轮修复。
- 不增加自动保存、远端 Git、branch、stage、push、在线协作和发布导出联动。
- 不改变产品版本号/tag；本计划中的 release 指可安装候选产物，正式版本号由上游维护者决定。

## 4. 分支与提交策略

### 4.1 稳定化分支

执行阶段从 `64fcff7` 新建：

```text
stabilize/version-management-v0.4.0
```

理由：

- 保留当前 integration 和 feat 指针作为可回退快照。
- 测试基础设施、已知故障修复、功能补齐和 release 收口形成独立审查阶段。
- 稳定化失败时可以直接比较或丢弃该分支，不污染 golden main。

### 4.2 推荐提交序列

```text
test(versioning): reproduce desktop history comparison failure
test(versioning): cover native compare diagnostics and lifecycle
fix(versioning): restore history comparison session preparation

test(versioning): characterize complete saved-version workflows
fix(versioning): close versioning workflow gaps

test(versioning): characterize card comparison workspace
feat(versioning): integrate unified card comparison workspace

test(versioning): cover installed desktop version workflows
fix(versioning): harden release-only behavior

docs(versioning): document embedded project history
```

实际提交可进一步拆小，但不得把“测试先红、修复变绿”的顺序倒置，也不得用一个超大提交混合根因修复、卡牌重构和视觉调整。

### 4.3 每阶段回退点

- R0：`64fcff7`，当前只读审计基线。
- R1：桌面 E2E 和红灯已建立，生产行为尚未变。
- R2：Diff 入口根因修复完成。
- R3：所有非卡牌版本管理流程闭环。
- R4：卡牌最终 Diff 完成。
- R5：release/installer hardening 完成。
- R6：最终 RC commit。

每个回退点都要求工作树干净、相关测试结果归档、没有依赖下一阶段才能启动的半成品入口。

## 5. Phase 0：冻结产品合同和基线

### 工作

1. 以 44 号 PRD、47 号测试标准和当前 v0.4.0 源码建立需求追踪表。
2. 为每一条需求标记：implemented、broken、unproven、missing、out-of-scope。
3. 记录 `main@182bb8c` 的全量测试、lint、build、Tauri 启动和普通页面截图基线。
4. 记录 `64fcff7` 的同一套基线。
5. 保存两个工作树对相同 F2 fixture 的项目文件 hash manifest。

### 退出门

- 每个 PRD 功能只有一个明确状态。
- 当前普通 OpenCard 回归基线可重复。
- 不以 48 号旧“全通过”记录代替新的现场结果。

## 6. Phase 1：建立测试基础和当前故障红灯

### 6.1 桌面 E2E 基础

优先评估并采用 Tauri 官方推荐的 WebdriverIO + `@wdio/tauri-service`：

- 独立 `e2e` 目录和 npm script。
- 测试依赖不进入生产 bundle。
- 使用现有 `data-oc-*`，只在缺少稳定选择器时为 owner 元素补最小标记。
- fixture、应用数据 sidecar 和证据目录隔离。
- 能启动 Dev 和指定 release exe。
- 每次关键用例从冷启动开始并负责退出进程。

### 6.2 先建立五条红灯

严格实现 47 号文档：

- `REG-DIFF-001` 普通保存 Local History 单击 Diff。
- `REG-DIFF-002` 保存版本 commit 单击 Diff。
- `REG-DIFF-003` 冷启动后打开既有历史 Diff。
- `REG-DIFF-004` 原生错误诊断保真。
- `REG-DIFF-005` 重复激活、关闭和 lease 清理。

### 6.3 红灯有效性

- 在当前 `64fcff7` 连续三次稳定失败。
- 失败断言是“Diff host 没有出现/真实内容没有显示”。
- fixture 创建、应用启动、选择器和等待机制本身成功。
- 保存、历史条目和 sidecar commit 已建立。
- 失败证据包含截图、录屏、App Console、native stderr 和 sidecar manifest。

### 退出门

当前用户故障已经由机器可重复，不再依赖一次人工观察。

## 7. Phase 2：定位并修复 Compare 根因

### 7.1 诊断顺序

1. 直接调用当前项目身份对应的 `version_prepare_compare`，保存完整 native DTO。
2. 确认失败发生在 request validation、identity、commit lookup、tree materialization、current snapshot 或 response serialization 的哪一阶段。
3. 对比 Rust temp fixture 与真实 sidecar 的结构差异。
4. 检查 commit id、relative path、managed whitelist、canonical root、generation 和 Windows 路径。
5. 检查 compare 目录建立与清理的时序。
6. 检查 Tauri IPC DTO 字段名和序列化契约。
7. 检查 `OcTree node.activate -> Shell -> openCompare` 是否存在第二个独立问题。

不得先猜测版本不存在或路径错误后直接打补丁。根因以 native phase、输入值和最小复现测试为证据。

### 7.2 修复原则

- 在最窄的真实 owner 修复一次。
- 不增加第二条 compare 路径。
- 不把失败静默转成空白 Diff。
- 保留完整 native 诊断到 App Console；用户界面使用现有错误系统。
- compare 失败后来源 editor、dirty 和文件内容保持。
- 成功与失败都清理 lease。

### 7.3 修复后回归

- 五条 REG 测试全部转绿。
- Rust 增加最靠近根因的真实存储回归。
- Shell/composable 增加错误和成功集成回归。
- Dev 与 release exe 都打开真实 Monaco Diff。
- 连续 20 次开关无 lease/model/listener 泄漏。

### 退出门

“修改 -> 保存 -> 更改 -> 点击历史 -> Diff -> 关闭返回”在 E3/E4 中形成完整闭环。

## 8. Phase 3：非卡牌版本管理闭环审计与修复

按用户旅程而不是按源码目录推进。

### WP-A 普通保存与 Local History

- `Ctrl+S`、文件菜单、关闭保护、保存版本批量保存四类入口。
- 连续保存、保存中继续输入、切文件不保存、多文件 dirty。
- `.ocproject/.oclocale/.ocfonts/.ocicons/.ocblocks` canonical saver。
- 相同内容去重、容量、损坏条目、恢复和重启。

### WP-B 保存版本与版本列表

- 首版 `v0.0.1`、patch 递增、无空 commit。
- dirty overlay 预览、确认期间变化和 CAS。
- `.ocproject.version` 中性投影。
- 版本列表、状态、详情、焦点和重启。

### WP-C 发布

- 发布最新 tip、历史版本、保存并发布。
- 最新干净 tip 改号。
- tag metadata、发布说明修订、首次发布时间。
- 发布不复制 commit、不触发导出。

### WP-D 更改与通用 Diff

- 两来源排序、切文件、空态、错误态、分页和键盘。
- Monaco、Dictionary、Project、Fonts、Icons、Custom Blocks、资源文件。
- 新增、删除、修改、内容相同和 parser fallback。
- 只读 mutation gate、资源隔离、关闭恢复。

### WP-E 单文件和项目恢复

- dirty 三选一保护。
- CAS、原子文件替换、watcher pause/reconcile。
- restore journal 各阶段失败和重启收尾。
- `.git`、排除文件、项目外资源不受影响。
- 恢复后 Custom Block/font/icon/dictionary/profile 全部 reload。

每个 WP 的执行顺序：

```text
补 characterization
-> 运行真实桌面流程
-> 记录缺口
-> 最小修复
-> 定向回归
-> 该 WP 完整用户闭环
```

### 退出门

47 号测试标准中除卡牌最终 Diff、部署和视觉外的所有场景通过。

## 9. Phase 4：卡牌最终 Diff 工作区

### 9.1 设计保持

- 完整复用当前 `CardDesignEditor` 页面和 owner。
- compare 是原编辑器的只读上下文，不另造卡牌页面。
- `SnapshotCardDiffEditor` 当前双实例只作为已验证的数据/资源接入参考，不作为最终布局。
- 原有卡牌模型、渲染、树、PropertyEditor、视口和命令 composable 保持唯一实现。

### 9.2 测试先行切片

1. 文档/卡面/实例/组件 ordered pairing。
2. 当前侧顺序和缺失对象占位。
3. 一套卡牌树和一套结构树显示真实加减状态。
4. 共享选择投影到两侧卡面。
5. 一套属性面板显示 A/B 字段，仅真实变化着色。
6. 左右、上下、历史单侧、当前单侧布局。
7. pan/zoom 同步与解除同步。
8. observe-only 下所有写入口零 intent。
9. 两侧字体、图标、图片、Custom Block 资源来自各自 snapshot。
10. 关闭后原 editor 状态完整恢复。

### 9.3 实现切片

- 先扩展原 Card Designer 的 compare context 和只读投影。
- 再接一套共享树/选择/属性 owner。
- 再接双 viewport 和右下角 Diff 布局控制。
- 最后加入加减标记和视觉收口。

不得为了快速完成复制卡牌树、结构树、属性系统或命令体系。若某项需要复制整页，暂停并重新确认现有 owner 的扩展点。

### 退出门

- 卡牌 24+ 深度场景通过。
- 原普通 Card Designer 与 `main@182bb8c` 行为和视觉无退行。
- 1920x1080 主视图及最小 1280x720 都可用。

## 10. Phase 5：v0.4.0 全面回归

版本管理改变了 Shell、EditorSession、ProjectStore、OcTree、多个编辑器和 Card Designer，因此回归范围必须覆盖全部 v0.4.0 主线。

### 10.1 普通工作流

- 新建空项目和模板项目。
- 打开、切换、关闭项目。
- 打开、编辑、保存和关闭所有可写文件。
- dirty 关闭保护、保存/放弃/取消。
- 文件树新建、删除、重命名、移动和外部刷新。
- 深色/浅色、菜单、快捷键、焦点和更新提示。

### 10.2 Card Designer

- 蓝图、实例、override/reset、binding、数据表。
- 树选择、拖动、resize、undo/redo、属性编辑。
- Custom Block 插入、打包、解包、导出和注册。
- 卡面渲染、字体、图标、图片、Markdown、二维码和 shape。

### 10.3 项目资源

- Project Profile 全部分区。
- Dictionary 表格。
- Font 注册、字体集、预览、命中和回退。
- Icon 注册、atlas、crop、rotation、pixelated。
- Custom Block 库导入、注册表、包查看器和资源生命周期。

### 10.4 导入导出

- 卡牌导出、数据表工作簿导入。
- 项目模板导出/导入。
- 图标包导入。
- Custom Block 导出、自回导和库导入。
- 发布版本期间没有隐式触发以上动作。

### 10.5 基线对比

- 在 `main@182bb8c` 和候选分支对同一 fixture 执行相同普通流程。
- 比较项目文件 SHA-256、导出物、错误记录和页面截图。
- 版本功能没有参与的操作应产生等价业务结果。
- 普通模式新增像素区域仅允许版本管理入口；编辑器内部普通模式不得漂移。

### 退出门

现有全量测试、全部 v0.4.0 主流程和普通模式视觉对照通过。

## 11. Phase 6：Release candidate 构建与部署验证

### 11.1 干净构建

从干净依赖和干净工作树执行：

```text
npm ci
npm run lint:ui
npm run build
npm test -- --reporter=dot
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --no-bundle
npm run tauri build
git diff --check
```

记录 Node、npm、Rust、Cargo、Tauri CLI、WebView2、Windows 和依赖锁文件 hash。

### 11.2 产物

- `OpenCard.exe` release 二进制。
- NSIS `-setup.exe`。
- MSI。
- 每个产物的 SHA-256、大小、构建时间和 commit SHA。
- 构建日志和 warning 分类。

### 11.3 release 二进制流程

执行 47 号标准 E4 全部 8 条，并额外覆盖：

- 文件关联启动。
- 无 DevTools 的错误展示。
- 连续冷启动。
- 完整卡包全部 Diff 类型。
- 恢复后关闭并重开。

### 11.4 NSIS/MSI 安装流程

在干净 Windows 用户或还原后的 VM 分别执行：

- 安装、开始菜单启动、文件关联。
- 保存、Local History、保存版本、发布、Diff、单文件恢复、项目恢复。
- 退出和重启。
- 覆盖安装/升级。
- 卸载后项目文件完整。

NSIS 和 MSI 至少各完成一次安装/启动/卸载；完整用户流程可在上游计划主要分发的 Windows 安装格式执行。

### 11.5 三平台边界

- Windows：完整自动化、人工操作、release 和 installer。
- Linux/macOS：CI 编译、前端/Rust 测试、Tauri bundle 和基础启动 smoke。
- 在获得对应平台 runner 前，不把 Windows 结果写成三平台运行结论。

### 退出门

release/installer 用户闭环通过，产物可复现，项目和 sidecar 重启一致。

## 12. Phase 7：视觉与交互签字

按 47 号标准固定：

- 1280x720、1440x900、1920x1080、2560x1440。
- 深色和浅色。
- 上游普通页、候选普通页、Diff 无选中、Diff 有真实变化。
- Shell、Monaco、Card、Project、Dictionary、Fonts、Icons、Custom Blocks、图片和字体。

人工逐项确认：

- 原版结构、图标 token/tone、控件、字体、间距、滚动条。
- hover、selected、focus、disabled、readonly、pointer。
- 所有可见按钮都有真实行为。
- 未变化内容保持中性。
- 纯增、纯删、增删并存标记语义正确。
- 关闭 Diff 返回原文件、selection、scroll 和 viewport。
- 普通编辑器不因 compare 能力出现布局退行。

任何未解释的普通模式视觉差异都阻止 release 收口。

## 13. Phase 8：最终审查与 PR 形态

### 13.1 代码审查

- `git diff main...stabilize/version-management-v0.4.0` 全量审查。
- 每个修改文件追溯到 PRD 或测试基础设施。
- 重点审查 103 个当前变更文件中的 owner 边界、12k 新增代码和 native 数据写入。
- 搜索复制页面、重复 serializer、重复 whitelist、平行 editor/store、硬编码颜色/图标、临时 debug 和失效入口。
- 复核 git2/libgit2、测试依赖和许可证。

### 13.2 数据审查

- 用户已有 `.git` 前后 manifest 相同。
- 白名单内容进入版本，排除内容保持项目原状。
- dirty draft、Local History、commit、tag 和 restore 的语义不混淆。
- compare cache/journal/rollback/sidecar 不出现在项目树。
- 失败和崩溃后没有两版混合项目。

### 13.3 文档审查

进入 PR 的文档只保留作者需要的：

- 用户功能说明。
- 内嵌历史存储边界。
- 保存、发布、恢复和 Diff 语义。
- git2/libgit2 许可证与构建说明。
- 测试命令和平台结果。

`_local_learning`、旧草图、证据包和 portable toolchain 不进入 PR。

### 13.4 分支收口

所有门禁通过后：

```text
feat/version-management --ff-only--> stabilize/version-management-v0.4.0
```

保持 `main` 原样。当前阶段不 fork、不 push；只有用户之后明确要求时再配置个人 GitHub fork 和 PR。

## 14. Release 阻断条件

以下任一项存在时保持 RC 未通过：

- “更改”历史条目在 Dev、release 或安装包中点击后没有真实 Diff。
- 保存成功但 Local History/commit/tag 状态与磁盘不一致。
- 发布生成第二个内容 commit。
- 恢复产生混合项目或破坏用户 `.git`/排除文件。
- compare 使用当前资源冒充历史资源。
- compare 模式存在可绕过的写入口。
- 卡牌 Diff 仍以双完整编辑器并排作为最终交付。
- 普通 v0.4.0 Card/Custom Block/资源/导出流程退行。
- release/installer 只做启动截图，没有完整用户闭环。
- 关键 E2E 存在不稳定通过、残留进程、lease 或 journal。
- 普通模式存在未解释视觉漂移。
- 测试结果、构建产物和 commit SHA 不能对应。

## 15. 最终交付物

1. `stabilize/version-management-v0.4.0` 完整本地分支。
2. 逐阶段可审查提交和回退点。
3. 需求追踪矩阵。
4. 自动化测试结果。
5. Dev、release 和 installed-app E2E 结果。
6. v0.4.0 普通功能回归结果。
7. 视觉基线、diff 图和人工签字。
8. 项目/sidecar 数据一致性 manifest。
9. release exe、NSIS、MSI 及 SHA-256。
10. 最终 release readiness 报告，明确通过项、警告和剩余 P2。

## 16. 推荐实际推进顺序

```text
第一批：Phase 0-2
  目标：真实红灯 + Compare 根因修复

第二批：Phase 3
  目标：非卡牌所有版本管理闭环

第三批：Phase 4
  目标：最终卡牌 Diff

第四批：Phase 5
  目标：v0.4.0 全面无退行回归

第五批：Phase 6-7
  目标：release/installer + 严格视觉验收

第六批：Phase 8
  目标：代码、数据、文档和分支收口
```

任何一批失败都停留在本批根因和证据，不提前进入下一批，也不以“后续再补”保留失效入口。
