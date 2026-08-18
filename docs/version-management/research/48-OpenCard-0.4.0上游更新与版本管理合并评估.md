# OpenCard 0.4.0 上游更新与版本管理合并评估

## 1. 结论

- 干净参考工作树 main 已从 98d0d5e 快进到 553ab42，对应 OpenCard 0.4.0。
- feat/version-management 仍停在 cc8a01d，本轮没有合入上游，也没有新增提交。
- 功能分支与上游共同基线仍是 98d0d5e。当前相对 origin/main 为 ahead 22, behind 41。
- 三方合并模拟显示 23 个双方重叠文件中有 7 个文本冲突。最小语义解冲突后，UI lint、前端构建和 27 项 Rust 测试通过。
- 合并难点不在 Git 文本冲突数量，而在 0.4.0 新增的 Custom Block 项目契约需要进入版本保存、Local History、恢复和快照 Diff 全链路。
- 单纯完成 Git merge 的难度为中低；达到原 PRD 的完整行为一致性，难度为中高。推荐在独立 integration 分支一次合入 main，再按契约补齐并验收，最后快进 feat/version-management。

## 2. 更新结果

| 项目 | 结果 |
| --- | --- |
| 旧 main | 98d0d5e，chore(release): reset notes after v0.3.4 |
| 新 main | 553ab42，chore(release): reset notes after v0.4.0 |
| 发布标签 | v0.4.0，标签提交 2b01830 |
| 上游提交数 | 41 |
| 变化规模 | 136 files changed, 7994 insertions, 363 deletions |
| 文件状态 | 44 个新增，92 个修改 |
| 测试文件变化 | 51 个 spec 文件 |
| main 工作树 | 干净，HEAD 与 origin/main 一致 |
| 功能分支 | cc8a01d，工作树干净，ahead 22 / behind 41 |
| 实验工作树 | 仍停在 98d0d5e，本轮未更新 |

## 3. 上游 0.4.0 的完整变化主线

### 3.1 Custom Block 成为正式项目能力

0.4.0 新增了两类项目文件：

- 项目根注册表 .ocblocks
- 可移植二进制包 .ocblock

对应新增了：

- .ocblock ZIP 与 block.json schema v1
- 包路径、资源路径、大小写身份和接口哈希校验
- Custom Block 注册表编辑器与包查看器
- 从项目容器导出 Custom Block 的对话框和应用服务
- 包内字体、图片、图标资源收集、去重、加载和释放
- 嵌套 Custom Block 展开与导出物化
- 实例 ID 和 location ID 命名空间化
- 公开字段、字段引用分析、默认值和 resize 策略
- 导出后自回导校验
- 导入冲突、接口冲突、加载失败和渲染失败反馈

### 3.2 卡牌模型与渲染管线扩展

主要变化位于：

- src/entities/card/schema.ts
- src/entities/card/model.ts
- src/entities/card/tree.ts
- src/features/card-rendering/expandCustomBlocks.ts
- src/features/card-rendering/renderPipeline.ts
- src/features/card-rendering/components/CustomBlockRenderer.vue
- src/features/card-rendering/components/NativeBlockRenderer.vue

Custom Block 在卡牌文档中保存轻量引用。渲染前由当前项目 catalog 找到包，校验 interfaceHash，应用公开字段覆盖，命名空间化内部身份，再展开为原生 Block 子树。展开后继续使用原有 parser 和 Vue 渲染组件。

这意味着版本 Diff 中的历史卡牌不能只读取历史 .ocdocument 文本；只要卡牌引用 Custom Block，历史 .ocblocks 和对应 .ocblock 包也属于正确渲染所需的快照闭包。

### 3.3 Card Designer 工作流扩展

CardDesignEditor 新增：

- Custom Block 插入菜单
- 容器打包、解包和导出入口
- 导出资源预览
- 导出后注册确认
- Custom Block 实例选择映射
- 公开字段限制
- 宽高锁定与 resize 轴控制

这部分与版本管理的 observe-only 卡牌对比共用同一编辑器和同一组命令 composable，因此是本次合并的核心交界。

### 3.4 项目 Store 与资源生命周期扩展

projectStore 新增：

- projectCustomBlockCatalog
- projectCustomBlockRuntimeCatalog
- projectCustomBlockIconCatalog
- Custom Block 字体与资源 session
- generation-aware reload 队列
- 注册表保存、加载、导入和注册
- watcher 对 .ocblocks 和 .ocblock 的重载
- 项目切换和关闭时的资源释放

