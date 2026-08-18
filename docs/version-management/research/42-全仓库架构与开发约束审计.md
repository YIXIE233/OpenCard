# OpenCard 全仓库架构与开发约束审计

日期：2026-08-07

基线：OpenCard 0.3.4，`main@98d0d5e`，`HEAD == origin/main`

关联文档：

- 产品规格：`39-OpenCard版本管理系统正式PRD.md`
- 实施前方案：`41-版本管理实施前约束调查与实验推进方案.md`

## 1. 审计结论与覆盖边界

此前对版本管理的调查覆盖了保存、项目生命周期、编辑器宿主、Tauri 和 Diff 的主要接入链，但它属于针对版本管理的定向调查，不等同于全仓库架构与代码风格审计。

本轮补做了以下范围：

1. 仓库入口、工程文档、隐藏规则、脚本、CI、发布流程和依赖配置。
2. 前端全部目录、文件分布、feature 边界、状态 owner 和主要调用链。
3. 9 类编辑器、统一宿主、保存/重载/资源/只读能力及其测试。
4. Card、Project、Font、Icon、Dictionary、模板、图标包和 Workbook 格式合同。
5. Base、Standard、共享 UI、主题、图标、Tooltip、焦点和 Shell 布局约束。
6. Rust/Tauri command、watcher、路径、权限、错误和跨平台构建边界。
7. App、Worker、Rust 测试与发布门禁。
8. 现有代码与文档规则之间的漂移、隐含惯例和已存在的架构风险。

审计对象不包括 `node_modules`、Rust `target`、Tauri 生成 schema 的逐行阅读。这些是生成物或第三方代码，只检查了其对依赖、打包、权限和 API 的影响。对项目自有源码采用“全量清单 + 分层阅读 + 关键调用链逐段核对 + 测试验证”，不把“读过每一行”当作质量证明。

当前项目规模：

| 范围 | 数量/规模 |
| --- | ---: |
| 前端 TypeScript | 301 个文件 |
| Vue SFC | 108 个文件 |
| 前端 CSS | 3 个文件 |
| App Vitest | 162 个文件、894 项测试 |
| Rust 自有源码 | 4 个文件，约 650 行 |
| Rust 单测 | 3 项 |
| Feedback Worker | 4 个生产 TS、3 个测试文件、19 项测试 |

## 2. 规则并不是一个层级

### 2.1 人工确认的硬规则

`docs/工程规则.md` 明确声明只记录维护者确认且必须持续遵守的规则。它的权威性高于普通注释和历史实现。

最重要的硬约束：

- Card 持久化 scalar 一律为字符串，不保存 `null`。
- 用户输入的非法原值保留，渲染默认值不得反写持久化数据。
- Instance override 只有“无 key”和“存在字符串值”两态，Reset 删除 key。
- Binding 展开后 scalar 仍是字符串，只有 Render Parser 负责转成安全渲染值。
- Vue Renderer 只消费完整 `Render*Block`，不得重复校验和默认值回退。
- PropertyEditor 和通用 UI 只接收上层整理后的投影，输出稳定 intent，不直接修改领域对象。
- 协议字段、类型判别值、Tauri command、i18n key、设置键、图标 token 和 CSS token 不随普通重命名改变。
- 当前测试版不为旧 Card 文件格式保留兼容分支。

版本管理必须保存原始字节并保持这些协议不变，不能为了 Diff 漂亮而规范化或改写历史内容。

### 2.2 自动执行的硬门禁

当前真正可执行的仓库门禁只有：

- `npm run build`：`vue-tsc --noEmit` + Vite production build。
- `npm test`：App 全量 Vitest。
- `npm run lint:ui`：命名、图标、控件三类自定义 lint。
- Rust 的 `cargo fmt/check/test/clippy`，但需要开发者主动执行。
- Worker 的 `npm test` 与 `npm run check`，也需要主动执行。

自定义 lint 固定了以下行为：

