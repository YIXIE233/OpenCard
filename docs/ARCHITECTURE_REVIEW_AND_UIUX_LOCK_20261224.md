# OpenCard NSH 架构审查与 UI/UX 锁定

日期：2026-12-24  
审查对象：只读原版 `D:/opencard/main`、当前 `opencard-nsh` 主线、已有 parity 证据。

这不是新的功能设计，也不是推倒重写提案。它把已经讨论过的原则改成准入条件，防止后续为了“快”再造一个看起来像 OpenCard、实际动线不同的应用。

## 1. 先下结论

### 1.1 保留：当前架构主骨架不推倒

| 决策 | 结论 | 确凿理由 |
|---|---|---|
| Rust + NSH Mixed | **保留** | 满足零 WebView 交付目标；当前 `nsh check`、`check-arch` 已通过，原生测试可真实启动窗口。 |
| `oc-domain → oc-render/oc-host → oc-workspace → opencard-native` 单向 DAG | **保留** | 等效于原作者架构地图的下三角依赖；`oc-domain` 无 I/O，`oc-render` 与 `oc-host` 不互相依赖，编译器能阻止反向依赖。 |
| `oc-workspace` 作为会话/历史/资源编排层 | **保留但限权** | 原版的 workspace 责任应集中；若把它变成 UI 状态或万能服务，才是问题。 |
| `Source/Splice/TriField`、`CommittedFreeze`、`Overlay` | **保留** | 直接承接原作者的无损文件、三态字段、试写不落盘和导出快照思想；不是为架构炫技。 |
| `oc-render` 统一画布/预览/导出 | **保留** | 原版同一套排版和绘制语义被多个界面消费；SSoT 能避免预览、导出、编辑框各自漂移。 |
| 纯 Rust `tiny-skia`/Fontations/`hayro` 路线 | **保留** | 已有基准足够接近重型 C++ 方案，且减少三端 ABI、打包和磁盘风险；不牺牲原版像素语义。 |
| 原生 `AnimatedValue`、事件流、epoch/lease 防迟到结果 | **保留** | 动效时钟、异步生命周期和会话所有权是行为契约，不是实现细节。 |

### 1.2 局部调整：不改变技术路线，只收紧边界

1. **桥只做适配，不做业务裁决。** `ext/opencard-native` 目前能直接触达四个 crate，方向本身合法；后续新增接口必须是 typed command/projection，不能继续堆 `String` JSON、路径规则和页面分支。序列化/校验/并发策略下沉到 `oc-domain` 或 `oc-workspace`，NSH 方法只负责生命周期和错误映射。
2. **`oc-workspace` 不继续拆成更多微 crate，也不允许长成 God object。** 用现有模块按能力隔离：session/history、resource env、export、grid、richtext、events。只有出现独立编译边界或明确第三方依赖隔离时才新增 crate。
3. **TSX 不得形成第二份可写文档模型。** UI 可以保留局部 selection、focus、动画状态；持久内容、revision、dirty、历史和异步结果归 Rust session 所有。
4. **“像原版”的证据优先级改为：原版源码/状态机 > 原版真实轨迹 > 成对截图/录屏 > 纯代码推测。** 代码通过不代表 UI/UX 通过；headless 只证明逻辑，不证明视觉和动效。
5. **当前文档中的宏大目标降级为路线图，不当作已完成事实。** `FINAL_ARCHITECTURE.md` 里未由当前真机或自动化证据闭合的条目，统一标为 planned/residual，不能在发布说明中写成完成。

### 1.3 明确不做：这些是错误的沉没成本方向

- 不回到 WebView/DOM/CSS 作为视觉真相；不为“方便复刻”重新引入 Monaco、PDFium、Skia C++ 或第二套渲染器。
- 不采用双 HWND、全屏 shader 过渡、全树重渲染、JS 定时器模拟原生时钟等会破坏 NSH 生命周期/像素确定性的方案。
- 不把现有页面按“功能相似”重写一遍。原版已有的按钮顺序、焦点转移、滚动保持、hover/focus/escape、关闭回退、拖放遮罩和动效时序必须逐项复刻。
- 不继续扩展新页面、新设置项或新抽象，直到当前 journey 的行为契约和 native 回归闭合。
- 不以 `check-arch=0` 代替产品验收；它只证明依赖方向、文件预算和禁用项。

## 2. 原作者的设计 DNA 是架构约束

原版 `AGENTS.md`、`docs/架构地图.md`、`docs/UI_RULES.md` 和实现代码共同表明，作者在意的不只是截图。以下只把仓库中可见、可复核的规则继承过来；不把“作者如果改用 Rust/NSH 会怎么写”当证据：

1. **最小、可读、边界锋利。** 小型解析器/几何函数带明确兜底，反对为一次调用造通用框架。
2. **单向依赖和单一所有者。** shell 组合，workspace 持有生命周期，纯核心不反向找 UI；渲染结果只产出一次，多处只读消费。
3. **保存用户意图和原始文件，而不是漂亮的中间对象。** 未知键、键顺序、转义、尾换行、显式 `null` 和继承都属于产品契约。
4. **交互先于实现便利。** hover 试色不进历史，Escape 关闭正确层级，目录点击不误开文件，焦点和滚动不能被异步刷新抢走。
5. **动效有光学目的。** 例如主题背景连续过渡、前景/图标半程硬切，是为了维持可读性；不能用一个“看起来差不多”的 linear transition 替代。
6. **诚实验证。** jsdom/headless 不能证明真实窗口像素、IME、材质、DPI、拖放和帧时序；证据边界必须写出来。

因此，“MIT 公理设计/下三角矩阵”与“按原版品味”不是二选一：下三角矩阵负责**谁能依赖谁**，原版品味负责**每层应该承载什么语义以及何时不能抽象**。违反任一条都不准入主线。