这不是单个编辑器功能，而是项目级运行环境。版本恢复和历史快照预览都必须尊重这套生命周期。

### 3.5 Shell、文件类型和通用 UI 扩展

- fileTypes.ts 注册 .ocblocks 与 .ocblock。
- editorRegistry.ts 注册 custom-block-registry 与 custom-block-package。
- OpenCardShell.vue 增加创建 .ocblocks、打开 .ocblock 和项目模板导出处理。
- external_open.rs 与 Tauri 配置加入 Custom Block 文件关联。
- OcTree 新增 actionVisibility、renameSelection 和共享图标裁切渲染语义。
- OcOverflowText 成为新的标准组件。
- 中英文 i18n、图标 token、主题 token 和发布文档同步扩展。

### 3.6 代码规模分布

| 区域 | 文件数 | 新增 | 删除 |
| --- | ---: | ---: | ---: |
| features/workspace | 37 | 3513 | 34 |
| components | 16 | 974 | 18 |
| card-rendering | 24 | 912 | 86 |
| card-designer | 16 | 847 | 47 |
| tasks | 2 | 586 | 0 |
| entities | 8 | 395 | 84 |
| locales | 2 | 190 | 12 |
| shared | 9 | 175 | 2 |
| shell | 8 | 79 | 58 |
| src-tauri | 4 | 41 | 5 |

## 4. 与版本管理分支的实际重叠

功能分支自共同基线修改 82 个文件，上游修改 136 个文件，交集为 23 个：

1. opencard-app/src-tauri/Cargo.lock
2. opencard-app/src-tauri/Cargo.toml
3. opencard-app/src/components/editors/ProjectConfigEditor.spec.ts
4. opencard-app/src/components/editors/ProjectConfigEditor.vue
5. opencard-app/src/components/standard/OcTree.spec.ts
6. opencard-app/src/components/standard/OcTree.vue
7. opencard-app/src/features/card-designer/CardDesignEditor.navigation.spec.ts
8. opencard-app/src/features/card-designer/CardDesignEditor.vue
9. opencard-app/src/features/card-designer/useCdeDataTableCommands.ts
10. opencard-app/src/features/card-designer/useCdePropertyPanelState.ts
11. opencard-app/src/features/card-designer/useCdeSelectionCommands.ts
12. opencard-app/src/features/card-designer/useCdeTreeOps.ts
13. opencard-app/src/features/editor-runtime/registry/editorRegistry.ts
14. opencard-app/src/features/shell/OpenCardShell.vue
15. opencard-app/src/features/shell/composables/useShellFileTree.spec.ts
16. opencard-app/src/features/workspace/store/editorSessionStore.autosave.spec.ts
17. opencard-app/src/features/workspace/store/editorSessionStore.ts
18. opencard-app/src/features/workspace/store/projectStore.ts
19. opencard-app/src/locales/en-US.ts
20. opencard-app/src/locales/zh-CN.ts
21. opencard-app/src/shared/ui/icon/iconPacks.ts
22. opencard-app/src/shared/ui/icon/iconTokens.ts
23. opencard-app/src/shared/ui/tree/tree.types.ts

Cargo 依赖合并结果稳定：OpenCard 版本更新为 0.4.0，同时保留 git2 0.21.0、vendored-libgit2、serde_json preserve_order、tempfile 和 Windows 文件系统能力。

## 5. 七个真实文本冲突

| 文件 | 双方意图 | 推荐解法 |
| --- | --- | --- |
| OcTree.spec.ts | 版本列表 description 测试；上游 atlas crop thumbnail 测试 | 两个测试并列保留 |
| CardDesignEditor.vue | observe-only 注入；Custom Block resize lock 注入 | 同时传入 readOnly 与 isResizeAxisLocked |
| useCdeDataTableCommands.ts | observe-only 阻止写入；Custom Block 阻止删除内部字段 | 两个前置条件连续执行 |
| useCdeSelectionCommands.ts | readOnly option；resize lock callback | 两个 option 同时保留 |
| editorSessionStore.autosave.spec.ts | Local History 保存测试；.ocblocks 保存测试 | mock、setup 与两个用例全部保留 |
| editorSessionStore.ts | prepareProjectDictionaryContent；saveProjectCustomBlockRegistry | 两个 projectStore API 同时解构 |
| projectStore.ts | 导出 prepareProjectDictionaryContent；导出 saveProjectCustomBlockRegistry | 两个 API 同时暴露 |