- 目录 kebab-case、Vue PascalCase、TS lowerCamelCase、Rust snake_case、资源 kebab-case、CSS kebab/BEM。
- 业务层不得直接导入 MDI/Codicons，icon 类型不得退化为 `string`。
- 业务 Vue 不得直接使用原生 `input/select/textarea/color/range`。
- Base/Standard 不得依赖业务 store 或 persistence。
- Tooltip 使用 `data-tooltip`，不是原生 `title`。

### 2.3 维护偏好

`docs/可维护性待办.md` 形成了稳定的维护方式：

- 每轮只解决一个明确问题。
- 先证明问题，再决定是否规划和实现。
- 采用最小但可靠的改动，优先复用现有能力。
- 不按行数机械拆分，按完整用例、状态真相和副作用边界拆分。
- 不引入第二个 Store、事件总线、框架化状态机或理论抽象。
- 数据安全、状态真相、持久化格式和跨模块协议优先于风格统一。
- 测试覆盖真实风险和关键合同，不追求形式覆盖率。

这与 Ponytail 和 Karpathy 的要求一致：版本管理应先补一条真实纵向链，而不是先建立完整抽象体系。

### 2.4 已漂移的规则

`.ai/UI_RULES.md` 不能直接当作当前 API 手册。已确认的漂移包括：

- 文档要求组件不超过 400 行，但 `OcTree.vue`、`OcColorPicker.vue` 等正常超过该值。
- 文档要求通过不存在的 `base/index.ts`、`standard/index.ts` 暴露公开 API。
- 文档示例使用已经不存在的 Button/Panel prop 值。
- 文档要求每个组件都有头部注释，实际 Standard 中存在多项例外。

当前 UI 事实来源优先级应为：

```text
组件源码与测试
-> components/base/README.md、components/standard/README.md
-> lint:ui
-> docs/工程规则.md
-> .ai/UI_RULES.md 中仍与代码一致的原则
```

## 3. 宏观架构

### 3.1 主调用链

```text
main.ts
  -> 初始化日志、设置、主题、语言、Tooltip
App.vue
  -> 薄挂载 OpenCardShell
OpenCardShell
  -> 页面组合、命令路由、Sidebar、对话框、快捷键
feature component / composable
  -> 完整用例和局部交互
store / service
  -> 状态真相、文件 IO、业务持久化
Tauri plugin / Rust command
  -> 原生文件、watcher、系统集成、计算任务
```

Feedback Worker 是独立 Cloudflare Worker，只服务反馈提交、GitHub 和 D1 回执，不属于项目版本管理调用链，版本管理不应触碰它。

### 3.2 真实分层不是严格目录分层

| 层 | 实际职责 |
| --- | --- |
| `components/base` | 跨场景叶子 primitive 和唯一通用容器 `OcPanel` |
| `components/standard` | 由 Base 组合出的通用交互协议，如 Action、Tree、Dialog、Select |
| `components/editors` | 业务编辑器，不是通用 UI；会依赖 workspace、settings 和文件服务 |
| `features/*/model`、`entities` | 领域结构、parser、serializer 和纯投影 |
| `features/*/services` | IO、网络、压缩、资源和平台适配 |
| `features/*/store` | 跨页面或持久状态真相 |
| `features/*/composables` | 完整用例、宿主适配和瞬时交互事务 |
| `features/shell` | 顶层页面、命令和跨 feature 编排 |
| `shared/ui` | 多 feature 复用的 UI 协议，但部分模块仍依赖项目资源语义 |
| `src-tauri` | 原生能力和系统集成，不拥有前端当前页面/当前项目状态 |

### 3.3 已知依赖债务

以下是当前项目已记录或本轮验证的事实，新增版本管理不能继续扩大：

1. `editorRegistry` 静态导入全部编辑器，而编辑器又导入 registry 协议，形成源码循环。
2. Card 领域模型依赖 editor-runtime binding 和 UI icon 类型。
3. `shared/ui` 中部分富文本和 PropertyEditor 能力依赖当前 workspace 资源。
4. Settings model 依赖 workspace 的字体/图标协议。
5. Shell 仍有少量直接 `invoke`，但这不是新功能可以复制的惯例。