### 2.1 把原作者的代码洁癖转成可检查规则

| 原仓可见规则 | 原仓证据 | NSH 侧对应约束 | 退回条件 |
|---|---|---|---|
| API 自解释而不是靠口头约定 | `docs/UI_RULES.md` §API：props 命名、封闭枚举、默认值与 JSDoc | TSX props 继续表达 OpenCard 语义；不把 JSON 字符串、技术实现名或隐式祖先状态当接口 | 调用方必须猜 prop、状态或返回值的含义 |
| 小组件、薄组合、明确共享边界 | `docs/UI_RULES.md` §组合/文件与命名：区域层数、base/standard/features、无 barrel | TSX 只组合可见结构与局部焦点/selection；抽象必须有两处真实复用或清晰的状态所有权理由 | 为一次调用造框架、泛型配置系统，或把多个页面塞进一个条件分支 |
| 纯核心只做纯事，依赖只向下 | `docs/架构地图.md` §依赖方向/纯层/谁持有 | 保留五 crate DAG；算法、文件 I/O、UI 生命周期分别归 domain/render-host/workspace/shell；只通过窄 typed ports 跨层 | domain 反向找 UI、render 与 host 互相依赖，或 native bridge 判业务 |
| 单一所有权与原始数据保真 | `docs/架构地图.md` §谁持有；原版存储/历史实现 | Rust session/workspace 持久内容与历史；TSX 只留交互瞬态；未改文件不重序列化，unknown field、键序和尾换行保留 | 第二份可写文档 store、预览状态落盘、同一资源多处独立计算 |
| 统一 token 与一致的控件语义 | `docs/UI_RULES.md` §Token/行为/实现约束 | theme token 是视觉真相；同 props 不因祖先上下文变脸；disabled、focus、Escape 与 tooltip 必须有定义 | 裸颜色/时长散落、同控件到处覆盖样式，或只在某页面有特殊行为 |
| 先小而可靠的解析/几何函数，坏输入可诊断 | `docs/架构地图.md` §标杆文件/反面清单 | 继续纯函数与结构化诊断；异常/未知输入走显式 fallback；不用 `eval` 或 `as unknown as` 掩盖类型问题 | 输入错误被吞掉、边界靠调用方重复兜底、抽象把实现藏起来 |
| 测试不能篡改产品契约 | `AGENTS.md` §验证；`docs/UI_RULES.md` §实现约束 | headless 验状态，真实 native 验宿主交互；测试 fixture 只提供数据/端口，不能加产品没有的按钮或改流程来“让测试过” | 测试绿但操作动线已偏离原版，或把未实机验证写成完成 |

**重要边界：**以上是迁移原仓已经明写的习惯，不是要求 NSH 重造 Vue/CSS 的每一条实现细节。要复刻的是清晰 API、单向所有权、语义 token、最小边界和证据诚实；技术载体则坚持已批准的 Rust + NSH。

## 3. 当前状态的事实基线