以上冲突本身都属于可组合意图。隔离演练按此方法解决后，TypeScript 构建和 Rust 测试均通过。

## 6. 自动合并后仍需处理的语义缺口

### 6.1 新文件尚未进入版本白名单

当前版本管理原生层的 MANAGED_EXTENSIONS 和根文件列表来自 0.3.4：

- .ocblocks 尚未作为根项目文件纳入
- ocblock 尚未作为二进制项目资源纳入

目标行为：

- .ocblocks 进入正式版本快照和手动保存 Local History。
- .ocblock 进入正式版本快照。
- .ocblock 使用内容完整 blob 保存；它是只读包查看器管理的二进制文件，不产生编辑器手动保存 Local History。

WHITELIST_VERSION 当前为 1，身份校验会拒绝不同版本的历史库。由于版本管理尚未正式发布，建议把新文件契约视为首发 schema 的组成部分，并在合并时明确是否更新版本号及如何处理已有开发测试数据，避免无意中把旧测试历史标记为损坏。

### 6.2 .ocblocks 的脏草稿保存边界缺少 canonical prepare

版本管理分支的 prepareSessionContent 会在“保存版本”前为结构化项目文件生成可持久化内容。0.4.0 只新增 saveProjectCustomBlockRegistry，没有对应的 prepareProjectCustomBlockRegistryContent。

应沿用现有配置、字体、图标和字典的同一模式：

- projectStore 提供无写盘的 canonical prepare。
- saveProjectCustomBlockRegistry 调用该 prepare 后写盘并 reload。
- editorSessionStore 的 structuredPreparers 纳入 .ocblocks。
- 保存版本预览、实际保存和 Local History 使用同一份规范化内容。

### 6.3 Project Profile 的第七分区仍是可操作界面

0.4.0 在 ProjectConfigEditor 增加 Custom Blocks 分区。最小合并后，observe-only 比较模式中该分区仍显示“打开/创建注册表”按钮，而前六个分区都已切换为只读比较。

这也是隔离演练中唯一确定失败的前端测试：

- 193 个测试文件中 192 个通过
- 1042 项测试中 1041 项通过
- 失败用例仍断言 6 个分区，实际已有 7 个

正确修正不是只改测试数字，而是：

- currentLinkedFiles 与 comparisonLinkedFiles 增加 customBlocks。
- linkedFilesAt 同时检查两侧 .ocblocks。
- Custom Blocks 分区在 observe-only 下复用 ProjectConfigComparisonField。
- 比较模式中不渲染 data-linked-file 操作按钮。
- 更新用例为七分区全量只读比较。

### 6.4 卡牌历史对比需要快照级 Custom Block 运行环境

SnapshotCardDiffEditor 已把历史与当前项目完整物化到两个独立 rootPath，但 CardDesignEditor 当前仍从全局 projectStore.renderEnvironment 读取 Custom Block catalog。

结果风险：

- 历史卡牌可能使用当前项目的 Custom Block 定义。
- 历史包已经修改或删除时，A 侧渲染可能缺失。
- 同一 Custom Block key 在两个版本中接口相同但内部资源不同，视觉对比可能错误地显示成相同内容。
- 历史包内字体、图片和裁切图标的生命周期没有绑定 CompareSession lease。

完整实现需要让每个对比侧从各自 snapshot root 构建只读 Custom Block catalog 和资源 session，并在 compare lease 释放时一起释放。CardDesignEditor 继续复用原版页面，但 render environment 来源应可由宿主传入，而不是在对比模式回退到当前项目全局状态。

这是本次合并后最大的新工程工作量。

### 6.5 新编辑器类型尚未进入 Diff Host

VersionDiffHost 当前认识 Monaco、Dictionary、Project Profile、字体注册表、图标注册表、Card、图片和字体。

0.4.0 新增后：

- custom-block-registry 会落入未支持占位。
- custom-block-package 会落入未支持占位。

建议：

- .ocblocks 复用 ProjectCustomBlockRegistryEditor 的只读 A/B 形态，注册表项按路径和包 identity 标示增删改。
- .ocblock 复用 CustomBlockPackageEditor，以历史、当前两个物化路径左右展示。新增或删除文件时另一侧显示统一缺失占位。
- ZIP 内部结构变化可以先以包查看器可见元数据和资源清单为准，避免在第一版增加独立 ZIP diff 引擎。