版本管理 DTO 应落在自己的 feature 边界，不能放入 Card entities、editor registry 或 shared UI 来“方便全局使用”。

## 4. 状态所有权与事件方向

### 4.1 状态 owner

| 真相 | 唯一 owner |
| --- | --- |
| Shell 页面、菜单、对话框、临时选择 | `OpenCardShell` / 对应用例 composable |
| 当前项目路径、文件索引、Profile、字体、图标、字典、watcher | `projectStore` |
| Session、draft、saved、dirty、preview、活动 editor、editor UI state | `editorSessionStore` |
| Card 文档、undo/redo、typing debounce | `useCdeDocumentState` |
| 应用设置和串行持久化 | `appSettingsStore` |
| 模板、图标包目录 | 对应 feature store |
| 关闭动作的暂态决策 | guard/coordinator；不进入 session store |

### 4.2 通用事件方向

```text
通用 UI
  emit 稳定 key/intent
上层 feature/Shell
  解释 intent 并执行领域操作
store/service
  改变唯一真相或执行 IO
```

编辑器链：

```text
EditorSession
  -> useShellEditorHost 投影 props
  -> 当前 Editor
  -> update:modelValue / modified / save / intent
  -> Host
  -> editorSessionStore.saveSession
  -> projectStore structured saver 或普通文件 IO
```

版本管理 UI 只能输出 intent。Git、历史读取、恢复和发布不能落入 `OcTree`、`OcDialog` 或具体编辑器内部。

## 5. 代码风格和组织习惯

### 5.1 命名

- Vue SFC：PascalCase。
- TS 模块：lowerCamelCase；类型集合使用 `.types.ts`。
- Composable：`useXxx`。
- Rust：snake_case。
- 项目缩写按普通词拼写：`Oc`、`Cde`、`QrCode`、`Id`、`Url`。
- 稳定协议名不因代码重命名改变。

### 5.2 TypeScript/Vue 风格不是全仓统一格式化

仓库没有 ESLint、Prettier、Stylelint、EditorConfig 或统一 formatter。代码同时存在：

- 297/301 个 TS 使用单引号、无分号作为主流风格。
- `main.ts`、`globalTooltip.ts`、`shell.types.ts` 等少数旧文件形成双引号/分号格式孤岛。
- Vue SFC 通常为 template -> script setup -> scoped style，但旧文件存在不同组织。

108/108 个 Vue SFC 都使用 `<script setup lang="ts">`，其中 100 个是 template-first；13 个另有普通 `<script lang="ts">` 用来导出公共类型或少量复用符号。脚本内部的主流顺序是 imports -> `defineOptions` -> props -> emits -> state -> computed/watch -> handlers。

因此修改规则是“服从正在修改的文件”，而不是一次性格式化周边代码。版本管理 PR 不应借机统一引号、分号或 import 顺序。

### 5.3 模块边界习惯

好的现有模块通常在头部写“模块说明/职责边界”，并满足：

- 一个状态真相。
- 一类主要副作用。
- 精确 readonly 输入、稳定 ID 和语义命令。
- 不传整个 props、store 或可变领域对象。
- 不把 projection 和 mutation 放进同一低层 UI。
- 需要完整组件才能测试时，说明边界可能失败。

这比“文件必须少于多少行”更可信。

公共命名函数倾向显式返回类型，局部 arrow callback 依赖推断；生产代码广泛使用 `import type`，外部输入先以 `unknown` 接收再收窄。预期业务失败倾向使用判别联合，真正 parse/IO 异常才 throw 并在编排层映射为 `OC-E####`。

命名文档另有两项真实漂移：多词 Vue emit 在实际模板/组件中大量使用 kebab-case，稳定 DOM marker 也并非全部采用 `data-oc-*`。新增代码应跟随所在组件的现有协议；这些全仓命名问题不能在版本管理改动中顺手迁移。

### 5.4 测试习惯