- 本轮复核起点为 `main` HEAD `802231a`，相对 `origin/main` ahead 87；本轮改动共 7 个文件（2 份审查文档、4 个 PDF 源/测试文件和新拆出的 `PdfPreviewToolbar.tsx`）。此前的 headless/Windows host Shell **22/22** 与下条 **346/346** 是较早基线，不代表本轮 PDF 改动。
- 本轮 PDF 全文件定向集合现为 **7/7**；其中首次适宽、跨行拖选/复制、连续页滚动、搜索跳转、高亮、旋转、打印与另存回调均通过。Windows Desktop E2E `App.e2e.test.tsx` 以 `--target windows --headless --offline --filter "Desktop:"` 复跑 **1/1**（5m51s）通过。`nsh check --offline`、`check-arch`（0 violations）和 `git diff --check` 也通过。E2E 同时记录到 NSH `warn_text_outside_text` 与一个 `mstmc.ttf` 系统字体 malformed warning；前者未定位到具体产品组件，后者不能据日志归因到应用字体。
- NSH `warn_text_outside_text` 出现在 Grid 截图之后：来源代码搜索未能锁到当前产品源组件，不能归因给网格或富文本。原版 gate4 旧日志在隔离 App 启动时也出现同类文案；本轮不猜测修改，后续用带组件上下文/逐段启动的隔离回归定位。
- 本轮 PDF 修改：把初次 zoom 写入从响应式 effect 移到 layout/document-ready 事件；以 `bedRef.measure().pagePosition` 将 page 坐标转换为 PDF bed 坐标，修复嵌套 page 手势的拖选偏移；将工具栏拆出以维持单组件 400 行预算。修改通过 headless/native host E2E，但**尚未做原版与 NSH 成对像素对拍**，不得据测试通过声称视觉零 diff。
- 此前正确排除平台专属 E2E 后，NSH headless 集合为 **346/346**（`artifacts/qa/nsh-headless-20261224.log`）。该基线早于本轮新增的 Shell 用例；把 `App.e2e.test.tsx` 直接混入 headless 会产生“需要真实平台绘制”的环境失败，不能作为产品失败或通过依据。
- Windows development host 的树创建/重命名场景已有 **1/1** 通过；本轮完整 Desktop E2E 也已单独以 `--target windows --headless` 签收 **1/1**。这只验证该测试覆盖的旅程，不代表所有 UI/UX journey 已闭合。
- 协作页已闭合的关键行为：单击普通变更先打开原编辑器再查历史；有历史才进入同一编辑器对比；删除项/目录不打开；勾选不立即写 index；提交时才执行 unstage/stage/commit；活动项目或编辑器改变后丢弃迟到结果。
- 已有真实 Windows 截图：`artifacts/qa/collaboration-path-vs-disk.png`。Linux 证据明确列出仍未闭合的窗口尺寸/CSD、设置 envelope、URI decode、welcome 视觉、clipboard、package 清洗等缺口。
- 2026-12-24 从 Welcome → 新建项目开始逐条补旅程证据。原版 `useApplicationActions.newProject` 与 lifecycle spec 明确要求：有项目时先走带 `create-project` 目的地的关闭协调器；NSH 原先直接切路由，绕过 dirty-session 询问。现已让命令复用既有关闭 owner，并验证取消保留项目、保存失败阻止关闭、确认后进入创建页、返回原页面及无项目直达；定向 UI/controller 测试 **14/14**、Windows native target UI 测试 **2/2**、`nsh check --offline`、`check-arch` **0 violations** 通过。另锁定了目录选择取消和路径预检失败不触发 dirty 询问。该证据没有比较原版成对截图、动画帧或打包应用，不能标记为整个 Welcome journey 完成。
- 启动恢复补上 OpenCardShell Windows-targeted host 回归：持久设置启用 `reopenLastProject` 时，应用启动先激活上次项目并恢复该项目上次活动编辑器；记录的项目无法通过存在性预检，或激活过程失败时，均留在 Welcome，创建入口可继续操作。`nsh test --offline --target windows --headless src/features/shell/shellStartup.test.tsx` **3/3**、`nsh check --offline` 与 `check-arch` **0 violations** 通过。测试用确定性 bridge fixture 注入已持久化状态，证明启动状态转移及编辑器恢复，不证明正式安装包、真实重启持久化或原版成对动画/像素。
- 项目切换顺序对照原版 `useAppProjectLifecycle.activatePreparedProject` 与 `useWorkbenchCloseCoordinator.completeClose`：dirty review 确认后先关闭旧 workspace（sessions 与 project path），再尝试激活目标。NSH 原先在旧 Rust workspace 仍活跃时直接 `activateProject`；目标激活失败时会留下原版已关闭的项目，属于状态转移差异。现已调整为 review 成功后先调用原生 close、清除当前项目 owner，再激活目标；目标失败时保留关闭后的路由/owner 状态。`controller.test.tsx` **15/15**、`project-lifecycle.test.tsx` **3/3**、启动恢复 **3/3**、`nsh check --offline` 与 `check-arch` **0 violations** 通过。此项验证状态/副作用顺序，尚无原版与 NSH 成对 native 轨迹、动画帧或像素验收。
- 项目树生产路径复核发现：原版要求 `dropRule`、`onMove`、外部 drop 与打开会话路径 remap；已有 `WorkspaceExplorer` 虽然实现了这些，但并未被 `WorkbenchShell` 生产路径使用。现已在生产 `Explorer` 接回窄 typed `moveEntry` port、drop 拒绝规则和 session/path remap，并以 Rust `move_project_entry` 作为单一文件写入者；该变更已通过定向 session/native move 测试、`nsh check --offline` 和 `check-arch`，尚未做原版/NSH 成对 native 截图与动效关键帧。

### 3.1 项目树拖放 → 编辑器（行为已实测，视觉待验）

- 原版依据：`useTreeDrag.locate`、`projectEntryDrop.ts`、`useWorkbenchActions.handleProjectMove/handleProjectExternalDrop`、`projectStore.moveEntryTo`。悬停和执行必须指向同一目录；多选逐项处理，同名不覆盖，失败不能中断后续项。
- 已复现并修正：多选首项冲突中断、外部文件落进空目录的父目录、同目录内拖向兄弟文件时被根节点接管。生产树的行接管手势，统一规划去向；拒绝时不高亮合法落点。测量后行或数据已替换则丢弃，切项目后不重放旧队列。
- Windows development host（`hwnd:true`）：`nsh test --target windows --headless --offline src/bridge/explorerDrop.test.tsx` **4/4**。临时项目走真实 Shell 和文件系统，验证预览随移动更新、冲突后继续、拒绝不误移、空目录复制及混合批次生成 `incoming (2).txt`。这是宿主测试驱动输入，不等价于手工从系统文件管理器拖入。
- NSH 定向 **65/65**（含上述四条的 headless 回放）；`nativeFiles.test.ts` 另从本地扩展读回源文件、已有同名文件和副本，核对特殊字符、换行、部分失败与受管目录拒绝。`sessions.test.ts` 核对 dirty 会话身份、相对路径、展开项及保存前后内容。Rust workspace **390/390**，`nsh check --offline` 与 `check-arch`（0 violations）通过。
- 未验证：系统拖放过程中的边缘悬停（NSH enter 事件无坐标）、自动滚动和曲线预览关键帧；没有原版/NSH 同环境成对截图，不作视觉等价结论。

### 3.2 项目树筛选 → 预览 → 清除筛选

- 原版依据：`ShellSidebar.changeListFilter`、`useWorkbenchActions.loadProjectTree`、`projectStructure.isProjectIndexSkippedPath`、`useWorkbenchFileTree.createProjectEntryNode` 和 `nodeFilter.ts`。非空查询才补读，按名称匹配，搜索展开不写回用户展开列表。
- 实测修复两项：未展开的 `cards/sub/leaf.txt` 原先搜不到；搜 `cards` 又因相对路径匹配而错误展开所有后代。现在用 `le?f.txt` 能打开预览，改搜目录名只显示该目录，清空后仍按原展开状态显示。
- 复用项目目录游标和单一缓存；未展开目录由 Rust 后台分页、typed `ProjectIndexPage` 返回。重复查询复用同一任务；刷新、重开、卸载均使旧结果失效。验证跨 256 项分页、目录消失后继续、跳过根目录的 Git 与受管资源路径、保留包目录与嵌套用户目录。
- Rust workspace **391/391**；`App.test.tsx` 与 `src` 全部 headless **362/362**；Windows development host `explorerDrop.test.tsx` **5/5**。首次并发运行出现启动/JS 超时，改为串行复测。筛选长流程实跑 35.1 秒，用例总时限设为 60 秒，未放宽单步断言。未做大项目性能基准或成对视觉验收。