### 6.6 新写命令必须进入 observe-only 门禁

上游新增插入 Custom Block、打包、解包、导出和注册动作。现有 readOnly 检查覆盖了旧命令和部分 composable，但自动合并不会自动证明这些新入口都被隐藏或拦截。

专项复核范围：

- treeActions 和各 OcCard action 在 observe-only 下的可见性与 disabled 状态
- handleStructureTreeIntent 对 export-custom-block 的前置门禁
- add-custom-block、package、unpackage、resize、字段删除和注册对话框
- 键盘快捷键、双击、拖放和属性面板 emit

验收标准仍是选择、展开、平移和缩放可用，任何项目内容写入路径都不执行。

### 6.7 恢复后需要同步重载 Custom Block catalog

项目版本恢复当前显式执行：

- loadFiles
- reloadProjectProfile
- reloadProjectFontRegistry
- reloadProjectIconRegistry
- reloadProjectDictionary

合并后还应加入 reloadProjectCustomBlockRegistry。手动 Local History 恢复 .ocblocks 时也需要在刷新编辑会话后同步 catalog，避免界面短时间继续使用恢复前的包定义。

## 7. 合并演练证据

### 7.1 更新后的 main

| 验证 | 结果 |
| --- | --- |
| npm ci | 通过，417 packages |
| npm run lint:ui | 通过 |
| npm run build | 通过，2059 modules |
| npm test | 首次全量 1005/1006；唯一失败为既有 200ms debounce 时序用例 |
| 定向重跑 ProjectIconRegistrationDialog.spec.ts | 6/6 通过 |
| cargo test | 3/3 通过 |

npm ci 报告 8 个依赖审计项，2 moderate、6 high；它们属于当前上游依赖基线，不是本次 fast-forward 产生的工作树修改。

### 7.2 隔离三方合并

在 _local_learning/_merge_assessment 创建 detached 工作树，合入 origin/main，按第 5 节最小组合解开 7 个冲突。

| 验证 | 结果 |
| --- | --- |
| git diff --check | 通过 |
| npm run lint:ui | 通过 |
| npm run build | 通过，2095 modules |
| cargo test | 27/27 通过 |
| npm test | 192/193 文件，1041/1042 用例通过 |
| 唯一失败 | ProjectConfigEditor observe-only 仍按六分区规格断言 |

演练后已执行 merge abort 并删除临时工作树。main 与 feat/version-management 均保持干净。

## 8. 推荐合并方法

### 8.1 使用 integration 分支，不在功能分支直接试错

建议顺序：

    cd D:\opencard\version-management
    git switch -c integration/version-management-v0.4.0
    git merge --no-ff main

原因：

- 22 个功能提交已经形成可审查的纵向历史。
- rebase 会逐提交重放，Card Designer、Shell 和 Store 的相同语义冲突可能多次出现。
- 单次 merge 清楚表达“版本管理基于 0.4.0 重新集成”的边界。
- integration 分支失败时可以丢弃，不影响 feat/version-management。

### 8.2 按所有权而不是按文件顺序解决

推荐五组：

1. 清单与依赖：package 版本、Cargo 依赖、Tauri 命令。
2. 通用 UI：OcTree、图标 token、i18n。
3. 保存链：projectStore、editorSessionStore、Local History。
4. Card observe-only：CardDesignEditor 与各命令 composable。
5. Shell 与 Diff：文件类型、版本入口、恢复重载、snapshot host。

每组解决后先跑定向测试，再进入下一组。

### 8.3 文本冲突解决后立即补契约

合并提交达到可接受状态前至少完成：

1. .ocblocks 与 .ocblock 的版本白名单。
2. .ocblocks 的 Local History admission 与 canonical prepare。
3. Project Profile 第七分区只读比较。
4. 恢复后的 Custom Block catalog reload。
5. 新 Custom Block 写命令 observe-only 门禁。
6. .ocblocks 和 .ocblock 的 Diff Host 路由。
7. 卡牌历史快照的 Custom Block runtime 隔离。

### 8.4 验收完成后更新正式功能分支

integration 分支通过全量验收后：

    git switch feat/version-management
    git merge --ff-only integration/version-management-v0.4.0

