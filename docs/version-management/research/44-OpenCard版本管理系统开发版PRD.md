# OpenCard 版本管理系统开发版 PRD

文档状态：开发实施最终权威版 v5（产品行为已冻结）

日期：2026-08-10

产品基线：OpenCard 0.4.0

上游代码基线：`main@182bb8c`

当前版本管理实现审计锚点：`version-management@64fcff7`

目标读者：未参与前期讨论的 OpenCard 原作者、功能开发者和审查者

范围：首期本地版本管理的产品合同、工程设计、实施顺序和质量门槛

最新性核对：2026-08-10 已执行上游 fetch；本地 `main`、`origin/main` 均指向 `182bb8c`，不存在待合并的更新提交。该提交已经包含 `v0.4.0` 以及其后的自定义区块库导入能力。

## 0. 文档身份与权威性

### 0.1 本文件解决什么问题

本文件是版本管理首期开发的唯一实施规格。开发者只阅读本文件和当前仓库源码，即可理解用户目标、行为边界、状态归属、底层存储、跨层协议、事务、各编辑器 Diff、失败结果、实施切片和验证要求，不需要读取 `_local_learning` 中的讨论历史。

本文件完整吸收并取代以下文档在版本管理实施中的解释权：

- `39-OpenCard版本管理系统正式PRD.md` 的全部产品合同。
- `41-版本管理实施前约束调查与实验推进方案.md` 的实施合同。
- `42-全仓库架构与开发约束审计.md` 中与版本管理直接相关的当前代码事实。
- `43-合格PRD与开发交付文档标准.md` 的交付要求。

上述旧文件继续保留为研究证据和决策追溯，不再用于覆盖本文件。旧 Diff 原型、静态页面和实验工作区代码只属于设计草图，不是生产实现来源。

### 0.2 解释优先级

1. 本文件中的产品不变量、`VM` 合同、数据保护和技术固定项。
2. OpenCard 0.4.0 中未被本文件改变的现有行为。
3. 当前仓库的工程规则、命名规范、Base/Standard 控件协议和可执行 lint。
4. 实施时形成且经维护者确认的界面稿与局部技术记录。

源码路径以 `182bb8c` 为上游定位锚点，以 `64fcff7` 为当前版本管理实现审计锚点。实现与本文件冲突时，本文件描述最终产品合同，现有实现只作为待修复事实；源码移动后应更新锚点，但不得借路径变化改变行为合同。

### 0.3 规范性用语

- “必须”：功能正确性、数据保护或现有架构要求，不满足即不允许合并。
- “应”：当前基线下的推荐实现；只有提供更小、更可靠且满足同一合同的证据时才可调整。
- “可以”：不改变产品合同的局部开发自由度。
- “首期不做”：明确的 YAGNI 边界，不预建入口、配置、接口或兼容层。

“one shot”表示开发者不需要补做产品选择或重新发明跨层合同，不表示把全部功能写进一个巨大提交。正式实现仍按第 25 节切片，每个提交必须可构建、可测试且没有失效入口。

### 0.4 按任务阅读

| 任务 | 必读章节 |
| --- | --- |
| 完整负责人 | 全文，先读 1、3、4、25、26 建立边界 |
| native 历史与恢复 | 3、6-9、11-16、20-25 |
| Shell、列表和对话框 | 3-5、10-18、22、24-26 |
| Compare 与编辑器 | 3-4、10-11、17-19、23-26 |
| 审查与验收 | 2-3、22-26 |

## 1. 一页结论

### 1.1 用户最终得到的能力

```text
普通保存 -> Local History -> 更改 -> 单文件 Diff / 恢复
保存版本 -> 版本 -> 发布 / 项目整体恢复

更改：只围绕当前活动文件
版本：只围绕整个项目
发布：只给既有保存版本增加正式状态
整体恢复：在历史末端新增一个恢复版本，不倒退或删除历史
```

### 1.2 开发架构结论

```text
现有 OpenCard Shell / Session / Project / Editors
                |
                v
       useVersioning 用例编排
                |
                v
      versioningService 薄 IPC 边界
                |
                v
    Rust version_history 原生历史模块
      |- sidecar bare Git：项目保存版本
      |- std::fs Local History：单文件保存快照
      |- compare leases：只读历史物化目录
      `- restore journal：整体恢复回滚与崩溃收尾
```

只新增一个运行时依赖：`git2-rs` 项目的 Rust `git2` crate。它在应用内提供 libgit2 的本地对象、tree、commit、ref、tag 和读取能力，不调用环境 Git。文本 Diff 使用现有 `monaco-editor` 原生 Diff；“更改”按固定 Code OSS 源码行为适配到现有 `ShellList/OcTree/ActionRail`；结构化 Diff 扩展原编辑页面。首期不增加前端 Diff 包、数据库、状态机框架、第二个 Store、通用 provider 框架或平行编辑器体系。

### 1.3 五项不可妥协的工程结果

1. 普通保存、Local History 和项目版本只以真实磁盘写入成功为依据，不监听编辑器 `save` emit 或 `modified=false` 猜测。
2. 内建 Git 位于应用数据 sidecar，不读取、接管或修改项目已有 `.git`，也不调用环境 Git。
3. Diff 是 Workbench 内临时只读比较态，不进入普通可写 `EditorSession`；关闭后原文件、dirty 草稿和观察位置原样存在。
4. 历史侧文件和项目资源来自同一历史来源；Local History 缺少旧依赖时显示不可用，不用当前资源冒充。
5. 项目整体恢复使用持久 journal 和回滚副本；失败或崩溃后不得留下两版混合项目。

## 2. 产品背景、目标与边界

### 2.1 背景

OpenCard 以项目文件夹为工作单位。当前普通保存把编辑器内容写入文件，但没有统一的项目里程碑、正式发布标记、跨会话单文件保存历史或项目整体恢复。用户需要版本能力，但不应学习 Git 命令、分支、暂存区、对象 ID 和内部目录。

### 2.2 主要用户任务

1. 在不改变日常保存习惯的情况下找回某次手动保存的文件。
2. 在卡组达到阶段状态时保存一个完整、可回看的项目版本。
3. 从当前文件出发查看它过去的真实变化。
4. 把一个既有保存版本标记为正式发布。
5. 在保护 dirty 草稿和未版本化磁盘变化后恢复单个文件或整个项目。

### 2.3 产品目标

- 每个已打开的 OpenCard 项目天然准备本地版本能力，不出现“启用 Git”步骤。
- 普通保存、Local History、保存版本、发布和恢复具有互不混淆的语义。
- 所有历史查看继续使用 OpenCard 原编辑器、原主题、原图标、原选择和原观察行为。
- 取消、部分失败、项目切换和恢复过程不发生隐式数据丢失。
- 版本能力异常时，既有打开、编辑、普通保存和导出保持原结果。

### 2.4 首期明确不做

- 环境 Git、用户 Git 配置、分支、暂存区、merge、stash、远端、push、云同步、协作和冲突编辑器。
- 项目内容自动保存、输入级历史和 Crash Recovery；Local History 只绑定显式成功保存。
- 任意两个历史版本的 A/B 选择器。
- 独立“更改工作区”、当前变化文件列表和“当前工作区”伪历史记录。
- 从版本详情跳转单文件 Diff，或从保存版本单独恢复文件、卡牌、组件和字段。
- 已删除文件的项目版本历史浏览；已删除文件只通过仍保留的 Local History 找回。
- 发布后自动执行卡牌导出、模板导出、图标包导出或任何交付物生成。
- 用户配置白名单、历史容量、Git refs 或 sidecar 路径。
- 项目跨路径移动、复制、分叉和历史迁移。
- 为未来多仓库、多窗口、远端或插件数据源预建接口、工厂、DI 容器和兼容层。

## 3. 术语、数据层次与不变量

### 3.1 术语

| 术语 | 唯一定义 |
| --- | --- |
| 项目 | 当前由 OpenCard 打开的卡组文件夹；首期项目身份由 canonical path 决定 |
| dirty 草稿 | 编辑器内存中尚未写入磁盘的内容 |
| 当前已保存内容 | 文件最近一次真实成功写入磁盘的内容 |
| 普通保存 | 写入当前文件，不创建项目版本 |
| Local History | 普通保存成功后形成的持久单文件快照 |
| 磁盘项目变化 | 当前受管磁盘内容相对最新保存版本的业务变化 |
| 待保存版本变化 | 磁盘项目变化加上准备保存版本时的 dirty 草稿 |
| 保存版本 | 用户确认后形成的一次完整受管项目快照，对应一个线性 Git commit |
| 当前保存版本 | 内建历史 `HEAD` 指向的最新保存或恢复版本，不等于当前磁盘内容 |
| 已发布版本 | 已增加 annotated tag、首次发布时间和发布说明的保存版本 |
| 更改 | 跟随当前活动文件、聚合项目版本记录与 Local History 的左侧栏目 |
| 版本 | 展示项目全部保存版本的左侧栏目 |
| Diff | 默认比较所选历史快照与打开 Diff 时的当前磁盘已保存快照 |
| 单文件恢复 | 用 Local History 快照原子覆盖目标文件并立即落盘 |
| 项目整体恢复 | 把目标保存版本业务内容写回项目，并在当前历史末端创建新恢复版本 |
| 恢复判等内容 | 排除系统维护的 `.ocproject.version` 投影后用于判断项目是否相同的内容 |

### 3.2 数据层次

```text
编辑器 draft
   | 普通保存成功
   v
项目磁盘内容 ----> Local History（单文件、保存事件）
   | 保存版本确认
   v
Git commit（完整项目版本）
   | 发布确认
   v
annotated tag（发布状态，不复制 commit）
```

任何层次都不得被另一层隐式替代：普通保存不产生项目版本；Local History 不进入版本列表；发布不复制保存版本；dirty 草稿不进入 Diff 当前侧。

### 3.3 产品不变量

1. 项目业务内容无变化时不创建空保存版本。
2. 发布不复制内容相同的版本；一条保存版本始终只占版本列表一行。
3. 当前保存版本和已发布是两个可同时成立的状态。
4. 已发布版本的内容、版本号和首次发布时间固定；只有发布说明可以显式修订。
5. 只有最新、未发布且没有子版本的保存版本可在发布时改号；改号不增加版本行。
6. 项目整体恢复保留全部旧 commit 和发布 tag，并创建新的未发布 tip commit。
7. Diff 的当前侧是打开比较时的磁盘快照，dirty 草稿继续留在来源会话中。
8. 历史原始字节不可因新 parser、serializer、Diff 或恢复预览而被规范化改写。
9. 取消不显示成功；已经由用户单独确认并完成的普通保存、Local History 或前置保存版本不被后续取消或失败回滚。
10. 所有项目版本动作使用同一受管文件范围；Local History 只记录符合单文件历史条件的真实保存结果。
11. 内部 Git、Local History、临时物化目录和 journal 都不出现在项目树、用户已有 Git 或项目 watcher 中。

## 4. 当前代码基线与必须尊重的 owner

### 4.1 当前技术栈

| 范围 | 当前基线 |
| --- | --- |
| 桌面 | Tauri 2，Rust 2021 |
| 前端 | Vue 3.5、TypeScript 5.6、Vite 6 |
| 文本编辑器 | `monaco-editor@0.55.1` |
| 状态 | Vue composable/ref；项目没有 Pinia/Vuex |
| 单测 | Vitest、Vue Test Utils、Rust `cargo test` |
| 文件监听 | Rust `notify 6.1` + `projectStore` 刷新 |
| 当前版本 | package/Cargo/Tauri 0.4.0，上游代码 `182bb8c` |

与版本管理直接相关的 0.4.0 事实：项目配置已包含 exportTask 及完整导出配置页；项目图标包导入/注册和自动 spritesheet 组合已存在；字体预览已有字体命中与回退展示；Custom Block 已形成 `.ocblocks` 项目注册表、`.ocblock` 二进制包、用户库导入、卡牌插入/打包/解包/导出以及独立资源生命周期。现行项目根协议是 `.ocproject/.oclocale/.ocfonts/.ocicons/.ocblocks`，项目内可包含 `.ocblock` 包。发布不与这些导入导出动作联动，但 Project/Card/Fonts/Icons/Custom Block Diff 必须保留其完整页面、资源和只读语义。

### 4.2 状态所有权

| 真相 | 当前 owner | 版本管理接入规则 |
| --- | --- | --- |
| Shell 页面、栏目、命令、对话框 | `OpenCardShell.vue` 与相应用例 composable | Shell 只投影状态和转发 intent，不执行 Git、扫描和恢复算法 |
| 当前项目路径、文件索引、Profile、字体、图标、字典、Custom Block catalog/runtime 和 watcher | `projectStore.ts` | 继续作为 live 磁盘项目真相，不吸收 commit/tag/历史列表 |
| Session、draft、saved、dirty、活动编辑器和普通 UI state | `editorSessionStore.ts` | 继续作为可写会话真相，不保存 Git refs 或 CompareSession |
| 当前编辑器组件与保存路由 | `editorRegistry.ts`、`useShellEditorHost.ts` | 扩展比较能力和 host gate，不建立第二个 registry 或宿主 |
| dirty 保存/丢弃/取消 | `useUnsavedSessionGuard.ts`、`useShellCloseCoordinator.ts` | 复用交互模式和 `saveSession`；版本事务由版本用例编排者拥有 |
| Card 文档与撤销 | `useCdeDocumentState.ts` | 不把持久 Local History 混入会话撤销栈 |
| 原生 Git、Local History 文件、恢复 journal | 新 Rust `version_history` | 不持有前端“当前项目”单例；每次请求显式验证项目身份 |
| 版本 readiness、列表、写操作、比较会话和对话框选择 | `useVersioning.ts` | Shell 作用域唯一实例，不增加第二个全局 Store |

### 4.3 当前真实保存链

```text
编辑器事件 / Ctrl+S / 文件菜单 / guard
 -> useShellEditorHost
 -> editorSessionStore.saveSession
 -> projectStore structured saver 或 fileSystemService
 -> 磁盘成功
 -> session.savedContent / draft / dirty 更新
```

Local History 的唯一接入点是扩展后的 `saveSession` 成功回执。禁止在 Monaco、Card、Dictionary、Project、Font、Icon 中分别监听 `save`，也禁止把 `modified(false)` 当作磁盘成功。

当前源码中的 `PROJECT_CONFIGURATION_AUTOSAVE_KEY_PREFIX` 和相关 spec 名称是历史命名；现行实现没有项目自动保存调度，测试也要求编辑保持 dirty 直到手动保存。本功能不得把它们当作现成 Local History，也不得新增 autosave、crash recovery 或输入级记录。

### 4.4 当前扩展锚点

| 能力 | 源码锚点 | 改动方向 |
| --- | --- | --- |
| 顶部动作 | `OpenCardShell.vue` 的 `sidebarHeadButtons`、`runShellCommand` | 在新建与现有发布之间增加保存版本，启用发布 |
| 更改栏目 | `CHANGES_LIST_KEY`、`sidebarBodyLists` | 填充现有占位，不新建侧栏 |
| 版本栏目 | `ShellList`、`ShellSidebar.vue` | 在更改下增加同级栏目；更改/版本进入固定底部 pane 区 |
| 树与列表 | `OcTree.vue` | 给 item 增加可选 description 以表达两行历史记录，不复制键盘和选择逻辑 |
| 对话框 | `OcDialog.vue` | 复用焦点陷阱、Escape、忙碌和焦点返回 |
| 普通保存 | `editorSessionStore.saveSession` | 形成稳定 SaveReceipt，并在真正成功后记录 Local History |
| 文本 Diff | `MonacoEditor.vue`、`monacoTheme.ts` | 在同编辑器比较分支调用 `createDiffEditor` |
| Card | `CardDesignEditor.vue` 及现有 CDE composables | 增加集中只读比较分支和成对资源上下文 |
| Project/Dictionary/Fonts/Icons/Custom Blocks | 现有完整编辑器页面 | 在原页面增加 compare/observe-only 投影，不重搭摘要页 |
| 图片/字体文件 | `ImagePreviewEditor.vue`、`FontPreviewEditor.vue` | 数据源改为可接 side-local snapshot root |
| IO 与 watcher | `fileSystemService.ts`、`projectStore.ts`、Rust commands | 版本 IO 走窄 service；恢复后显式 reconcile |

### 4.5 仓库硬规则

- Card 持久化 scalar 保持 string，非法原值不被 Diff 或恢复修正，Renderer 不重复默认值回退。
- 通用 UI 只接收上层整理好的 readonly records/actions，通过稳定 key emit intent。
- 业务层不得直接使用原生表单控件、MDI/Codicon、浏览器 `title` 或硬编码主题色。
- 图标使用 `IconToken/IconTone`，Tooltip 使用现有 `data-tooltip`，新增可见文案同时提供 `zh-CN` 与 `en-US`。
- 目录 kebab-case，Vue PascalCase，TypeScript lowerCamelCase，Rust snake_case，类型集合使用 `.types.ts`。
- 服从 touched file 的局部引号、分号和 import 风格，不格式化无关文件。
- 修改 shared owner 前先补 characterization test；不借版本管理修复循环依赖、全仓路径 helper、旧错误码或其他无关债务。

## 5. 信息架构与用户状态

### 5.1 左侧顶部动作

正常工作台固定顺序：

```text
新建 OpenCard
保存版本
发布版本
```

- action key 沿用当前 Shell 的 `save-version` 和 `publish-version`。
- `Ctrl/Cmd+S`、文件菜单“保存”和关闭保护继续只表示普通保存。
- 首期不增加全局快捷键，也不在文件菜单复制“保存版本/发布版本”；两个入口只位于正常工作台左侧顶部，避免和普通保存混淆。

### 5.2 左侧栏目

```text
打开的编辑器
项目文件
更改
版本
```

- “更改”始终跟随当前活动且仍存在的项目文件。
- “版本”始终围绕当前项目，最新在上。
- 两个栏目位于同一左侧栏底部，顺序固定为“更改”在上、“版本”在下、设置按钮之前，复用 `ShellSidebar/ShellList`；它们不属于项目文件树的滚动内容。
- 无论折叠还是展开，“更改”“版本”的栏头都常驻侧栏底部可见；滚动“打开的编辑器/项目文件”不得把它们移出视口。
- 初次进入工作台默认展开，用户折叠状态只在当前 Shell 生命周期保留，不进入项目、版本、Local History 或应用设置。
- 展开内容有视觉高度上限，沿用现有 `--oc-list-max-height-md`（当前主题基准 240px）并同时受实际侧栏可用高度约束；超过可见高度时仅列表内容内部滚动，不延长整个侧栏。
- Diff 在现有 Workbench 中覆盖普通编辑区，来源普通 editor 保持挂载；不增加 `ShellPage` 类型。
- 单击更改记录打开只读 Diff；单击版本行打开版本信息对话框。
- 版本信息不显示文件路径列表，也不进入单文件 Diff。

### 5.3 版本能力状态

```ts
type VersionReadiness =
  | { status: 'not-prepared' }
  | { status: 'preparing'; projectId: string }
  | { status: 'ready'; projectId: string }
  | { status: 'degraded'; projectId: string; reason: 'io' | 'corrupt' | 'incompatible' | 'boundary' }
