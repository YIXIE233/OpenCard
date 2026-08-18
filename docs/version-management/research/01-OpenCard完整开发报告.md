# OpenCard 完整开发报告

> 研究基线：`2026-08-03`，本地仓库 `D:\opencard`，上游基线 HEAD `acde88dca11320abf9ec869e251fd2ae099d3679`，版本 `0.2.16`。结论以当前代码、测试、配置、Git 历史和公开 Actions 证据为主；“推断风险”不会冒充已复现故障。

## 1. 先给结论

OpenCard 是一个以 Tauri 桌面窗口为宿主的 Vue 3 可视化卡片工作台。它把“卡片定义”和“卡片实例数据”分开保存，允许通过变量绑定、字体/样式/图片资源、块树布局和数据表批量驱动多个实例，然后把同一份渲染结果用于编辑器预览、层级视图、问题提示和图片/SVG/工作簿导出。

最重要的设计选择不是某个 UI 组件，而是下面四条边界：

1. **持久化层保守**：项目文件中的标量统一作为字符串保存；结构化数组/对象保留结构；默认值和类型转换只在渲染 parser 发生。
2. **编辑层意图化**：PropertyEditor、Tree、Action 等通用 UI 接收 view model，只发稳定 key 的 intent，不直接拥有领域状态、文件系统或 store。
3. **渲染层单向**：原始 CardDocument/Instance 先做实例覆盖，再解析绑定，再把字符串转换成 RenderReady 类型；Vue 块组件只消费 RenderReady，不再次校验。
4. **桌面边界真实**：Shell 在启动时直接使用 Tauri window、fs、dialog、store、updater 等能力；纯浏览器 Vite 页面不是产品运行时，也没有完整 browser fallback。

这是一份已经跨过“早期 demo”阶段、进入高密度功能迭代的 early access 产品：Card Designer、数据表、模板、主题、反馈回执、更新器和文件关联都已形成可工作的纵向切片，但项目版本管理、全量架构收敛、CI 质量门禁、部分文档和若干边界约束仍在进行中。

### 1.1 一句话心智模型

```text
用户操作 -> Shell 编排 -> 当前编辑会话 -> CardDocument/Instance
                                  |
                                  v
                    applyInstance -> bindings -> renderParser
                                  |
                 +----------------+----------------+
                 v                                 v
          Vue 预览/编辑器                     导出 PNG/SVG/工作簿
                 |                                 |
          issues/errors side channel          文件系统/下载/项目模板
```

### 1.2 当前成熟度判断

| 维度 | 判断 | 原因 |
| --- | --- | --- |
| 产品纵向闭环 | 中高 | 新建/打开/编辑/保存/预览/导出/模板/更新/反馈均有实现 |
| 领域模型清晰度 | 高 | schema、storage、instance、render-ready 分层明确 |
| UI 编排复杂度 | 高 | Shell 和 CardDesignEditor 仍是大编排文件，但已拆出多个窄 controller |
| 原生层复杂度 | 中低 | Rust 主要承担窗口、文件监听、系统路径和 Tauri command |
| 测试覆盖 | 中高 | 694 个前端测试 + 19 个 Worker 测试，风险热点有专项测试 |
| 发布自动化 | 中 | 版本脚本和三平台 workflow 完整，但 workflow 未执行测试/lint |
| 文档可上手性 | 中低 | 工程规则很强，应用 README 仍是 Tauri 模板文字 |
| 生产安全边界 | 需持续审视 | CSP/asset/FS 权限宽，渲染和模板已做多处白名单校验 |

### 1.3 开发接手信心和边界

工程上不把“100%”作为可验证承诺。当前证据支持的判断是：**Windows 本地开发接手信心约 95%，跨平台和生产交付接手信心约 70%~85%**。下面的百分比是排期和风险沟通用的工程标尺，不是统计学置信区间。

| 接手面 | 当前把握 | 已闭环证据 | 仍需补齐的外部状态 |
| --- | --- | --- | --- |
| Vue/Card/渲染/编辑器 | 高（约 95%） | 694 个应用测试、UI lint、Vite build、依赖图和关键入口已读 | 大型真实项目的性能和兼容样本 |
| Windows + Tauri 原生层 | 高（约 95%） | `cargo check/test/clippy`、release exe、MSI/NSIS、原生欢迎页和模板创建烟测 | 安装/卸载、文件关联、多实例和更新回归矩阵 |
| Worker 反馈链路 | 高（约 90%） | 19 个测试、TypeScript check、Wrangler dry-run | 生产 D1/GitHub App/Origin/限流和故障演练 |
| macOS/Linux 桌面运行 | 中高（约 80%） | 上游 `v0.2.16` Actions 三平台构建均成功 | 当前 Windows 主机没有平台原生交互验证 |
| 发布与 updater | 中（约 65%） | 本地三个产物生成；上游 release 成功 | updater 私钥、代码签名证书、真实安装升级链路 |
| 产品路线和隐藏上下文 | 中（约 70%） | 维护文档、PRD、Git 历史、公开分支/Issue/PR 已查 | 维护者未公开的优先级、用户反馈和生产遥测 |

因此，接手后的第一批 Windows 功能分支可以直接开始；涉及 release、生产反馈或 macOS/Linux 行为时，应把外部凭据和目标平台验证列为显式前置条件。保持风格一致的关键不是复制某个组件，而是继续遵守 `工程规则`、意图协议、parser 边界、store/controller 分工和相邻测试布局。

## 2. 产品是什么，不是什么

### 2.1 已实现的产品能力