这样 feat/version-management 只接收已经验证的完整集成结果。

## 9. 难度评估

| 维度 | 难度 | 判断 |
| --- | --- | --- |
| Git 文本合并 | 2/5 | 7 个冲突，均有明确可组合解 |
| TypeScript/Rust 编译 | 2/5 | 最小解冲突后已经实测通过 |
| 保存与 Local History | 3/5 | 新根文件和二进制包需要进入既有策略 |
| Project Profile Diff | 2/5 | 已有同类 linked file compare，可直接扩展 |
| .ocblocks/.ocblock Diff | 3/5 | 可复用新版两个编辑器，需要补只读宿主 |
| Card observe-only | 3/5 | 新动作面较多，需要逐入口门禁 |
| 历史 Custom Block 渲染 | 4/5 | 需要每侧独立 catalog、资源 session 与 lease 生命周期 |
| 恢复一致性 | 3/5 | 需要把 catalog reload 纳入事务完成后的刷新链 |
| 综合 | 中高 | 合并本身容易，完整语义适配需要专项实现和视觉验收 |

## 10. 最终判断

继续合并 0.4.0 是合适的，现有 22 个版本管理提交无需推翻，也不需要重新从 main cherry-pick。

推荐把工作拆为两个清晰阶段：

1. 完成一次可编译、测试基本通过的上游 merge。
2. 将 Custom Block 当作新的正式项目资源类型，补齐版本保存、手动历史、恢复、只读编辑器 Diff 和历史渲染闭包。

完成第二阶段后，版本管理才能继续满足“所有 OpenCard 正式项目文件都由原编辑器只读展示历史差异”的既定 PRD，而不是只在 0.3.4 文件面上成立。

## 11. 本轮实际集成结果（2026-08-10）

本轮在 `D:\opencard\version-management` 建立 `integration/version-management-v0.4.0`，以 `main@553ab42` 为基线完成一次非快进合并，并将通过验收的结果快进到 `feat/version-management`。没有执行远端 push、fork 或 PR。

### 11.1 已落地的语义补齐

- `.ocblocks` 进入版本快照、文件级 Local History admission、结构化 canonical prepare/save/reload；`.ocblock` 进入版本快照，但仍是只读包查看器，不产生编辑器 Local History。
- Project Profile 的 Custom Blocks 第七分区在 observe-only 下复用现有 `ProjectConfigComparisonField`，不显示创建/打开写操作。
- `VersionDiffHost` 路由新增 `.ocblocks` 与 `.ocblock`；两者分别复用 `ProjectCustomBlockRegistryEditor`、`CustomBlockPackageEditor`，只在宿主侧编排 A/B 两个快照，不重写原编辑器。
- 注册表对比使用现有 `OcTree` 和语义图标注册表；纯新增/删除使用同一 MDI 图标库的 `action.add` / 新增语义 `action.remove`，并沿用 success/danger tone。
- 卡牌对比两侧可传入只读 `CardRenderEnvironment`。项目快照侧独立读取 `.ocproject`、`.oclocale`、`.ocicons`、`.ocblocks` 及包资源，使用现有包解析、图标 catalog、Blob 资源和字体 session；CompareSession 卸载时释放资源。单文件历史不伪造项目快照，继续使用当前项目环境。
- observe-only 卡牌树移除重命名、拖拽、增删、打包/解包、导出和注册等写入口，保留选择、展开、平移、缩放、视图/面板切换；读写 composable 仍是原版同一套。
- 版本恢复和 `.ocblocks` Local History 恢复完成后显式 reload Custom Block catalog；项目元数据、字体、图标和字典仍按原有 reload 链刷新。
- 历史环境的远程资源策略在 CardViewport、预览和导出路径中优先使用显式编辑器 prop，否则使用对应快照环境策略。

### 11.2 代码与验证结果

| 验证 | 结果 |
| --- | --- |
| 前端全量单测 | 194 个文件，1049 条用例全部通过 |
| Rust 全量单测 | 27 条通过，0 失败 |
| `npm run lint:ui` | pass |
| `vue-tsc --noEmit` | pass |
| `npm run build` | pass；Vite 完成生产构建，仅保留既有大 chunk warning |
| 分支工作树 | clean |
| `main` | `553ab42`，与 `origin/main` 一致 |
| `feat/version-management` | 已快进至 `e99a919` |
| 视觉检查 | Tauri dev 在完整卡包上启动；1920/2560 级桌面视窗与 1440×900 窄桌面截图无重叠，保存并发布成功生成 `v0.0.1`，更改栏显示 commit 与 Local History 时间条目，版本栏显示当前/已发布状态 |