- 测试统一使用 `.spec.ts`，标题多为英文行为描述。
- 纯函数采用表驱动和边界样例。
- Composable/Store 使用内存 ref 和窄 mock。
- Vue 组件使用 `@vue/test-utils`，Tauri 边界通常被 mock。
- 高风险重构先补 characterization test，再迁移实现。
- 测试与被测文件同目录，不集中到单独 test tree。

## 6. UI 与交互设计系统

### 6.1 必须复用的控件

- 普通按钮：`OcButton`；定义式动作：`OcActionButton` / `OcActionRail`。
- 输入：`OcFieldInput`；复合字段：`OcFieldFrame + plain OcFieldInput`。
- 选择：`OcSelect` / `OcOptionGroup`。
- 二元立即生效状态：`OcSwitch`；集合选择/批量确认：`OcCheckbox`。
- 对话框：`OcDialog`，复用其 focus trap、Escape 和焦点恢复。
- 树/列表：`OcTree`，只消费 key-only view model 并 emit intent。
- Tooltip：`data-tooltip` 和全局 Tooltip；图标按钮同时提供 `aria-label`。
- 图标：只传语义 `IconToken` 和 `IconTone`，不直接传 MDI path 或颜色。

### 6.2 CSS 习惯

- 组件使用 kebab/BEM：`block__element--modifier`。
- 状态使用 `is-*` / `has-*`。
- 稳定 DOM 标识使用 `data-oc-*`。
- 主题变量使用 `--oc-*`，Shell 还有少量历史 alias。
- 页面级布局用自身 CSS，不为一次性 flex/grid 增加布局组件。
- 桌面 Shell 主要依赖 grid、`minmax(0, 1fr)`、`min-width: 0` 和局部 overflow。

### 6.3 当前 UI 已知漂移

本轮发现少量 token 注册漂移、Bottom Panel roving focus 不完整、Shell undo/redo 缺少 editable target gate。这些是现有问题，不应混入版本管理 PR；但新增“更改”、版本列表和 Diff 控件必须走现有 Action Rail、Tree、Dialog、focus 和 Tooltip 协议，不能复制当前问题。

## 7. 编辑器体系

### 7.1 统一契约

`editorRegistry.ts` 当前注册 9 类编辑器：

| editorId | 文件 |
| --- | --- |
| `monaco` | txt/json/md/ts/js/vue/html/css/env/gitignore 等文本 |
| `card-designer` | `.ocdocument` |
| `project-config` | 根目录 `.ocproject` |
| `font-registry` | 根目录 `.ocfonts` |
| `icon-registry` | 根目录 `.ocicons` |
| `dictionary` | 根目录 `.oclocale` |
| `image-preview` | 图片 |
| `font-preview` | 字体 |
| `unsupported-file` | 未识别文件 |

现有 `EditorProps`/`EditorEmits` 只覆盖普通编辑，没有声明 compare/read-only/resource-side/mutation 能力。`IEditor.hasPreview` 当前也没有真实调度行为。

### 7.2 各类编辑器的真实差异

- Monaco 已有 `readOnly` prop，当前尚未使用 `createDiffEditor`；Monaco 0.55.1 本身已提供原生 Diff。
- Card Designer 内部持有 parsed document、undo/redo、typing debounce、selection、viewport 和多个 mutation command。
- Project Config、Font、Icon、Dictionary 会 parse/serialize，非法内容进入 raw Monaco 修复态。
- Font/Icon 编辑器除了 JSON 还读取或写入项目资源。
- Image/Font/Unsupported 属于 contentless session，session 中没有二进制 baseline。
- Image/Font 的预览数据源目前直接读取 live 项目或绝对路径，不支持历史快照 provider。

### 7.3 Diff 不能只加一个 readOnly prop

Card、Project、Dictionary、Font、Icon 中存在：

- 先改内存领域对象再 emit 的命令。
- import/export/create/open-file 等副作用。
- live projectStore 字体、字典、图标和资源依赖。
- 普通会话 UI state 持久化。

因此完整复用原页面必须增加 compare mode 的明确 mutation gate 和 side-local resource context；仅在按钮上 `disabled` 会漏掉快捷键、树操作、字段提交和内部命令。