- 欢迎页和工作台：最近项目、项目创建、项目打开、设置、关于和反馈入口。
- Card Designer：正面/背面切换、实例切换、结构树、属性面板、画布、层级视图、问题列表和 undo/redo。
- Card block：文本、Markdown 文本、图片、二维码、形状、简单容器、流式容器等联合类型。
- 绑定：当前块、当前实例、Face、对面 Face、文档、项目、字典和重复父级等作用域；支持嵌套父级和富文本 binding 节点。
- 项目资源：Card 文件、项目配置、字典、图片、字体；项目字体可通过相对路径注册，远程资源遵守 HTTPS/allowlist 策略。
- 数据表：为实例提供额外字段和列，支持虚拟化式挂载、单元格编辑、字段定义和 ExcelJS 工作簿导入/导出。
- 模板：内置/用户模板清单、项目导入、项目导出、ZIP 路径安全检查、临时目录和原子替换。
- 输出：卡片图片/SVG 相关导出、模板包、数据工作簿、预览渲染；二维码采用 SVG。
- 桌面能力：文件关联、外部打开、窗口拖拽/最大化/全屏、文件监听、系统回收站、路径打开/定位、更新器。
- 反馈链路：客户端保存本地回执，Worker 创建私有 GitHub Issue，D1 保存令牌摘要，客户端批量读取收到/已答复/已关闭状态。

### 2.2 明确的非目标或尚未完成方向

- README 把“项目版本管理”标为 planned；当前有应用版本发布脚本，不等于项目文件的历史版本/迁移系统。
- 不提供账号、跨设备反馈同步、多轮客服、附件补交、应用内 GitHub Issue 管理。
- 当前 beta 不承诺旧 Card 文件的长期兼容；`docs/工程规则.md` 明确写出这一点。
- 纯浏览器模式不是目标运行时；Tauri window 缺失时 Shell setup 会失败。

## 3. 仓库组织和技术栈

### 3.1 顶层职责

| 目录 | 责任 | 架构位置 |
| --- | --- | --- |
| `opencard-app/src` | Vue 应用、领域模型、特性、共享 UI | 主业务层 |
| `opencard-app/src-tauri/src` | 文件监听、窗口、路径系统调用、外部打开 | 原生适配层 |
| `opencard-app/src-tauri/resources` | 内置项目模板和静态资源 | 产品内容层 |
| `services/feedback-worker` | 外部反馈中继和 GitHub/D1 访问 | 云端边缘适配层 |
| `docs` | 设计规则、工程记录、错误码、维护债务 | 约束/知识层 |
| `tasks` | PRD 和待实现需求 | 需求层 |
| `.github/workflows` | 三平台 Tauri 发布 | 交付层 |

### 3.2 前端技术栈

- Vue `3.5` + `<script setup>` + TypeScript `5.6` + Vite `6`。
- Tauri `2`，使用 fs/dialog/store/process/updater/single-instance/notification 等插件。
- VueUse 负责部分 history、watch/debounce、DOM/生命周期辅助；没有 Pinia，也没有 Vue Router。
- Tiptap 负责富文本编辑；Monaco 负责 JSON/代码类编辑器；ExcelJS 负责数据表工作簿；fflate 负责模板 ZIP；dom-to-image-more 负责图像导出；QRCode 负责二维码；Markdown-It + markdown-it-attrs 负责 Markdown。
- UI 图标来自 `@mdi/js`，由 `IconToken`/`OcIcon` 语义层包裹；浮层定位使用 Floating UI。
- 没有 ESLint/Prettier；仓库用 TypeScript strict、Vue 编译、Vitest，以及自定义 naming/icon/control lint。

### 3.3 Worker 技术栈

- Cloudflare Worker + Wrangler `4` + TypeScript strict。
- D1 保存 `report_id`、`token_digest`、`issue_number`、`submitted_at`。
- GitHub App 用 RS256 JWT 获取 installation token，再读写私有仓库 Issue/评论。
- Worker 使用来源白名单、有限请求体、5 次/60 秒/IP 限流、批量最多 20 条、官方评论判定和纯文本响应。

### 3.4 版本和依赖事实

- `package.json`、Tauri config、Cargo package/lock 都是 `0.2.16`。
- 最新版本标签序列从 `v0.2.0`、`v0.2.1`、`v0.2.3` 连到 `v0.2.16`，没有 `v0.2.2` 标签。
- 前端生产依赖审计有 2 个 moderate：`monaco-editor` 通过 `dompurify`；完整 npm 审计包含开发依赖时安装输出为 7 个漏洞（2 moderate、5 high）。
- Worker 安装输出为 0 vulnerabilities；dry-run 生成约 `25.45 KiB`、gzip `7.03 KiB` 的 Worker 包。

## 4. 架构总图

```mermaid
flowchart TD
  UI[Vue Shell / Designer / Settings / Feedback] --> SHELL[Shell orchestration]
  SHELL --> SESSION[editorSessionStore]
  SHELL --> PROJECT[projectStore]
  SHELL --> NATIVE[FileSystemService + Tauri commands]
  SESSION --> DOC[CardDocument + CardInstance]
  DOC --> PIPE[runRenderPipeline]
  PIPE --> APPLY[applyInstance]
  APPLY --> BIND[resolveReferences]
  BIND --> PARSE[parseRenderDocument]
  PARSE --> READY[RenderReady types]
  READY --> VIEW[CardViewport / BlockRenderers]
  READY --> LAYER[CardLayerView / Issue projection]
  READY --> EXPORT[dom-to-image / SVG / file output]
  PROJECT --> TEMPLATE[ProjectTemplateService]
  TEMPLATE --> ZIP[fflate ZIP + path validation]
  FEEDBACK[Feedback UI] --> CLIENT[FeedbackService + ReceiptStore]
  CLIENT --> WORKER[Cloudflare Worker]
  WORKER --> D1[D1 digest mapping]
  WORKER --> GH[GitHub App / private Issues]
  NATIVE --> WATCH[Rust notify watcher]
  WATCH --> PROJECT
```

### 4.1 依赖方向

理想方向是：

```text
shared primitives -> standard UI protocols -> feature controllers -> stores/services -> native/cloud adapters
entities/card -> render pipeline -> renderer/editor projections
```

当前代码大体遵守这个方向，但维护待办明确记录两个架构债务：

- M-007：registry/protocol/concrete editor 存在静态环。
- M-008：Card domain 依赖 editor-runtime/UI icons，领域层仍带有 UI 侧耦合。

这两项不等于功能错误，却意味着未来抽离领域包或做独立渲染服务会遇到边界成本。

## 5. 启动和应用生命周期

### 5.1 启动链

```text
src/main.ts
  -> install app console capture
  -> initialize settings before mount
  -> apply theme/glass and locale watchers
  -> register global tooltip
  -> suppress unhandled context menu
  -> mount App.vue
     -> OpenCardShell.vue
```

