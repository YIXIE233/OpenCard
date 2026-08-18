# 正式 PRD 可读性与过度设计审视

日期：2026-08-07

审视对象：`39-OpenCard版本管理系统正式PRD.md`

基线：OpenCard 0.3.4 / `main@98d0d5e`

状态：只读审视结论；主要建议已吸收到 39 重整版，本文件仍不修改或取代正式 PRD。

后续状态：39 已按本审视的“项目版本 / 文件历史”主线重排，并补入依赖、上游适配、源码复用和恢复边界；本文件中的旧行数、压缩目标和最小优化顺序只保留为整理过程记录。

## 1. 总结论

`39` 已经形成完整、可执行的产品闭环。核心功能没有明显为了未来而建设的无用系统；旧版主要问题是同一合同被多次完整表述，使 959 行文档看起来比实际产品复杂。重整版已保留完整合同，同时将文档收敛为 873 行。

当前阅读体验估计：

| 阅读目标 | 评价 | 原因 |
| --- | --- | --- |
| 5 分钟建立全局心智 | 6/10 | 能看懂范围，但需要自行拼出两套历史与两个栏目关系 |
| 30 分钟理解功能 | 8/10 | 信息完整，文件历史与项目历史章节距离较远 |
| 实施时按需查阅 | 7/10 | 需求编号和状态表有用，但相同规则散布在功能、流程、失败和完成定义中 |

因此优化重点不是继续增加内容，也不是删除已经确认的版本号、发布、恢复保护或结构化 Diff，而是：

1. 增加一屏系统总览。
2. 明确各章节的规范性层级。
3. 删除或合并重复表达。
4. 按项目历史与文件历史重新组织导航。
5. 增加非规范性的当前源码复用锚点。

重整版没有追求极限压缩，而是保留完整的依赖矩阵、源码锚点和结构化 Diff 合同，同时提高首次阅读和长期维护效率。

## 2. 不属于过度设计的内容

以下内容直接决定用户结果或避免数据错误，应保留：

- 普通保存、Local History、保存版本和发布的分层术语。
- dirty 草稿、磁盘项目变化、待保存版本变化和当前保存版本的状态模型。
- 自动版本号、最新版本发布改号、历史版本原号发布和发布不复制版本。
- 恢复前两层当前内容保护，以及恢复在历史末端创建新版本。
- Local History、保存版本、发布和恢复的关键失败结果。
- 当前文件 Timeline 与项目版本列表的职责分离。
- Diff 不读取 dirty 草稿，打开 Diff 不丢弃 dirty 草稿。
- 各结构化文件的原页面只读 Diff 合同。
- commit Diff 从对应版本读取历史资源，Local History 缺少旧依赖时明确显示不可用。
- 正向白名单由应用管理，用户不承担逐文件选择成本。
- 内建版本能力不依赖环境 Git，也不接管用户已有 Git 仓库。

这些内容看似细，但缺少任意一项都会让开发者自行决定用户数据结果，因此不宜以“简化”为由删除。

## 3. 主要重复与可压缩内容

### 3.1 功能合同与端到端流程重复

`VM-01`～`VM-10` 已经完整规定入口、确认、成功、取消和失败；`F-01`～`F-07` 又逐步复述多数规则。

建议：

- 保留 VM 功能合同作为具体行为的唯一规范来源。
- 端到端流程只保留跨功能顺序与最终状态。
- 完整展开“保存后恢复”，因为它串联 dirty 保护、普通保存、Local History、保存版本和整体恢复。
- 其他流程压成“场景 / 顺序引用 / 最终状态”表。

### 3.2 各功能失败描述与中央失败表重复

功能章节中的失败段落与第 11 节失败表重复，后续修改容易漂移。

建议：

- 第 11 节作为完整失败结果的唯一规范来源。
- 各 VM 只保留该功能特有的取消分支，并引用第 11 节。
- 数据保护结果继续完整保留，不压缩成“操作失败”。

### 3.3 复用原则、各 VM 复用说明与第 12 节重复

第 3 节、各 VM 的“现有能力复用”、第 9 节原页面复用和第 12 节复用矩阵存在多层重复。

建议：

- 第 3 节只保留真实行为来源、低侵入和 Code - OSS Timeline 三条总原则。
- 各 VM 只写本功能特殊的复用边界。
- 用“当前源码复用锚点”替换第 12 节泛化表格，提升实际导航价值。