### 3.3 项目树多选 → 复制路径 / 移到回收站 → 关闭会话

- 原版依据：`useWorkbenchFileTree.createProjectEntryNode`、`useWorkbenchActions.handleProjectAction`、`useWorkbenchCloseCoordinator.requestPathChanges` 和 `createWorkbenchPage.performPathTrash`。多选时重命名禁用，确认项显示数量；复制路径按选择顺序逐行写入。管理路径不可写。
- 生产 Shell 原先拿到的是固定单选菜单，删除也绕过 dirty review。现由行在读取时取得选择；刷新只裁掉失效的多选项，不额外打开预览。批量操作先检查整批路径、去重并折叠子项，只询问一次。保存失败不删除；每个根路径移入回收站成功后才释放对应会话、关闭各栏标签、裁剪展开项，失败及未执行项保留。
- Windows `Tree creation:` 抓到两处回归：创建后被旧活动编辑器覆盖选中，重命名刷新早于返回新键时丢失选中。保留当前有效选择和在途改名键后，原断言通过；包含取消改名、只改主文件名、活动编辑器重映射、筛选中新建目录和折叠列表中新建子文件。
- `explorerActions.test.tsx` 对真实临时项目核对菜单、**headless 剪贴板**、复制刷新和部分移动；`explorerTrash.test.ts` 核对失败顺序、双栏和同路径重开隔离。`project-lifecycle.test.tsx` 使用真实 Shell 界面及**测试文件操作端口**，不证明系统回收站或系统剪贴板。未做成对视觉验收。

- 同次串行复测：Rust workspace **391/391**，普通 NSH headless **367/367**，Windows development host `explorerDrop` + `project-lifecycle` **8/8** 及 `Tree creation:` **1/1**；`nsh check --offline`、`check-arch`（0 violations）通过。

### 3.4 项目管理 → 包 → 归档预览、改名与移除

- 原版依据：`useWorkbenchFileTree.ts`、`createWorkbenchPage.ts`、`projectResourceEnvironment.ts`、`OcTree.vue`、`OcTreeRow.vue`、`PackageManagerEditor.vue` 和 `OcAlbum.vue`。包目录图标只展开/收起；按文字打开目录预览。归档单击更新检查器，双击打开对应文件。删除通过菜单二次确认；坏包仍可定位与移除。移除了原版不存在的全局安装按钮和检查器删除入口。
- 原测试按“包”可能点到图标，查到按钮也不代表能按：曾量到相册卡片只有 2 DIP 高。现分别检查热区、卡片宽高/间距、按键、菜单取消、重复与损坏归档。真实临时项目另验重命名保持坐标、同名导入不覆盖、选中及打开路径同步。
- Rust 环境按直属文件建立挂载与只读目录快照，坏包单独记录原因。管理树、相册和清单共享目录，不在 TS 重扫。相册按内容共享封面，检查器借用；独立清单持有自己的 lease。SVG 复用 Rust 画笔，逐张解码，卸载回收已挂载与迟到的帧。选择文件前捕获项目身份，同路径重开后不复制也不提示成功。读取失败走原版 `OC-E3016`。
- 该阶段 Rust workspace **392/392**、普通 headless **375/375**。补上目录选择器身份和通知后，包/文件/通知定向 **10/10**。Windows 四文件首轮 **19/20**，多选冲突场景超出 30 秒，未改断言或时限，单跑 **1/1**（22.8 秒），四文件串行复跑 **20/20**（该场景 22.7 秒）；另跑 `Tree creation:` 和 `Explorer geometry:` 各 **1/1**。开发宿主不等价于正式安装包与系统选择器、拖放、回收站；封面挂载不是像素签收。保留系统字体、View 文本和 NSH diff controller 警告记录。

### 3.5 Windows 浅色教程：初始文档静态对拍（未通过）

1. Windows 150%，执行 `nsh test --offline --target windows --headless --filter "Explorer geometry:" App.e2e.test.tsx`。1440×900 DIP、无附加资源包、关闭动效、未点选图层。
2. 执行 `python tools/windows_qa.py artifacts/qa --explorer-reference artifacts/parity/win11/orig-initial.png`。只读原版证据来自 `scenes.txt` 的 `png initial`（原版 UI + 模拟 IPC）；不是之后点击“数字”的 `png designer`。工具检查 DOM 元数据和 2160×1350 物理网格，不缩放/平移/遮罩，任一 RGB 差异返回 1。相同 PNG 对照返回 0，选中图层的参考被拒绝。
3. 五组侧栏几何通过。原来树行把未指定的 labelFont 写成 undefined，覆盖主题字体栈。按原版只在确实指定时覆盖，文件名墨迹右边界回到原版的 x=339（不含该列），文件区差异从 3097 降到 2712，侧栏从 10147 降到 **9762/565020**。整帧仍有 **1179577/2916000** 个 RGB 像素不同，含中文笔画、设计器两侧面板、图标、动作和缩放等。分区有包含关系，不累加；差异数量不是完成率。未验证原版真实 IPC、动效关键帧和跨平台观感。

### 3.6 树焦点与选择