`App.vue` 本身几乎只是根壳，真正的应用生命周期集中在 `OpenCardShell.vue` 和它的 composables。它没有用 Router 把页面变成 URL，而是通过 discriminated union 管理 `welcome`、`workbench`、`create`、`export`、`about`、`settings` 等页面状态。

### 5.2 Shell 的职责边界

`OpenCardShell.vue` 仍是一个大文件，但它已经不是把所有算法都塞在一个脚本里，而是承担以下编排职责：

- 连接 title bar/sidebar/workspace/bottom issues/output 等可视区域。
- 根据当前页面和 active editor session 决定显示哪个 editor。
- 将菜单 action、树 intent、编辑器 intent 路由到相应 controller/store。
- 维护动态 editor registry、文件树 view model、菜单 enabled/visible 状态和国际化文案。
- 编排关闭、保存、导出、升级、反馈 dialog 和错误/进度显示。

M-006 的维护记录说明 `CardDesignEditor.vue` 曾从约 3160 行重构到约 1914 行；Shell 尚保留很大的编排体积，是当前代码中“复杂但有真实职责”的中心点。

### 5.3 会话和关闭流程

`editorSessionStore` 是模块级 Vue ref/singleton，不是 Pinia store。一个 session 记录：

- 稳定 session id、资源类型（workspace/external/draft）、路径和名称。
- 原始/已保存内容、当前 draft、dirty 状态、preview 状态和 session UI state。
- active session 与项目切换后的 detached workspace session。

关闭的顺序是：

1. `useShellCloseCoordinator` 先 flush 受影响的 editor。
2. draft 或 dirty session 交给 `useUnsavedSessionGuard` 决定保存、丢弃或取消。
3. 多会话保存按顺序执行；第一处失败会停止流程并保留状态。
4. draft 保存到单独目录，发生同名时使用 collision suffix。
5. 所有保存完成后才调用 Tauri `destroy` 关闭窗口。

保存有一个值得保留的细节：如果保存期间产生了更新的 draft，store 会把已保存内容更新为当次快照，但不会误把后来的内容标记为已保存，避免竞态覆盖用户输入。

## 6. 从用户动作到文件的主要流程

### 6.1 新建项目/打开项目

```text
Welcome/Create Workspace
  -> choose built-in or user template
  -> validate id/path/profile/dictionary/content
  -> create temp directory
  -> write files and metadata
  -> atomic rename into destination
  -> projectStore.activateProject
  -> register root/expanded directories (finite depth)
  -> open entry Card session
```

项目激活故意不做全盘递归扫描：根目录和展开目录只注册有限深度，避免大项目启动时阻塞；需要模板导出、完整清单或显式加载时才调用完整扫描。这是维护记录 M-017 相关的性能取舍。

### 6.2 编辑一个属性

```text
PropertyField view model
  -> user input / binding intent
  -> CDE command resolves stable blockId + fieldKey
  -> raw CardDocument mutation
  -> parent lookup refresh
  -> render pipeline recompute
  -> issues side channel + preview update
  -> debounced history/draft emission
```

PropertyEditor 不接收整个 store，也不直接读文件系统。它收到已经准备好的 field record、schema、binding metadata 和 setter intent，保持可测试和可复用。

### 6.3 外部文件打开

```text
OS file association / second app launch
  -> Rust single-instance or startup args
  -> external open queue
  -> Shell window composable drains paths
  -> file type detection
  -> sessionStore.openFile
  -> dynamic editor registry selects editor
```

Rust 只过滤 `.opencard`、`.opencardtemplate`、`.opencardproject` 等关联扩展；真正的文件类型判断和编辑器选择在 TypeScript。

## 7. Card 领域模型：自下而上

### 7.1 持久化骨架

`CardDocument` 的核心是：

```ts
type CardDocument = {
  schemaVersion: '2'
  id: string
  name: string
  version: string
  width: string
  height: string
  front: CardFace
  back: CardFace
  instances: CardInstance[]
  dataTable?: CardDataTable
}
```

实际类型更丰富，但上面体现了最重要的约束：持久化标量是字符串，`null` 不是默认表达方式；数组和对象保留结构。`storage.ts` 会检查文档骨架、schemaVersion、front/back、instances、data table，以及递归标量类型。

### 7.2 Block 和 location

Block 是 discriminated union，每个块拥有稳定 `id`、`type`、`name` 和 location。location 根据容器类型区分：

- simple container 使用 x/y/anchor 等绝对几何。
- flow container 使用 index/align 等流式位置。
- block 树可递归嵌套，树操作模块提供 parent lookup、添加、删除、移动、重排。

当前存储解析器不会为每个 block field 做全部语义校验；这是有意的：过渡值和旧数据先保留，render parser 在运行时负责默认和类型转换。

### 7.3 Blueprint 与 Instance

Blueprint 是 Face 里的块定义；Instance 只保存某个卡片实例对字段的覆盖：

```text
CardDocument
  -> faces (blueprint block tree)
  -> instances[]
       -> data[blockId][fieldKey] = persisted string
```

`applyInstance` 深度投影 block tree，把 instance 数据覆盖到 blueprint，除了 `name` 和 definition 等不可覆盖字段。规则是：

- key 存在 = 覆盖。
- key 缺失 = 继承 blueprint。
- reset = 删除 instance key，而不是写入空值。
- 删除 block 时要清理对应 override，但不能破坏绑定和其他定义元数据。

这个模型让一个 Card 文档能承载多个实例，也使数据表列和实例字段能共享定义。

### 7.4 Schema 和 Property Editor

`schema.ts` 将 block type 映射到字段定义、类别、默认值、约束、binding scope 和 editor metadata。Schema 不是 Vue 表单本身，而是 domain-to-editor contract；PropertyEditor 再把它投影成 view model。

当前可观察到的耦合是 schema 引用了 UI `IconToken` 和 editor-runtime binding 类型，这正是 M-008 所说的 domain/editor-runtime/UI icon 方向依赖。

### 7.5 存储容错策略

当前 beta 不维护旧文件兼容层，策略是：