### 3.4 产品固定项与完成定义重复

第 13.1 节再次列举整份 PRD，第 14 节又重复目标、范围、Diff 与权威性。

建议：

- 第 13.1 压成一句：范围、术语、状态、VM、Diff 和失败合同属于产品固定项。
- 完成定义只保留四项：主流程可完成、用户数据不丢失、Diff 证据真实、开发者无需补产品判断。

## 4. 值得缩减或移出正文的内容

### 4.1 项目移动与复制承诺

当前 OpenCard 没有项目移动、复制或分叉动作。正式 PRD 对系统外移动和复制后的历史归属作出承诺，会提前引入项目身份、迁移和分叉语义。

推荐首期只保留：

```text
OpenCard 内建版本历史不接管、改写或操作用户已有 Git。
项目跨路径移动、复制和历史迁移不属于首期产品合同。
```

这是当前最明显的一处提前设计。若决定继续保留移动/复制规则，则它是明确的产品承诺，不应再把所需项目身份行为视为纯实现细节。

### 4.2 工程选择顺序与合规记录

`git2-rs/libgit2`、Code - OSS 上游版本和许可证记录属于已经确定的工程约束，但在正文多次出现。

建议：

- 产品正文只保留“能力内嵌运行，不依赖环境 Git”和“Timeline 行为基于可追溯上游适配”。
- 具体库、许可证和上游映射集中到一处“既定实现约束/源码锚点”。

### 4.3 未识别文件 Diff

“其他二进制的内容摘要”缺少明确用户定义，也可能诱导开发增加通用摘要算法。

推荐收敛为：

- 只覆盖已经进入项目版本白名单、但没有专用查看器的文件。
- OpenCard 当前能按文本读取时使用 Monaco Diff。
- 其他情况只明确两侧内容不同，并显示文件名、类型和大小。
- 解码判断和具体提示形态由开发决定。

### 4.4 Local History 相邻比较

“与上一条比较”已经被先前选择确认，也严格限制为相邻两条记录，不是任意 A/B 选择器，因此当前仍可保留。

但它是首期中与最新“当前文件 ↔ 历史快照”心智最不一致、价值最弱的一项。如果继续追求更小范围，这是唯一值得重新确认是否删除的功能；无需因此重新讨论整套 Timeline。

## 5. 可理解性优化

### 5.1 增加系统一览

在范围后增加不超过 10 行：

```text
普通保存 → Local History → 更改 Timeline → 单文件 Diff / 恢复
保存版本 → 版本列表 → 发布 / 项目整体恢复

更改：只围绕当前文件
版本：只围绕整个项目
发布：只给保存版本增加正式状态
项目恢复：在历史末端产生新的保存版本
```

### 5.2 明确规范性层级

在文档权威性后增加：

```text
术语、数据层次和不变量用于建立心智模型；
VM 功能需求是具体行为规范；
端到端流程只串联 VM，不新增或覆盖规则；
失败合同补充 VM 的失败结果；
源码锚点只用于定位现状，不规定新代码结构。
```

### 5.3 按两个领域导航

功能无需重编号，但目录中应分组：

```text
项目版本：VM-01、VM-03、VM-04、VM-05、VM-06、VM-10
文件历史：VM-02、VM-07、VM-08、VM-09
```

也可以在 VM-02 末尾链接 VM-07/08/09，在 VM-05 末尾链接 VM-06/10，减少跨越约 200 行寻找闭环。

### 5.4 增加需求导航表

建议放在信息架构之后：

| 入口/页面 | 主需求 | 相关合同 |
| --- | --- | --- |
| 保存版本 | VM-03、VM-04 | 状态表、失败合同 |
| 发布版本 | VM-04、VM-06 | 版本列表、失败合同 |
| 更改 | VM-02、VM-07 | VM-08、VM-09、Diff 合同 |
| 版本 | VM-05、VM-06、VM-10 | 状态表、失败合同 |
| 结构化 Diff | VM-08 | 第 9 节各文件类型 |

### 5.5 统一术语

- 动作使用“发布”，对象使用“已发布版本”，避免“发布版本”同时表示按钮和对象。
- 标题中的“当前项目存在变化”统一为“存在待保存版本变化”。
- 全文统一使用“项目版本能力”，减少“版本能力/版本管理能力”的交替。