## 8. 数据格式与资源语义

### 8.1 当前格式

| 格式 | 协议与身份 |
| --- | --- |
| `.ocdocument` | `type=card-document`、`schemaVersion='2'`；document/face/block/location/instance ID；children 与 instances 有序 |
| `.ocproject` | 根目录精确文件名，无 schemaVersion；项目信息、资源策略、exportTask |
| `.ocfonts` | 根目录精确文件名，无 schemaVersion；font/fontSet key 和有序数组 |
| `.ocicons` | 根目录精确文件名，无 schemaVersion；series/icon key、裁切和有序数组 |
| `.oclocale` | 根目录精确文件名，无 schemaVersion；record/language key；对象插入顺序形成网格顺序 |
| `.octemplate/.zip` | ZIP，`template.json` version 1，内容在 `content/` |
| `.ociconpack` | ZIP，`iconpack.json` version `'1'` 与一张 spritesheet |
| Workbook | Dictionary/Data Table 各自的 v1 隐藏身份协议 |

### 8.2 对历史系统最重要的事实

1. Card parser 只要求 ID 是字符串，未系统验证非空和全局唯一；部分投影用 Map 时重复 ID 会覆盖。
2. `serializeCardDocument` 保留对象插入顺序和未知字段，不是确定性 canonical serializer。
3. `.ocproject/.ocfonts/.ocicons` 保存时会重新构造已知字段，未知字段可能丢失。
4. 字体与图标 registry 的数组顺序有业务语义，Dictionary 对象顺序就是 UI 行列顺序。
5. 自动合成 spritesheet 会先写项目资产，再把 `.ocicons` 更新为未保存 draft，可能存在孤儿资源。
6. `.ociconpack`、Workbook 和导出 PNG 都可能被用户保存进项目，但它们是否属于版本白名单不能由扩展名识别表自动推断。
7. Built-in template 当前仍携带旧 `.opencardprojectprofile`，而现有程序只识别 `.ocproject`。这是当前模板/项目元数据漂移，会直接影响“首个项目版本从哪个版本号开始”的判断。

### 8.3 历史读取原则

- Git/Local History 保存原始字节，不调用当前 serializer 重写历史。
- 结构化 Diff 使用稳定 ID/key/path 配对，同时单独表达数组重排。
- A/B 的图片、字体、spritesheet、字典和远程资源策略分别来自各自快照。
- 绝对路径和 HTTPS 是外部依赖，只展示当时引用与可用状态，不能伪装成 Git 内资源。
- 当前 parser 无法读取的旧快照仍应能以 raw text/binary 方式查看。

## 9. 生命周期、并发和事务断层

这些断层并不都要在版本管理 PR 中顺手修复，但必须作为实验约束。否则 Git restore、批量保存和 Diff 会放大它们。

### 9.1 保存完成不是稳定的跨层合同

Card Designer 保存时先更新自己的 saved baseline，再同步 emit model/save；Vue emit 不等待父层异步磁盘写入。Session 通常会因 `update:modelValue` 重新保持 dirty，但写入失败后 Card 内部 baseline 与 Session/disk baseline 可能分裂。用户后续编辑回失败版本内容时，迟到的 `modified(false)` 可能错误清除保护。

结论：Local History 和保存项目版本不能监听 `save` 事件或 `modified=false`；必须挂在真实 `saveSession` 成功且返回实际落盘结果的边界。

源码中仍保留 `PROJECT_CONFIGURATION_AUTOSAVE_KEY_PREFIX` 和 `editorSessionStore.autosave.spec.ts` 这两个历史命名，但当前没有调度项目配置自动保存；对应测试明确断言编辑保持 dirty，直到用户手动保存。版本管理不得把这些名称误判为现成的 Local History 或自动保存触发源。

### 9.2 保存期间的新 draft 没有被关闭保护重新检查

`saveSession` 会保留保存期间出现的新 draft，并仍返回 `saved`。Unsaved guard 当前看到 `saved` 后直接移除该行并继续关闭，没有再次检查 dirty。