- 结构明显错误、未知骨架、非法版本和不安全模板包直接拒绝。
- 合法但不完整的字段尽量保留原始字符串，让 render parser 提供默认值。
- 错误统一映射为 OpenCard 错误码，UI 通过 issues/output panel 呈现。

这是一种“数据安全优先、迁移以后再做”的 early access 选择；它降低了当前实现复杂度，但将来正式稳定版必须明确 schema migration 策略。

## 8. 渲染管线：项目最核心的算法边界

### 8.1 四阶段

```text
CardDocument + CardInstance + RenderContext
  1. applyInstance          blueprint + overrides
  2. resolveReferences      bindings + dictionary + project + parent scopes
  3. parseRenderDocument     string -> number/boolean/CSS/option/default
  4. RenderReady output      typed input for Vue renderers/exporters
```

入口是 `runRenderPipeline(document, instance, context)`。它返回渲染结果和 diagnostics/issues side channel；调用方可共享同一个 pipeline result，不需要画布、Layer View、问题面板各自重算一套。

### 8.2 Binding 解析

绑定支持以下可观察作用域：

- `self`：当前块字段。
- `card`：当前实例或卡片上下文。
- `face` / opposite：当前和对面 Face。
- `document`：文档级字段。
- `project`：项目 profile、字体和资源信息。
- `dictionary`：项目字典和语言覆盖。
- repeated parent：父级重复容器，允许 `parent.parent` 等链式引用。

实现包含最大深度 `24`、cycle detection、memoization、富文本 binding node 处理、类型兼容检查和稳定字符 offset diagnostics。转义 binding 不应被再次解释。

### 8.3 Parser 的唯一转换点

parser 把原始字符串按 schema 转成 RenderReady：

- number/boolean 只在这里转换。
- option、范围和默认值只在这里决定。
- CSS 数字可规范化为 `px`/`calc` 等合法形式。
- 非法值产生 warning/error issue，同时使用默认或降级值。
- Vue renderer 不再复制同样的校验和默认逻辑。

工程规则把这一点写得很明确：如果把默认逻辑搬进每个 Vue renderer，渲染、导出、问题定位和测试会出现多份不一致算法。

### 8.4 HTML/Markdown 渲染边界

代码中有多个 `v-html`，但对应数据经过不同的受控转换：

- Markdown-It 使用 `html: false`，禁用原生 HTML；图片只允许 `width/height/fit/align`，且 CSS length、fit、align 都有白名单。
- 富文本只保留 B/BR/EM/I/MARK/P/SPAN/S/STRIKE/STRONG/U 等标签和限定 CSS 属性；删除 script/style/template/iframe/object 等 blocked tag，并清理事件属性和其他属性。
- `data-oc-binding` 表达式拒绝控制字符、花括号和尖括号。
- 二维码 SVG 由 QRCode 库生成，组件只注入生成的 markup。

这不是完整 CSP 替代物；Tauri config 仍是 `csp: null`，因此安全边界依赖数据清洗、asset 解析和桌面能力配置的组合。

### 8.5 推断风险：身份约束不足

Card storage 解析会检查字段类型和结构，但没有看到对所有 block id 的全局唯一性约束。因为 parent lookup、binding 和 instance override 都以 block id 为 map key，重复 id 可能导致目标别名或覆盖投影错误。这是由 map-key 设计推导出的风险，当前报告不把它写成已复现 bug；稳定版应补一个文档级唯一性 contract test。

## 9. Card Designer：复杂度为何存在

`CardDesignEditor.vue` 的职责仍然包括页面组合、当前 Face、active instance、selection、问题导航和显式依赖注入；复杂交互已经拆成多个 controller：

| controller | 真正持有的状态/算法 |
| --- | --- |
| `useCdeDocumentState` | 当前 raw doc、history、debounce、draft/save emit、parent lookup |
| `useCdeInstanceOperations` | instance 增删改、active instance 选择 |
| `useCdeOverlayLayout` | 画布 overlay、面板和尺寸布局 |
| `useCdePropertyProjection` | schema field -> prepared view model |
| `cdePropertyFieldEnrichment` | binding、字体、rich text、资源字段装饰 |
| `useCdeDataTableModel` | workbook-like columns、实例和表格模式 |
| `useCdeDataTableCell` | 单元格定义、上下文和 lazy mount |
| `useCdeDataTableCommands` | 数据表写回、增删列/行、实例字段意图 |
| `useCdeRenderProjection` | 当前 Face/Instance -> RenderReady |
| `useCdeViewportController` | fit、zoom、pan、ResizeObserver、wheel/drag |
| `useCdeSelectionCommands` | block move/resize、快捷布局、zIndex 和 face geometry 写回 |
| `useCdeLayerViewInteraction` | Tab/Space、Layer View focus、键盘优先级、listener cleanup |

维护记录 M-006A 到 M-006G 表明这次拆分是按真实交互事务分割，而不是为了把文件行数机械切小；controller 之间通过窄 port/intent 协作，不直接互相 import。

### 9.1 历史和保存策略

- VueUse manual history，容量上限 `100`。
- 输入类修改约 `300ms` debounce；拖拽、删除、实例切换等动作立即 commit。
- 保存前 flush，卸载时 flush，防止尾部输入丢失。
- selection、viewport、overlay 的临时 UI 状态不写进领域文档，除非是明确的文档几何命令。

### 9.2 数据表和工作簿

数据表是 Card 实例系统的扩展，而不是另一个独立数据库：

- blueprint 定义列和字段；实例行保存值。
- 单元格可携带定义/context，binding 能引用当前 row/field。
- ExcelJS 导出 `Card Data` 和隐藏 `_OpenCard` 元数据 sheet，格式版本为 `1`。
- 导入先解析元数据和公式/值编码，再做字段和实例校验；没有变更时返回明确的 no-change 结果。

## 10. 工作区、项目文件和资源

### 10.1 两个核心 singleton

- `editorSessionStore` 管编辑器生命周期：打开、preview、draft、dirty、保存和 detached workspace session。
- `projectStore` 管项目生命周期：路径、indexed entries、expanded dirs、profile、dictionary、fonts、watcher 和文件操作。