- 对照 `OcTree.vue:429–439,545–593`。先用 headless 复现三项失败：按半露出的行把滚动位置拉回行首；普通树 End 后没有露出焦点行；Ctrl+Space 未追加选择。现将指针聚焦、键盘揭示和主动选择揭示分开，保留虚拟行挂载后的焦点请求。Shift 选范围、Ctrl 切换、组合键追加范围；导航本身不做选择。
- Windows 开发宿主测试驱动会在按下前主动滚动视口最外侧 10%，原先的点击位置不能用于证明产品行为。改用 88 DIP 视口、行顶 -4、按下点 +10，确认按下不移动、键盘走下再走上时行顶回到 0。普通树检查实际裁切和像素边界，而不是只查节点存在。
- 定向 headless **15/15**、Windows 树控件 **7/7**、Windows `Tree creation:` **1/1**，类型与架构检查通过。未在 macOS 验证 Command/Control，也未用实际系统 IME 和无障碍输入验收。

### 3.7 树内拖动、多选与收线（行为分项通过，成对像素未通过）

**原版依据。** `OcTreeRow.vue:21–47` 区分行与交互区；`useTreeDrag.ts:73–215` 规定阈值、贴边滚动、按下坐标与落点规则；
`OcTreeDragPreview.vue` 定义虚线、箭头、卡片与说明的呈现；`OpenCardShell.vue:199` 是全局开关；
`OcTree.commands.spec.ts:354–494` 覆盖取消、异树同键、回收和规则重定向。

**复现和修复。** 两树甚至共用一份投影时，旧版会把移动交给另一棵树。第一轮只隔离键，拖到树外仍丢卡片，
在 160 DIP 视口的 y=140 停留 1400 ms 仍指向 Row 4。NSH 内置 DnD 的贴边区为 16 DIP，
原版按行高（此处 28 DIP，节点间距另计）线性加速。改用 NSH 原生指针事件、Scroll 和 Overlay，
树只管理自己的手势和规则结果，合法松手才发送 move；不再并用内置拖放滚动。外部文件仍走原生文件事件。

- 从多选的第二行 Pressed 按下，4 DIP 开始拖，半行前只显卡片。跨树、Escape、筛掉源行、拒绝落点均不移动；
  交互图标不能启动拖放；下一次点击不受 50 ms 猜测窗口影响。规则仅在落点变化时求值，支持重定向。
- 虚拟化超出预渲染范围仍保留按下行，滚动后重新定位，曲线起点限制在视口。全局提示开关不影响卡片和拒绝逻辑。
  收线使用原版二次曲线与三次缓出，成功保持箭头，拒绝时卡片退回；减弱动效直接结束。
- 串行回归 `j-scm0js`：Rust **392/392**，普通 headless **393/393**，Windows 开发宿主五文件 **29/29**，
  Tree motion / Tree creation / Explorer geometry 各 **1/1**。补齐原版箭头描边和夹具底色后，
  `j-6dejk1` 定向 headless **21/21**、Windows 树 **9/9**、Windows 动效 **1/1**；增加时钟观测后动效再次通过。
  `nsh check` 和 `check-arch` 通过。既有字体、View 字符串、FeedbackDialog 和 NSH diff signal 警告未在此项处理。

**成对实测。** 只读原版 `f5b7b65f` 的 Vue 组件、App 全局 reset、原主题与 NSH TreeTestApp 同一数据，
Windows 500×480 DIP、150%，从 (250,103) 拖到 (380,167) 的 Blocked 行。原版由 Edge 驱动，不是 Tauri 整机；
NSH 为 Windows 开发宿主。原版工具依赖原仓现有 Vite/Vue 和可由 Node 解析的 playwright-core（可设 NODE_PATH），
仅在内存构建，不给 NSH 应用添加前端依赖。

```sh
node tools/tree_drag_reference.mjs ../main/opencard-app
nsh test --offline --target windows --headless --filter 'Tree motion:' App.e2e.test.tsx
python tools/windows_qa.py artifacts/qa --tree-drag
```

Windows 测试代理不支持 dragAndHold。成对捕获都在冻结时钟下完成拖动和松手，再推进 110 ms；
额外保留原版等待 208 ms 的 held 序列，不混入冻结对照。首次测得 +110 ms 前最后一帧分别为 96 / 100 ms，
现让 Playwright 在下一帧前 4 ms 开始，实测两端最后一帧均为 +100 ms，未改产品速度、时间函数或图像。
原版卡片左上从 (392,179) 到 (291.80,125.39)，NSH 从 (392,179.33) 到 (292,126)。
全帧 750×720，松手 **13870/540000**、+110 ms **12971/540000** 个 RGB 像素不同，
严格比较返回 1，未平移、裁切或遮罩。相同 PNG 对照返回 0，换入错误 held 帧会因 SHA 不一致被拒绝。
§3.5 的教程截图哈希与差异数复测不变。

**未闭合。** 文字栅格、行边缘、阴影及曲线仍需分区比对；冻结轨迹不证明真实按住时的提示淡入与虚线相位。
窗口失焦、遮挡/布局变化时的命中、系统文件管理器实际拖入、触屏及 macOS/Linux 尚未按此轨迹实测。

### 3.8 教程 → 卡牌树 → 表格 → 保存重开（Windows 分项实测，未通过视觉验收）

**原版依据。** `f5b7b65` 的 `CardDesignEditor.vue:121–193,846–912,1454–1463`、
`useCdeInstanceOps.ts:94–244,254–456`、`CardDataTable.vue:386–392`、
`useCdeTreeOps.ts:82–130,212–305`、`cdeBlockActions.ts`、`cdeDisplayName.ts`、`cdeInstanceInheritance.ts`。
卡牌树表达母版、实例及继承来源；点来源是跳转，拖进卡牌是继承，拖到行间是排序。名称显示解析后的字典，
树和表格改名均编辑原文。打印排除与工作簿列选择是两种不同的状态。