版本事务必须在每个保存后重新核对 session revision，而不是相信一次快照。

### 9.3 跨项目异步结果没有统一 generation

当前 open/save/profile/font/icon/dictionary/index 操作可能在项目 A 发出，在切到 B 后返回。部分路径会把 A 的旧结果写回 B 的全局 store 或把已 detach session 重新标成 workspace。

版本管理所有只读响应必须携带 project identity；所有写操作必须单飞，项目切换/关闭等待写入结束并拒绝新写入。

### 9.4 Watcher 不协调 session

Watcher 当前只刷新索引和四类项目资源投影，不更新普通打开 session。Git restore 后仅依赖 watcher 会导致：

- 当前画布仍显示旧文档。
- session saved baseline 与磁盘分裂。
- 下一次保存覆盖恢复后的内容。
- image/font/unsupported 因 contentless 逻辑无法通过当前 refresh API 重载。

恢复必须暂停/合并 watcher，完成后执行一次显式 reconcile：clean session reload，dirty session 保留草稿并报告冲突，contentless editor remount/reload generation。

### 9.5 路径身份是多份近似实现

当前路径处理主要是斜杠替换、大小写判断和字符串前缀；`..`、symlink、junction、UNC、盘符根以及相对/绝对同一文件没有统一 canonical identity。

版本引擎、白名单、Local History 跟随、restore 边界都必须在 native 层使用 canonical project root/entry/sidecar 校验。不能复制现有字符串 helper 作为安全边界。

### 9.6 Pending dialog 不是全局操作锁

关闭对话框出现后，Shell 快捷键仍可新建或修改 session；pending intent 只是旧快照。版本保存、发布和恢复同样需要明确的 operation state，使创建、保存、项目切换和关闭不会在确认过程改变目标集合。

## 10. Rust/Tauri 约束

### 10.1 当前模式

- Rust command 集中注册在 `lib.rs`。
- command 返回 `Result<T, String>`，前端经 service 调用。
- CPU/阻塞字体或图片工作使用 `spawn_blocking`。
- watcher 由全局 `Mutex<Option<RecommendedWatcher>>` 持有，只支持一个当前监听根。

### 10.2 当前缺口

- 自定义 command 和 Tauri fs capability 允许任意路径，缺少 canonical project boundary。
- `projectStore.resolveProjectPath` 允许词法 `..` 越界，symlink 也未验证。
- watcher 使用无界事件流，前端每个事件都触发刷新；Git checkout 会形成事件风暴。
- watcher 前端 listener 注册成功、native 启动失败时存在残留 listener 风险。
- native error 是自由文本，中英文混用，没有稳定 DTO/code。
- Rust 测试只覆盖 external open、spritesheet 和 Windows reveal 的少量行为。

### 10.3 git2 约束

- 当前 Cargo 没有 `git2`、libgit2、OpenSSL 或 libssh2。
- 首期只做本地仓库，使用 `git2` 默认本地能力，不启用远端 HTTPS/SSH feature。
- git2 是同步阻塞 API，Tauri command 必须通过 `spawn_blocking`。
- 同一项目写操作使用 per-project lock；不能复用 watcher 全局 mutex。
- Rust 不保存 current-project 状态；每次命令携带并验证 project identity。
- command 返回稳定 DTO 和错误码，不向前端透传敏感路径或底层错误全文。
- E1 必须验证 Windows MSVC、Tauri build、Unicode、junction、已有用户 `.git` 和异常回滚。

## 11. 测试、依赖、CI 和发布

### 11.1 当前测试事实

- App：162 files / 894 tests。
- Worker：3 files / 19 tests。
- Rust：3 tests。
- 84/165 个 Vitest 文件使用至少一种 mock；Tauri、文件系统、updater 和 Worker D1 都主要是 mock 边界。
- 没有浏览器 E2E、真实 Tauri IPC 集成测试或真实 D1 runtime 测试。
- jsdom 运行会出现 canvas 未实现噪声，不能证明画布像素正确。

### 11.2 CI 与发布门禁