两者都用 module-level refs/composables，避免引入 Pinia 的额外层。Shell 是它们的上层协调者。

### 10.2 项目激活和 watcher

Rust `notify` 只维护一个递归 watcher，线程把 create/modify/remove 事件发回前端；projectStore 重新加载 metadata/dictionary/fonts 并刷新已注册目录。

前端不在激活时无限递归扫描所有目录，而是：

- 根目录和展开目录使用有限深度注册，降低启动成本。
- 模板导出、完整项目索引等明确场景使用 `loadFiles()` 全量扫描。
- 文件树索引和真实文件系统分离，避免 UI 组件直接走 FS。

### 10.3 路径和资源约束

- 项目字体 source 必须相对路径、不能含 `..`，并检查扩展名。
- 远程资源默认 HTTPS，可配置 deny/allowlist/allow-all；通配子域有专门处理。
- 模板 ZIP 限制压缩包约 `128 MB`、解压后约 `256 MB`，拒绝绝对路径、`..`、symlink 等不安全条目。
- 项目和模板创建使用临时目录、校验、原子 rename 和失败清理。

### 10.4 推断风险：路径语义重复

M-009 已明确记录路径 normalization/identity/archive semantics 重复。当前 `projectStore`、文件系统服务和模板服务各自有路径处理；某些 `resolveProjectPath()` 路径不主动折叠 `..`，而是依赖业务层保证。该设计的好处是 FS adapter 保持通用，代价是以后新增入口容易忘记调用业务校验。稳定版应把“用户输入路径 -> 项目相对路径 -> 可访问路径”做成一条可测试协议。

## 11. 模板和导出

### 11.1 内置模板

当前资源中可见：

- `blank`：约 `540 x 850`，0 blocks/instances，真正的空白起点。
- `playing-card-reskin`：约 `540 x 756`，4 instances，9 blocks；资源存在但当前 built-in index 没有公开它，属于未出货/休眠模板。
- `tactical-showcase`：约 `630 x 880`，4 instances，31 blocks，最大嵌套深度约 4。

这说明模板系统已经支持可展示的复杂样例，但资源目录与公开索引之间仍需保持一致性测试。

### 11.2 模板包格式

模板包由 manifest、profile、dictionary、Card entry、covers/resources 组成。服务会验证安全 id、entry 路径、cover 路径、profile schema 和 Card 内容；导入不信任 ZIP 的文件名或符号链接。

模板导出和项目创建都使用临时工作目录，只有全部内容验证成功才原子替换目标目录。这是项目中比较成熟的“防半成品”实现。

### 11.3 图像/SVG 输出

Shell export composable 负责实例循环、文件名净化、后缀和目标路径；实际画布输出使用共享渲染结果和 `dom-to-image-more` 等工具。文件名分段会清理非法字符并保留 fallback，避免实例名变成 Windows 不可用文件名。

## 12. UI 体系、视觉和代码风格

### 12.1 UI 分层

- `components/base` 是叶子 primitives：button、icon、tooltip、popover、input 等。
- `components/standard` 是复合协议：action button、tree、bar、dialog、property editor 等。
- `shared/ui` 提供通用 view model、icon token、rich text、property field registry 和主题 token。
- `features/*/components` 才知道 Card、项目、反馈或 Shell 领域。

工程规则要求 standard 层不依赖 domain；动作通过稳定 key/intent 发送，树通过 node view model 渲染。这样可把 UI 测试与 Card store 隔离。

### 12.2 命名和样式

`docs/命名规范.md` 规定：

- 目录 kebab-case；Vue 组件 PascalCase；TypeScript lowerCamelCase；composable `useXxx`；类型文件 `.types.ts`。
- Rust 使用 snake_case；协议字段和文件扩展名不随意改名。
- CSS 使用 BEM、`data-oc-*`、`--oc-*` token。
- 图标不在业务模板中写裸 SVG，使用语义 `IconToken` 和 MDI 映射。

自定义 lint 脚本会检查命名、图标和控件，不是通用 lint；它们体现的是产品自己的风格约束。

### 12.3 当前风格特征

- 代码注释偏少，但关键领域规则进入 `docs/工程规则.md` 和维护记录，而不是每行写解释。
- 变量和字段偏向稳定 ID、显式 union 和 `Result`/issue side channel，少用隐式 null。
- 大交互事务内使用 controller/composable，但不轻易抽象成 generic framework。
- 大量测试与生产文件相邻，测试命名直接表达协议和失败场景。
- 仍有少量硬编码中文操作标题，与 `zh-CN`/`en-US` locale 并存，说明国际化尚未达到全覆盖。
- `isCardBlock(target: any)` 等弱类型边界和标准组件的 slot function `any` 是严格 TypeScript 体系中的局部例外。

### 12.4 维护者风格

`docs/可维护性待办.md` 给出了比代码更重要的开发风格：

- 增量、一次解决一个真实问题。
- minimum sufficient reliable change，而不是理论层。
- 优先保护 state truth、protocol 和 data safety。
- 测试按风险和 blast radius 分配，不追求每个函数一套样板。
- 重构要记录原始体积、净增量、测试变化和没有引入 wrapper/fallback/第二算法的审计。

Git 历史也吻合这一点：当前 `main` 可达历史为 `144` 次提交（其中 `142` 个 first-parent 提交），作者为 Mihua `142` 次、Yigu Wang `2` 次；按主题前缀约为 feat `54`、refactor `28`、fix `21`、chore `20`。从 2026-07-18 到 2026-08-02 高密度迭代并频繁发布 `v0.2.x`；`git log --all` 还包含其他 refs 的历史，不与当前 main 数量混用。

## 13. Tauri 原生层

### 13.1 Rust 实际负责什么

`src-tauri/src/lib.rs` 主要提供：

- 列出系统字体。
- 启停 notify 文件监听，并向前端发事件。
- 回收站删除、Reveal in Explorer、打开系统路径。
- 单实例启动和外部文件打开队列。
- Tauri 窗口/插件/更新器初始化。

业务解析、Card 领域和大部分文件语义不在 Rust；原生层通过 command 和事件保持薄。

### 13.2 权限和安全面