## 6. PRD 中引用源码位置的正确方式

可以在正式 PRD 中引用当前源码，而且这会明显降低维护者的引入成本。引用应作为非规范性基线锚点，而不是永久代码结构要求。

推荐规则：

1. 使用相对仓库路径和稳定符号/职责，不以易漂移的行号作为唯一定位。
2. 明确锚点基线为 `main@98d0d5e`。
3. 说明“产品合同优先；源码移动后更新锚点，不因路径变化改变需求”。
4. 只指出现有能力来源和最小扩展面，不规定新增类、函数、接口或文件应该放在哪里。
5. 当前不存在的 Timeline、Local History、项目 Git、保存版本、发布执行和整体恢复必须标成新增，不能伪装成已有代码复用。

推荐把锚点集中成附录，而不是在每个产品段落中重复路径。

## 7. 推荐源码复用锚点

以下表格适合精简后加入正式 PRD 附录。

| PRD 领域 | 当前源码锚点 | 稳定职责/符号 | 复用与最小差量 |
| --- | --- | --- | --- |
| Shell 总编排、顶部动作 | `opencard-app/src/features/shell/OpenCardShell.vue` | `sidebarHeadButtons`、`sidebarBodyLists`、Shell 命令分发 | 保留现有工作台；在既有位置增加保存版本，启用 `publish-version`，填充更改并增加版本栏 |
| 左侧列表 | `opencard-app/src/features/shell/components/ShellSidebar.vue` | 列表折叠、滚动、栏头动作和内容插槽 | 更改与版本继续使用同一 Shell 列表体系 |
| 动作按钮 | `opencard-app/src/components/standard/OcActionRail.vue`、`opencard-app/src/components/standard/OcActionButton.vue` | 图标动作、tooltip、禁用、子菜单和键鼠行为 | 版本动作不建立平行按钮系统 |
| 普通保存 | `opencard-app/src/features/shell/composables/useShellEditorHost.ts` | `save`、活动编辑器保存路由 | 保留普通保存语义；成功后增加 Local History 产品结果 |
| 会话与 dirty | `opencard-app/src/features/workspace/store/editorSessionStore.ts` | `openSession`、`updateDraftContent`、`saveSession`、dirty/saved/draft 状态 | 版本动作读取现有状态，不改成自动保存 |
| 未保存保护 | `opencard-app/src/features/shell/composables/useShellCloseCoordinator.ts`、`opencard-app/src/features/shell/composables/useUnsavedSessionGuard.ts`、`opencard-app/src/features/shell/components/UnsavedEditorsDialog.vue` | 保存/丢弃/取消及批量处理 | 保存版本与恢复复用同一用户保护结果 |
| 项目文件树 | `opencard-app/src/features/shell/composables/useShellFileTree.ts` | 当前树、选择、展开、打开、重命名和删除 | Timeline 跟随活动文件；不增加长期 Changes 文件状态系统 |
| 文件类型 | `opencard-app/src/features/workspace/model/fileTypes.ts` | `fileTypes`、`resolveFileType`、图标与编辑器路由 | Diff 继续按当前文件类型进入对应编辑器 |
| 编辑器宿主 | `opencard-app/src/features/editor-runtime/registry/editorRegistry.ts`、`useShellEditorHost.ts` | `editorRegistry`、编辑器组件与会话属性传递 | 只读 Diff 仍走同一宿主边界，不复制平行宿主 |
| Card Designer | `opencard-app/src/features/card-designer/CardDesignEditor.vue`、`opencard-app/src/features/card-designer/useCdeDocumentState.ts` | 卡牌树、结构树、属性、画布、选择、缩放与资源渲染 | 在完整原页面上增加历史/当前只读比较与 Diff 布局 |
| 项目配置 | `opencard-app/src/components/editors/ProjectConfigEditor.vue` | 项目信息、远程资源、导出及关联注册表区域 | 增加只读差异；建立历史后版本字段显示当前保存版本投影 |
| Dictionary | `opencard-app/src/components/editors/DictionaryEditor.vue` | Key/Base/动态语言列、滚动、继承和 active language | 共用行列投影展示两张完整只读表 |
| Fonts | `opencard-app/src/components/editors/ProjectFontRegistryFileEditor.vue`、`opencard-app/src/components/editors/ProjectFontRegistryEditor.vue` | 字体/字体集树、真实字体加载、命中和回退 | 历史与当前分别加载对应资源并比较 |
| Icons | `opencard-app/src/components/editors/ProjectIconRegistryFileEditor.vue`、`opencard-app/src/components/editors/ProjectIconRegistryWorkbench.vue`、`opencard-app/src/components/editors/ProjectIconSetWorkspace.vue` | 合并工作台、多选、首选项、spritesheet、裁切和旋转 | 在同一工作台投影历史/当前对象与真实裁切证据 |
| Monaco | `opencard-app/src/components/editors/MonacoEditor.vue` | 语言、主题、模型、滚动和只读 | 使用 Monaco 原生 Diff 形态，不另写文本差异渲染器 |
| 图片/SVG | `opencard-app/src/components/editors/ImagePreviewEditor.vue` | 资源解析、平移、缩放、适应和像素化 | 增加历史/当前视觉比较，不把装饰边框当差异 |
| 字体文件 | `opencard-app/src/components/editors/FontPreviewEditor.vue` | 字体二进制加载、样本文本和失败态 | 两侧加载各自资源并使用同一示例 |
| 未识别文件 | `opencard-app/src/components/editors/UnsupportedFileEditor.vue` | 只读文本尝试和错误态 | 只在现有能力可表达时比较，不建设通用二进制解析器 |
| 主题与图标 | `opencard-app/src/shared/ui/foundation/*`、`opencard-app/src/shared/ui/icon/*` | 主题 token、深浅模式、图标 token、tone 和 resolver | Diff 使用现有语义 token，不写死原型颜色或图标 |
| 树、画布与对话框 | `opencard-app/src/components/standard/OcTree.vue`、`opencard-app/src/components/standard/OcViewportControls.vue`、`opencard-app/src/components/standard/OcDialog.vue`、`opencard-app/src/components/base/OcFieldInput.vue` | 选择、展开、缩放、确认、输入、禁用和错误行为 | 新功能复用完整标准控件行为，只增加必要产品字段 |