**已观察。** 用 Windows 原生开发宿主、临时项目、浅色、减弱动效、无附加图标包，从欢迎页创建新手教程并结束引导：

1. 点母版图标折叠/展开，选红色 3，F2 显示 `{{dictionary:color.red}} 3`，Esc 取消。复制、删除后选择红色 7；
   撤销删除后新建，得到新卡牌 10。两棵树不引入常驻 Tab 停靠行，显式指针/方向键聚焦的行在失焦时撤销临时焦点资格。
2. 红色 3 拖入红色 7，点新增继承行回到红色 3；撤销、红色 7 拖到母版最前、撤销，验证先后次序。
3. 选红色 3，↓、Shift+Enter 多选，单击行尾切换两张牌的导出标记；撤销再批量复制，一次撤销移除两张副本，
   重做不让已失效的选择复活。修复选中行在按下和松开之间因 hover/focus 重建按钮吞掉第一次点击的问题。
4. 批量删除后选黄色 1，撤销恢复两张；再排除两张、Ctrl+S、Ctrl+W、从项目树重开，标记仍在，编辑器不脏。
   首次挂载前侧栏曾读取不到延迟创建的 Session；现在注册表变化后会让订阅者重新取得实际 owner 的状态。
5. 多选切换到表格，列改名保留原文，Esc 不写入；从一列触发复制，返回设计页有两个副本。

**文件门。** `grid/instances.rs` 在同一个 Session 上生成逆序 Source/Splice，一次批量操作对应一个历史项。
复制按选择顺序插到最靠后的源卡之后，移动按文档顺序；删除同时清理继承及已有工作簿 ID 列表。
排除写入字符串 `"true"`，取消删除该成员。工作区和桥接测试覆盖过期 revision、重复 ID、循环继承原子拒绝、
可见/打包标记、未知字段、指数数字及 Unicode 转义。`sessions.test.ts` 用临时文件逐次核对：保存前原文不动，
保存只新增两个排除字段，撤销后再保存恢复原文及 CRLF。该用例不代表所有格式、图层操作和文件保存路径均已验证。

**复测命令与证据。** `nsh test --offline --target windows --headless --filter 'Designer cards:' App.e2e.test.tsx`；
截图 `artifacts/qa/designer-card-{create,inherit,export}.png`。右键继承菜单测到 NSH MenuItem 子菜单回调和过滤，
未实际驱动系统弹出菜单。仍需对原版整机复放、IME、组合生成、复杂图层操作、失焦/中断、跨项目恢复及其他平台分别验证。

**静态对照。** 复用 §3.5 同一个原版 Vue + 模拟 IPC 初始帧（非完整 Tauri 文件链），不使用已选中数字图层的帧。
树面板变更后 `explorer-tutorial-light.png` SHA-256 为 `7c3246dc9805fb86b1ea38e3efcc8da1436be16cc70be805a2f2c19872ca1deb`。
原始全帧差异由 1179577 降至 **1004019/2916000**，其中 673807 个像素的最大通道差为 1，仍全部计入。
按原版框测得卡牌树 248559、预览 51694、结构树 250568、属性 232406；分区仅定位，不加总为进度。
玻璃底色、预览框、属性区（文档/版本/卡面）、数字位置与字形、标尺和缩放仍有差异。§3.7 拖动两帧复测差异数不变。

### 3.9 设计器预览背景与视口导航（headless 数学/控件回归通过，原生完整旅程未通过）

**原版依据。** `src/features/card-designer/cdePreviewBackground.ts` 定义棋盘格 → 白 → 黑循环；按钮图标表示当前背景，辅助标签表示下一背景。状态属于编辑器视图，不进入文档历史。
`CardDesignEditor.vue:137–159,455–456,1972–2045` 与 `useCdeViewportController.ts:43–138,162–185,246–310` 定义玻璃卡片、毫米键盘步长、覆盖率阈值、拖动及滚轮行为。棋盘格取主题 fg-default 14%、周期 16 DIP。

**本次改动。** `CdePreview` 现在实现完整三态循环并将背景放在对应文档 Session 的 view 状态中；视口小图采用原版棋盘格和主题间距。预览框按整个主视口映射，不扣浮动工具栏，卡面覆盖率小于 70% 才显示；方向键移动 10 mm、Shift 40 mm，滚轮沿卡面范围锚定并复用主舞台缩放入口。尺寸/锚点用纯数学函数测试，状态切换和切换到表格再返回用控件测试。

**验证。** `nsh check --offline`、`target/debug/check-arch.exe .`、`git diff --check` 通过；`CardDesignEditor.test.tsx` 与 `stageCamera.test.ts` 共 15/15 通过。Windows Explorer 初始教程原生旅程 1/1 通过。首屏截图 `artifacts/qa/explorer-tutorial-light.png` SHA-256 `d9dd47cb07d505487114480e8c54dc66ef4db105a5b72c330ed573f65441aef6`；与 §3.5 同设置原版帧比较，差异 **983073/2916000**，其中 691648 个最大通道差为 1；预览区域 36822/254520。比较器按差异返回非零，因此不是视觉验收通过。该初始教程画面不包含可见的卡牌设计器导航框，不能据此宣称原生框动效、焦点、键盘和拖动旅程通过。

**待验。** 需在原生窗口实际执行背景三态、切换表格往返、视口覆盖率越过 70%、焦点/方向键、拖动中断和滚轮锚点成对旅程；再在相同状态下与原版录制对拍。此前原版逐帧/动效证据和本次原生导航框截图都尚未取得，保留为未验证项。

### 3.10 新建项目 → 激活失败回退（headless 状态回归通过，原生旅程未验）