当前 `capabilities/default.json` 允许主窗口对 `**` 读写/复制/删除/重命名/建目录/lstat/read-dir，窗口和 updater/process 也有桌面能力；Tauri config 是 `csp: null`，asset protocol scope 是 `**`。

这是桌面应用常见的“可信本地工作台”取舍，但它意味着：

- 前端任何路径校验错误都可能影响整个用户文件系统能力。
- 外部 Card、模板、Markdown 和 custom CSS 必须持续走业务层白名单。
- 如果将来需要远程内容或插件化，不能直接沿用当前全盘能力。

目前 Rust 里仍保留 `greet` scaffold command，代码中没有业务调用；它是模板残留，不是产品能力。

### 13.3 本机 Windows 验证

第二轮接手审计已补齐 Rust/MSVC/Tauri 工具链并完成：

- `cargo check` 通过。
- `cargo test` 通过，2 个原生测试通过。
- `cargo clippy --all-targets -- -D warnings` 通过。
- `cargo fmt -- --check` 报告 `src-tauri/src/lib.rs` 的既存格式差异；本轮只记录，不为了研究报告引入机械源码改动。
- `npm run tauri build` 完成 release 编译，并生成 `src-tauri/target/release/OpenCard.exe`（约 20.7 MB）、`bundle/msi/OpenCard_0.2.16_x64_en-US.msi`（约 12.6 MB）和 `bundle/nsis/OpenCard_0.2.16_x64-setup.exe`（约 11.0 MB）；命令最后因未注入 `TAURI_SIGNING_PRIVATE_KEY` 在 updater 签名阶段返回 1。这个结果表示本地编译/打包已闭环，发布签名仍依赖外部凭据。
- release exe 已启动并显示真实 OpenCard 欢迎页；新建项目、Tactical Showcase 模板和项目命名界面可见。
- 本机 Node 为 `v24.18.0`，仓库 CI 固定 Node 22；本地测试/build 在 Node 24 通过，最新云端 release 在 Node 22 通过，因此它是复现环境差异而非当前失败。

### 13.4 仍需外部状态才能验证

- macOS/Linux 的原生窗口、文件关联、安装器和平台差异。
- updater 签名、代码签名证书、真实安装/卸载/升级链路。
- 生产 Cloudflare D1、GitHub App、Origin/限流和反馈回执闭环。
- 大型项目、海量实例、长时间文件 watcher、批量导出和低端设备性能。

上游最新 `v0.2.16` Actions 已在 Ubuntu 22.04、Windows、macOS 三个 job 成功；这提高了跨平台构建把握，但不等价于本机完成三平台交互验收。

## 14. 反馈回执和 Cloudflare Worker

### 14.1 客户端链路

客户端在提交成功后保存：反馈类型、标题、reportId、submittedAt、明文 receipt token、上一次成功状态和 nextCheckAt。token 单独放在 Tauri store 的 `feedback-receipts.json`，写入有版本字段和串行队列。

刷新策略是持久化调度而不是后台轮询：

- 初次收到：约 30 分钟后。
- 已收到：约 6 小时。
- 已答复：约 24 小时后检查是否关闭。
- 网络失败：15/30/60 分钟退避并加 jitter。
- closed：终态，本地不再发送。
- 批量最多 20 条，历史页面打开时只发送到期、非 closed 回执。

诊断上报会清理凭据、query secret、绝对用户路径、邮箱、控制字符和长度；用户只有显式选择后才附带诊断。

### 14.2 Worker 链路

```text
POST /feedback
  -> origin/content-type/body limit/rate limit
  -> validate payload
  -> GitHub App creates private Issue
  -> random receipt token (32 bytes, base64url)
  -> SHA-256 digest stored in D1
  -> return minimal reportId/token/status

POST /feedback/status
  -> validate every batch token before GitHub calls
  -> digest + report binding check
  -> fetch issue/comments
  -> trusted owner/member/collaborator/App comment
  -> received / answered / closed + one plain-text official response
```

令牌是 32 字节随机值，客户端拿到明文；D1 只保存 digest。批量接口对无效、缺失和错配统一返回 unauthorized，不泄露 report 是否存在。官方评论最大约 8 KiB，返回不含仓库名、Issue 编号、URL、作者和内部标签。

### 14.3 PRD 与实现的关系

`tasks/prd-feedback-response-flow.md` 的验收复选框仍大多未勾选，但当前代码已经实现了大量对应项：本地回执、批量刷新、状态推导、可信评论、删除本地记录、纯文本答复、Worker 测试和 dry-run。这个 PRD 当前更像需求/验收清单，而不是实现状态面板；维护时应以测试和代码为准，并补回勾选/完成记录。

### 14.4 推断风险：Issue 与 D1 非事务

当前流程先创建 GitHub Issue，再写 D1 receipt mapping。如果 GitHub 成功、D1 写入失败，重试可能产生孤儿 Issue 或重复 Issue；代码中没有跨 GitHub/D1 的事务或 idempotency key。这是外部系统顺序带来的可靠性推断，暂未称为已复现故障。后续可考虑 reportId 幂等键、补偿任务或在 Issue body 写入稳定创建标记。

## 15. 测试、CI、发布和运行证据

### 15.1 当前实际运行结果

- 前端：`128` 个测试文件、`694` 个测试通过。
- UI lint：naming、icons、controls 全部通过。
- Vite build：`1878` modules transformed，构建成功；主 JS 约 `5.27 MB`，gzip 约 `1.52 MB`，Monaco worker 还包含约 `7.02 MB` 的 ts worker。
- Worker：3 个测试文件、19 个测试通过；Wrangler types up-to-date；TypeScript check 通过。
- Worker dry-run：bindings 可解析，包约 `25.45 KiB`。
- Rust/Tauri：`cargo check`、2 个 `cargo test`、`cargo clippy --all-targets -- -D warnings` 通过；`cargo fmt -- --check` 只报告既存格式差异。
- Windows release：Tauri 编译、EXE、MSI、NSIS 和真实原生欢迎页烟测通过；updater 签名因本机没有私钥停在最后阶段。
- jsdom 测试出现 `HTMLCanvasElement.getContext()` not implemented 提示，但测试断言全部通过；这是测试环境能力提示，不是失败。

