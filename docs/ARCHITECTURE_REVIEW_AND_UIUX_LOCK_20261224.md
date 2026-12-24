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

原版 `AGENTS.md`、`docs/架构地图.md`、`docs/UI_RULES.md` 和实现代码共同表明，作者在意的不只是截图：

1. **最小、可读、边界锋利。** 小型解析器/几何函数带明确兜底，反对为一次调用造通用框架。
2. **单向依赖和单一所有者。** shell 组合，workspace 持有生命周期，纯核心不反向找 UI；渲染结果只产出一次，多处只读消费。
3. **保存用户意图和原始文件，而不是漂亮的中间对象。** 未知键、键顺序、转义、尾换行、显式 `null` 和继承都属于产品契约。
4. **交互先于实现便利。** hover 试色不进历史，Escape 关闭正确层级，目录点击不误开文件，焦点和滚动不能被异步刷新抢走。
5. **动效有光学目的。** 例如主题背景连续过渡、前景/图标半程硬切，是为了维持可读性；不能用一个“看起来差不多”的 linear transition 替代。
6. **诚实验证。** jsdom/headless 不能证明真实窗口像素、IME、材质、DPI、拖放和帧时序；证据边界必须写出来。

因此，“MIT 公理设计/下三角矩阵”与“按原版品味”不是二选一：下三角矩阵负责**谁能依赖谁**，原版品味负责**每层应该承载什么语义以及何时不能抽象**。违反任一条都不准入主线。

## 3. 当前状态的事实基线

- 本轮更新后 `opencard-nsh` 为 `main`，HEAD `d6dbf9d`，相对 `origin/main` ahead 86；工作树干净（测试日志在被忽略的 `artifacts/qa/` 下）。
- 本轮 Shell 回归：`nsh check --offline`、`check-arch` 0 violations、`git diff --check` 通过；headless 与 Windows development host 各 **22/22**。这一批验证了侧栏收起时保留筛选、跨 Welcome/Workbench 保留筛选及项目入口可用性；没有新截图对拍，因此不据此声称视觉或中间帧动效已达零 diff。
- 此前正确排除平台专属 E2E 后，NSH headless 集合为 **346/346**（`artifacts/qa/nsh-headless-20261224.log`）。该基线早于本轮新增的 Shell 用例；把 `App.e2e.test.tsx` 直接混入 headless 会产生“需要真实平台绘制”的环境失败，不能作为产品失败或通过依据。
- Windows development host 的树创建/重命名场景已复测 **1/1** 通过；完整 E2E 仍须以 `--target windows --headless` 单独签收。
- 协作页已闭合的关键行为：单击普通变更先打开原编辑器再查历史；有历史才进入同一编辑器对比；删除项/目录不打开；勾选不立即写 index；提交时才执行 unstage/stage/commit；活动项目或编辑器改变后丢弃迟到结果。
- 已有真实 Windows 截图：`artifacts/qa/collaboration-path-vs-disk.png`。Linux 证据明确列出仍未闭合的窗口尺寸/CSD、设置 envelope、URI decode、welcome 视觉、clipboard、package 清洗等缺口。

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
- **视觉门**：相同窗口尺寸/DPI/主题/数据，关键帧和稳态像素 diff 达到项目阈值；允许性能差异，不允许颜色、几何、层级和动效时序差异。
- **文件门**：源文件未修改时字节级不变；修改时只改预期区间；未知字段/尾换行/索引副作用保留。
- **生命周期门**：切页、切项目、关闭、取消、重开后，迟到异步结果不能写入新 owner；每个 lease 只释放一次。
- **证据门**：每个结论标注 `observed`、`inferred` 或 `unverified`；未在真实应用看到的内容不得写“完成”。

## 5. 抛弃与保留的沉没成本清单

### 立即保留

Rust 五 crate DAG、无损 Source/Splice、Session/History、纯 Rust render、原生 bridge、真实 native fixture、`check-arch` 与 zero-WebView 守卫。这些是可重建且已经产生验证资产的底座。

### 暂停并以原版重验

所有仅凭“功能存在”而未逐条对齐原版动线的 shell/settings/designer/grid/export 页面；所有 headless shim 里为了测试方便添加、但真实产品没有的按钮/快捷入口；任何与原版菜单、文件夹动作、焦点、滚动、transition、tooltip、窗口热区不同的实现。

### 可以丢弃

不能被原版源码或真实轨迹证明的视觉猜测、重复的模拟状态、第二份可写文档 store、独立 diff tab 近似物、把多个页面塞进一个万能组件的条件分支，以及仅为通过截图而改变业务状态的测试桩。

## 6. 继续顺序（Go/No-Go）

1. **审查收口（当前）**：保留本文件；给每个现有 feature 标注 owner、状态机、真实证据和缺口。没有 owner/证据的项不得继续扩写。
2. **协作页收口**：完成当前工作树的类型/API残余检查，补 workbench 切换、提交后消失、新文件无历史三个 native 场景；只提交可验证的小批次。
3. **Shell/Welcome**：先锁窗口/CSD、菜单、树、焦点、拖放、Escape 和欢迎过渡；这是所有后续页面共享的动线基座。
4. **Settings**：按原版分组和行契约逐项重放，先行为后像素；不新增设置语义。
5. **Designer/Grid**：先 interaction state machine，再接已有 Rust render/grid；不先做视觉微调。
6. **Editor/Export/PDF/Git**：逐旅程接通保存、关闭、另存、打印、导出冻结和外部 fallback。
7. **三端终验**：Windows native 先闭合，再 Linux X11/Wayland，最后 macOS；逐端记录已验证和未验证，不以某一端替代另外两端。

每一步的 No-Go 条件：出现第二份真相、行为轨迹与原版不一致、真实窗口未验证却声称完成、或测试为了适配实现而改写契约。

## 7. Cargo 磁盘回收的护栏

Cargo 加速/回收是基础设施优化，不改变产品架构。先保留主缓存和唯一可复现证据，只处理可重建产物：旧 worktree 的 `target`、`.targets/6a3` 等。任何 `cargo-sweep`/`sccache`/共享 target 方案必须先做小基准（冷编译时间、增量编译时间、峰值磁盘、并发冲突），再决定是否启用；没有基准不把“可能更快”写成结论。