### 11.3 仍需在后续正式 PR 前确认的边界

- 本轮没有把 `.ocblock` ZIP 内部做逐文件文本 diff；包查看器按两侧完整元数据/资源清单并排展示，二进制内容不另造 ZIP diff 引擎。
- 项目字体族名目前仍沿用 OpenCard 的全局字体解析契约；若两个项目快照用同一字体 key 但不同字体字节，WebView 中的同名 FontFace 选择需要在真实卡组上继续做视觉回归。该边界不影响文本/注册表/包编辑器测试通过。
- Vite 默认提示 Monaco worker 优化目录的既有兼容警告；不影响生产构建或 Tauri 启动，但应在正式 PR 的 CI 日志中单独记录。

本节是本轮执行结论，取代本报告第 6、7、8、9 节中“尚未补齐”的对应判断；第 6 节保留为合并前的调查快照，便于追踪决策过程。

## 12. 最新上游基线与最终验收（2026-08-10）

上游继续前进到 `origin/main@182bb8c`（`feat: add custom block library import`）。本轮没有在旧 `integration/version-management-v0.4.0` 上直接试错，而是建立 `integration/version-management-v0.4.0-upstream-182bb8c`，先以 `49433cb` 合入最新上游，再在该分支完成历史快照字体隔离与上游错误码文档同步，最终提交为 `64fcff7`。`feat/version-management` 已通过 `--ff-only` 快进到同一提交；`D:\opencard\main` 也已快进到 `182bb8c`，保持干净参考基线。没有执行 fork、push 或 PR。

### 12.1 本轮新增语义修复

- 历史卡牌快照现在读取自己的 `.ocfonts`，通过独立的 CSS family 前缀和 style 生命周期注入字体，避免 A/B 快照使用同一字体 key 时发生全局字体串用。
- 原版卡牌渲染链通过可选的 `fontContext` 传递快照字体解析上下文；普通编辑器默认继续使用 `OpenCardProjectFont-*` 既有契约。
- 历史快照环境同时暴露项目字体、字体注册表、图标系列和项目资源，卡牌编辑器继续使用原版组件、树、属性面板、画布和只读门禁。
- 上游新增的 `OC-E3015` 已同步到错误码查询文档，恢复“运行时目录、文档、测试”三方一致。

### 12.2 最终自动化验收

| 验证 | 结果 |
| --- | --- |
| 前端全量 Vitest | 198 个测试文件，1060 个测试全部通过 |
| 版本管理/快照/字体定向测试 | 13 个测试文件，30 个测试全部通过 |
| `npx vue-tsc --noEmit` | 通过 |
| `npm run lint:ui` | 通过；命名、图标、控件约束均通过 |
| `npm run build` | 通过；Vite 生产构建成功，保留既有大 chunk warning |
| Rust `cargo test` | 27 个库测试通过，主程序/文档测试无失败 |
| `git diff --check` | 通过 |

### 12.3 最新桌面运行检查

使用当前 Tauri dev 进程检查最新版界面：OpenCard 能打开 `complete-card-package`，文件树列出 `.ocproject`、`.ocfonts`、`.ocicons`、`.oclocale`、`.ocblocks`、`.ocblock`、三张卡牌和 Monaco 普通文本文件；项目侧显示“保存版本”“发布版本”“更改”“版本”入口，已有 `v0.0.1` 发布版本条目。新上游的 0.4.0 更新说明弹窗、项目模板和 Custom Block 库入口均可加载。截图证据保存在 `_local_learning/evidence/v0.4-integration/`，包括 `tauri-latest-upstream.png`、`tauri-fixture-latest-open.png`、`tauri-current-final.png`。

### 12.4 结论与剩余边界

当前分支已达到本轮“最新上游 + 版本管理主链 + 历史卡牌资源隔离 + 全量自动化验收”的执行目标。`.ocblock` ZIP 内部仍按完整包查看器展示，不额外引入逐文件 ZIP diff；Monaco worker 的开发模式路径提示和生产构建大 chunk 提示属于既有工具链警告，不改变运行结果。未在本轮引入 PRD 之外的版本选择、远端同步或自动保存功能。