原版 `createCreateProjectPage.ts:33–36,45–58` 将创建成功后的激活结果作为 `boolean` 返回；若项目激活失败，创建动作仍是失败，不能把表单收尾或完成教程。NSH 原先把 `onCreated` 定义成只通知的 `void` 回调，Shell 的项目激活失败会被创建表单误判为成功。

现将 `openProject()` 的激活结果返回给调用者，再由 `ShellDialogs` 将成功/失败交给创建表单；失败时不完成创建教程、不打开模板入口、不启动蓝图教程，表单保留。`project-templates.test.tsx` 覆盖模板主机创建已成功但回调激活失败的表单行为；`controller.test.tsx` 覆盖切换激活失败返回 `false`。定向创建项目测试 **9/9**、controller **15/15**、`nsh check --offline` 通过。

上述是 headless 状态与回调契约证据；未证明真实项目文件创建/真实 bridge 激活失败的 native 行为，也未取得原版与 NSH 的成对路由动画、焦点轨迹或像素对照。失败后保留在创建表单可让用户调整输入继续操作，但已落盘项目的专用“重试激活”入口仍未实现；该恢复路径继续列为残余项。

## 4. UI/UX 契约：从“页面”改成“旅程”验收

每一项必须有四个字段：**起点、动作轨迹、可见/可操作结果、回归证据**。只做静态截图不算完成；只做 headless 不算视觉完成。

| 旅程 | 必须锁死的行为 | 第一证据 |
|---|---|---|
| Welcome → 新建/打开项目 | 欢迎背景进出场、按钮顺序、焦点初始点、菜单项随页面变化、打开失败回退 | 原版/NSH 成对 native 轨迹 + 截图 |
| 项目树 → 编辑器 | 单击/双击语义、目录只展开、文件夹动作、隐藏目录、重名显示、滚动保持、Enter/Space、重命名焦点 | 真实窗口输入回放 + tree 状态测试 |
| 编辑器 → 保存/关闭/恢复 | dirty 标记、保存后 tab/树同步、关闭 dirty 询问、关闭后回到正确编辑器、外部文件回声不重复写 | native 流程测试 + 文件字节 diff |
| designer | 选中、拖拽、旋转、吸附、框选、复制/粘贴、翻面、缩放锚点、IME、Undo/Redo | 原版轨迹复放 + 关键帧/像素对照 |
| settings | 分组顺序、标题动作、控件热区、语言/主题/材质/动效、Escape/返回、定位脉冲、重启后持久化 | 状态矩阵 + native 截图/输入回放 |
| grid/registry | 单横向滚动、冻结列、行高、编辑提交、筛选、导入/导出、错误焦点、公式保留 | 扫描线/几何测试 + native 长流程 |
| export | 导出前冻结 committed state；预览/翻面/主题不污染批次；取消、失败、另存、打印和回到原页面 | 文件哈希/像素 diff + native 流程 |
| collaboration/Git | 文件树、最近提交与磁盘对比、stage/commit、分支/冲突、关闭租约、迟到结果 | 当前 native 测试 + Git fixture |
| PDF/code/font/markdown/ocstate | 打开、搜索、滚动、另存、打印、字体修复副本、代码 diff、外部 fallback、实体 root 判定 | 各 editor native fixture |
| 全局输入与浮层 | tooltip 锚点、hover/focus 延迟、Escape 层级、拖放遮罩、窗口拖动、快捷键修饰符和 IME 消费 | 原版轨迹逐项重放 |

### 4.1 统一验收门槛

- **行为门**：同一输入序列产生同一状态转移和副作用；不是“最后画面一样”。
- **视觉门**：同一 OS、窗口尺寸、DPI、主题、字体与 fixture 下成对捕获原版和 NSH 的稳态及动效关键帧；像素 diff/半透明叠图用于找问题，不把跨栅格器的全图 `0` 作为脱离肉眼与几何证据的唯一判据。确定性几何、颜色、层级和图标应追求 `0 diff`；任何可见偏差都不通过。仅对不可避免且经复核不可感知的抗锯齿/系统材质采样差异登记例外，不能拿例外豁免布局、语义或动效时序。
- **动效门**：相同输入触发相同状态顺序、方向、缓动、时长和中断/反向规则；按动画 elapsed time 对齐关键帧。允许宿主帧率与计算速度不同，不允许把状态机或动线改成“结果差不多”。
- **文件门**：源文件未修改时字节级不变；修改时只改预期区间；未知字段/尾换行/索引副作用保留。
- **生命周期门**：切页、切项目、关闭、取消、重开后，迟到异步结果不能写入新 owner；每个 lease 只释放一次。
- **证据门**：每个结论标注 `observed`、`inferred` 或 `unverified`；未在真实应用看到的内容不得写“完成”。

**每个旅程的最小对照记录：**原版源码入口/测试、初态、输入序列（含焦点/鼠标/键盘/等待）、逐步状态与副作用、关键帧时间点、成对截图/录屏、结果与未闭合点。源码确定设计意图；原版运行轨迹确认实际行为；截图只证明视觉状态，不替代行为证据。

## 5. 抛弃与保留的沉没成本清单

### 立即保留

Rust 五 crate DAG、无损 Source/Splice、Session/History、纯 Rust render、原生 bridge、真实 native fixture、`check-arch` 与 zero-WebView 守卫。这些是可重建且已经产生验证资产的底座。

### 暂停并以原版重验

所有仅凭“功能存在”而未逐条对齐原版动线的 shell/settings/designer/grid/export 页面；所有 headless shim 里为了测试方便添加、但真实产品没有的按钮/快捷入口；任何与原版菜单、文件夹动作、焦点、滚动、transition、tooltip、窗口热区不同的实现。

### 可以丢弃