```

Local History readiness 与项目版本 readiness 分开。Git history 损坏时，不应把仍可正常工作的普通保存和 Local History 一并禁用；Local History 自身损坏时也不影响项目版本。

写操作只使用一个可判别状态，不引入状态机框架：

```ts
type VersionWriteState =
  | { status: 'idle' }
  | { status: 'confirming'; operation: 'save' | 'publish' | 'file-restore' | 'project-restore' }
  | { status: 'running'; operation: string; phase: string; operationId: string }
  | { status: 'committed-refresh-pending'; operation: string; operationId: string }
```

CompareSession 是独立只读状态，不与写状态或 `EditorSession` 合并。

所有写用例共享以下阶段语义，不引入 XState 或事件总线：

```text
idle
 -> preparing（捕获 projectId/generation/revision/摘要）
 -> confirming（用户尚未授权写入）
 -> running（flush、保存、native durable phase）
 -> committed-refresh-pending（业务提交点已过，只重试 UI reconcile）
 -> idle
```

准备或确认阶段失败/取消直接回到 idle；durable phase 之前的失败按对应合同保留前置副作用；业务提交点之后不回滚已提交内容。

### 5.4 动作可用性

| 状态 | 保存版本 | 顶部发布 | 更改 | 版本/详情写动作 |
| --- | --- | --- | --- | --- |
| 无项目 | 禁用 | 禁用 | 无项目空态 | 无内容 |
| version preparing/degraded | 禁用 | 禁用 | 可用的 Local History 仍显示 | 保存、发布、整体恢复禁用 |
| 无受管内容 | 禁用 | 禁用 | 依活动文件显示 | 尚无版本 |
| 有内容、零保存版本 | 有待保存变化时启用 | 进入保存并发布 | 跟随活动文件 | 尚无版本可恢复 |
| 项目干净、tip 未发布 | 禁用 | 发布 tip | 正常 | tip 可发布；任意版本可恢复 |
| 项目干净、tip 已发布 | 禁用 | 禁用 | 正常 | 已发布条目只可编辑发布说明或恢复 |
| 存在 dirty 或磁盘变化 | 启用 | 保存并发布 | 右侧仍为磁盘已保存内容 | 历史版本仍可查看/发布/恢复 |
| 写操作进行中 | 禁止重复 | 禁止重复 | 保持原列表 | 禁止重叠写操作 |
| Diff 打开 | 项目写动作禁用 | 项目写动作禁用 | 保持来源文件记录 | 关闭 Diff 后再执行写操作 |
| 无活动文件 | 依项目状态 | 依项目状态 | 选择文件空态 | 版本不受影响 |
| 当前文件已删除 | 依项目状态 | 依项目状态 | 不显示其项目版本历史；可搜索 Local History 找回 | 版本不受影响 |

项目初始化和 status scan 在 native `spawn_blocking` 中异步执行，不阻塞项目进入原工作台。扫描中入口显示明确 busy/disabled 状态，不以旧状态允许写入。

## 6. 受管项目内容白名单 v1

### 6.1 唯一规则来源

保存版本、变化统计、版本文件历史、发布、项目整体恢复和当前侧完整资源快照必须调用同一个 native whitelist scanner。UI、Git、restore 和各编辑器不得各自维护扩展名集合，也不得使用 `.gitignore`、Git index、`git add *` 或项目树当前展开结果替代白名单。

### 6.2 直接准入

| 类别 | 范围 |
| --- | --- |
| OpenCard 原生文件 | 任意层级 `*.ocdocument`、`*.ocblock`；仅项目根的 `.ocproject`、`.oclocale`、`.ocfonts`、`.ocicons`、`.ocblocks` |
| Monaco 文本 | `txt json md ts tsx js jsx mjs cjs vue html css scss sass less` |
| 项目维护文本 | 仅项目根 `.gitignore`、`.gitattributes` |
| 图片与 SVG | `png jpg jpeg gif webp svg` |
| 字体 | `woff woff2 ttf otf` |
| OpenCard 正式导入/生成资源 | 符合以上资源类型的字体、图片、spritesheet 和 Custom Block 包，无论当前是否已被引用 |

扩展名和根文件名在 Windows 上大小写不敏感，在区分大小写的平台按实际文件名协议处理；五个根原生文件仍使用精确小写协议名。项目内导出 PNG 与运行图片无法只按扩展名可靠区分，首期统一作为项目图片进入版本。

### 6.3 模板交付内容

项目模板创建流程必须把模板实际交付的文件相对路径传给版本模块。符合直接准入的内容自然进入；模板中确有必要、但没有当前文件类型规则的普通文件，作为 `template-managed path` 写入 sidecar identity manifest，后续继续进入相同项目的版本，直到用户删除。

这不是用户可编辑白名单，也不是通用“跟踪任意文件”功能。只有 OpenCard 自己完成的模板创建可以登记此来源。第 6.4 节的敏感文件、内部目录和分发载体排除优先于 template-managed path，模板不得借此把 `.env*` 或内部数据写入历史。正式项目导入若未来需要登记新类型，必须在对应功能实现时显式接入，不预建插件式 provider。

0.4.0 内置模板和 fixture 必须使用当前 `.ocproject/.oclocale/.ocfonts/.ocicons/.ocblocks` 协议；版本管理不为旧 `.opencardprojectprofile` 增加迁移分支。

### 6.4 明确技术排除

以下路径即使扩展名匹配也不扫描：

```text
.git/
.opencard/
.opencard-cache/
node_modules/
target/
dist/
build/
coverage/
.vite/
.vscode/
.idea/
```

以下文件不作为项目内容：

- `.env`、`.env.local`、`.env.development`、`.env.production` 及其他 `.env*`，避免把凭据永久写入历史。
- `.octemplate`、`.ociconpack` 和 Workbook `.xlsx`，它们是独立导入/导出载体，不是当前卡组运行源内容。
- OpenCard 应用设置、会话状态、项目树状态、Local History、sidecar、compare cache 和项目外资源本体。
- 空目录；目录只由受管文件路径自然形成。

符号链接、junction 和其他 reparse entry 不被跟随。候选受管路径遇到这类 entry 时整次 snapshot/restore 以边界错误失败并指出项目相对路径，不静默漏文件。项目根本身可以是用户选择路径的 canonical target；其后所有成员必须保持在 canonical root 内。

### 6.5 规模保护

首期不提供文件大小或容量设置，也不因普通图片、字体和文档体积静默跳过。为避免错误目录导致不可控扫描，实施时设置远高于正常卡组规模的内部硬保护；具体数值由实现者基于完整 fixture、Windows 文件系统行为与 release 构建实测确定，并集中为可审计常量。超限时整次操作失败并返回违规相对路径，不形成部分版本。

实现必须使用文件流或 `git2` 的 path/blob 能力处理大文件，不把完整项目或二进制资源送入前端 IPC。只有真实项目数据证明这些硬保护不合适时，才在独立变更中调整常量。

## 7. 私有历史存储与项目身份

### 7.1 sidecar 位置

沿用现有 `~/.opencard` 应用存储根：

```text
~/.opencard/version-history/v1/p1-<projectId>/
  identity.json
  history.git/
  local-history/
  transaction.json          # 仅未完成 native 事务存在
  rollback/<operationId>/   # 仅恢复/改号事务存在