- GitHub Actions 只在 tag 或手动触发桌面发布，没有 PR/普通分支 CI。
- 发布 workflow 间接跑前端 build，但不跑 App tests、lint、Rust tests 或 Worker checks。
- `release.ps1` 只跑前端 build 和 `cargo check`，也不跑完整测试。
- 根 README 仍显示 0.3.2，package/Cargo/Tauri/tag 已是 0.3.4。

因此版本管理 PR 不能把“本地测试通过”误写成“仓库已有 CI 保护”。正式 PR 前需要主动执行完整矩阵。

### 11.3 依赖结论

- Monaco 0.55.1 已有 `createDiffEditor`，文本 Diff 不增加依赖。
- 当前 Monaco 已是前端 bundle 的主要体积来源；Diff 先复用，不在本功能中优化打包。
- `@tauri-apps/plugin-opener` 是现有未使用依赖，但与版本管理无关，不顺手删除。
- 项目没有 Node/Rust 工具链版本文件；CI 是 Node 22 + Rust stable，本机为 Node 24/Rust 1.97。git2 实验需同时记录工具链。

## 12. 对版本管理的架构映射

### 12.1 可以直接复用

| 产品能力 | 现有入口/能力 |
| --- | --- |
| 保存版本入口 | Shell 顶部 Action Rail 和统一 command 路由 |
| 发布版本入口 | 已存在但 disabled 的 `publish-version` action |
| 更改栏 | 已存在的 `CHANGES_LIST_KEY` / `ShellList` 占位 |
| 版本栏 | 复用 `ShellList`、`ShellSidebar`、`OcTree`、`OcDialog` |
| 普通保存 | `useShellEditorHost -> editorSessionStore.saveSession` |
| Dirty 保护交互 | `useUnsavedSessionGuard` 的已有模式；不复用其事务 owner |
| 文本 Diff | Monaco 原生 Diff + 当前 Monaco theme |
| 图标/控件/Tooltip | IconToken、Action Rail、Tree、Dialog、全局 Tooltip |
| 错误展示 | `appErrorCatalog` / Output panel 体系 |

### 12.2 必须新增但保持窄边界

1. Version engine service：Git 对象、refs、版本元数据、历史读取和 restore。
2. Version operation coordinator：保存版本、发布、恢复的单飞事务和 project identity。
3. Historical resource provider：text/binary/exists/listEntries/resource resolution。
4. Compare session/host mode：不进入普通可写 `EditorSession` 真相。
5. Local History storage/provider：只从普通保存成功结果写入。

不要先创建通用 repository interface、插件系统、provider registry 或多实现 factory。首期一个明确实现足够。

### 12.3 现有 owner 不能吸收的新职责

- `projectStore` 不持有 commit/tag/版本列表。
- `editorSessionStore` 不持有 Git refs 或项目版本元数据。
- `OpenCardShell` 不执行 Git、遍历白名单或恢复文件。
- `OcTree`/`OcDialog` 不解释版本状态。
- Rust 不持有前端“当前项目”单例。
- watcher 不充当 Change/Timeline provider。

## 13. 进入 E1 前必须收口的约束

以下项目会改变实现结构，必须在实验前写成一页决策记录：

1. 私有历史位置与 project identity；sidecar 是当前更强候选，因为项目内隐藏 repo 会进入项目树和 watcher，根 `.gitignore` 也已把 `.opencard`/`.opencard-cache` 视为内部数据。
2. 首个版本遇到无 `.ocproject` 或旧 `.opencardprojectprofile` 时如何确定版本号，是否创建/迁移 `.ocproject`。
3. 白名单只规定正向来源，不直接等于 `fileTypes.ts`；`.env`、`.gitignore`、导出 PNG、Workbook、`.ociconpack` 需要明确分类。
4. Local History 在 OpenCard 内部 move/rename 后是否跟随；外部 rename 没有可靠配对，不能承诺相同行为。
5. 保存结果合同至少需要 path、resourceKind、实际落盘 bytes/text、save source 和完成 revision。
6. Version operation 期间哪些 Shell 命令禁用，项目切换/关闭如何等待，失败后如何恢复交互。
7. Git restore 后 clean/dirty/contentless session 的 reconcile 规则。
8. A/B 字体、图标、字典和远程资源的 side-local 生命周期；当前全局字体 loader 不能让同 key 不同 bytes 的两侧并存。