不能被原版源码或真实轨迹证明的视觉猜测、重复的模拟状态、第二份可写文档 store、独立 diff tab 近似物、把多个页面塞进一个万能组件的条件分支，以及仅为通过截图而改变业务状态的测试桩。

## 6. 继续顺序（Go/No-Go）

1. **收口资产与契约（审查完成，映射继续）**：架构骨架与代码洁癖准入规则已落在本文件第 1–3 节；按 journey 的原版源码/测试 → 轨迹 → NSH 当前实现/证据映射仍需逐条建立。冻结未有映射的新功能和视觉“顺手优化”。
2. **Shell/Welcome → 项目生命周期（当前）**：已从 Welcome → 新建项目的 dirty-close 分支开工，仍需覆盖打开/失败回退、创建取消/成功、项目树和编辑器开关/恢复。它是所有后续页面的共享入口；先让原版与 NSH 对同一输入序列给出同一转移和副作用，再核关键帧。
3. **全局交互底座 → Settings**：窗口/CSD、菜单、焦点、快捷键/IME、tooltip、Escape、拖放与关闭层级；随后按原版设置分组与行契约重放，不新增设置语义。
4. **Designer → Grid/Registry**：以状态机和输入回放为先，再连接已有 Rust render/grid；先修手势、焦点、滚动、提交和 Undo/Redo，不先做孤立像素微调。
5. **编辑器 / Export / Collaboration**：按旅程接通保存、关闭、另存、打印、导出冻结、外部 fallback、Git 历史和提交生命周期。已有协作实现按原版轨迹审查，不因“最近做过”自动优先，也不整块重写。
6. **全量核销与三端终验**：逐条核销原版行为清册；Windows native 先闭合，再 Linux X11/Wayland，最后 macOS。跨平台差异单独记账，不能用某一端的通过替代另外两端。

每一步的 No-Go 条件：缺少原版来源或 owner、行为轨迹与原版不一致、真实窗口未验证却声称完成、测试为适配实现而改写契约、或架构依赖方向被破坏。**提速手段是复用证据/测试 fixture、缩小每次改动和验证范围、一次只闭合一条旅程；不是减少比较、测试或平台覆盖。**

## 7. Cargo 磁盘回收的护栏

Cargo 加速/回收是基础设施优化，不改变产品架构。先保留主缓存和唯一可复现证据，只处理可重建产物：旧 worktree 的 `target`、`.targets/6a3` 等。任何 `cargo-sweep`/`sccache`/共享 target 方案必须先做小基准（冷编译时间、增量编译时间、峰值磁盘、并发冲突），再决定是否启用；没有基准不把“可能更快”写成结论。

## 8. Welcome → 打开项目（当前行为契约）

### 原版来源

- `main/opencard-app/src/features/shell/composables/useApplicationActions.ts`：统一入口把 `adaptProjectBeforeOpen` 接入项目生命周期。
- `main/opencard-app/src/features/shell/composables/useAppProjectLifecycle.ts`：先完成当前项目关闭/未保存确认，再准备目标项目，最后设置活动项目、记录最近项目并打开可选入口文件。
- `main/opencard-app/src/features/shell/services/projectAdaptationFlow.ts` 与 `projectAdaptationFlow.spec.ts`：项目结构检查、用户确认、Git 回滚点、迁移、结果提示与失败恢复。
- `main/opencard-app/src/features/workspace/services/projectAdaptationScripts.ts`：唯一拥有历史结构转换规则的脚本表；当前有 custom block collections 和 icon set folders 两步。

### NSH 当前事实

- `ext/opencard-native/src/workspace_bridge.rs::inspect_project_adaptation` 只读计算计划；该方法没有迁移副作用。
- `src/features/shell/controller.ts::activate` 不调用适配检查或迁移；通过 dirty review 后直接关闭旧项目并调用 `bridge.openProject`。
- `src/bridge/nativeAppBridge.ts` 没有提供 `settings.onAdaptProject`，所以版本控制设置页的适配动作不可用。
- `oc-host::Git2Service` 已有仓库初始化、全量暂存、提交和 hard reset 能力；`oc-workspace` 是业务编排的合适既有层。适配规则不能下沉成 native bridge 的页面分支。

### 必须保持的顺序与分支

| 条件/输入 | 必须观察到的结果 |
|---|---|
| 普通目录、无旧项目结构、当前版本项目 | 不询问、不改文件，继续原项目打开顺序 |
| 待迁移项目，用户拒绝 | 不写 Git、不执行脚本；继续打开项目 |
| 待迁移项目，用户接受 | 先保存可恢复快照，再按版本顺序执行迁移，提交结果，之后才能激活项目 |
| 缺版本或未知旧版本 | 使用原版 force-confirm 语义；只跑有定义且幂等的迁移脚本 |
| 目标版本高于当前应用 | 不提供降级迁移入口 |
| Git 快照/迁移失败 | 尽力恢复快照，报告错误，阻止本次项目激活；绝不打开半迁移项目 |
| 切项目时 dirty review 取消 | 不检查/迁移目标、不关闭当前项目、不改变 owner |
| 从设置页手动适配当前项目 | 强制询问，复用同一编排与恢复逻辑；完成后刷新项目视图 |

### 实现边界与验收

适配脚本及顺序归 `oc-workspace`；文件与 Git 原语由 `oc-host` 提供；native bridge 仅暴露 typed 调用并映射错误；TSX 只显示确认和反馈。先用原版 spec 中的拒绝、创建快照、迁移脚本选择、失败恢复用例锁住副作用序列，再接到 Welcome/recent/external-open 和设置页所有入口。验收分开记录逻辑测试、Windows native 真实旅程、原版成对视觉/动效检查；任何一层的通过都不能代替另外两层。