~/.opencard/version-previews/<projectId>/<leaseId>/
```

- `history.git` 是没有 worktree 的 bare repository。
- `local-history` 使用普通文件和小型 JSON metadata，不塞进 Git commit graph。
- `version-previews` 是可清理的只读比较物化目录，应用启动和比较关闭时清理过期 lease。
- sidecar 不在用户项目根，因此不会进入项目树、项目 watcher 或用户已有 Git。

### 7.2 项目身份算法

1. Rust canonicalize 当前项目根，验证根存在且是目录。
2. Windows 去除 API 展示前缀并按文件系统不区分大小写语义归一化；保留真实 Unicode，不做名称相似度转换。
3. 对字节串 `opencard-project-v1\0<canonicalRoot>` 使用 `git2::Oid::hash_object(ObjectType::Blob, ...)`。
4. 十六进制 OID 作为 `projectId`，目录名加固定 `p1-` 前缀。
5. 每条 command 重算 ID，并核对 `identity.json` 的 `schemaVersion`、`identityKind`、`projectId` 与 canonical root。

项目移动到新路径即获得新历史，符合首期范围。同一路径被替换为另一批文件时按同一项目路径上的内容变化处理，不增加内容指纹身份或迁移数据库。

### 7.3 identity manifest

```ts
type VersionHistoryIdentity = {
  schemaVersion: 1
  identityKind: 'canonical-path-v1'
  projectId: string
  canonicalRoot: string
  whitelistVersion: 1
  templateManagedPaths: string[]
  createdAtUnixMs: number
}
```

manifest 由 native 原子写入。前端不传 sidecar 路径。高于当前 schema 的 manifest 保持原样并使版本能力进入 `degraded/incompatible`；损坏 manifest 不自动删除或重建，避免把旧历史静默替换成空历史。

### 7.4 内建 Git 对象模型

sidecar 初始化使用 bare repository；`Repository::init_bare` 完成后必须显式把 `HEAD` 设置为 `refs/heads/main`。libgit2 的 bare 初始化默认引用名称不构成本合同的一部分，不能依赖其默认值。

```text
HEAD -> refs/heads/main -> 最新保存/恢复 commit
refs/tags/vX.Y.Z       -> 仅已发布版本的 annotated tag
```

每个保存版本对应一个线性 commit：首版无 parent，后续严格单 parent。首期不增加 `refs/opencard/versions/*`、Git notes、branch 图、index、worktree 或 metadata 数据库。

commit message 是 OpenCard 私有 JSON 协议：

```json
{
  "schemaVersion": 1,
  "whitelistVersion": 1,
  "kind": "saved",
  "version": "0.0.1",
  "description": "更新卡组内容",
  "savedAtUnixMs": 1786100000000,
  "restoredFrom": null
}
```

- `kind` 为 `saved` 或 `restored`。
- `restoredFrom` 只在恢复版本中保存目标 commit OID。
- 固定 Git signature 为 `OpenCard <history@opencard.invalid>`，不读取环境 Git 用户配置。
- 文件内容以原始 bytes 创建 blob；tree 由白名单相对路径递归构建。
- 普通文件在 Windows 使用 `100644`；Unix 保留“是否可执行”为 `100644/100755`。ACL、owner、mtime、xattr 和空目录不属于首期版本真相。
- 不使用 `add_all`、`.gitignore`、attributes、clean filter、`checkout_tree(force)`、`reset --hard` 或 `remove_untracked`。

annotated tag message：

```json
{
  "schemaVersion": 1,
  "description": "正式发布说明",
  "publishedAtUnixMs": 1786100100000
}
```

tagger time 与 `publishedAtUnixMs` 表示首次发布时间。修订发布说明时替换 tag object/ref，但保持原 target、版本名和首次发布时间。

### 7.5 版本号与 commit 改号

- 内部规范值为不带 `v` 的 `X.Y.Z`；界面统一显示 `vX.Y.Z`。
- 每段必须是无前导零的 `u32` 十进制数；不接受 prerelease、build metadata、负数和空段。
- 首版从有效 `.ocproject.version` 读取，接受 `X.Y.Z` 或 `vX.Y.Z` 并规范化；文件缺失、JSON 无效或版本无效时使用 `0.0.1`。
- 后续默认把当前 tip 的 patch 加一；恢复版本使用同一算法。
- 新号码不得与历史任一版本重复，且必须大于直接 parent 的版本。
- patch 溢出时不猜测 major/minor，阻止自动创建并要求维护者先通过最新版发布改号确定新序列。

只有 tip 未发布、没有子 commit 且项目业务内容干净时，发布对话框允许改号。native 在一个 journal 事务中：

1. 验证 expected tip、未发布和新号码。
2. 更新有效 `.ocproject.version` 投影。
3. 用原 parent、tree 业务内容、说明、时间和 kind 重建 tip commit，仅替换版本 metadata 与投影 blob。
4. 原子移动 `refs/heads/main`，随后创建发布 tag。
5. 任一步在发布提交点前失败时恢复旧 ref 和旧 `.ocproject` bytes。

旧 tip commit 变为不可达对象，版本列表仍只有一行。历史版本发布时号码只读，不重写 commit，不改变当前项目。

### 7.6 `.ocproject.version` 投影

Git commit metadata 是项目版本号的唯一权威来源；有效 `.ocproject` 的顶层 `version` 是磁盘兼容投影。

- 保存版本、保存并发布、最新未发布改号和整体恢复在同一 native 事务中更新投影。
- 使用结构化 JSON 解析并只替换顶层 `version`；保留未知字段和原 key 顺序，允许按现有项目保存风格重新格式化。
- `.ocproject` 缺失或不是有效 JSON object 时不创建、不修复、不覆盖；版本引擎仍正常工作。
- 建立历史后，Project Config 的版本字段只读，并显示引擎当前版本。
- 普通保存 Project Config 时必须强制写入当前投影，不能让用户 draft 成为第二个版本真相。
- 业务变化判定、文件统计、恢复判等和“.ocproject 是否影响当前文件历史”忽略仅由 `version` 投影造成的变化。
- Project Config Diff 在页面上下文中中性显示两侧版本号，不把系统投影单独计为红绿业务变化。

为保留 unknown field 顺序，现有 `serde_json` 应启用 `preserve_order`；不使用正则或字符串替换修改 JSON。

## 8. Local History 持久化合同

### 8.1 记录条件

以下条件全部成立才记录：

1. `SessionSaveReceipt.status === 'saved'`。
2. 目标是当前项目内、符合 Local History 准入的 contentful 文件。
3. 记录 bytes 是本次真实写盘内容，不是调用后的最新 draft。
4. 内容 digest 与该路径最后一条 Local History 不同。

`.ocproject/.oclocale/.ocfonts/.ocicons/.ocblocks` 和其他 contentful editor 通过各自 canonical saver 记录。图片、字体、spritesheet、`.ocblock` 包导入/替换和其他 contentless editor 不产生单文件历史；它们由项目保存版本捕获。`.env*`、外部文件和未纳入项目的文件不记录。

### 8.2 存储结构

```text
local-history/<pathHash>/
  entries.json
  <entryId>.bin
```

`pathHash` 使用同一 git2 OID hash 计算规范化项目相对路径；Windows 按当前文件系统大小写语义归一化，区分大小写的平台保留实际路径。每条 metadata：

```ts
type LocalHistoryEntry = {
  schemaVersion: 1
  entryId: string
  relativePath: string
  createdAtUnixMs: number
  source: LocalHistorySource
  sourceDescription?: string
  contentOid: string
  size: number
}

type LocalHistorySource =
  | 'manual-save'
  | 'close-guard-save'
  | 'save-version'
  | 'save-and-publish'
  | 'file-restored'
  | 'file-renamed'
  | 'file-moved'
```

内容与 `entries.json` 都先写同目录临时文件并原子替换。条目 ID 使用当前毫秒时间、单调序号和 content OID 组成，不新增 UUID/rand 依赖。

写入顺序固定为 content temp -> content rename -> metadata temp -> metadata rename。启动时清理没有 metadata 引用的孤立 content；metadata 引用的 content 缺失时只将该条标记为损坏并从列表隐藏，同时报告 Local History 错误，不删除同路径其他正常历史。

### 8.3 合并、容量和移动

- 每文件最多保留 100 条，与当前 Card 撤销容量基准一致；不共用同一缓存实例。
- 同路径、同 source、10 秒内的连续保存替换最近条目；这是 Code OSS `mergeWindow` 的当前默认行为。
- 相同内容不增加记录，即使 source 不同。
- `file-restored`、`file-renamed`、`file-moved` 始终形成可追溯新条目，不参与时间窗口替换。
- 新条目原子完成后清理最旧内容文件和 metadata；清理失败记录 warning，不删除新条目。
- OpenCard 内部明确完成的 move/rename 同步移动历史目录并更新相对路径；目标已有历史时按时间合并后保留最新 100 条。
- Save As 建立新路径历史。外部 rename 无可靠配对，按旧路径删除、新路径首次出现处理，不做相似度猜测。
- 文件删除不删除历史；“查找要恢复的文件…”按 metadata 扫描仍存在的历史路径。

### 8.4 Local History 失败隔离

普通文件已经成功保存而 Local History 写入失败时：

- 普通保存保持成功，session baseline 不回滚。
- 返回 `saved-with-warning` 产品结果并报告 `OC-E7002`。
- 不创建虚假条目；用户可继续编辑和再次保存。
- Local History 损坏不禁用项目 Git 版本能力。

## 9. 保存完成合同与并发门禁

### 9.1 必须先修复的共同根边界

当前 `SessionSaveResult = 'saved' | 'cancelled' | 'skipped'` 不足以承载 Local History、批量保存和保存期间新 draft。正式实现必须把它收敛为判别联合；所有 caller 同步迁移，不保留双协议。

```ts
type SessionSaveReceipt =
  | {
      status: 'saved'
      sessionId: string
      projectId: string | null
      resourceKind: 'workspace' | 'external'
      path: string
      relativePath: string | null
      source: LocalHistorySource
      startedRevision: number
      persistedRevision: number
      currentRevision: number
      persistedContent: string
      persistedOid: string
      sessionStillDirty: boolean
      localHistory: 'recorded' | 'merged' | 'unchanged' | 'not-applicable' | 'failed'
    }
  | { status: 'cancelled'; sessionId: string }
  | { status: 'skipped'; sessionId: string; reason: 'missing' | 'contentless' | 'clean' }
```

`EditorSession` 增加单调 `contentRevision`，每次 draft 变化递增。保存同一 session 串行：写盘使用开始时捕获的 draft/revision；成功后如果已有更新 revision，则只更新 `savedContent`，保留新 draft 和 dirty。返回 receipt 后 guard 和版本编排必须再次检查 `sessionStillDirty`，不能直接关闭或认为全部稳定。

Card Designer 必须在磁盘真正成功后才确认跨层 saved baseline；写盘失败时 Card/Session/disk 仍保持可保护的不一致状态，不能被迟到的 `modified(false)` 清除。

### 9.2 writer gate

当前应用单窗口、单活动项目，首期只需：

- 前端 `useVersioning` 一个 write gate，覆盖确认和整个用例。
- native `version_history` 一个全局异步 `Mutex<()>`，所有 Git/Local History/restore 写 command 在 `spawn_blocking` 内串行。
- 同一 session 的普通保存队列仍由 `editorSessionStore` 管理。
- `useShellEditorHost` 和项目文件 create/move/rename/delete 命令消费同一个 `workspaceMutationAllowed` 投影；版本 durable write 或 Diff 期间不允许从快捷键、菜单、树 action 绕过 gate。
- 项目切换、关闭和退出可取消尚未最终确认的动作；进入 native durable write 后等待结束，并拒绝新项目写动作。
- 所有只读响应携带 `projectId` 与请求 generation；只接收仍匹配当前项目的响应。

出现真实多项目并行写需求后再升级 per-project lock；首期不建立 Repository manager、lock map 或事件总线。

### 9.3 确认期间的内容漂移

保存版本/保存并发布确认框打开时，编排者捕获：

```text
projectId + expectedHead + diskSnapshotId
+ dirty sessionId/path/contentRevision
+ change summary
```

最终确认后先 flush 活动编辑器，再保存 dirty sessions，然后 native 重新扫描。若 expected head、受管磁盘 snapshot 或目标 session revision 与确认输入不再兼容，不创建版本；刷新摘要并要求用户重新确认。禁止用过期摘要静默提交另一批内容。

## 10. 最小代码组织与依赖方向

### 10.1 前端 feature

使用一个完整 feature，Shell 只保留布局、状态投影和 intent 转发，不继续堆入版本算法与事务：

```text
src/features/versioning/
  model/versioning.ts
  services/versioningService.ts
  composables/useVersioning.ts
  components/ChangeHistoryList.vue
  components/ProjectVersionList.vue
  components/SaveVersionDialog.vue
  components/PublishVersionDialog.vue
  components/VersionInfoDialog.vue
  components/RestoreProjectDialog.vue
  components/VersionDiffHost.vue
```

职责固定如下：

| 模块 | 拥有 | 不拥有 |
| --- | --- | --- |
| `versioning.ts` | 跨组件稳定 DTO、判别状态和 intent payload | Vue refs、文件 IO、Git 类型 |
| `versioningService.ts` | 唯一 Tauri invoke 适配、错误 DTO 收窄 | UI 状态、重试策略、领域投影 |
| `useVersioning.ts` | 当前项目 readiness、状态刷新、write gate、对话框、分页、CompareSession 和完整用例 | Git 算法、project/session 第二真相 |
| 列表组件 | 将 readonly records 投影为 `OcTree` 数据并 emit intent | 查询、过滤算法、领域副作用 |
| Dialog | 表单 draft、验证展示和确认 intent | 文件保存、Git、恢复写入 |
| `VersionDiffHost` | 比较 lease 生命周期、来源 editor 保持、editor compare props | 普通 session、Git 查询、编辑命令 |

如果实现中两个相邻小组件只被同一父组件使用且没有独立状态/测试价值，应合并；不为了匹配本目录图机械创建空 wrapper。

### 10.2 Rust 边界

当前原生实现保留一个 `src-tauri/src/version_history.rs` 作为公共状态、身份、白名单和 command 入口，并使用同名目录中的 `repository.rs`、`local_history.rs`、`compare.rs` 承载已经形成独立不变量和测试的用例。后续只有 restore 或 path policy 继续妨碍理解时再拆分；禁止按“类型/接口/实现”预建多层文件。

Rust 模块拥有：

- canonical path 与白名单安全边界。
- sidecar 初始化、schema 校验和 Git object/ref/tag。
- Local History 原子存储。
- compare materialization lease。
- snapshot/restore journal、回滚和启动恢复。
- 稳定 native error DTO。

Rust 模块不拥有当前 Shell 页面、当前活动项目、dirty session、对话框或编辑器选择。

### 10.3 允许修改的现有公共边界

1. `editorSessionStore.saveSession`：从字符串结果升级为 SaveReceipt；增加 session revision 和安全 reconcile 方法。
2. `useShellEditorHost`：增加 compare overlay gate、来源 editor 保持和批量 flush/save 接口。
3. `editorRegistry`/editor-runtime：增加最小 `EditorAccess` 与 `EditorComparisonContext` 协议，不注册 `*-diff` 编辑器。
4. `OcTreeItem`：增加可选 `description?: string`，供更改/版本行表达主标签下的说明；默认单行 item 行为保持不变。
5. `ShellList/ShellSidebar`：为通用列表增加最小的主体区/固定底部 pane 区归属；保持现有标题、折叠、action rail 和 `maxHeight` 协议，不在版本 feature CSS 中模拟 sticky。
6. `projectStore` watcher：增加恢复期间暂停/代次丢弃/单次 reconcile 所需的最小入口，不把 watcher 改成版本 provider。

### 10.4 依赖规则

`Cargo.toml` 首期新增：

```toml
git2 = { version = "0.21.0", default-features = false, features = ["vendored-libgit2"] }
serde_json = { version = "1", features = ["preserve_order"] }
```

- `vendored-libgit2` 用于稳定 Windows/Tauri 与三平台构建；关闭默认 feature，首期不编译 SSH/HTTPS 远端能力。
- 具体传递版本由 `Cargo.lock` 锁定，依赖与首次实际使用代码同一提交。
- 前端新增运行时依赖为零。
- Monaco 使用现有 `editor.createDiffEditor`；禁止增加 `diff`、LCS、JSON Diff 或双编辑器同步包。
- 图片/字体/Icon 使用现有预览、`image`、`image-atlas`、`fontkit`、`fontdb`；禁止增加像素热力图或第二套字体解析库。
- 不引入 SQLite、XState、Pinia、provider registry、repository interface/factory 或长期 Repository handle cache。

### 10.5 Code OSS 来源适配

“更改”是 OpenCard 产品名称；源码注释中才使用 Code OSS `Timeline` 专有名。适配固定到 Code OSS `98b093a62be2e53345804414c3f9b7c7762272d0`，核对：

```text
src/vs/workbench/contrib/timeline/common/timeline.ts
src/vs/workbench/contrib/timeline/common/timelineService.ts
src/vs/workbench/contrib/timeline/browser/timelinePane.ts
src/vs/workbench/contrib/localHistory/browser/localHistoryTimeline.ts
src/vs/workbench/services/workingCopy/common/workingCopyHistoryService.ts
```

只迁移并记录本产品需要的行为：条目形状、两来源聚合、稳定倒序、cursor、刷新、来源过滤、相对时间、键盘焦点和行动作。OpenCard 只有固定的“项目版本”和“Local History”两个来源，因此不移植 provider 注册框架、Workbench service container、extension host、Git extension、Codicon、CSS 或布局。

直接移植的源码片段保留 MIT 头、固定 upstream SHA 和原文件路径，并在仓库第三方说明中登记。只参考行为而重写的纯 OpenCard 投影也应在模块注释记录来源，便于后续核对；不能根据截图重新猜一套近似列表。

## 11. 跨层数据合同与 Tauri API

### 11.1 基础 DTO

```ts
type ProjectIdentityDto = {
  projectId: string
  canonicalRoot: string
  generation: number
}

type ChangeStatus = 'added' | 'modified' | 'deleted'

type FileChangeDto = {
  path: string
  status: ChangeStatus
}

type ChangeSummaryDto = {
  added: number
  modified: number
  deleted: number
  files: FileChangeDto[]
  snapshotId: string
}

type ReleaseDto = {
  publishedAtUnixMs: number
  description: string
}

type VersionRecordDto = {
  commitId: string
  parentCommitId: string | null
  parentVersion: string | null
  version: string
  kind: 'saved' | 'restored'
  description: string
  savedAtUnixMs: number
  restoredFrom: string | null
  release: ReleaseDto | null
  changes: Omit<ChangeSummaryDto, 'files' | 'snapshotId'>
}

type VersionStatusDto = {
  identity: ProjectIdentityDto
  current: VersionRecordDto | null
  nextVersion: string
  expectedHeadCommitId: string | null
  changeSummary: ChangeSummaryDto
  hasManagedContent: boolean
}

type DraftOverlayDto = {
  sessionId: string
  relativePath: string
  content: string
  contentRevision: number
}
```

`parentVersion` 由 native 在读取 commit metadata 时投影，首版为 `null`。版本信息直接显示该字段，不依赖父行是否已被当前分页加载，也不为此追加一次前端 Git 查询。

所有时间跨 IPC 使用 Unix milliseconds，所有项目成员路径使用 `/` 分隔的项目相对路径。绝对项目 root 只在初始化响应和 native 内部使用；列表、错误和日志 UI 不显示 sidecar 绝对路径。

### 11.2 更改的两种数据来源与展示投影

跨 IPC 保持两个现有领域 DTO，不创建第三份历史实体：

```ts
type FileHistoryResponse = {
  projectId: string
  relativePath: string
  items: VersionRecordDto[]
  nextCursor: string | null
}

type LocalHistoryListResponse = {
  projectId: string
  relativePath: string
  items: LocalHistoryEntryDto[] // 每文件容量上限 100
  warnings: Array<{ code: string; entryId: string | null }>
}

type ChangeHistoryRow = {
  key: `version:${string}` | `local-history:${string}`
  source: 'version' | 'local-history'
  sourceId: string
  label: string
  description: string
  timestampUnixMs: number
  actions: Array<'restore' | 'delete'>
}
```

`version_list_file_history` 只查询真正影响当前路径的项目版本，默认每页 50 条并返回 opaque cursor；`local_history_list` 返回当前路径最多 100 条 Local History。`useVersioning` 捕获同一个 projectId、generation 和 relativePath 并行请求两种来源，丢弃迟到响应；`ChangeHistoryList` 只做纯展示投影和排序，不发 IPC。

合并排序键固定为 `timestamp desc -> version before local-history -> key desc`。加载更多只推进项目版本 cursor，再与完整 Local History 重新稳定排序；刷新同时废弃旧 cursor 并重取两种来源。来源过滤只作用于当前已加载行，过滤状态不影响数据真相。

### 11.3 Compare lease

```ts
type SnapshotDescriptorDto = {
  source: 'saved-version' | 'local-history' | 'current-saved'
  sourceId: string
  label: string
  rootPath: string
  relativePath: string
  exists: boolean
  completeness: 'project' | 'single-file'
}

type CompareLeaseDto = {
  projectId: string
  generation: number
  leaseId: string
  sourcePath: string
  historical: SnapshotDescriptorDto
  current: SnapshotDescriptorDto
}
```

`rootPath` 只能指向 native 创建的 compare cache 或已验证的当前 snapshot 物化 root。它不是任意路径读取权。关闭比较时显式 release；release 幂等，应用启动清理非活动旧 lease。

### 11.4 稳定错误 DTO

```ts
type VersionErrorDto = {
  code:
    | 'invalid-request'
    | 'project-unavailable'
    | 'identity-mismatch'
    | 'project-boundary-violation'
    | 'unsupported-entry'
    | 'snapshot-limit'
    | 'history-busy'
    | 'history-corrupt'
    | 'history-incompatible'
    | 'stale-state'
    | 'version-conflict'
    | 'version-not-found'
    | 'release-conflict'
    | 'restore-rolled-back'
    | 'recovery-required'
    | 'history-io'
  operation: string
  phase: string
  projectId?: string
  relativePath?: string
  retryable: boolean
  diagnosticId: string
}
```

底层 git2/IO 错误全文只进入现有 App Console 的 debug details；DTO 不携带文件内容、凭据和 sidecar 绝对路径。取消、正常禁用、stale 响应丢弃和用户关闭对话框是控制流，不报错误码。

### 11.5 Tauri commands

组件不得直接 `invoke`。`versioningService.ts` 对以下稳定 command 提供一一适配：

| Command | 用途 |
| --- | --- |
| `version_prepare_project` | 幂等初始化/恢复残留 journal，返回 readiness 与 identity |
| `version_get_status` | 扫描受管磁盘内容并返回 tip、下一版本和变化摘要 |
| `version_preview_changes` | 使用 session save pipeline 预计算的 dirty overlay bytes 生成确认前摘要，不落盘 |
| `version_create` | CAS 创建普通保存版本 |
| `version_list` | cursor 分页列出全部版本 |
| `version_list_file_history` | cursor 分页列出真正影响当前路径的项目保存版本 |
| `version_publish` | 发布既有版本；可原子改号最新未发布 tip |
| `version_edit_release_description` | 只修改已发布版本说明并保留首次发布时间 |
| `version_prepare_compare` | 物化历史/当前来源并返回 Compare lease |
| `version_release_compare` | 回收 lease，幂等 |
| `version_restore_project` | journal 保护下整体恢复并创建新 tip |
| `local_history_record` | 记录真实 SaveReceipt 内容 |
| `local_history_list` | 列出当前路径 Local History，包含损坏条目 warning |
| `local_history_read` | 按 entryId 读取单条内容，用于 Compare 或恢复确认 |
| `local_history_restore` | CAS 原子恢复单文件并追加恢复条目 |
| `local_history_delete` | 删除一条记录 |
| `local_history_move` | OpenCard 内部 move/rename 后跟随历史 |
| `local_history_find_files` | 查找仍有记录的当前或已删除路径 |

command 请求都包含 `operationId`、`projectRoot/projectId`、期望 generation，写请求还包含 expected head/snapshot 或当前文件 digest。native 每次按需打开 repository，调用结束即释放；不保持全局 current project 或长生命周期 Repository。

`version_preview_changes` 的 overlay 必须来自 `editorSessionStore` 与正式保存共用的“准备实际写盘内容”逻辑，不能让版本模块自行解析各类 editor draft。任一结构化 draft无法形成合法保存内容时，不打开保存版本确认框、不写文件，直接沿用该编辑器的现有验证错误。

## 12. VM-01 项目版本能力初始化

### 12.1 触发与顺序

现有 `activateProject` 成功、`projectStore` 已建立当前路径后，异步调用 `version_prepare_project`。初始化不是项目激活的致命前置：原工作台立即可用，版本入口显示 preparing。

```text
项目激活
 -> canonicalize + identity
 -> 检查/创建 sidecar
 -> 若有 transaction journal，先恢复或收尾
 -> 打开/初始化 bare Git 和 Local History 根
 -> 校验 schema/HEAD/commit metadata/tags
 -> 后台 status scan
 -> ready
```

初始化只创建空历史，不建 commit。模板、字体和图标创建完成后，第一次用户“保存版本”才创建首版。

### 12.2 成功与失败

- 零 commit 时版本栏显示“尚无保存版本”。
- 初始化幂等；重复打开不重建或移动历史。
- 用户项目中的 `.git`、`.gitignore` 和工作树状态保持原样。
- corrupt/incompatible/boundary 使项目版本进入 degraded，保存版本、发布和整体恢复禁用；普通编辑、普通保存、既有导出和可用 Local History继续工作。
- 不自动 reset、删除或覆盖损坏历史；用户重试只重新执行校验/残留事务恢复。

## 13. VM-02 普通保存与 Local History

### 13.1 主流程

```text
现有保存入口
 -> editor flush（仅需要时）
 -> 串行 saveSession(source)
 -> 原子写盘成功
 -> 更新 session baseline，复核较新 revision
 -> best-effort local_history_record
 -> 返回 saved / saved-with-warning
```

- 文件切换继续不保存；原 session dirty 留在内存。
- 相同内容重复保存不产生 Local History。
- 保存期间继续编辑时，历史对应真实落盘版本，较新 draft 继续 dirty。
- Local History 失败不回滚已成功保存文件。
- 普通保存不创建项目 commit，不改变版本号和发布状态。

### 13.2 条目动作

Local History 行提供：

- 默认单击：所选快照 -> 当前已保存快照。
- “恢复”：进入 VM-09。
- “删除”：用 `OcDialog` 确认后删除；失败保留原行。

Q1 最终选择 B2：恢复和删除放入 Local History 行的 `OcTree.contextActions`，不在窄行 action rail 重复；项目版本行同样没有常驻行 action，只提供精简 contextActions。菜单只复用与当前比较、查看版本信息、恢复和删除，不增加新 command。首期不提供“与上一条比较”“显示内容”、重命名历史、任意两条配对和 Local History 管理页面。

## 14. VM-03/04 保存项目版本与版本号

### 14.1 确认框

入口是顶部“保存版本”。确认框在任何 dirty 文件落盘前打开，包含：

- 即将创建的版本号。
- 必填版本说明，默认“更新卡组内容”。
- 变化文件总数，以及新增、修改、删除数量。
- 不显示变化文件路径，不让统计数字可点击，不从确认框进入 Diff。

说明 `trim()` 后必须包含 1 至 500 个 Unicode scalar；允许换行，列表只显示折叠后的第一行，详情显示全文。取消时不保存 dirty、不产生 Local History、不创建版本。

### 14.2 最终执行

```text
确认输入仍有效
 -> flush 活动 editor
 -> 按稳定 session 顺序保存全部 workspace dirty
 -> 每次保存后复核 revision，并尝试 Local History
 -> 任一必要保存失败则停止，不创建版本
 -> native 重扫白名单并 CAS expected head/snapshot
 -> 先创建包含新投影的 tree/commit object，但不移动 ref
 -> 写 transaction.json，备份旧 .ocproject bytes/HEAD
 -> 原子写 .ocproject.version 投影
 -> 移动 refs/heads/main      [版本提交点]
 -> 标记 committed 并清理 journal/backup
 -> 显式刷新 status/列表/当前文件历史/session 投影
 -> 回到原编辑上下文
```

批量保存采用 fail-fast：第一个失败后不继续制造更多前置副作用。已在它之前成功的文件和 Local History 保留；失败文件及其后的未处理 session 保持各自 dirty 状态。

所有文件落盘后若业务内容与 tip 仍相同，则不建版本并提示“当前内容与保存版本一致”；版本投影本身不得制造空版本。

进程在 HEAD 移动前中断时，下一次初始化恢复旧 `.ocproject`；HEAD 已移动时重放新投影并收尾。Git object 在 ref 提交前可以成为不可达对象，不构成用户版本。该 journal 与整体恢复共用同一 schema/恢复入口，不另建第二套事务框架。

### 14.3 成功结果

- 新 commit 成为当前保存版本，默认未发布。
- 版本列表增加一行，next version 从它的 patch 递增。
- 当前业务变化归零；保存期间出现的较新 draft 仍使相应 session dirty，并保持“有待保存变化”。
- 当前文件、卡牌、卡面、结构选择、scroll 和 viewport 不改变。
- 个别 Local History warning 不阻止 commit，但完成提示列出未记录路径。

## 15. VM-05 版本列表与版本信息

### 15.1 版本栏目

- 位于“更改”下方，使用现有 `ShellList` 折叠、滚动、Action Rail 和 `OcTree` 键盘协议。
- 全部 commit 最新在上，首屏 50 条；“加载更多”使用 opaque cursor，不显示页码。
- 一 commit 一行：`vX.Y.Z`、保存说明、相对时间和状态。
- 状态为“当前保存版本”“已保存”“已发布”；当前与已发布可以同时显示。
- 发布只更新原行，不生成重复行。
- 行不常驻 Git hash、作者、分支图、文件统计、多枚按钮、省略号菜单或右键命令。
- 加载失败保留已加载内容并提供栏头刷新，不把部分列表显示成完整历史。

### 15.2 版本信息对话框

单击版本行打开简化 `OcDialog`，显示：

- 版本号、完整保存说明、保存状态和绝对保存时间。
- 上一保存版本；首版显示“无”。
- 相对上一版本的文件新增、修改、删除数量。
- 已发布时显示首次发布时间与完整发布说明。
- 按状态显示“发布此版本”“恢复到此版本”“编辑发布说明”；“恢复到此版本”只对历史版本显示。

对话框不显示具体文件路径，不让统计数字可点击，不进入 Diff。关闭后焦点回到原版本行；版本列表和来源 editor 上下文保持。

### 15.3 动作规则

- 任意未发布历史版本可发布，号码只读。
- 最新未发布 tip 可在发布时合法改号。
- 已发布版本不可重复发布，只可编辑发布说明。
- 历史版本始终可进入整体恢复保护流程；当前 tip 不显示“恢复到此版本”。首期不借此增加项目级“丢弃至最近保存版本”。最终 native 重扫若历史目标业务内容与磁盘相同，则返回 no-change、关闭 busy、不创建恢复 commit。
- 保存说明不可编辑；它是 commit 的不可变历史说明。

## 16. VM-06 发布版本

### 16.1 发布已有干净版本

顶部“发布版本”在项目干净且当前 tip 未发布时打开发布确认。版本详情中的“发布此版本”可以发布历史未发布 commit。

确认框包含：

- 目标版本号。只有最新未发布 tip 可编辑；历史版本只读。
- 必填发布说明，默认复制保存说明。
- 已是最新未发布 tip 时的版本号合法性即时验证。

发布说明 `trim()` 后 1 至 500 个 Unicode scalar，允许换行。确认后 native 以 immutable commit OID 和 expected tag state 执行 CAS：

```text
可选 tip 改号事务
 -> 创建 annotated tag vX.Y.Z
 -> tag ref 成功                [发布提交点]
 -> 刷新原版本行和顶部动作
```

发布不保存当前项目、不创建内容 commit、不导出文件。历史发布不改变 HEAD、后续 commit 或当前 `.ocproject.version`。

### 16.2 保存并发布

项目存在 dirty 或磁盘变化时，顶部入口打开一个“保存并发布”对话框：

- 可编辑最终版本号。
- 必填保存说明，默认“更新卡组内容”。
- 必填发布说明，默认同步保存说明，用户修改后两者独立。
- 与保存版本相同的变化数量摘要；不显示路径列表。

最终确认后：

```text
按 VM-03 保存 dirty + Local History
 -> 直接以最终号码创建一个保存 commit      [提交点 1]
 -> 给同一 commit 创建发布 tag             [提交点 2]
```

只产生一条版本行。commit 成功、tag 失败时保留用户确认的最终号码和“已保存、未发布”版本；提示发布失败，再次发布只补 tag，不复制 commit。

### 16.3 编辑发布说明

- 只允许明确从已发布版本信息进入。
- native 验证 tag target 未变，用相同版本、target 和首次时间创建新 tag object，并原子替换 tag ref。
- 失败时旧说明、首次时间和发布状态完整保留。

## 17. VM-07 “更改”栏目

### 17.1 跟随对象

- 跟随当前活动且仍存在的 workspace 文件，不提供固定/取消固定。
- 从更改行打开 Diff 时继续跟随来源文件，不改成跟随临时 CompareSession。
- 用户主动打开另一个普通项目文件时关闭当前 Diff，再切换更改对象。
- 无活动项目文件时显示“选择一个项目文件以查看历史”。
- 当前文件无历史时显示该文件暂无历史记录。
- 当前路径已删除后不显示其项目版本历史；栏头“查找要恢复的文件…”只搜索 Local History。

### 17.2 两种来源与行结构

只聚合：

1. tree 相对 parent 真正影响当前路径业务内容的项目保存版本。
2. 当前路径 Local History。

项目版本行以 `vX.Y.Z` 为主标签、保存说明为 description；Local History 以保存时间为主标签，跨日补日期，保存来源为 description。两类共同显示相对时间，不显示 Git hash、内部 OID 和 Git 专属命令。

栏头动作复用现有图标和 Action Rail：

```text
刷新
来源过滤：全部 / 项目版本 / Local History
更多：查找要恢复的文件…
```

来源过滤是本次打开项目的 UI state，不写应用设置。首期不增加历史文本搜索；已删除文件查找只在独立恢复对话框按项目相对路径查询。

### 17.3 点击语义

默认始终是：

```text
所选历史快照 -> 打开 Diff 时当前文件磁盘已保存快照
```

不比较 commit 与 parent，不选择任意两版，不包含 dirty。文件在所选旧 commit 中尚不存在时，历史侧缺失、当前侧按纯新增显示。

### 17.4 Code OSS 行为与 OpenCard 视觉

适配 Code OSS 的稳定排序、cursor、刷新、来源过滤、相对时间、键盘焦点和行操作，但 UI 完全使用 OpenCard：

- `ShellList` 容器和栏目折叠。
- `OcTree` 单击激活、方向键、Home/End、Enter/Space 和 action menu。
- `IconToken/IconTone`，不导入 Codicon。
- `data-tooltip`、`aria-label`、现有主题 token 和 focus ring。

不复制 VS Code Workbench CSS，不创建通用 Timeline service/provider 系统。

## 18. VM-08 通用只读 Diff 与 CompareSession

### 18.1 CompareSession 不进入普通 Session

```ts
type CompareSession = {
  id: string
  projectId: string
  sourceSessionId: string
  sourcePath: string
  editorId: string
  leaseId: string
  historical: SnapshotDescriptorDto
  current: SnapshotDescriptorDto
  openedFromHistoryItemId: string
}
```

打开顺序：

1. 捕获 source session、活动文件和现有观察 state。
2. native 完整准备两侧 lease；任一必需侧加载失败时不切换页面。
3. source editor 保持挂载，外层 `inert + aria-hidden`，Workbench 同层显示 `VersionDiffHost`。
4. 更改栏目继续使用 `sourcePath`。
5. 关闭 Diff 释放 lease，直接重新显示原 editor 并把焦点返回来源历史行。

`inert` 只负责隐藏来源 editor 的交互，不是 Diff 只读实现。Compare editor 自身必须在 host 和领域 mutation 入口双重阻断写操作。

### 18.2 Editor compare 协议

在 editor-runtime 定义最小稳定协议：

```ts
type EditorAccess = 'edit' | 'observe-only'

type EditorComparisonContext = {
  historical: SnapshotDescriptorDto
  current: SnapshotDescriptorDto
  initialObservationState?: unknown
}
```

- 普通 editor 默认 `edit`；Diff 显式传 `observe-only` 与 comparison。
- compare props 不绑定 `update:modelValue`、`save`、`modified`、`issue-snapshot` 和 `open-file` 写路径。
- host 消费但不执行 Ctrl/Cmd+S、undo、redo、导入、导出和 exposed save/flush mutation。
- Card/Project/Dictionary/Fonts/Icons/Custom Blocks 的 mutation commands 在修改领域对象之前检查 access；不能靠隐藏按钮、丢弃 emit 或外层 `inert`。
- 选择、展开、筛选、scroll、pan、zoom、fit、正反面、pixelated、字体样本文本、hover 和布局属于 compare-local observation，允许使用。
- compare observation 不写 session、settings、projectStore 或问题真相。

### 18.3 历史与当前资源

`version_prepare_compare` 物化不可变 root：

- 项目保存版本历史侧：该 commit 的完整受管 tree。
- 当前侧：打开比较瞬间从磁盘形成的完整受管 snapshot，不含 dirty。
- Local History 历史侧：只有该条单文件内容，`completeness='single-file'`。

现有编辑器通过 side 的 root 加载相对图片、字体、spritesheet、Profile、Dictionary 等。历史侧不得回退到 live `projectStore`。Local History 缺少旧依赖时返回 `missing` 并显示“历史资源不可用”，不复制当前资源。

项目外绝对路径和 HTTPS 本体不进入快照。Diff 保留引用字段，但不为历史侧重新联网或读取项目外文件；依赖该资源的预览显示不可用，避免把今天的外部内容冒充历史内容。

### 18.4 通用差异语义

- 当前项目相对路径是文件身份；rename 是旧路径删除 + 新路径新增，不启用相似度检测。
- 绿色加号只表示真实新增，红色减号只表示真实删除；同时存在才同时显示。
- 加减号表达内容，不另建“新增文件/删除文件”图标体系。
- 未变化内容保持原页面中性表现，不用红绿装饰历史/当前侧。
- 不显示字符增减统计。
- 文件、卡牌和结构节点的主图标、tone 与原编辑器 resolver 完全一致；差异只追加独立状态标记，不把原图标改白或改成红绿。
- 在现有 icon token/pack 中登记语义 `status.change-added` 和 `status.change-removed`，分别映射同一图标库的纯加号/纯减号，并使用 `success/danger` tone；业务组件不直接导入 MDI glyph，也不用文件加减、垃圾桶等花式图标代替内容增删。
- 用户进入 Diff 后停留在来源文件、卡牌、卡面、选择和观察位置，不自动跳到第一处变化。
- 结构化对象使用现有 ID/key；身份不同按删除+新增。
- 任一集合出现重复身份、导致可靠配对不成立时，不用 Map 覆盖或 index 猜测；该结构化文件降级到只读原始文本 Monaco Diff，并说明结构化视图不可用。
- 任一结构化 parser 不能读取一侧时使用相同 raw fallback，不 serialize、不修复历史。

### 18.5 有序配对算法

各结构化 editor 共用一个小型纯函数，只负责身份与顺序，不负责通用字段 Diff：

1. 检查两侧 identity 唯一性；重复则返回 `ambiguous`。
2. 以当前侧顺序为骨架。
3. 历史独有项优先插在历史序列中下一个仍存在邻居之前；无后邻时插在上一个仍存在邻居之后；均无则按历史顺序放尾部。
4. 输出 historical/current item 与各自 index；重排作为独立观察事实。
5. 不修改输入，不用显示名称或内容相似度补配对。

## 19. 文件类型 Diff 实施合同

### 19.1 `.ocdocument` Card Designer

页面必须是一个完整 Card Designer compare workspace，不是两个独立编辑器或新摘要页：

- 来源普通 editor 保持；compare 页面复用 Card Designer 原 renderer、卡牌树、结构树、属性、画布和 viewport 控件。
- 卡牌树、结构树和属性各保留一套，放在统一右侧检查列；普通页缩略预览栏在 Diff 中移除。
- 画布支持左右、上下、仅历史、仅当前四种布局。入口加入原画布右下 `OcViewportControls`，只在 Diff 出现。
- 成对布局默认同步 pan/zoom；允许解除同步，重新同步时对齐两侧。布局只在当前 CompareSession 保存，重新打开默认左右。
- 一个逻辑选择同时驱动两侧画布、合并树和属性；打开时继承 source 的 card/face/node。
- document、face、instance、block、location 按现有精确 ID 配对。当前顺序为骨架，历史删除项按第 18.5 节插回。
- 只存在一侧的对象只在真实侧定位，另一侧显示缺失，不造虚影。
- 树加减号只表示对象直接存储变化；蓝图变化不把全部实例标成修改，binding/继承视觉变化真实渲染但不伪装成直接变化。
- 未选中组件时不额外画差异框；选中后沿用原选择和定位逻辑，以非装饰方式区分两侧轮廓。
- 属性保持原分组、顺序和控件形态。未变化字段显示单值；变化字段在原位置按“历史/当前”上下展示，只高亮真实片段。
- 两侧使用独立 render context。字体 family 必须加 `compareId + side` namespace，解决同 key 不同 bytes 覆盖；图标 catalog、Custom Block catalog/runtime 和包内资源同样绑定 side snapshot；关闭 Diff 时释放 stylesheet、object URL、catalog 和资源 session，不改变 live 项目。

### 19.2 `.ocproject` Project Config

- 复用一个完整原配置页面：项目信息、远程资源、导出、字典、字体、图标和 Custom Blocks 区域全部保留。
- 未变化字段显示原单值；变化字段原位上下展示历史/当前。
- 列表项使用现有业务身份：allowed host 规范值、document path、font/icon/dictionary key；当前顺序为主并插回历史删除项。
- 版本字段中性显示两侧来源版本号，系统投影不计业务加减。
- 所有创建、导入、删除、编辑、open-file、注册和导出 intent 不可达。

### 19.3 `.oclocale` Dictionary

- 使用历史与当前两张完整原 Dictionary 表格，共享 union 行列投影、列宽和 scroll。
- record key、language key 沿用当前大小写不敏感规范化；仅大小写改变是同项 key 修改，完全不同是删除+新增。
- Base、语言直接值和继承结果按原逻辑显示，只给直接存储变化加标记；Base 变化不级联制造全部继承单元格修改。
- 新语言列从列头到当前直接单元格表达新增；历史侧为中性缺失。
- `active` language 状态在两侧列头可见。
- 当前编辑器没有 cell selection，Diff 不另造选择语义。

### 19.4 `.ocfonts` 字体注册表

- 复用原字体工作台的两侧真实预览，共享配对、scroll、selection 和 sample text。
- font/fontSet 按当前大小写不敏感 key 配对；名称、key、来源路径、成员和成员顺序完整比较。
- 两侧字体 bytes 使用独立 namespace，显示真实字形、逐字符命中、系统回退和 hover 信息。
- Local History 缺旧字体文件时，历史预览显示不可用，注册字段差异继续显示。
- 所有注册、导入、删除和写入动作不可达。

### 19.5 `.ocicons` 图标注册表

- 复用一个合并的原图标工作台，不复制两套独立 selection。
- series key、同 series icon key 使用当前大小写不敏感规则配对；selection 使用业务 key，不继续依赖数组 index。
- 保留原多选、范围选择、过滤和首个选中项驱动详情/预览的观察行为。
- 比较 series 名称/key/source/grid 和 icon 名称/key/x/y/width/height/pixelated/rotation/atlasRotation。
- 保存版本两侧加载真实 spritesheet；预览使用真实裁切证据，不用文件名或 JSON 代替。
- Local History 缺旧 spritesheet 时只让旧裁切预览不可用，字段差异仍显示。

### 19.6 `.ocblocks` 注册表与 `.ocblock` 包

- `.ocblocks` 复用完整 `ProjectCustomBlockRegistryEditor` compare/observe-only 页面；按现有 path/key/interface identity 配对注册项，当前顺序为骨架，历史独有项插回。
- 注册表的创建、导入、删除、重命名、打开文件、注册和写入 action 在 compare 中不可达；选择、展开、过滤、scroll 和包元数据观察保留。
- `.ocblock` 复用完整 `CustomBlockPackageEditor`，历史和当前侧分别读取各自 snapshot 中的包 bytes、manifest 和资源清单。
- `.ocblock` 新增或删除时另一侧显示统一缺失占位。首期不增加 ZIP 内部逐文件文本 Diff、任意资源提取或系统打开。
- Card 历史侧引用 Custom Block 时，catalog、包内字体、图片、图标和运行时展开全部来自同侧 snapshot，并与 compare lease 一起释放。

### 19.7 Monaco 文本

- `MonacoEditor.vue` 在 comparison 存在时创建一个原生 `createDiffEditor`，两个 model 均只读并在关闭时 dispose。
- 显示完整文件，不折叠中间未变化行；沿用语言、主题、行号、同步滚动、overview ruler、增删行和行内高亮。
- 新增文件使用空历史 model；缺失当前侧使用空当前 model。
- 不拼两个普通 Monaco，不自行实现 LCS，不注册保存/执行快捷键。

### 19.8 图片与 SVG

- 复用两个受控 `ImagePreviewEditor` 视图，共享 viewport transform 与 pixelated 状态。
- 两侧分别加载 snapshot root 中真实内容，保留 pan、zoom、fit 和键盘观察。
- SVG 默认视觉比较，不切成源码。
- 缺失侧中性显示不存在；替换由真实双预览和文件信息表达，不做像素热力图。

### 19.9 字体文件

- 两个 `FontPreviewEditor` 使用同一 sample text、各自历史/当前 bytes。
- 保留当前字体详情和观察能力；一侧加载失败不替换另一侧字体。
- 不把二进制伪装成文本 Diff。

### 19.10 其他白名单文件与 fallback

- 可安全解码为当前支持文本的内容使用 Monaco Diff。
- template-managed 未识别二进制只显示来源、文件名、类型、size 和“内容相同/不同”，不伪造文本或通用解析器。
- 不显示历史文件 mtime，因为历史真相是内容；不提供“用系统程序打开”。

## 20. VM-09 Local History 恢复与删除文件找回

### 20.1 入口和保护

- 当前文件 Local History 行“恢复”。
- “更改”更多菜单“查找要恢复的文件…”，打开可搜索的 `OcDialog/OcSelect` 式路径列表。
- 从查找结果选择已删除文件的历史条目时，先打开标准只读 Diff：左侧为历史内容，右侧为“当前文件不存在”占位，整体按纯删除显示；此时不直接写盘。
- 目标文件有 dirty 时先复用保存、丢弃、取消。选择保存后，普通保存和它的 Local History 先独立完成；后续取消不撤销。
- 再确认“用历史内容覆盖 `<relativePath>`”。路径已由新文件占用时沿用同一覆盖确认；目标是目录或边界已变化时阻止。

### 20.2 native 写入

请求携带 entry ID、expected 当前文件存在状态/digest 与项目 generation：

```text
验证 entry + path CAS
 -> 同目录临时文件写入并原子 replace/create   [文件恢复提交点]
 -> 追加 source=file-restored 的 Local History
 -> reconcile 目标 session / 项目树 / status
```

- 快照立即写盘，不产生等待 Ctrl+S 的 draft。
- 只恢复目标文件，不恢复依赖资源，不创建项目版本。
- 已删除文件成功后重新出现在项目树；它随后才能作为活动文件查看可获得历史。
- 恢复使项目相对当前保存版本产生磁盘变化。
- 写入失败时原文件完整保持、无恢复条目。
- 文件已恢复但追加历史失败时恢复保持成功，报告 `OC-E7002` warning；不为补记失败回滚用户已确认的文件内容。

## 21. VM-10 非破坏性项目整体恢复

### 21.1 两层当前内容保护

从版本信息点击“恢复到此版本”：

1. 先复用 dirty guard，逐项保存、丢弃或取消。
2. dirty 处理后若磁盘仍有业务变化，选择：
   - 保存当前内容为版本后恢复；
   - 放弃当前变化并恢复；
   - 取消。

“保存后恢复”完整执行一次 VM-03，成功后才继续。“放弃”在此时只是授权，不提前删除磁盘文件；真正覆盖只在最终恢复事务中发生，因此最终确认前取消不会丢失磁盘变化。已经在 dirty guard 中明确完成的保存或丢弃不回滚。

最终确认显示目标版本号，并要求必填恢复说明，默认“恢复到 vX.Y.Z”，校验同版本说明。

### 21.2 durable restore 事务

native `version_restore_project` 接收 target immutable commit、expected HEAD/snapshot、新版本号和说明：

```text
获取 write lock、重验 identity/head/snapshot
 -> 创建受影响白名单路径 rollback 副本
 -> 原子写 transaction.json: prepared
 -> 把目标业务 tree 应用到项目
    - 新增/修改：同目录 temp + replace
    - 删除：只删当前受管、目标不存在的文件
    - 排除项和空目录不处理
 -> 校验应用后 business snapshot
 -> 写新 .ocproject.version 投影
 -> 创建 kind=restored 的新 commit
 -> 移动 refs/heads/main                 [恢复提交点]
 -> journal 标记 committed
 -> 清理 rollback/journal
```

多文件系统没有真正原子 replace，因此 journal 与 rollback 是数据安全必需项，不属于可省略抽象。

### 21.3 失败和进程重启

- HEAD 移动前任一步失败：按 rollback manifest 恢复每个文件原存在性和 bytes，校验后不创建版本、不移动 HEAD。
- rollback 自身不能完成：保留 journal/backup，version readiness 进入 `degraded/recovery-required`，禁用版本写；普通编辑界面明确报告项目可能需要恢复，不删除证据。
- 启动发现 journal：若 HEAD 仍是 oldHead，执行 rollback；若 HEAD 已是 newCommit，重放/校验目标 tree并完成清理。
- HEAD 已提交而前端刷新失败：不回滚已完成恢复；状态为 `committed-refresh-pending`，只重试 reconcile。

### 21.4 成功后的 session reconcile

恢复期间暂停 watcher 投影并丢弃旧 generation 事件；完成后只执行一次：

1. 刷新项目文件索引、Profile、Dictionary、Fonts、Icons。
2. contentful clean session：磁盘内容同时替换 saved/draft，dirty=false。
3. contentful dirty session：理论上已由 guard 处理；若恢复期间出现新 revision，只更新 saved、保留 draft、重新计算 dirty并报告冲突。
4. 目标不存在且 clean 的 session 关闭；仍有 dirty 的异常 session 保留并标记 disk missing，不静默丢 draft。
5. Image/Font/Unsupported 等 contentless session 增加 `contentRevision` 触发 remount/reload，同时保留 viewport/pixelated/sample 等 UI state。
6. 重新启动 watcher；旧 watchId/generation 的事件忽略。
7. 刷新 version status、更改、版本栏和动作状态。

成功后新恢复 commit 使用下一版本号、成为当前保存版本且未发布；目标旧版本、目标之后的版本和全部发布 tag 保留。恢复判等相同则入口禁用，不创建仅版本号不同的恢复 commit。

## 22. 统一失败、错误码与日志合同

### 22.1 用户可见失败矩阵

| 失败点 | 必须留下的最终状态 | 可重试入口 |
| --- | --- | --- |
| 项目版本初始化 | 无虚假版本；版本写禁用；普通编辑/保存/导出正常 | 栏头刷新或重开项目 |
| 普通文件写盘 | session 仍受 dirty 保护；无 Local History | 普通保存 |
| 文件已保存，Local History 失败 | 文件与 baseline 成功；明确 warning；无虚假条目 | 下次保存自然重试新内容 |
| 保存版本前置保存 | 不建 commit；此前成功的普通保存/历史保留 | 修复失败文件后重新保存版本 |
| 全部文件已保存，Git commit 失败 | 不增加版本行；文件和历史保留；仍显示磁盘变化 | 刷新 status 后重试 |
| 保存并发布的 commit 失败 | 无版本、无 tag | 重新保存并发布 |
| 保存并发布的 tag 失败 | 保留最终号码的未发布 commit，仅缺发布状态 | 发布当前版本 |
| tip 改号发布提交点前失败 | 旧 OID、旧号码、旧 `.ocproject` 和未发布状态完整恢复 | 重新发布 |
| 历史版本发布失败 | 原 commit 与所有后续状态不变，无部分 tag | 从版本详情重试 |
| 编辑发布说明失败 | 旧 tag/说明/首次时间不变 | 重新编辑 |
| 更改列表部分加载失败 | 保留已加载行，标明未完成；不伪装列表结束 | 刷新或加载更多 |
| Compare 准备失败 | 来源 editor 未隐藏、dirty 与视图不变；不显示错误配对 | 重新点击历史行 |
| Compare 中单侧 parser/资源失败 | parser 失败 raw fallback；资源失败仅该位置 unavailable | 无数据写入 |
| Local History 删除失败 | 原条目与行保留 | 原动作重试 |
| 单文件 restore 写入失败 | 目标文件保持写入前 bytes/存在性；无恢复条目 | 重试恢复 |
| 单文件已恢复，历史追加失败 | 文件恢复成功；warning；不回滚文件 | 后续保存形成新历史 |
| 整体恢复前置保存失败/取消 | 不进入 native restore | 重新发起 |
| 整体恢复 HEAD 提交前失败 | journal 回滚到写入前完整受管磁盘；无新 commit | 状态恢复后重试 |
| 整体恢复提交后 reconcile 失败 | 新恢复 commit 与磁盘有效；显示刷新待完成，不重复恢复 | 只重试 reconcile |
| journal 回滚失败 | 保留 journal/backup，版本写禁用，不删证据 | 重开项目触发恢复；仍失败则按错误文档处理 |
| sidecar schema 较新/损坏 | 历史保持原样，版本写禁用，不自动重建 | 使用兼容版本或修复副本 |

### 22.2 OpenCard 错误码

新增 `OC-E7xxx` 领域，并在同一切片同步 `appErrorCatalog.ts`、调用点、`docs/错误码.md`、中英文文案和测试：

| 错误码 | 用户含义 |
| --- | --- |
| `OC-E7001` | 项目版本能力初始化失败 |
| `OC-E7002` | 文件已保存，但 Local History 未能记录 |
| `OC-E7003` | 项目版本保存失败 |
| `OC-E7004` | 版本发布或发布说明更新失败 |
| `OC-E7005` | 历史内容或 Diff 加载失败 |
| `OC-E7006` | 单文件历史恢复失败 |
| `OC-E7007` | 项目整体恢复失败；项目已回滚或等待恢复处理 |
| `OC-E7008` | 项目或历史路径未通过安全边界校验 |
| `OC-E7009` | 内建历史损坏或格式版本不兼容 |

具体 native code 映射到以上用户错误码；同一用户解决路径不拆出更多号码。raw git2/IO message 仅作为可复制 debug details。

### 22.3 操作日志

每个项目版本/恢复操作使用 `operationId` 关联现有 App Console，记录：

```text
operation type
phase
匿名 projectId
相对路径数量与总 bytes
expected/current head 与 snapshot 摘要
耗时
结果、warning、稳定错误码和 diagnosticId
```

restore 至少记录 `prepare -> backup -> apply -> verify -> commit/rollback -> reconcile`。日志不包含文件正文、发布说明全文、`.env` 内容和 sidecar 绝对路径。首期不新增遥测、服务端日志或监控平台。

## 23. 路径、安全、性能与生命周期

### 23.1 native 路径边界

- 所有命令先 canonicalize project root，再验证 sidecar identity。
- 前端传入文件只能是 `/` 分隔项目相对路径；拒绝绝对路径、空段、`.`、`..`、NUL 和平台非法前缀。
- 每个现存成员 canonicalize 后必须仍在 root 内；symlink/junction/reparse candidate 按第 6.4 节失败。
- materialized compare root 由 native 生成并通过 lease 验证，任意外部路径不能伪装成历史 root。
- restore 只读写本次白名单 change set，用户其他文件和已有 `.git` 永不删除。
- 不使用项目层现有字符串 prefix helper 作为安全边界。

### 23.2 项目 generation 与迟到结果

- `projectStore` 每次激活/关闭递增 generation。
- versioning service 请求捕获 `projectId + generation`；响应不匹配时静默丢弃，只记录 debug。
- Compare lease 在项目切换前释放；进入 native write 后项目切换等待写入完成。
- watcher 使用 watchId/generation；stop 后到达的旧事件不刷新新项目。
- Rust 不保存 current project，全局锁只串行副作用。

### 23.3 status 扫描

- 项目打开后在后台做一次完整白名单 status。
- 正常 watcher 事件只标记 status stale，并通过现有 task scheduler 做 500 ms debounce refresh；不在每个事件同步全量扫描 UI。
- 保存版本、保存并发布、恢复前始终强制完整重扫和 CAS，不相信缓存。
- Git tree/blobs、文件复制和物化在 `spawn_blocking` 执行；JS 主线程只收 metadata。
- 版本和更改列表首屏各 50 条；历史 bytes/结构化模型在选择记录后按需加载。
- Compare 首期允许完整 tree 物化以复用现有路径型资源加载。只有测得真实项目的时间/空间不满足使用，才引入 lazy blob resolver；不预建缓存层。

### 23.4 busy 与可取消性

- 对话框确认前可以 Escape/取消；取消后 write state 回 idle。
- native durable write 开始后不可取消，以保证 snapshot/ref/restore 完整；界面立即显示阶段和 busy。
- busy 期间窗口、侧栏滚动和非写观察保持响应；保存、项目文件 mutation、切项目和关闭进入等待/禁用。
- Diff materialization 可以在激活前取消；激活后关闭即释放。

### 23.5 watcher 协调

正常保存仍使用当前 watcher。批量 snapshot 不写项目，不需暂停。只有 native 会批量改项目文件的 tip 改号和整体恢复：

1. 前端调用现有 `projectStore.stopWatching()` 并确认成功。
2. native 完成或回滚写事务。
3. 前端执行一次显式 reconcile。
4. 调用 `startWatching()`，新 watcher 使用新 generation。

watcher 重启失败不改变已提交的数据结果；报告现有 watcher 错误并保持项目可手动刷新。

## 24. 测试设计与追踪矩阵

### 24.1 先建立 characterization baseline

在修改 shared owner 前先用当前行为测试固定：

1. 保存期间继续编辑，写盘内容与较新 dirty 分离。
2. 保存失败后 Card/Session/disk baseline 仍受保护。
3. dirty guard 保存返回后重新检查 revision。
4. 项目 A 的慢响应在切到 B 后不覆盖 B。
5. watcher 批量事件可以被 generation 丢弃并只执行一次最终 reconcile。
6. pending 版本确认/写操作期间的保存、项目 mutation、切换和关闭遵循同一 gate。

这些是版本功能必经根边界，不要求顺手修复与版本管理无关的所有旧异步问题。

### 24.2 Rust fixture

所有 native 测试使用真实临时目录和 bare Git，不使用 mock Git。至少覆盖：

- identity 幂等、同路径、不同路径、Unicode、Windows 大小写、UNC/长路径可用性。
- `..`、绝对成员、symlink、junction/reparse 越界拒绝。
- 已有用户 `.git` 的 refs/index/worktree 在全部动作前后逐字节/状态不变。
- v1 白名单所有类别、根文件限制、`.env*` 排除、template-managed path 和规模保护。
- 首版、增删改、二进制、无变化、线性 parent、原始 bytes roundtrip。
- 版本递增、非法/重复号码、tip 改号、历史发布、说明修订和 tag 首次时间。
- Local History 保存、相同内容、10 秒合并、100 条淘汰、rename/move、删除找回和 cleanup warning。
- Compare full/single-file materialization、缺失侧、lease release 和启动清理。
- 每个 restore phase 注入失败、rollback、残留 journal 重启、commit 后 reconcile pending。
- 全局 write lock、expected head/snapshot CAS 和历史损坏/incompatible schema。

测试可以增加 `tempfile` 作为 dev dependency；运行时依赖仍只有 git2。

### 24.3 前端/组件测试

| 范围 | 必须证明 |
| --- | --- |
| SaveReceipt | 实际写盘内容、较新 draft、source、Local History warning、caller 全迁移 |
| `useVersioning` | readiness、动作矩阵、单飞、stale response、确认漂移、部分失败、reconcile pending |
| 更改 | 跟随 source path、两来源排序/cursor/filter/search、空态、刷新和点击固定比较 |
| 版本 | 一 commit 一行、状态组合、加载更多、详情动作和焦点返回 |
| Compare host | 加载失败不激活、source editor 保持、dirty 不参与、关闭释放/返回、快捷键 gate |
| Monaco | 原生 Diff、完整行、单侧缺失、主题、dispose、零写事件 |
| ordered pair | 新增/删除/重排/邻位插回/重复 identity ambiguous，输入不变 |
| Card | 两侧字体/图标/Custom Block/图片资源、共用 selection、四布局、direct vs inherited、所有 mutation intent 为零 |
| Project | 全 section（含 Custom Blocks）、业务 identity、版本投影中性、无导入/导出/open-file |
| Dictionary | key 大小写、union 行列、Base 继承、active language、共享 scroll |
| Fonts | 同 key 不同 bytes、namespace、sample/命中/回退、关闭不污染 live 字体 |
| Icons | series/icon key、真实 spritesheet、crop/rotation、selection 与 mutation gate |
| Custom Blocks | `.ocblocks` 配对、`.ocblock` 双包元数据/资源、snapshot runtime、selection 与 mutation gate |
| Image/Font file | 两侧真实 bytes、共享观察、单侧失败、不读 live source |
| 文件恢复 | dirty 三选一、CAS、覆盖/创建、history warning 和项目变化 |
| 项目恢复 | 两层保护、保存后/放弃后、session 分类 reconcile 和所有历史保留 |

结构化 parser 失败与重复 identity 必须验证 raw Monaco fallback，不能只测 happy path。

### 24.4 VM 追踪

| 产品合同 | 主要测试层 | 必需证据 |
| --- | --- | --- |
| VM-01 | Rust + lifecycle composable | 空历史、非致命初始化、损坏/兼容、已有 `.git` |
| VM-02 | session store + Rust Local History | 真实保存、去重、合并、容量、失败 warning |
| VM-03/04 | coordinator + Rust Git | 确认/取消、批量保存、CAS、无空版本、版本投影/改号 |
| VM-05 | Vue | 分页、状态、详情、动作可达性 |
| VM-06 | coordinator + Rust tags | 干净发布、保存并发布、历史发布、改号/说明失败 |
| VM-07 | model + Vue | 当前路径聚合、固定点击语义、来源过滤、删除找回 |
| VM-08 | host + 每类 editor | 只读、原页面、历史资源、返回上下文、fallback |
| VM-09 | coordinator + Rust file transaction | dirty、CAS、恢复、历史 warning |
| VM-10 | coordinator + Rust failpoints + session store | 两层保护、journal、rollback、重启、reconcile |

### 24.5 每个切片命令

在 `opencard-app`：

```powershell
npm run lint:ui
npx vue-tsc --noEmit
npm test -- <相关 spec> --reporter=dot
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo test --locked --manifest-path src-tauri/Cargo.toml <相关测试>
git diff --check
```

### 24.6 合并前完整门禁

优先使用仓库 release 基线 Node 22 + Rust stable：

```powershell
npm ci
npm run lint:ui
npm run build
npm test -- --reporter=dot
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo check --locked --manifest-path src-tauri/Cargo.toml --all-targets
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --no-bundle
git diff --check
```

版本功能不修改 Feedback Worker 时不把 Worker 重构带入 PR；最终仓库基线核对可以继续运行其既有 `npm test` 与 `npm run check`。

`git2` 首次进入正式代码的切片必须在 Windows MSVC、Ubuntu 和 macOS 验证 `cargo check`/Tauri release 链接与 feature tree，证明没有 SSH/HTTPS 远端依赖。当前仓库没有 PR required checks，PR 描述必须记录基线 SHA、Node/Rust 版本、完整命令、结果和已知基线噪声。

### 24.7 真实 Tauri 验收

一次只运行一个 worktree 的 `npm run tauri dev`，先关闭其他占用 Vite `1420` 或 single-instance 的进程。人工验收覆盖：

- 首次初始化和故障降级。
- 普通保存、Local History、保存期间继续编辑。
- 保存版本、保存并发布、历史发布、改号、版本详情。
- 更改跟随、两来源、Diff 返回原位置。
- 单文件恢复与删除找回。
- 保存后恢复、放弃后恢复、故障注入回滚和重启 journal。
- 历史/当前 Card、图片、字体、图标、Dictionary 和 Project 资源来源。
- 相同 font key 不同 bytes、Local History 缺依赖和 parser fallback。
- 快速项目切换、Unicode、junction/边界 fixture。
- 深浅主题、键盘、focus、tooltip、scroll、pan/zoom、响应布局。
- 既有编辑、普通保存、模板、图标包和导出回归。

保留截图或录屏、App Console operation/error 证据和 fixture 说明。纯 Vite 浏览器不能替代 Tauri 的路径、字体、watcher 和原生事务结论。

### 24.8 桌面 E2E、release 二进制和安装包

- 在现有 Vitest/Rust 测试之上增加真实 Tauri desktop E2E；优先使用 Tauri 官方推荐的 WebdriverIO + `@wdio/tauri-service`，测试依赖与脚本不进入生产 bundle。
- 当前 Diff 故障先建立“编辑 -> 保存 -> 更改 -> 单击历史 -> 真实 Diff -> 关闭返回”的修复前红灯；测试必须断言 host、两侧真实内容、lease 和返回状态，不以 emit/mock service 代替。
- 同一核心流程分别运行于冷启动 `tauri dev`、`tauri build --no-bundle` 的 release exe、NSIS/MSI 安装后的应用。
- 安装版覆盖开始菜单、文件关联、普通保存、Local History、保存版本、发布、Diff、单文件恢复、项目恢复、退出重启和覆盖安装。
- 每个关键写用例同时保存界面、应用状态、项目文件 hash、Git HEAD/tag、Local History/journal/lease 和重启结果。
- Windows 执行完整 E2E/installer；Linux/macOS 至少执行前端/Rust 测试、Tauri bundle 与启动 smoke。在对应 runner 没有结果前，不写三平台运行通过。
- 权威场景目录至少覆盖初始化、普通保存习惯、版本、发布、更改、所有 Diff 类型、恢复、竞态、失败、部署和视觉；测试数量不得替代行为覆盖。

## 25. 实施切片与依赖顺序

首次正式开发从最新 `origin/main` 建立干净 feature worktree。当前继续开发以 `version-management@64fcff7` 为审计锚点，从它建立 `stabilize/version-management-v0.4.0`；`main@182bb8c` 保持 golden mirror，旧 Diff 原型不 cherry-pick。

| 切片 | 范围 | 进入条件 | 退出门槛 |
| --- | --- | --- | --- |
| S0 根边界 | SaveReceipt/revision、guard 复核、project generation、watcher reconcile characterization、内置模板文件名 | 当前基线通过 | shared owner 测试通过，用户行为除 bug fix 外不变 |
| S1 native history | sidecar/identity/whitelist/Git metadata/Local History primitives/error DTO | S0 | Rust roundtrip、安全路径、已有 `.git`、failpoint、三平台 git2 build |
| S2 Compare substrate | materialization、CompareSession、host gate、Monaco walking skeleton | S1 | 真实版本 -> 更改测试数据 -> Monaco Diff -> 原 editor 返回；dirty 不变 |
| S3 高风险结构探针 | ordered pair、Dictionary compare、Card/resource/font namespace 最小完整探针 | S2 | 证明整页复用、无 mutation/live resource 泄漏；未通过不得铺其他 editor |
| S4 Local History | 普通保存记录、滚动、move/rename、删除查找 | S1/S2 | VM-02、Local History 记录点击可进入真实 Diff |
| S5 保存版本/版本栏 | VM-01/03/04/05、status、确认、列表、投影 | S0/S1/S4 | 首版/递增/无变化/失败/详情，原上下文不变 |
| S6 更改栏 | Code OSS 行为适配、聚合、filter/search/cursor | S2/S4/S5 | VM-07 全部状态与键盘/焦点 |
| S7 发布 | VM-06、tip 改号、tag、说明修订 | S5 | 干净/保存并发布/历史/部分失败均一行一版本 |
| S8 单文件恢复 | VM-09 | S4/S6 | dirty、CAS、删除找回、写入/历史失败 |
| S9 项目整体恢复 | VM-10、journal、rollback、reconcile | S5/S7 | 两层保护、所有 failpoint、重启、二进制/session 重载 |
| S10 全类型 Diff | 完成 Card/Project/Dictionary/Fonts/Icons/Custom Blocks/Image/Font/fallback | S3/S6 | 第 19 节真实 fixture、主题、观察与零副作用 |
| S11 收口 | i18n/error docs/第三方说明/release notes/全量门禁/Tauri 证据 | S1-S10 | 第 24/26 节全部完成 |

每个正式 commit 只完成一个可观察的完整行为切片，依赖和 lockfile 与首次使用代码同提交。不得合并只有占位按钮、失效列表或点击无结果的中间状态；必要时用 feature 内部不可达代码先完成底层测试，再在同一切片启用入口。

## 26. 开发完成定义

### 26.1 功能闭环

- 用户无需接触 Git，即可完成普通保存、单文件历史、保存项目版本、发布、单文件恢复和非破坏性整体恢复。
- “更改”只围绕当前文件，“版本”只围绕整个项目；入口、空态、禁用和返回路径只有一种解释。
- 每种白名单文件都有真实、只读、来源明确的 Diff 或明确二进制 fallback。
- Local History 与项目版本粒度不混淆；发布不复制 commit；恢复不删除历史。

### 26.2 数据安全

- dirty、磁盘变化、确认漂移、项目切换、响应迟到和所有关键 failpoint 不造成隐式丢失。
- restore 在进程中断后能依据 journal 确定回滚或收尾，不留下无证据的混合状态。
- 用户 `.git`、排除文件、项目外资源和 `.env*` 从未被版本引擎读写进历史。
- 历史原始 bytes、顺序、未知字段和当前持久化协议保持。

### 26.3 架构一致性

- 只有 native 历史模块、一个薄 service、一个 Shell 作用域用例 composable 和一个 Compare host；没有第二个 project/session store。
- 所有 UI 使用 OpenCard Shell、Tree、Action Rail、Dialog、图标、主题、tooltip 和 i18n。
- 所有 editor Diff 从原页面增加 compare/observe-only 能力；没有平行仿制页面或旧原型代码。
- Monaco、Code OSS 行为和 git2 各自只承担其擅长部分，不重复实现算法或引入多余依赖。
- Worker、无关依赖、循环债务、全仓路径重构和 CI 建设未被顺手混入。

### 26.4 工程证据

- 第 24 节定向、全量、三平台 git2 和真实 Tauri 验收有可复查结果。
- 新错误码、i18n、第三方 MIT 来源、Cargo/npm lockfile 和用户可见 release notes 同步。
- 每个 changed line 可以追溯到本文件的 VM、数据合同、架构固定项或测试门槛。
- `main` 的原编辑、普通保存、项目切换、模板、字体/图标、导出和发布构建无行为回归。

## 27. 开发者开工顺序

拿到本文件后按以下顺序开始，不再回读历史讨论：

1. 从 `64fcff7` 建立 `stabilize/version-management-v0.4.0`，记录 Node 22、Rust stable、main/fork 基线门禁和普通模式截图。
2. 先建立真实 desktop E2E 与当前 `OC-E7005` Diff 入口红灯，取得 native phase/diagnosticId，再做根因修复。
3. 依据第 34 节逐项补齐更改栏、恢复保护、分页、对话框和错误反馈；每项先测试后修复。
4. 依据第 19.1、32.3 节把当前双 Card editor 探针收敛为最终合并工作区，同时回归普通 Card/Custom Block。
5. 按第 24.8 节完成 Dev、release exe、NSIS/MSI、三平台边界和严格视觉证据；最后执行代码、数据、许可和 release notes 收口。

只要实现需要复制原编辑页、让历史侧读取 live `projectStore`、在多个 editor 中各自监听 save、使用 Git checkout 删除未受管文件，或预建本文件未要求的扩展框架，就应暂停并回到本文件的 owner/不变量重新审查，而不是继续补兼容层。

## 28. 当前基线定位索引

| 主题 | 当前路径 |
| --- | --- |
| Shell 编排 | `opencard-app/src/features/shell/OpenCardShell.vue` |
| 左侧列表 | `opencard-app/src/features/shell/components/ShellSidebar.vue` |
| 编辑器宿主 | `opencard-app/src/features/shell/composables/useShellEditorHost.ts` |
| dirty guard | `useUnsavedSessionGuard.ts`、`useShellCloseCoordinator.ts` |
| Session | `opencard-app/src/features/workspace/store/editorSessionStore.ts` |
| Project/watcher | `opencard-app/src/features/workspace/store/projectStore.ts` |
| 文件类型 | `opencard-app/src/features/workspace/model/fileTypes.ts` |
| 项目配置格式 | `opencard-app/src/features/workspace/model/projectMetadata.ts` |
| Custom Block 注册表/包/运行时 | `projectCustomBlocks.ts`、`ProjectCustomBlockRegistryEditor.vue`、`CustomBlockPackageEditor.vue`、`projectCustomBlock.ts` |
| editor registry | `opencard-app/src/features/editor-runtime/registry/editorRegistry.ts` |
| Card | `opencard-app/src/features/card-designer/CardDesignEditor.vue` |
| Monaco | `opencard-app/src/components/editors/MonacoEditor.vue` |
| Project | `opencard-app/src/components/editors/ProjectConfigEditor.vue` |
| Dictionary | `opencard-app/src/components/editors/DictionaryEditor.vue` |
| Fonts | `ProjectFontRegistryFileEditor.vue`、`ProjectFontRegistryEditor.vue` |
| Icons | `ProjectIconRegistryFileEditor.vue`、`ProjectIconRegistryWorkbench.vue`、`ProjectIconSetWorkspace.vue` |
| Image/Font preview | `ImagePreviewEditor.vue`、`FontPreviewEditor.vue` |
| Tree/Dialog/Viewport | `OcTree.vue`、`OcDialog.vue`、`OcViewportControls.vue` |
| app storage | `opencard-app/src/shared/storage/appStoragePaths.ts` |
| native | `opencard-app/src-tauri/src/lib.rs`、`Cargo.toml` |
| 工程规则 | `docs/工程规则.md`、`docs/命名规范.md`、`docs/错误码.md` |

本索引用于 `main@182bb8c` 与当前版本管理锚点 `64fcff7` 快速定位。实施以当前源码、仓库工程规则和本文件产品合同为事实，不以旧 `.ai/UI_RULES.md` 中已经漂移的行数、barrel export 和控件示例为 API。

## 29. 可见界面总表与通用交互合同

本章是所有版本管理可见界面的完整合同。第 5、12-22 节定义业务语义；本章定义这些语义在当前 OpenCard Shell 中如何出现、如何操作、如何关闭、如何反馈。两处表述有冲突时，先服从第 3 节不变量和数据保护，再服从本章的具体交互。

### 29.1 版本管理可见面只有以下九类

| 可见面 | 固定位置 | 宿主/复用组件 | 首期入口 |
| --- | --- | --- | --- |
| 保存版本 | 正常工作台左侧顶部，“新建 OpenCard”下、“发布版本”上 | `ShellSidebar` head button | 单击 |
| 发布版本 | 正常工作台左侧顶部，“保存版本”下 | `ShellSidebar` head button | 单击 |
| 更改 | 左侧“项目文件”下方 | `ShellList + ChangeHistoryList + OcTree` | 跟随活动项目文件 |
| 版本 | 左侧“更改”下方 | `ShellList + ProjectVersionList/OcTree` | 跟随当前项目 |
| 保存版本/保存并发布对话框 | Workbench 模态层 | `OcDialog + SaveVersionDialog` | 顶部动作 |
| 版本信息/发布/编辑说明对话框 | Workbench 模态层 | `OcDialog + VersionInfoDialog/PublishVersionDialog` | 版本行 |
| 单文件恢复/删除/查找对话框 | Workbench 模态层 | `OcDialog` 与现有 field/list 控件 | Local History 行或更改栏更多菜单 |
| 项目恢复保护/确认对话框 | Workbench 模态层 | `UnsavedEditorsDialog + OcDialog/RestoreProjectDialog` | 版本信息 |
| Diff | 原 Workbench 编辑区同层覆盖 | `VersionDiffHost + 原编辑器 compare mode` | 更改历史行 |

首期没有独立版本管理页面、底部版本面板、项目变化文件页、状态栏版本选择器、系统托盘入口或欢迎页入口。Settings、About、Create Project、Export Template 模式不显示版本管理顶部动作和栏目。

### 29.2 显示、隐藏和禁用

- 工作台打开但没有项目时，保存版本和发布版本保留位置并 disabled；更改显示“打开项目并选择文件”，版本显示“尚无项目版本”。固定位置避免按钮随状态跳动。
- 项目版本 preparing 时，两项顶部动作 disabled；版本栏显示加载状态与刷新 action；更改仍可在 Local History 可用时展示 Local History。
- degraded 时项目 Git 相关写动作 disabled，版本栏显示不可用和刷新；普通保存保持；Local History 可用部分继续显示和恢复。
- write state 非 idle 时所有版本写动作、项目文件 mutation 和重复确认 disabled；当前操作对话框保持在前景并显示 busy 文案。
- Compare 激活时保存版本、发布版本、普通保存、undo/redo、导入、导出和项目内容 mutation 均 disabled 或从 compare 页面移除；导航动作按第 31.8 节先关闭 Compare 再继续。
- disabled 入口保留原位置和 Tooltip/aria-label；点击、Enter、Space 和快捷键都不得旁路。只有与当前上下文完全无意义的 action 才隐藏，例如已发布版本的“发布此版本”。

### 29.3 ShellList 固定分区、折叠和滚动

侧栏垂直结构固定为：

```text
顶部动作                         auto
主体列表区                       minmax(0, 1fr)，内部滚动
  打开的编辑器
  项目文件
固定底部 pane 区                 auto，位于主体 scroller 之外
  更改：栏头 + 受限内容
  版本：栏头 + 受限内容
设置                             auto
```

- 当前 `ShellSidebar.vue` 把全部 `bodyLists` 放在单一 `.shell-sidebar-body { overflow:auto }` 中；最终实现必须通过通用 Shell list 分区把更改/版本移到主体 scroller 之外，不使用 feature 级 `position:sticky/fixed` 假装固定。
- “打开的编辑器、项目文件、更改、版本”初次进入工作台均按现有 `ShellSidebar` 默认展开。
- 用户点击栏目标题或 chevron 切换折叠；更改/版本即使折叠，完整栏头、chevron 和 action rail 仍常驻侧栏底部，且顺序不变。
- 更改/版本展开内容的自然高度为实际行高总和，视觉上限使用 `--oc-list-max-height-md`；同时不得超过扣除顶部动作、主体最小可用区、两个栏头和设置后的剩余高度。
- 两个底部 pane 同时展开且空间不足时共享剩余高度，各自内容缩短并独立滚动；不自动折叠另一 pane，不隐藏任何栏头，不把设置按钮推出视口。
- 项目文件树滚动只发生在主体列表区；更改列表滚动、版本列表滚动彼此独立，也不移动另一栏栏头。
- 折叠状态只在当前 Shell 挂载期间按 list key 保留；切文件、打开/关闭 Diff 和刷新数据不重置，应用重启后回到默认。
- 折叠状态、各 pane 滚动位置、过滤和选择属于 UI state，不写项目、Git、Local History 或 App Settings。
- “加载更多”只在对应 pane 内容底部出现；滚动到它不改变活动 editor、另一个 pane 或项目树位置。

### 29.4 通用鼠标、键盘和焦点优先级

1. 顶层 `OcDialog` 或编辑器内部浮层优先处理 Escape；关闭最内层后事件停止。
2. 没有子浮层时，Diff host 的 Escape 关闭 Diff。
3. 普通 Workbench 再处理 Shell 快捷键。
4. `OcTree` 方向键/Home/End 改变 selection；Enter/Space 激活；单击按每个列表的 activation-mode 执行。
5. 快速双击/重复 Enter 只允许一个 prepare/write promise；已有同一动作 running 时忽略重复 intent并保持 disabled。
6. 对话框打开时焦点进入第一个可编辑字段；没有字段时进入主动作。取消/成功/失败关闭规则由各对话框条款定义。
7. 对话框取消返回来源按钮或列表行；Diff 关闭返回打开它的更改行；项目切换导致来源消失时焦点返回新工作台的活动 editor 或项目文件栏。

### 29.5 反馈位置

- 表单验证和本次操作失败显示在对应对话框顶部的 `role=alert` 区域，对话框保持打开，用户输入保持。
- 列表加载失败显示在对应栏目内容顶部，并保留已加载行；栏头刷新仍可用。
- Compare prepare 失败时来源 editor 保持可见，更改栏显示本次错误与重试提示；不切到空白 Diff。
- Compare host 已激活后的内容加载失败显示 host 内错误状态，并提供“重试”和现有关闭按钮；重试不建立第二个 lease。
- background Local History warning、watcher warning 和 committed-refresh-pending 同时写入现有 App Console；相关栏目显示非阻塞 warning 状态。首期不增加 toast 依赖。
- 成功反馈以真实状态变化为主：对话框关闭、版本行更新、发布状态更新、恢复后内容刷新。成功前不得提前关闭对话框或显示成功。
- App Console 保存 `VersionErrorDto` 的 operation、phase、projectId、relativePath、retryable 和 diagnosticId；统一 `OC-E7xxx` 文案不得吞掉 native phase。

### 29.6 按钮、图标和 variant 固定表

| 语义 | IconToken | 控件/variant | tone |
| --- | --- | --- | --- |
| 保存版本 | `action.save` | Shell head button | 原默认 |
| 发布版本 | `action.publish` | Shell head button / solid confirm | 原默认 |
| 刷新 | `action.refresh` | icon-only ghost Action Rail | 原默认 |
| 查找恢复 | `action.search` | menu row | 原默认 |
| 来源过滤 | 新增语义 token `action.filter`，映射现有 MDI pack 的简单 filter 图标 | icon-only ghost menu trigger | 原默认 |
| 更多 | `nav.more` | icon-only ghost menu trigger | 原默认 |
| 恢复 | `action.undo` | 行 action / solid confirm | 原默认 |
| 删除历史 | `action.delete` | 行 action / solid danger confirm | danger |
| 关闭 Diff | `action.close` | icon-only ghost | 原默认 |
| 版本行 | `data.version` | OcTree item icon | current=primary，published=success，其余中性 |
| Local History 行 | `action.save` | OcTree item icon | 中性 |
| 内容新增/删除 | `status.change-added/removed` | 只追加状态 glyph | success/danger |
| warning/error | `status.warning/error` | 栏目或对话框状态 | warning/danger |

所有 icon-only button 必须有 `aria-label` 与 `data-tooltip`。确认对话框的取消使用 ghost，普通主动作使用 solid，次级动作使用 outline，破坏性删除使用 danger tone；同一语义不得在不同界面更换图标或 variant。

## 30. 所有主动操作的跨层行为合同

### 30.1 打开项目后的被动初始化

```text
projectStore.activateProject 成功
 -> projectPath/generation 更新
 -> useVersioning.prepare(projectRoot, generation)
 -> versioningService.prepareProject
 -> Tauri version_prepare_project
 -> canonical root + identity + sidecar/journal recovery
 -> useVersioning.refresh
 -> version_get_status + version_list
 -> readiness ready/degraded
 -> Shell 重算顶部动作、更改、版本
```

- 初始化不打开对话框、不创建 commit、不选择版本。
- 用户可立即编辑和普通保存；项目版本 preparing 只影响版本动作。
- 项目在 prepare 返回前切换时，旧 generation 响应丢弃；若产生 compare lease，立即 release。
- 初始化失败的重试入口是版本栏刷新；重试仍幂等，不重建现有历史。

### 30.2 普通保存

| 项目 | 合同 |
| --- | --- |
| 可见入口 | `Ctrl/Cmd+S`、文件菜单“保存”、编辑器 save intent、关闭保护中的“保存” |
| Shell owner | `useShellEditorHost` / `editorSessionStore.saveSession(source)` |
| 项目写入 | 现有 structured saver 或 `fileSystemService`，以真实落盘 bytes 为准 |
| 版本接点 | 成功 SaveReceipt -> `useVersioning.recordLocalHistory` |
| IPC | `versioningService.recordLocalHistory` -> `local_history_record` |
| 持久提交点 | 项目文件原子写盘先提交；Local History content/metadata rename 后独立提交 |
| 成功刷新 | session baseline/dirty；若保存的是更改当前路径，刷新 Local History 和 status |
| Local History失败 | 文件保存仍成功，App Console/栏目 warning；无虚假历史行 |
| 焦点 | 保持原 editor、selection、scroll、viewport |

普通保存没有版本确认框，不改变 commit/tag/版本号。Compare 激活时所有普通保存入口 disabled，底层 owner 仍验证 mutation gate。

### 30.3 顶部“保存版本”

#### 准备阶段

```text
save-version button
 -> OpenCardShell.runShellCommand('save-version')
 -> useVersioning.openSaveVersion(false)
 -> flush 仅为生成可持久化 overlay 所需的 editor state
 -> prepareSessionContent（复用正式 saver 的 canonical bytes）
 -> version_preview_changes(overlays)
 -> SaveVersionConfirmation
 -> SaveVersionDialog
```

- 准备阶段不写项目、不写 Local History、不建 Git object。
- preview 返回零业务变化时不打开对话框，按钮状态刷新为 disabled。
- parser/serializer 校验失败沿用来源 editor 错误，焦点回来源 editor。

#### 对话框

固定顺序：只读下一版本号、变化总数/新增/修改/删除、版本说明 textarea。没有路径列表、Diff 链接、版本选择、发布开关。

按钮：

- “取消”：Escape、backdrop、标题栏 close 和 ghost button 等价；关闭且无写入，焦点回“保存版本”。
- “保存版本”：说明合法且变化数大于零时 enabled；点击主按钮提交。textarea 中 Enter 插入换行，Ctrl/Cmd+Enter 没有额外提交语义；任何表单 submit 只执行一次。
- running 后 dialog nondismissible；submit 文案变为“正在保存…”，所有字段和按钮 disabled。

#### 确认后的跨层链

```text
SaveVersionDialog.submit(description)
 -> useVersioning.confirmSaveVersion
 -> 按稳定 session 顺序 saveSession(source='save-version')
 -> 每个成功 SaveReceipt 独立 local_history_record
 -> versioningService.createVersion
 -> version_create(expectedHead, expectedSnapshot, description)
 -> Git tree/commit + profile transaction + HEAD move [提交点]
 -> refresh status/version/file history
 -> close dialog
```

成功后版本列表新增一行并选中状态清空；工作区、活动 editor 和观察位置保持。前置保存部分成功而后续失败时，已保存文件和 Local History 保留，commit 不出现，对话框显示错误并允许重新准备。

### 30.4 顶部“发布版本”

顶部按钮只有两条确定路径：

| 当前项目状态 | 单击结果 |
| --- | --- |
| 有 dirty 或磁盘业务变化 | 打开“保存并发布”对话框 |
| 干净且当前 tip 未发布 | 打开该 tip 的“发布版本”对话框 |
| 零版本且有受管变化 | 打开“保存并发布”对话框，默认 `v0.0.1` |
| 干净且当前 tip 已发布 | disabled |
| 无受管内容、preparing/degraded/running/Compare | disabled |

#### 保存并发布对话框

固定顺序：可编辑最终版本号、变化数量摘要、保存说明、发布说明。没有路径列表。保存说明默认“更新卡组内容”；发布说明初始同步保存说明，用户首次单独编辑后不再跟随。

```text
submit
 -> save dirty sessions + Local History
 -> version_create(requestedVersion) [commit 提交点]
 -> version_publish(same commitId) [tag 提交点]
 -> refresh profile/session/status/version/history
```

commit 成功而 tag 失败时关闭保存阶段、保留未发布版本，在发布对话框内显示“版本已保存，发布标记失败”；重试只调用 `version_publish`。

#### 干净 tip 发布对话框

显示可编辑版本号和发布说明。只有最新、未发布、无子 commit、项目业务干净的 tip 可编辑版本号；否则版本号渲染为只读文本。

按钮为“取消”和“发布”。running 后 nondismissible。成功关闭并刷新原版本行和顶部按钮；失败保留字段与对话框。

### 30.5 “版本”栏刷新、加载与版本行

| 操作 | 前端 owner | IPC/native | 结果 |
| --- | --- | --- | --- |
| 栏头刷新 | `useVersioning.refresh` | `version_get_status + version_list(first page)` | 原行保留到新结果成功替换；错误显示在栏内 |
| 加载更多 | `useVersioning.loadMoreVersions` | `version_list(cursor, 50)` | append 去重；cursor 为空后移除加载行 |
| 单击/Enter/Space 版本行 | Shell selection -> selected commitId | 不写 IPC，先用已加载 record | 打开版本信息对话框 |
| 双击 | 与单击同一单飞激活 | 无第二动作 | 不打开两个对话框 |
| 右键 | 首期没有版本行 context menu | 无 | 不产生副作用 |

版本行固定：原 `data.version` 图标；主标签 `vX.Y.Z`；description 是保存说明折叠第一行；tail 为“当前保存版本/已保存/已发布 + 相对时间”。当前使用 primary tone，非当前已发布使用 success tone，普通保存版本使用原中性 tone。状态 tone 不替换原业务图标。

### 30.6 版本信息对话框

固定显示顺序：版本号标题、状态、绝对保存时间、完整保存说明、上一版本、增/改/删数量；已发布时再显示绝对首次发布时间和完整发布说明。没有文件列表、可点击统计或 Diff 入口。

底部按钮从左到右：

1. “关闭”：始终存在。
2. “编辑发布说明”：仅已发布版本显示。
3. “恢复到此版本”：仅历史版本显示；当前 tip 始终不显示。
4. “发布此版本”：仅未发布版本显示。

readiness 非 ready 或 write running 时写按钮 disabled，关闭在 running 时 disabled。关闭后焦点回原版本行。

发布、编辑说明和恢复是从版本信息发起的子流程：当前信息对话框先转为隐藏但保留 selected commitId；子对话框取消时重新显示版本信息并恢复来源按钮焦点；子流程成功时两个对话框都关闭并把焦点返回版本行。任一时刻 DOM 中只允许一个可交互 modal。

### 30.7 发布历史版本与编辑发布说明

```text
VersionInfo.publish
 -> PublishVersionDialog(readonly version)
 -> useVersioning.publishVersion
 -> version_publish(commitId, originalVersion, description)
 -> annotated tag ref [提交点]
 -> refresh version/status
```

历史发布不移动 HEAD、不改 `.ocproject.version`、不重写后代。

```text
VersionInfo.editRelease
 -> PublishVersionDialog(editMode, readonly version, existing description)
 -> useVersioning.editReleaseDescription
 -> version_edit_release_description
 -> replace annotated tag ref while preserving target/first time [提交点]
 -> refresh selected record
```

编辑说明的提交按钮文案是“保存说明”，不是“发布”。

### 30.8 “更改”栏头

action rail 固定从左到右：

1. 刷新。
2. 来源过滤。
3. 更多。

行为：

- 刷新：废弃当前请求/cursor，并行重取该路径版本历史与 Local History；已有行保留到成功替换。
- 来源过滤：`OcActionMenu` 单选“全部/项目版本/Local History”；默认全部，当前项目生命周期内保留。
- 更多：只有“查找要恢复的文件…”。
- action disabled 条件：无项目或无活动 workspace 文件时过滤 disabled；refresh 在没有项目时 disabled；find 只要求 Local History readiness 可用。

过滤结果为空显示“该来源暂无历史记录”，不冒充“该文件暂无历史”。选择全部后恢复原列表和原 selection；被过滤掉的 selected row 清除 selection，已打开 Diff 不关闭。

### 30.9 “更改”行

- 两来源按第 11.2 节稳定倒序。
- 单击/Enter/Space 任何行都执行“所选历史 -> 打开时当前磁盘已保存快照”。
- selection 立即变化；只有 compare lease 完整准备并成功挂载后才隐藏来源 editor。
- 项目版本行没有 inline action。
- Q1=B2：Local History 行没有 inline action；恢复和删除只在 context menu，整行唯一主激活是打开 Diff。
- 快速双击和重复 Enter 共用一个 compare 单飞；同一行已经打开时不重建 lease。
- 最终右键菜单：项目版本行“与当前文件比较/查看版本信息”；Local History 行“与当前文件比较/恢复此内容/删除此记录”。它们只转发已有 intent；不出现上一条比较、任意配对、显示内容、重命名或 Git 专属动作。
- 加载更多只推进项目版本 cursor；新增行合并排序后保持已选 key，不按数组 index 保持。

### 30.10 打开、替换和关闭 Diff

#### 打开

```text
ChangeHistoryList.node.activate(source, sourceId)
 -> OpenCardShell.handleChangeHistorySelect
 -> useVersioning.openCompare(source, id, sourceSession, relativePath)
 -> versioningService.prepareCompare
 -> version_prepare_compare
 -> materialize historical/current roots
 -> register lease
 -> CompareSession
 -> VersionDiffHost mount
```

native prepare 期间来源 editor 完全可见且可观察，但版本写和第二次 compare intent进入单飞。准备成功后 source editor `inert + aria-hidden`，Diff host 同层显示。

#### Header

`VersionDiffHost` 顶部复用 `OcBar`：原文件类型图标与 tone、文件名、“只读对比”、历史来源 label、箭头、当前已保存 label、最右 close icon button。历史 label 使用 `vX.Y.Z` 或 Local History 绝对时间，不显示泛化“A/B”、commit hash 或内部 OID。

加载态占据编辑区但保留 header；加载失败显示错误、Retry button 和 Close button。Retry 复用当前 lease；native lease 本身失效时先 release 再重新 prepare。

#### 替换

Diff 已打开时单击同一来源文件的另一历史行：旧 Diff 保持可见，后台准备新 lease；成功后原子替换 CompareSession，再 release 旧 lease；失败时保留旧 Diff、原 selection 回旧行并显示错误。

#### 关闭

close button 或无子浮层时 Escape：

```text
VersionDiffHost.close
 -> useVersioning.closeCompare
 -> version_release_compare(idempotent)
 -> dispose editor models/object URLs/font/resources
 -> source editor 取消 inert
 -> 恢复 source observation state
 -> focus 原更改行
```

release 失败仍关闭用户界面并记录 warning；启动 cleanup 负责旧 lease。关闭不保存、不改变 dirty、不刷新成新的 current snapshot。

### 30.11 Local History 恢复

Local History 行“恢复”始终是可发起动作；dirty 不是静态禁用理由。

```text
restore action
 -> 若目标 session dirty：复用 UnsavedEditorsDialog（保存/放弃/取消）
 -> OcDialog 最终确认：路径、历史时间、覆盖提示
 -> useVersioning.restoreLocalHistory
 -> local_history_restore(entryId, expected current exists/digest)
 -> atomic replace/create [文件提交点]
 -> best-effort append source=file-restored history
 -> refresh target session/project resources/status/history
```

最终确认按钮为“恢复”，取消返回更改行。running 时 modal nondismissible。保存 guard 已完成的普通保存不因后续取消回滚。成功后 dialog 关闭、文件成为活动 editor、焦点回 editor；失败保留确认框和目标原 bytes。

### 30.12 删除 Local History

```text
delete action
 -> OcDialog：删除时间与路径，说明不会改项目文件
 -> local_history_delete(entryId)
 -> metadata/content 清理 [历史删除提交点]
 -> refresh Local History rows
```

按钮为“取消”和 danger tone“删除”。删除不改变项目文件、版本 commit 或 Diff；若正打开该 entry 的 Diff，删除 action disabled，关闭 Diff 后再删。失败保留原行和确认框。

### 30.13 查找并恢复已删除文件

```text
Changes.more.find
 -> local_history_find_files(query, cursor)
 -> OcDialog path list
 -> 选择 path
 -> local_history_list(path)
 -> 选择 entry
 -> version_prepare_compare(local-history, current-missing)
 -> 标准只读 Diff：历史内容 -> 当前文件不存在
 -> Compare 顶栏右侧“恢复此文件”
 -> 最终恢复确认
 -> local_history_restore
```

对话框只列有 Local History 的路径、最后保存时间、条目数和当前是否存在；搜索按项目相对路径。选择路径后同一 dialog 显示该路径历史记录与返回按钮。选择已删除路径的历史条目后关闭/隐藏查找对话框并打开标准 Diff，左侧复用该文件类型的历史只读编辑器，右侧使用统一 missing 占位，差异语义是纯删除；不混入 commit 历史，也不产生任意 A/B。恢复成功后文件树刷新并打开恢复文件。没有记录时显示明确空态。

Q4.1=A：Compare 顶栏右侧显示“恢复此文件”，只在 `source=local-history && current.missing` 时出现；取消恢复仍停留在 Diff，关闭 Diff 返回查找对话框的该路径历史列表。

### 30.14 项目整体恢复

从版本信息“恢复到此版本”进入，界面严格三段：

1. **dirty guard**：复用现有 `UnsavedEditorsDialog`，逐文件保存/放弃/取消。
2. **磁盘变化选择**：若 status 相对 HEAD 仍有业务变化，`OcDialog` 提供“保存当前内容为版本后恢复”“放弃当前变化并恢复”“取消”。没有磁盘变化则跳过。
3. **最终确认**：显示目标版本号、影响文件数量摘要、必填恢复说明；没有路径列表。按钮“取消/恢复”。

取消第二或第三段时，重新显示版本信息；已经明确完成的普通保存或“保存当前内容为版本”保留。

```text
final submit
 -> useVersioning.restoreProject
 -> stop watcher
 -> version_restore_project(target, expectedHead, expectedSnapshot, description)
 -> rollback/journal/apply/verify/new restored commit/HEAD move [提交点]
 -> reload files/profile/dictionary/fonts/icons/custom blocks
 -> reconcile sessions
 -> start watcher
 -> refresh status/version/history
```

running 时最终对话框 nondismissible，文案“正在恢复…”。成功关闭全部版本对话框，保持原活动文件路径；若路径仍存在则显示恢复内容和原观察位置，若已删除则选择相邻打开 editor或空工作区。失败/rollback 结果按第 21、22 节显示在对话框和 App Console。

### 30.15 项目切换、关闭和退出

- confirming 阶段：先取消版本对话框，再走现有项目切换/关闭流程。
- compare prepare 未激活：取消请求并忽略晚到响应。
- Compare 已激活：await 幂等 lease release，再切项目；release warning 不阻止导航。
- native durable write 已开始：项目切换、关闭项目和退出进入等待，用户不得启动第二写操作；提交点后只完成 reconcile。
- 新项目激活后旧项目的 selected version、过滤、cursor、查找查询、错误和 CompareSession 清空。
- 应用退出不删除 sidecar、Local History、Git objects 或有效 journal；下次 prepare 先处理 journal。

## 31. 被动行为和自动刷新合同

### 31.1 活动文件变化

- 打开另一个普通项目文件：先关闭当前 Diff并 release，再激活文件；更改栏清 selection/search result并加载新路径两来源。
- 在打开的编辑器之间切换：不保存原 dirty session；更改栏只跟随新活动 workspace 文件。
- 切到 untitled、应用设置、About 或其他非 workspace session：更改显示选择文件空态；版本仍显示当前项目。
- 返回原文件：重新读取它的历史；原 dirty draft仍不进入当前侧 Diff。

### 31.2 文件保存成功

- Local History 记录完成后，如果保存路径正是更改跟随路径，刷新 Local History并保持当前 selection key；内容改变后此前打开的 Diff仍是冻结快照，不热替换。
- status 标记 stale，500 ms debounce 重扫；顶部保存/发布动作只在新 status 成功后切换。
- 保存失败时历史和 status不得伪刷新为成功。

### 31.3 外部文件变化

- watcher 事件只标记 status stale并刷新 live project owner；不修改已物化 Diff。
- 外部变化发生在保存/发布/恢复确认期间，expected snapshot 失效；确认按钮提交后得到 stale-state，dialog 保留并要求重新准备摘要。
- 外部 rename 不猜测身份：旧路径历史仍保留用于 find restore，新路径按新文件处理。只有 OpenCard 自己完成的 move/rename 调 `local_history_move`。

### 31.4 版本/发布/恢复成功

- 所有相关列表、status、profile version projection 和活动文件历史用同一 operation completion refresh。
- 刷新失败进入 committed-refresh-pending；已提交 commit/tag/restore 不回滚。UI显示“操作已完成，界面刷新待重试”，唯一 action 是重试刷新。
- 重试刷新不得重复 create/publish/restore command。

### 31.5 列表数据在对话框打开时变化

- selected commitId 仍存在：版本信息和发布状态按刷新结果更新，用户尚未提交的 textarea draft不被覆盖。
- selected commitId 被项目切换清除：关闭全部版本对话框。
- 目标从未发布变为已发布：发布提交前 native CAS 返回 release-conflict；dialog显示冲突并提供刷新，不覆盖 tag。

### 31.6 当前文件被删除

- 普通 editor 按现有 watcher/session 规则处理 missing。
- 更改不显示 commit 历史，显示“文件已删除；可查找 Local History 恢复”。
- find restore 成功后重新创建文件、刷新树并重新加载两来源。

### 31.7 Theme、locale、缩放和窗口变化

- Diff、列表和对话框实时使用现有 theme/i18n；切换主题不重建 compare lease或 editor session。
- 相对时间按 locale 重新格式化；底层 Unix ms不变。
- 窗口 resize 只重排现有响应式布局；卡牌 compare layout choice在当前 CompareSession保留。
- 应用缩放/DPI不改变持久化数据或像素裁切业务参数。

### 31.8 Compare 中的导航与写动作

| 动作类别 | 行为 |
| --- | --- |
| 打开另一个项目文件/打开的编辑器 | 先关闭 Compare，再执行原导航 |
| 新建 OpenCard/进入 Settings/About/Welcome | 先关闭 Compare，再执行原 Shell command |
| 关闭项目/切项目/退出 | 按第 30.15 节释放 lease 后执行 |
| 普通保存、保存版本、发布、undo/redo | disabled，owner 再次 gate |
| 文件树新建/删除/重命名/移动 | disabled，tree intent 不执行 |
| 导入、导出、注册、系统打开 | compare 页面不呈现；快捷/菜单 owner gate |
| 复制、查找、选择、展开、滚动、缩放、平移、fit | 允许，且只影响 compare-local observation |

## 32. 各 Diff 编辑器的可见控件与动作

### 32.1 通用规则

- 原编辑页面的结构、Bar、树、属性分组、图标、tone、Tooltip、键盘和滚动协议保持。
- 写控件优先从 compare projection 中移除；必须保留形态才能理解页面时使用明确 readonly/disabled。仅隐藏按钮不是安全边界，领域 command 同时检查 `EditorAccess`。
- 观察控件保留原 hover/selected/focus/pointer，不增加无实际行为的占位按钮。
- Context menu、快捷键和拖放遵循同一 allow/block 分类，不得绕过可见按钮状态。

### 32.2 Monaco

允许：文本选择、复制、查找、跳转、折叠、滚动、overview ruler。阻止：输入、粘贴、剪切、格式化、保存、运行/Code Action 修改。Diff editor 显示完整文件；Escape先关闭 Monaco find/peek，再关闭 Compare。

### 32.3 Card Designer

| 区域 | 允许 | 移除/阻止 |
| --- | --- | --- |
| 卡牌树 | 选择、展开、滚动 | 新增、复制、删除、重命名、拖动 |
| 结构树 | 选择、展开、滚动 | 新增组件、删除、重命名、拖动、打包/解包/导出 |
| 属性 | 分组展开、文本选择、查看 A/B、tooltip | 所有输入、reset、字段新增/删除、文件选择 |
| 数据表 | 观察、滚动、选择已有行列 | 编辑、粘贴、增删、导入工作簿 |
| 画布 | 选择、正反面、pan、zoom、fit、布局、同步切换 | 拖动组件、resize、吸附写入、增删 |
| Custom Block | 展开渲染、观察公开字段 | 插入、注册、导出、编辑 override |

右下 `OcViewportControls` 在原 zoom/fit 控件中追加一个仅 Diff 可见的布局 action。该 action 使用现有 icon/menu/tooltip，选项顺序固定“左右、上下、仅历史、仅当前”；成对模式再显示同步 pan/zoom toggle。控件状态只属于当前 CompareSession。

### 32.4 Project Config

保留所有原 section 和只读值；远程资源模式、allowed hosts、导出任务、Dictionary/Fonts/Icons/Custom Blocks 链接都显示。创建、编辑、删除、导入、导出、打开关联文件等按钮移除；变化字段原位 A/B，未变化字段单值中性。

### 32.5 Dictionary

保留原表头、语言列、Base、scroll 和列宽观察；允许选择/复制已有文本（若原页支持），阻止输入、粘贴、添加/删除 key、语言和任何保存。新语言列所有直接新增单元格标绿，继承结果保持中性。

### 32.6 Fonts

保留字体/字体集选择、sample text、hover 字符命中、scroll 和详情。sample text 是 compare-local 可编辑观察值，不写项目。移除导入、注册、删除、重命名、成员增删和保存。

### 32.7 Icons

保留 series/icon 选择、范围选择、过滤、scroll、pixelated/rotation 裁切预览。移除导入、注册、删除、重命名、裁切写入、spritesheet 生成和保存。

### 32.8 Custom Block 注册表与包

保留注册表树选择/展开/过滤、包 manifest、接口、资源清单和只读预览。移除创建注册表、库导入、注册、删除、重命名、打开关联文件、导出和系统打开。

### 32.9 图片、SVG、字体文件和 fallback

图片/SVG保留 pan/zoom/fit/pixelated；字体保留 sample text 和详情；fallback 只显示元数据。所有替换、另存、导出和系统打开 action 移除。缺失侧是中性占位，不显示失效工具。

## 33. Command 请求、持久提交点与刷新归属

| Command | 读/写 | 请求关键并发字段 | 持久结果/提交点 | 前端成功刷新 |
| --- | --- | --- | --- | --- |
| `version_prepare_project` | 可能恢复 journal | root、generation、operationId | identity/残留事务收尾 | readiness、status、versions |
| `version_get_status` | 读 | projectId、generation | 无 | status、顶部动作 |
| `version_preview_changes` | 读临时 overlay | expected project/generation、revision overlay | 无项目写入 | 保存确认摘要 |
| `version_create` | 写 | expectedHead、expectedSnapshot、description/requestedVersion | profile transaction + HEAD move | profile/session/status/versions/history |
| `version_list` | 读 | cursor、limit | 无 | 版本栏 |
| `version_list_file_history` | 读 | relativePath、cursor、limit | 无 | 更改的 version 来源 |
| `version_publish` | 写 | commitId、version、expected tag state | tag ref；tip 改号时 profile/HEAD 事务 | profile/session/status/version row |
| `version_edit_release_description` | 写 | commitId、expected tag target | tag ref replace | selected version row/info |
| `version_prepare_compare` | 临时写 | source、relativePath、generation | compare roots + active lease | CompareSession/host |
| `version_release_compare` | 临时清理 | leaseId、generation | lease/cache cleanup | source editor/focus |
| `version_restore_project` | 写 | target、expectedHead/snapshot、description | restore journal + restored commit + HEAD | 全项目 owner/session/version/history |
| `local_history_record` | 写 | relativePath、source、content | content + metadata rename | 当前路径 Local History |
| `local_history_list` | 读 | relativePath | 无 | 更改的 Local History 来源 |
| `local_history_read` | 读 | relativePath、entryId | 无 | compare/restore metadata |
| `local_history_restore` | 写 | entryId、expected exists/digest | target atomic replace/create | session/project resource/status/history |
| `local_history_delete` | 写 | entryId | history metadata/content cleanup | 当前路径历史 |
| `local_history_move` | 写 | fromPath、toPath、expected generation | metadata path transaction | 新路径历史 |
| `local_history_find_files` | 读 | query、cursor、limit | 无 | find restore dialog |

所有 service 方法一一对应 command，不在 service 内吞错、重试或修改 UI。`useVersioning` 拥有 operationId、generation、单飞、write gate、刷新和对话框状态；Shell只投影并转发 intent；Rust拥有路径、Git、文件、事务和最终 CAS。

缺失 command 的目标 DTO 固定如下，不留给实现者重新选择：

```ts
type LocalHistoryMoveRequest = VersionProjectRequest & {
  fromRelativePath: string
  toRelativePath: string
}

type LocalHistoryMoveResponse = {
  projectId: string
  movedEntries: number
}

type LocalHistoryFileRecordDto = {
  relativePath: string
  latestEntryAtUnixMs: number
  entryCount: number
  currentlyExists: boolean
}

type LocalHistoryFindFilesRequest = VersionProjectRequest & {
  query: string
  cursor?: string | null
  limit?: number
}

type LocalHistoryFindFilesResponse = {
  projectId: string
  items: LocalHistoryFileRecordDto[]
  nextCursor: string | null
}
```

`local_history_move` 只由 OpenCard 内部已成功的 move/rename 调用；文件操作失败时不移动历史。metadata 迁移失败不回滚已成功的文件 move，记录 warning并保留旧路径历史供 find restore。

## 34. 当前 `64fcff7` 与最终合同的已知差距

以下是实现任务，不是待产品选择：

1. “更改”点击真实 compare 当前在 `version_prepare_compare` 链路报 `OC-E7005`，需要修复前红灯、native phase 证据和根因修复。
2. `ChangeHistoryList` 当前只证明 emit，缺少真实 Shell/Tauri/sidecar E2E。
3. 更改栏当前缺 refresh/source filter/more/find restore/load more、局部错误状态和稳定合并排序。
4. Local History 当前 restore 在 dirty 时直接 disabled，最终合同要求进入既有 dirty guard；delete command 已存在但 UI未接；move/find command 尚未接入。
5. 保存版本/保存并发布对话框当前显示折叠路径列表，最终合同只保留数量摘要。
6. 版本信息当前缺“上一保存版本”；恢复当前被错误限制为“无 workspace changes 且非 current commit”，最终合同按第 30.14 节执行两层保护。
7. 当前版本列表与文件版本历史的分页、加载更多和错误保留尚未完整接入。
8. Compare header 当前使用泛化“历史 -> 当前”，最终合同要求实际版本号/时间与“当前已保存”；内容加载错误缺 Retry。
9. native 错误 DTO 到 App Console 的 phase/diagnosticId 保真尚未经真实链路证明。
10. `SnapshotCardDiffEditor` 当前为两个完整 Card Designer 并排，最终合同要求第 19.1、32.3 节的一套树/属性、共享选择和双画布。
11. Project/Dictionary/Fonts/Icons/Custom Blocks 当前 compare 已有实施切片，但必须按第 32 节逐控件验证写 action、快捷键、context menu 和拖放均不可达。
12. 版本列表投影和项目恢复多段对话目前仍有较多状态编排留在 `OpenCardShell.vue`；最终应把具有独立状态/测试价值的 `ProjectVersionList` 与 `RestoreProjectDialog` 收回 versioning feature，Shell 只转发 intent，避免继续扩大 owner。
13. 当前没有 Tauri desktop E2E、release exe E2E 和 NSIS/MSI 用户流程；第 24 节和本文件完成定义必须以部署版证据收口。
14. 当前 `ShellSidebar` 的全部 `bodyLists` 共用一个纵向 scroller；更改/版本会随项目树滚走，也没有双方同时展开时的可用高度分配。最终合同要求第 5.2、29.3 节的固定底部 pane 区。

开发者不得把上述差距解释为删除 PRD 条款的理由；也不得为了追上条款复制现有页面或增加平行体系。每项先建立对应层级失败测试，再在现有 owner 处完成最小闭环。

## 35. 最终产品决策

### 35.1 本轮已确认

| ID | 最终选择 | 影响章节 |
| --- | --- | --- |
| Q2 | A：Local History 只保留当前比较、恢复、删除所需能力；不增加上一条/任意配对/显示内容/重命名 | 13.2、17.3、30.9 |
| Q4 | C：已删除文件先看“历史内容 -> 当前缺失”的标准 Diff，整体按纯删除显示 | 20、30.13 |
| Q5 | A：保存版本、发布版本只位于左侧顶部 | 5.1、29.1 |
| Q6 | 当前 tip 不设计恢复入口；只有历史版本可整体恢复 | 15、21、30.6、30.14 |
| Q7 | A：成功以真实状态变化反馈；错误就地显示并写 App Console；不新增 toast | 22、29.5 |
| 布局追加要求 | 更改/版本作为侧栏底部固定 panes；栏头始终可见，展开内容限高并独立滚动 | 5.2、29.3 |

### 35.2 最终补充决策

| ID | 最终选择 | 影响章节 |
| --- | --- | --- |
| Q1 | B2：增加精简右键菜单，只映射现有“与当前比较/版本信息/恢复/删除”；次级动作不再于行内重复 | 17.3、30.9 |
| Q3 | A：栏头保留刷新、来源过滤、查找恢复；省略 Pin、Open Timeline 和常驻文本搜索 | 17.2、30.8 |
| Q4.1 | A：已删除文件 Diff 顶栏显示条件式“恢复此文件” | 20、30.10、30.13 |

完整 VS Code 源码事实、OpenCard `OcTree` 键盘依据和选择理由见 `52-版本管理PRD最终未决问题目录.md` 与 `53-VSCode-Timeline行为与OpenCard更改栏映射-2026-08-10.md`。本版没有待开发者自行选择的首期产品行为。

除这七项外，开发中按以下规则处理：

- 本文件已定义：直接执行并以测试证明。
- 当前实现与本文件不同：登记为 gap，按本文件修复。
- 纯视觉微调：沿当前 OpenCard token、组件和主视图基线完成，不发明新交互。
- 真实源码出现本文件未覆盖的新写 action：按“观察保留、写入阻止”的分类加入最近 owner 和回归测试。
- 需要新增产品入口、数据层、比较对象、历史来源或持久协议：停止当前切片，作为新的产品决策，不在首期自行扩展。

文件体积保护数值、测试 runner 组织、内部 DTO 文件拆分和像素级微调属于实施决策，不进入产品问题目录；它们仍须满足本文件的行为、证据和仓库约束。