## 8. 外部依赖与既有能力复用

正式 PRD 还应集中说明依赖决策，否则开发者即使理解产品，也可能重复实现 Git、Timeline 或文本 Diff。这里需要明确区分三类来源：

1. 新增运行时依赖：当前项目没有对应能力，首期确实需要引入。
2. 上游源码行为适配：参考并迁移固定版本的开源实现，但不把其完整运行时框架引入 OpenCard。
3. 既有依赖与源码复用：当前仓库已经具备能力，只增加产品要求的连接和只读 Diff 形态。

本节属于既定工程约束与当前源码基线，不规定新代码的目录、类型、命令签名或内部拆分。

### 8.1 依赖与复用决策矩阵

| 能力 | 处理方式 | 当前基线 | PRD 应规定的复用边界 | 明确不重复建设 |
| --- | --- | --- | --- | --- |
| 内建 Git 版本引擎 | 新增 Rust 直接依赖 | 当前 `Cargo.toml`/`Cargo.lock` 没有 Git 实现 | 使用 [`git2`](https://docs.rs/crate/git2/latest)（git2-rs / libgit2）提供本地仓库、tree/blob/commit、ref/tag、历史枚举、版本间差异、历史内容读取与恢复所需能力 | 不调用环境 Git；不自行实现 Git 对象库、提交图、ref/tag 或 tree/blob 差异；首期不为远端协议引入 HTTPS/SSH 能力 |
| “更改”Timeline | 固定上游版本的源码行为适配，不是新增 npm 运行时包 | 当前项目没有 Timeline；Code OSS 的 Timeline 深度依赖 Workbench | 以 Code OSS [`timeline.ts`](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/common/timeline.ts)、[`timelineService.ts`](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/common/timelineService.ts)、[`timelinePane.ts`](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/browser/timelinePane.ts) 和 Local History Timeline 为可追溯行为来源，适配条目模型、多来源聚合、排序、分页、刷新、来源过滤、相对时间、键盘焦点及行操作语义 | 不整体引入 VS Code Workbench、依赖注入/服务容器、扩展宿主、内置 Git 扩展、Codicon 或整套布局/CSS；不重新凭印象设计另一套 Timeline |
| 普通文本 Diff | 复用已安装依赖 | `monaco-editor@0.55.1`；`MonacoEditor.vue` 已使用普通编辑器，尚未接入 Diff Editor | 使用 Monaco 原生 [`editor.createDiffEditor`](https://microsoft.github.io/monaco-editor/typedoc/functions/editor_editor_api.editor.createDiffEditor.html) 及 [`IDiffEditorOptions`](https://microsoft.github.io/monaco-editor/typedoc/interfaces/editor_editor_api.editor.IDiffEditorOptions.html)，沿用当前语言识别、模型、主题、滚动和只读体验 | 不新增文本 diff 包；不自行实现 LCS、行内高亮、同步滚动或折叠未变化区域；不以两个普通 Monaco 实例拼接冒充 Diff Editor |
| 结构化文件 Diff | 复用现有领域模型与原编辑页面 | Card、Dictionary、Project、Fonts、Icons 已有各自解析、身份和完整编辑界面 | Git 引擎负责文件/path/blob 是否变化；各领域编辑器负责以当前业务身份投影结构差异，并复用原页面的选择、树、表格、画布、资源加载和属性展示 | 不增加通用 JSON Diff 依赖来代替领域语义；不复制一套近似编辑页面 |
| Timeline 与版本栏界面 | 复用 OpenCard 现有 UI | `ShellSidebar.vue`、`OcTree.vue`、`OcActionRail.vue`、`OcActionButton.vue`、主题与图标系统 | Code OSS 只提供行为依据；最终列表、按钮、tooltip、折叠、选择、焦点、深浅主题和图标继续使用 OpenCard 现有控件 | 不引入第二套 Tree/List/Action UI 框架，不复制 VS Code 的视觉系统 |
| 文件与历史资源 IO | 复用现有 Tauri 能力 | `@tauri-apps/plugin-fs`、现有 `fileSystemService.ts`、项目 watcher | 历史文本和二进制资源读取、Local History 快照、恢复后的文件刷新继续处于当前 Tauri 桌面边界 | `notify` 只负责文件变化通知，不能替代 Git 状态或内容差异；不因版本管理额外引入数据库或第二套文件系统抽象 |
| 图片、SVG 与图标 Diff | 复用现有预览与资源链 | `ImagePreviewEditor.vue`、图标工作台、Rust `image`/`image-atlas` | 两侧加载各自历史资源，复用平移、缩放、适应、像素化、裁切、旋转和 spritesheet 行为 | 不新增像素 diff 库；产品要求是可核验的两版视觉比较，而不是生成差异热力图 |
| 字体 Diff | 复用现有字体能力 | `FontPreviewEditor.vue`、`fontkit@2.0.4`、Rust `fontdb` | A/B 各自加载真实历史字体，复用样本文本、字符命中、字体集和回退展示 | 不新增字体解析库，不用字体文件名代替真实渲染证据 |
| 状态与滚动历史 | 复用 Vue 与既有容量语义，但不混淆职责 | Vue 3、`@vueuse/core`；Card 状态当前使用 `useManualRefHistory` 做内存撤销 | Timeline、版本页和只读 Diff 使用现有 Vue/Shell 状态方式；Local History 上限可参照已确认的滚动容量语义 | `useManualRefHistory` 是会话内撤销，不是持久 Local History 存储，不应直接把二者视为同一数据源 |
| 测试 | 复用现有测试栈 | Vitest、Vue Test Utils、jsdom 与 Rust `cargo test` | 覆盖版本状态、Timeline 聚合、结构化投影、保存/恢复等产品合同 | 不新增测试框架 |

### 8.2 `git2-rs` 的产品级使用范围

正式 PRD 不需要列出 Rust API，但应明确它负责哪些已经确认的产品事实：

- 为 OpenCard 管理的白名单内容建立并打开内建版本历史。
- 以 Git 的 blob、tree、commit 保存项目版本，以 ref/tag 表达版本号和发布状态。
- 枚举保存版本，读取某个版本中的文件与资源，并计算两个项目状态间的文件变化。
- 将目标历史 tree 恢复为当前项目内容，并在既定恢复流程末端产生新的保存版本。
- 所有入口、术语、确认框、失败结果和页面仍由 OpenCard 产品定义；用户不直接操作 Git 概念。

具体 crate 版本在实施时依据当前 Rust/Tauri 基线锁定。PRD 不固定 feature 组合，只固定首期为纯本地能力、没有远端 Git 产品范围。

### 8.3 Code OSS Timeline 的适配边界

Code OSS Timeline 并不是类似 Monaco 的独立可安装控件。其页面实现依赖 `ViewPane`、`WorkbenchObjectTree`、编辑器服务、菜单、上下文键、配置、存储、主题、hover、命令和 URI 等 Workbench 服务。整体导入会把与 OpenCard 无关的大量运行时一并带入。

因此 PRD 应写成：

```text
“更改”Timeline 的用户可见行为以固定版本的 Code OSS Timeline 为上游来源，
包括当前文件跟随、多来源聚合、逆时间排序、刷新、来源过滤、分页加载、
空态、相对时间、键盘与行操作语义。

数据来源替换为 OpenCard 保存版本与 Local History；界面使用 OpenCard 现有
Shell、树、动作、主题和图标体系；点击条目进入 OpenCard 原生编辑器的只读 Diff。

Code OSS Timeline 不作为可安装运行时依赖，也不整体引入 Workbench。
开发应对可独立行为和必要源码进行有来源记录的迁移/适配，固定上游版本，
保留来源映射并履行 MIT 许可证要求。
```

这既满足“一比一参照原 Timeline 逻辑”，也避免为了一个列表引入完整 VS Code 工作台。具体文件拆分、类型映射和服务组织仍由开发决定。

### 8.4 Monaco Diff 的复用要求

当前 `monaco-editor@0.55.1` 已提供完整 Diff Editor，但 OpenCard 目前只接入了普通 `editor.create`。因此“复用现有文本编辑器”不等于复制现有单编辑器两次，而是：

- 以现有 `MonacoEditor.vue` 和 `monacoTheme.ts` 为语言、模型、主题及交互基线。
- 由 Monaco 原生 Diff Editor 提供左右/内联差异、行与字符高亮、同步滚动、未变化区域处理、overview ruler、可访问性与只读能力。
- 新增文件、删除文件和普通修改都使用同一 Diff 心智：缺少的一侧为空模型，存在的一侧显示完整内容。
- OpenCard 只补充版本来源、标题、只读约束及与 Shell/Timeline 的连接，不建立平行文本差异算法或渲染器。

### 8.5 其他依赖决策原则

- 当前没有通用 JavaScript/Rust diff 库，也没有引入必要：文本由 Monaco，项目文件变化由 git2/libgit2，结构化内容由现有领域模型负责。
- 现有 Tauri Store 可保存小型应用元数据，但不应仅因已经安装就把 Git 对象或大量 Local History 内容塞入设置存储；具体持久化由实现依据产品合同决定。
- 当前 `dom-to-image-more` 服务于卡牌导出，不是 Diff 引擎。Card Diff 必须复用真实 Card Designer/renderer，不降级为两张截图。
- 依赖表应在每次基线上游更新时复核；版本数字是当前基线记录，不是永久产品要求。

### 8.6 推荐写入正式 PRD 的最小形式

正式 PRD 无需携带上述所有依赖版本和源码解释。精简后保留三部分即可：

1. 一张“新增依赖 / 上游适配 / 现有复用”矩阵。
2. `git2-rs`、Code OSS Timeline 与 Monaco Diff 的职责边界。
3. 一个非规范性源码锚点附录，标明基线提交和上游来源。

这样开发者可以直接判断“用什么”和“哪些不得重写”，同时不会把 PRD 变成具体代码设计文档。

## 9. 推荐的最小优化顺序

1. 增加系统一览、规范性层级和需求导航表。
2. 统一“发布/已发布版本”“待保存版本变化”“项目版本能力”等术语。
3. 把第 11 节设为唯一失败合同，删除各 VM 重复失败段落。
4. 压缩端到端流程，只展开真正跨多个功能的流程。
5. 用源码锚点附录替换泛化的第 12 节复用表。
6. 合并第 3 节与第 13.2 节的工程边界，并用第 8 节的依赖矩阵统一说明新增、上游适配与现有复用，压缩第 13.1 和第 14 节。
7. 删除项目移动/复制承诺，保留已有 Git 不受影响。
8. 收紧未知文件 Diff，避免引入通用摘要或解析系统。
9. 最后再决定是否保留 Local History“与上一条比较”。

以上步骤只重组和删减重复，不改变已经确认的核心产品合同。