### 15.2 CI 的真实质量门禁

`.github/workflows/tauri-build.yml` 触发方式是手动或 push tag，矩阵是 Ubuntu/Windows/macOS，Node 22 + stable Rust，最后调用 `tauri-apps/tauri-action@v1` 发布 draft release。

当前 workflow 明确做了：checkout、Node/Rust、Linux native dependencies、`npm ci`、读取 release notes、Tauri build/publish。

当前 workflow 没有显式做：

- `npm test`。
- `npm run lint:ui`。
- `npm run lint:naming` 以外的独立 UI 合约检查。
- `cargo test`/`cargo check` 作为单独门禁。
- Worker `npm test`/`npm run check`。
- 依赖审计。

这些检查可以在本地或 release.ps1 中完成，但不会阻止 tag workflow 直接进入构建。

### 15.3 发布脚本

`scripts/release.ps1` 是仓库中最完整的交付自动化：

1. 验证 semver、release notes 非空且没有保留分隔符。
2. 只接受工作树中除 `RELEASE_NOTES.md` 外没有其他变化。
3. 检查版本大于当前版本，更新 package/Tauri/Cargo/Cargo.lock。
4. 默认运行前端 build 和 Rust check；可显式 `-SkipChecks`。
5. 创建 release commit 和 annotated tag。
6. 默认 atomic push branch+tag，推送后清空 release notes。
7. 可等待 GitHub Actions workflow 完成，明确提示失败后不要重复发布。

这套脚本说明作者很重视“发布状态不可半成功”，但它和 CI 之间仍有质量检查重叠不完整的问题。

### 15.4 上游分支和交付事实

第二轮审计通过 GitHub CLI 和 `git ls-remote` 核对了公开协作面：

- `origin` 当前只有 `main` head；没有可直接接手的公开 feature/release 分支。
- 仓库公开统计为 `3` stars、`0` issues、`0` pull requests；公开平台没有额外的路线图讨论或待处理回归单。
- `v0.2.16` 是最新 release。对应 Actions run `30738815931` 的 Ubuntu 22.04、Windows、macOS 三个构建 job 均成功，说明当前 release 版本的跨平台打包链路在云端可用。
- 历史 `v0.3.0-alpha` run `30518634946` 在 MSI 预发布版本号的 numeric-only/65535 约束处失败；该标签当前查询为 404。它提示 release 脚本和 Tauri bundle 版本规则需要保留专项回归，而不是把 alpha 视为现存开发分支。

由于公开仓库没有 Issue/PR 和并行分支，未公开的维护者意图、用户反馈和下一阶段排序仍是接手时需要向项目持有人确认的上下文，不应从版本号单独推断。

## 16. 未完成方向、债务和优先级

### 16.1 文档明确记录的待办

`docs/可维护性待办.md` 当前 pending 表中至少包括：

| 编号 | 内容 | 影响 |
| --- | --- | --- |
| M-007 | registry/protocol/concrete editor 静态环 | 未来模块拆分和依赖方向 |
| M-008 | Card domain 依赖 editor-runtime/UI icons | 领域层独立性、复用和测试 |
| M-009 | path normalization/identity/archive 语义重复 | 文件安全和跨平台一致性 |
| M-010 | 少量架构 contract tests 缺失 | 重构时边界可能回退 |
| M-011 | 规则丰富但缺简洁 contributor entry | 新贡献者上手成本 |
| M-012 | 通用 lint/依赖方向 guard 偏弱 | 风格和架构约束不完全自动化 |

维护文档还记录了 M-017（全目录扫描与激活性能）和 M-018（release notes 多真相源）相关的完成记录；阅读时要以顶部 pending 表和当前代码共同判断，不能只看编号出现过没有。

本轮用 `madge@8` 对 `src` 做静态图检查，实际发现 10 组循环：Card block renderer 与 Flow/Simple container、`entities/card/model.ts` 与 `schema.ts`、editor registry 与 5 个具体 editor、UnsupportedFileEditor 与 registry，以及 rich-text binding node 与 view。它们不是本轮新增故障，但把 M-007/M-008 的“依赖方向债务”从文档描述落实成了可复核的图证据；后续拆分应先加依赖方向门禁，再逐组下沉协议。

### 16.2 当前代码可见的局部债务

- `PROJECT_CONFIGURATION_AUTOSAVE_KEY_PREFIX` 在会话 store 中被构造/取消，但没有看到对应的调度写入；像是历史遗留的死路径，应该用搜索和测试决定删除还是补全。
- `isCardBlock(target: any)` 是宽松的 `any` 类型和 suffix 判断，作为内部 helper 够用，但不应被当成输入边界校验。
- 一些 Card Designer 操作标题仍是硬编码中文，locale 覆盖不完整。
- `opencard-app/README.md` 还是 Tauri + Vue 模板文案，不能承担真实贡献者 onboarding。
- built-in template 资源与公开 index 的 `playing-card-reskin` 状态需要一个一致性检查。
- 前端生产依赖的 Monaco/DOMPurify advisory 需要在升级兼容性和安全风险之间做明确决策。
- 主 bundle 较大，编辑器和 ExcelJS 仍有进一步动态分包空间。
- `cargo fmt --check` 当前仍有 `src-tauri/src/lib.rs` 的格式漂移；功能测试与 clippy 已通过，格式统一可作为独立机械提交。
- 上游没有公开 Issue/PR/feature 分支，真实用户反馈和下一阶段优先级不在仓库证据内；接手计划需要把这部分作为外部输入管理。

### 16.3 配置级风险面

- `csp: null`。
- asset protocol scope `**`。
- fs 权限 scope `**`。
- 模板、Card、Markdown、富文本和 custom CSS 都可能来自用户/外部文件。

当前代码已经投入白名单清洗、路径安全和模板包限制；未来如果引入远程协作、插件或不可信项目，不应把当前“桌面本地可信工作区”假设继续外推。

## 17. 我认为最值得补的架构能力

下面按收益/改动比排序，都是从当前代码形状推出来的，不是要求立即实现：