## 14. 建议的实验顺序修正

### E0：建立 characterization baseline

先补或运行以下最小合同测试，不改用户行为：

- save 期间继续编辑，返回后仍 dirty。
- save 失败后 Card/Session/disk baseline 不丢保护。
- 项目 A 的慢 open/save/reload 在切 B 后不覆盖 B。
- watcher 批量变化只产生一次最终 reconcile。
- pending 版本操作期间新建/保存/切项目被一致处理。

### E1：git2 纯原生实验

只在 synthetic fixture 运行，不接 UI：

- sidecar/hidden repo 两种位置比较。
- 初始化、白名单 snapshot、commit、tag、历史 read、diff、restore、失败回滚。
- 已有 `.git` 不受影响。
- Windows Unicode、大小写、UNC/junction/symlink、`..` 越界。
- watcher 暂停/合并与恢复后一次 refresh。
- 同项目写锁、跨项目并行只读、切换项目时 stale response 丢弃。

### E2：真实纵向 UI 实验

```text
现有更改栏
-> 当前文件一条真实历史记录
-> 临时 compare session
-> Monaco 原生 Diff
-> 关闭后恢复来源文件与视图
```

E2 只证明 Shell、版本 provider、compare session、Monaco 和返回路径的结合，不先实现 Card/Project/Dictionary/Font/Icon Diff。

### E3：普通保存到 Local History

先收敛统一 save completion contract，再接 Local History。不得在每个编辑器中分别监听保存。

### E4：结构化 Diff 可行性

顺序建议：Dictionary -> Project Profile -> Card -> Font -> Icon。每一步先证明普通页面在 compare mode 下无 mutation、副作用和 live resource 泄漏。

## 15. 正式开发的不可妥协门槛

每个切片都需要：

1. 每个改动行能追溯到 PRD 或本约束报告。
2. 不修改无关代码、依赖、格式和现有债务。
3. 新 feature 不扩大 M-007/M-008 的循环依赖。
4. 先定状态 owner、输入、输出、副作用和失败结果，再写 UI。
5. 只增加当前切片真正使用的类型和服务。
6. 定向测试通过后再跑 App 全量测试、lint、build、Rust fmt/clippy/test。
7. 涉及 Tauri 时执行 `npm run tauri build -- --no-bundle` 或等价 smoke。
8. 原生视觉/交互只在 Tauri 窗口验证，纯浏览器不能替代最终结论。

## 16. 当前验证结果

本轮为只读源码审计和本地研究文档更新。已确认：

- App tests：162 files / 894 tests 通过。
- Worker tests：3 files / 19 tests 通过。
- `npm run lint:ui` 通过。
- `npm run build` 通过，保留现有大 chunk warning。
- Worker `npm run check` 通过。
- Rust `cargo fmt/check/test/clippy` 通过，3 项测试通过。
- `main` 和 `experiment` 工作树最终均干净。

## 17. 最终判断

OpenCard 有清晰但不完全形式化的架构：状态真相、意图方向、通用 UI、领域投影和原生 IO 已形成稳定习惯；同时仍存在循环依赖、路径身份、watcher/session reconcile、异步 generation 和保存完成合同等缺口。

要让版本管理“浑然天成”，关键不是完全照抄所有现有代码，而是：

- 复用现有正确的 owner、UI 协议和用户流程。
- 不复制现有已知断层。
- 只在版本管理必经边界补最小合同。
- 用 E1/E2 先证明 native、session、resource 和 UI 能闭环，再扩展功能面。

因此下一步仍是 E1，但 E1 之前应先产出第 13 节八项约束的一页决策记录，并为保存、项目 generation 和 restore reconcile 建立最小 characterization baseline。