1. **文档级 contract tests**：唯一 block id、引用目标存在、schemaVersion 和 instance key 语义；对应 M-010 和上面的身份推断风险。
2. **统一项目路径协议**：集中 normalize、relative-to-project、archive entry、case sensitivity 约束；对应 M-009。
3. **领域/编辑器协议下沉**：用纯 field metadata 和无 UI icon 的 token id 替代 Card domain 对 editor-runtime/UI 的直接依赖；对应 M-008。
4. **依赖方向自动检查**：对 `entities/card -> components`、`shared/ui -> features` 等禁止边建立简单脚本或 TypeScript graph 门禁；对应 M-007/M-012。
5. **release workflow 质量门禁**：tag build 前并行跑 app test/lint、Worker check/test、cargo check/test，并把结果作为发布条件。
6. **浏览器/纯逻辑宿主测试层**：不需要把整个应用伪装成 web app，只需把 Tauri window/fs 单例抽成窄 adapter，使 Shell 纯状态和渲染投影能在浏览器 smoke test 中运行。
7. **反馈幂等性**：为 issue creation 增加 reportId 幂等标记或补偿机制，消除 GitHub/D1 顺序失败的重复风险。
8. **项目文件 migration**：在正式稳定版前确定 schema v2 之后的迁移策略，不要长期依赖“当前 beta 不保证旧文件”。
9. **贡献者入口**：把工程规则压缩成一页从 `npm ci` 到测试、模块依赖、Card 规则和 PR checklist 的短文。

这些方向都可以增量完成；没有必要为了“架构漂亮”一次性重写 Shell 或引入新的全局状态库。

### 17.1 接手分支的最小质量门

为了保持现有代码和架构风格，任何后续分支都按改动面选择同一组门禁：

| 改动面 | 开始前阅读 | 完成后验证 |
| --- | --- | --- |
| Card/schema/binding/render | `工程规则.md`、`entities/card`、`renderParser`、相邻 specs | 领域/渲染定向测试，再跑全量 `npm test` |
| Editor/Property/UI intent | `property-editor`、editor registry、对应 controller/composable | UI contract 测试、`npm run lint:ui`、全量测试 |
| Shell/project/window | session/project store、close coordinator、Tauri adapter | Shell specs、`npm run build`、Tauri 原生烟测 |
| Rust/Tauri | `src-tauri/src/lib.rs`、capabilities、tauri.conf | `cargo fmt --check`、`cargo check`、`cargo test`、`cargo clippy` |
| Feedback Worker | 客户端 receipt store + Worker validator/status/GitHub/D1 | Worker test/check、Wrangler dry-run |
| Release | `release.ps1`、workflow、版本对齐文件 | build/package/signing，确认外部 secrets 和三平台 run |

静态依赖图当前已有 10 组循环，因此新模块优先沿现有 protocol/intent/controller 走向接入，避免再增加 registry、具体 editor 和 domain 的反向引用。若一项变更跨两个以上表格行，提交说明中应分别列出每条门禁结果，而不是只贴一个“构建通过”。

## 18. 最终评价

OpenCard 的代码指向很清楚：它不是一个简单的“画布 demo”，而是在做一个本地优先、数据驱动、可导出、可扩展模板的桌面工作台。最强的部分是 Card blueprint/instance 分离、渲染边界、属性编辑器协议、项目模板安全处理和高密度测试；最明显的代价是 Shell/Card Designer 编排复杂度、领域层的 UI 依赖、全盘桌面权限和发布/CI 检查未完全统一。

从开发过程看，作者偏好小步提交、频繁版本、先写约束和专项测试，再做局部拆分；维护文档对“不要为理论分层而分层”的态度与代码基本一致。项目下一阶段的关键不是再增加一个功能，而是把已经形成的规则自动化：唯一 ID、路径协议、依赖方向、schema migration、发布门禁和 contributor onboarding。一旦这些边界被 contract test 和 CI 固化，当前的高迭代速度才更容易转化成长期可维护性。

接手结论可以直接落地为一句话：**当前 Windows 本地开发分支具备直接接手条件，跨平台交互、签名发布、生产反馈和未公开路线图仍要把外部状态列入验收清单。** 这不是对后续每个功能结果的预言，而是对现有证据范围的边界标注；在这个边界内，可以沿现有代码习惯持续开发，并用第 17.1 节的门禁保持架构一致。

## 附录 A：证据和推断分离

| 结论 | 类型 | 主要证据 |
| --- | --- | --- |
| 渲染 parser 是默认/转换唯一边界 | 已证实 | `docs/工程规则.md`、`renderParser.ts`、render specs |
| PRD 功能大部分已有实现但勾选未更新 | 实现对照 | PRD 复选框 + feedback 客户端/Worker/test |
| 浏览器 Vite 不是完整运行时 | 已证实 | `useShellWindow.ts` 直接取 Tauri window；浏览器烟测 |
| 全盘权限和 CSP null 是主要配置面 | 已证实 | `tauri.conf.json`、`capabilities/default.json` |
| 重复 block id 可能导致 map alias | 推断风险 | parent/binding/instance map-key 设计，缺少全局唯一性检查 |
| GitHub Issue/D1 可能产生孤儿或重复 | 推断风险 | Worker 创建 Issue 与 D1 写入顺序 |
| Monaco/DOMPurify advisory | 已证实 | `npm audit --omit=dev` |
| Rust 当前实现通过 Windows 本地回归 | 已证实 | `cargo check/test/clippy`，release build，原生窗口烟测 |
| `src` 存在 10 组静态循环 | 已证实 | `madge@8 --circular` |
| release signing 在本地未闭环 | 外部状态 | 产物已生成，`TAURI_SIGNING_PRIVATE_KEY` 未提供 |
| v0.2.16 三平台云端构建成功 | 已证实 | GitHub Actions run `30738815931` |
| v0.3.0-alpha MSI 版本号失败 | 已证实的历史事实 | Actions run `30518634946` 日志；标签当前不存在 |

## 附录 B：研究结束时的 Git 状态预期

本地设计和审计资料保存在仓库根目录的 `_local_learning/research/`，并由 `.git/info/exclude` 仅在本机排除。项目受跟踪文件保持与 `origin/main` 一致；这些资料不进入项目提交历史。
