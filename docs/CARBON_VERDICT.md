# OpenCard → NSH Mixed 独立盲评终审裁决书（CARBON_VERDICT）

> **裁判身份**：独立终局架构师 & 盲评竞技场主审（Blind Arena Judge）
> **审计基线**：OpenCard `main`（`f5b7b65f`，只读于 [D:/opencard/main](file:///D:/opencard/main)）· NSH 上游源码（`aa5e0f5` 只读参考树 [D:/opencard/research/nsh-ecosystem/nsh](file:///D:/opencard/research/nsh-ecosystem/nsh) 及实测锁定 CLI/crate `0.10.0 nightly d596c3c5da798b9abec6438bd854fea1f6b0d08e`）· 实机证据集 Gates 1–5 & Spikes 1–3（Windows 11 Build 26300, 150% DPI, 240 Hz, Rust 1.97.1 MSVC）
> **评审原则**：零先入偏见、零二手盲信。一切论断均以第一手源码行号与真机像素/时序证据为准绳。

---

## 一、原作者（Yigu Wang / Mihua）工程品味与架构 DNA 一手提炼

在评估任何候选方案前，直接通读 [D:/opencard/main](file:///D:/opencard/main) 核心文件，可以极其清晰地剥离出**「浏览器宿主迫使作者做出的历史妥协」**与**「刻在原作者骨子里的工程洁癖与审美执念」**。任何试图讨好原作者的架构，如果没看懂这两者的界线，要么会机械照搬浏览器的补丁，要么会堆出令他反感的企业级重型胶水。

### 1.1 原作者写在代码里的六条核心基因

1. **「最小代码量 + 一屏读完的确定性外科手术小轮子」**
   - [AGENTS.md](file:///D:/opencard/main/AGENTS.md#L2) 开篇明义：**“倾向于用最小的代码量实现模块和功能”**；[架构地图.md](file:///D:/opencard/main/docs/架构地图.md#L14-L16) 规定新文件 ≤ 600 非空非注释行、单行 ≤ 140 字符；[UI_RULES.md](file:///D:/opencard/main/docs/UI_RULES.md#L10-L40) 规定组件 ≤ 400 行、base props ≤ 12、standard props ≤ 18。
   - 每当问题边界清晰且现成三方库过重或语义不合时，作者从不引入巨型黑盒，而是亲手写出无异常、带精确兜底的短小内核：
     - [matrix2d.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/geometry/matrix2d.ts#L1-L60)（60 行）：纯 6 元组仿射矩阵，奇异矩阵（`|det| < 1e-12`）退回单位阵防止 `NaN` 扩散至命中测试。
     - [lengthMath.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/geometry/lengthMath.ts#L1-L117)（117 行）：手写递归下降求值 `mm/cm/in/pt/%` 与 `calc(...)` 四则运算，零 `eval`，除零或语法错误安静回退 `fallback`。
     - [cardMarkupLexer.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/markup/cardMarkupLexer.ts#L1-L127)（127 行）：手写 LL(2) 词法器，`{{expr}}` 最高优先级，特判裸 `@br` 分隔符以防误吞邮箱 `admin@br.com`，坏输入只产带偏移的诊断，绝不抛异常崩溃。
     - [imagePdf.ts](file:///D:/opencard/main/opencard-app/src/features/exporting/imagePdf.ts#L1-L62)（62 行）：零依赖 PDF 1.4 写入器，每页仅 3 个对象（`Page` / `Contents` / `/DCTDecode` 图像流），JPEG 原样嵌入零重编码。
     - [slotFrames.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/slotFrames.ts#L1-L24)（24 行）：所有槽位与裁切反色虚线合并进同一个 `beginPath()` 后用 `difference` 一次描出——注释一针见血：*“分开描的话，重叠的线会反色两次又变回原样。”*
     - [resourceAdapters.ts](file:///D:/opencard/main/opencard-app/src/features/workspace/services/resourceAdapters.ts#L1-L88)（88 行）：将单文件与多目录 `.opencard/icons/<series>/icon-set.json` 统一抽象为“编辑器只打开一个文本地址”，撤销与脏状态彻底无视底层是几个文件。
     - [trueTypeFontRepair.ts](file:///D:/opencard/main/opencard-app/src/features/workspace/services/trueTypeFontRepair.ts#L1-L255)（255 行）：徒手拆解 `.ttc`、按 `min(maxp, loca - 1)` 裁齐损坏表、重建 Format 12 `cmap` 并重算 `0xb1b0afba` `head` 校验和。

2. **「严格单向依赖 DAG + 尚未完成的纯核终极理想」**
   - [架构地图.md](file:///D:/opencard/main/docs/架构地图.md#L5-L20) 定义了严苛的向下依赖铁律：`shell / card-designer / editors → workspace → card-rendering (纯核心) → entities`，并诚实写下了原作者在 TS 时代**尚未达成的终极目标**（第 18–19 行）：
     > *“目标状态（尚未达成，见基线里的 `rendering-below-workspace`）：`card-rendering` 不 import `workspace`；资源能力由 `workspace` 实现 `RenderResourcePort` 后注入。”*
   - 对照 [architecture-baseline.json](file:///D:/opencard/main/opencard-app/scripts/architecture-baseline.json#L1-L85)，原仓仍背负 **38 条方向违规**（22 条 `rendering-below-workspace`、10 条 `shared-below-features`、5 条 `entities-are-domain-only`、1 条 `workspace-below-shell`）、**24 个循环依赖文件**，以及 [CardViewport.vue](file:///D:/opencard/main/opencard-app/src/features/card-rendering/components/CardViewport.vue)（2,919 行）与 [CardDesignEditor.vue](file:///D:/opencard/main/opencard-app/src/features/card-designer/CardDesignEditor.vue)（1,847 行）两座历史巨石。
   - **架构启示**：如果新架构能在 Rust Cargo Workspace 层面**利用编译器物理消灭全部 38 条违规与 24 个环**，真正兑现 `RenderResourcePort` 单向注入，并将两座巨石拆回 ≤ 400/600 行预算内，原作者一眼就会认出这是他架构理想的完美终局。

3. **「保存意图而非求值结果，尊重协作方的 Git Diff」**
   - [instance.ts](file:///D:/opencard/main/opencard-app/src/entities/card/instance.ts#L13-L69) 严格区分三态：**键缺失**（沿 `extends` DFS 后序继承链向上求值）、**显式 `null`**（抹除投影键，退回字段属性默认值，绝非等同于未覆写）、**显式值**（覆写，其中 `name` 与 `additionalFieldDefinition` 禁止实例覆写）。
   - [storage.ts](file:///D:/opencard/main/opencard-app/src/entities/card/storage.ts#L4-L18) 读取原对象原样保留未知字段，写出两空格缩进且**不补末尾换行**（而 `.ocstate` / `.ocblock` / 导出配置则带末尾 LF）。
   - [useRichTextEditor.ts](file:///D:/opencard/main/opencard-app/src/shared/ui/rich-text/useRichTextEditor.ts#L319-L328) 与 [richTextInteraction.ts](file:///D:/opencard/main/opencard-app/src/shared/ui/rich-text/richTextInteraction.ts#L68-L118) 严守“试色悬停不进撤销栈（`addToHistory: false`）、文档未改原样返回 `initialSource` 原文”。

4. **「一次产出、多处只读消费（SSoT）」**
   - `RenderReadyFace` 与 `CardSceneGraph` 上游一次计算，视口渲染、OBB 命中测试、单图导出、300 DPI 拼版导出全部只读共享（[架构地图.md](file:///D:/opencard/main/docs/架构地图.md#L31-L32)）。
   - 文字排版（[layoutTextBlock.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/text-layout/layoutTextBlock.ts#L204-L280)）保留 OpenCard 专属的精细印刷规则：`NO_LINE_START` 19 个禁则标点溢出挂在上一行尾、每个码点后均加 `letterSpacing` 但在对齐计算时精确扣除行尾最后一格 `trailing`（防居中/右对齐偏斜）、`vertical-rl` 下 CJK 直立占 `1em` 而西文顺时针旋转 `+π/2`。
   - 卡面文字严格执行**四通道绘制**（[paintCardScene.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/paintCardScene.ts#L575-L611)）：① 全背景高亮 → ② 逐 run 剪影投影（含描边与装饰线的完整 `#000000` 形状在屏外偏移投下不透明黑影再 `source-in` 染色，模糊层最大 16 设备像素封顶）与外描边（字形双倍线宽 round join；行内图标/图片走 `N = clamp(ceil(2πr·max(sx,sy)), 8, 128)` 圆周叠印 + `source-in`） → ③ 主填充（含 [paintGlyphRun.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/paintGlyphRun.ts#L42-L73) 先按 `icon.crop` 裁出 `iconTile` 再回到块局部坐标系跨字连续 `repeat` 平铺的 `fillSource`） → ④ 下划线与删除线。

5. **「有光学洁癖的视觉仪式感——一手源码纠正二手题面偏差！」**
   - 直接精读 [styles.css](file:///D:/opencard/main/opencard-app/src/styles.css#L27-L165) 发现一处极其关键的一手真相：
     - 第 27–60 行（对应第 98–131 行过渡声明）：**34 个背景/边框/强调/滚动条/Diff 变量**执行 `var(--oc-duration-theme) var(--oc-ease)`（默认 **1200ms** 连续平滑渐变）；
     - 第 62–94 行（对应第 132–164 行过渡声明）：**33 个前景与图标变量**——包含 **9 个文字前景（`--oc-accent-fg` 及 8 个 `--oc-fg-*`）、6 个语义图标（`--oc-icon-*`）、11 个文件图标（`--oc-icon-file-*` + `--oc-icon-folder`）、7 个块图标（`--oc-icon-block-*`）**——全部声明为 **`0ms var(--oc-ease) calc(var(--oc-duration-theme) / 2)`**（即墙钟半程 **600ms 瞬间零时长硬切**）！
     - **为什么原作者这样写？** 因为深浅主题切换时，若文字前景也随背景做 1.2s 渐变，在 `t = 0.5` 附近会出现长达数百毫秒的“中灰底配中灰字（对比度 → 1:1）”不可读烂泥期！让 34 个底色平滑滑过中点、33 个文字与图标在半程一帧利落翻转，正是原作者最引以为傲的光学巧思（Spike 3 报告 [SPIKE3_REPORT.md](file:///D:/opencard/research/nsh-spikes/spike3-theme-motion-grid-viewport/artifacts/SPIKE3_REPORT.md#L22-L24) 亦独立证实了这一点）。
   - 同时精读 [theme.ts](file:///D:/opencard/main/opencard-app/src/shared/ui/foundation/theme.ts#L139-L256) 可见：主题端点派生并非“全套 OKLab”，而是 **sRGB 线性 `mix` + HSL 邻色旋转（默认 `-50°`）+ `1.2` 亮暗对比偏置 + WCAG `4.5:1` 可读性自动步进收敛**，文件/块图标常量为 OKLCH，而 [OcPhaseImage.vue](file:///D:/opencard/main/opencard-app/src/components/standard/OcPhaseImage.vue#L148-L194) 采用 256 阶循环 OKLab 调色板纹理。
   - 材质开启时，[styles.css](file:///D:/opencard/main/opencard-app/src/styles.css#L18-L24) 只在根层铺一次 **75% `--oc-bg-base` 薄纱**，撤下内部 `base` 底色，确保系统云母/毛玻璃只作底纹而不带跑配色。

6. **「诚实验证铁律」**
   - [AGENTS.md](file:///D:/opencard/main/AGENTS.md#L13) 与 [UI_RULES.md](file:///D:/opencard/main/docs/UI_RULES.md#L44) 严禁拿无窗口假测冒充视觉已验证；[lib.rs](file:///D:/opencard/main/opencard-app/src-tauri/src/lib.rs#L317-L343) 甚至专门为 Windows `explorer.exe /select,"path"` 参数引号不能包住 `/select,` 开关写了回归单测。

---

## 二、匿名候选方案（`candidate-1..4`）盲评记分卡与深度裁决

严格依据隐藏评分标准 [_RUBRIC_HIDDEN.md](file:///D:/opencard/research/arena-opencard-nsh/_RUBRIC_HIDDEN.md) 六大维度（每项 1–5 分，满分 30 分），结合 Gates 1–5 与 Spikes 1–3 真机证据逐一评分：

| 评审维度（满分 5.0） | `candidate-1` | `candidate-2` | `candidate-3` | `candidate-4` |
| --- | :---: | :---: | :---: | :---: |
| **1. 原作者灵魂与极简正交度** | 4.3 | **4.8** | 4.0 | 4.4 |
| **2. 零 WebView 视觉动效 100% 忠实度** | 4.2 | 4.3 | 3.9 | **4.7** |
| **3. 底层抽象统一性与正交复用度** | 4.6 | **4.6** | 4.3 | **4.6** |
| **4. NSH 真实能力落地性与零 Fork 严谨度** | 4.4 | **4.8** | 3.8 | 4.3 |
| **5. 性能、内存预算与长期可维护性** | 3.8 | 4.2 | 4.1 | **4.7** |
| **6. “拍案叫绝”的独创工程洞察** | 4.6 | **4.8** | 3.9 | 4.4 |
| **总分（/ 30.0）** | **25.9** | **27.5** | **24.0** | **27.1** |

### 2.1 `candidate-2`（27.5 / 30 —— 数据溯源、NSH 源码深潜与契约洁癖第一）
- **核心亮点**：
  - 全场文风与工程克制感最接近原作者本人（[candidate-2/PROPOSAL.md](file:///D:/opencard/research/arena-opencard-nsh/candidate-2/PROPOSAL.md) & [RATIONALE.md](file:///D:/opencard/research/arena-opencard-nsh/candidate-2/RATIONALE.md)）：*“找出两件事必须相等的原因，把它缩成一个只算一次的值。”*
  - **拍案叫绝的相邻 `f32` 半程硬切技巧**：深挖 `nsh-core/src/animation/graph.rs:2646-2679` 发现 NSH `Animator` 按 `f32` 寻段、`u8` 通道线性插值后，提出 `let left = f32::from_bits(0.5f32.to_bits() - 1); p.interpolate_colors(&[0., left, 0.5, 1.], &[old, old, new, new])`——无需任何 JS 定时器，在跨越墙钟 `0.5` 的第一帧 100% 原子切色，永无脏中间帧（Spike 3 `native` 路径实机验证 **33/33 色块零误差**！）。
  - **三地址溯源 `ReadAt { write, from, scope, lexeme }`** 与 **原文区间补丁 `Splice`**（`jsonc-parser` 严格模式定界 + `ryu-js` 新数字格式化）：彻底解决了 Gate 5 暴露的 `serde(flatten)` 破坏未知键相对位置与 `.ocdocument`（无尾 LF）vs `.ocstate`（有尾 LF）换行差异问题。
  - **极深的一手 NSH / 原仓源码排查**：精准抓出 `nsh-cli/src/windows.rs:59-66` 的 `DXC_FILES` 只打包了 `dxcompiler.dll` 而**遗漏了 `dxil.dll`**；抓出 `nsh-platform-windows/src/shell.rs:315` `Backdrop::Sidebar => 4` 才是 Mica Alt、macOS 需设 `underWindowBackground` + `behindWindow`（`window.rs:1286`）；抓出原仓 [external_open.rs:92](file:///D:/opencard/main/opencard-app/src-tauri/src/external_open.rs#L92) 与 [tauri.conf.json:53-111](file:///D:/opencard/main/opencard-app/src-tauri/tauri.conf.json#L53-L111) 注册的 4 个扩展名实为 `ocdocument / ocblock / ocpack / octemplate`（而非 `.ocstate`）；抓出 [slotFrames.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/slotFrames.ts) 单路径 `Difference` 防双次反色细节；并给出单横向 `<Scroll>` + 冻结列反向绑定 `translateX(+x)` 方案（Spike 3 实测 6,720 条扫描线 **0 px** 错位）。
- **失分与短板**：
  1. **在 `styles.css` 34+33 事实面前向二手题面妥协**：虽然在 `§06` 敏锐指出了 `styles.css:96-164` 实为 34 连续 + 33 半程跳变（含 9 个正文前景），却将默认交付设成了 `43 + 24`（文字改渐变），违背了“100% 忠实于原版 OpenCard `main`”的第一硬约束。
  2. **选型重型 C++ 动态库（`skia-safe` + `pdfium-render`）**：Gate 1 已实测纯 Rust `tiny-skia` 与 `skia-safe` 百卡耗时差距仅 ~4%（`1.445s` vs `1.387s`，区间重叠），而 Spike 2 已实测纯 Rust `hayro 0.10.0` 仅增 `6.55 MiB` 即可流畅渲染 17 页 300 DPI 拼版 PDF 与中英矢量 PDF 并提取 Unicode 搜索文本；引入 20+ MB 跨三端架构签名分发的 PDFium C++ 动态库与 Skia 预编译二进制，徒增构建脆弱性。
  3. 未发现 `nsh-cli/src/linux_pkg.rs:26-28` 硬编码 `libwebkitgtk-6.0-4` / `webkitgtk6.0` 包依赖的隐蔽陷阱。

### 2.2 `candidate-4`（27.1 / 30 —— 纯 Rust 技术栈命中率与实机证据契合度第一）
- **核心亮点**：
  - **全场唯一坚定捍卫原版 `styles.css` 34+33 真实行为的候选方案**（[candidate-4/PROPOSAL.md](file:///D:/opencard/research/arena-opencard-nsh/candidate-4/PROPOSAL.md#L28-L29) & `§3.4`）：准确指出 34 个底色/边框 1.2s 平滑渐变、33 个文字/语义图标/彩色文件与块图标在 0.6s 半程瞬间切色，直击“避免深浅交界发灰低对比度”的设计本意。
  - **纯 Rust 零 C++ 选型与实机 Spike 结论高度吻合**：`tiny-skia` + Google Fontations（`read-fonts` / `skrifa` / `harfrust`）+ `resvg` + 纯 Rust `hayro` PDF 预览 + `/DCTDecode` 极简 PDF 写出 + `rust_xlsxwriter` 写 / `zip`+`quick-xml` 流式读 `<f>` 公式 + 零重写吸纳 `src-tauri` 5,506 行 Rust 后端与 45 个单测 + 按 `(ProjectScopeId, ContentHash)` 内存隔离的 `FontBook`（零 `register_font` 污染）。
  - **视口交互分层巧思**：提出拖拽选中块时拆分为 `Under / Active / Over` 三层 GPU 纹理，拖动/旋转全程只改 `Active` 层矩阵而零 CPU 重光栅，松手一次落事务。
- **失分与短板**：
  1. **API 细节核查失误**：在 `§3.4.3` 误写 Windows 启用 `Backdrop::Window`（Mica Alt）与 macOS `Backdrop::Sidebar`。实查 [nsh-platform-windows/src/shell.rs:321-327](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-platform-windows/src/shell.rs#L321-L327) 及 Gate 4 实机 `dwm.json`，Windows 上 `Backdrop::Window => 2` 是普通 Mica，**`Backdrop::Sidebar => 4` 才是 Mica Alt**！
  2. **`LosslessObject` 全树重序列化有损原文字面细节**：仅靠 `IndexMap<String, Value>` + `to_string_pretty` 会丢失未改字段的数字词法（如 `1e0`）、`\uXXXX` 转义及文件末尾换行约定差异（Gate 5 实测已踩此坑），不如 `candidate-1/2` 的原文区间 `Splice`。
  3. **`bridge_channel_to_signal` 丢包隐患**：`while let Ok(newer) = rx.try_recv() { latest = newer; }` 仅适用于进度条等 latest-only 状态；若用于 `notify` 文件变更批次或外部打开事件，会**静默吞掉前序批次中的变更路径**！
  4. **12 个 Cargo crate 拆分过碎**，缺少 `ReadAt` 字段级三地址溯源，且二值/距离场 EDT 未区分半透明羽化边缘与原版圆周 `source-over` 叠印的覆盖率差异。

### 2.3 `candidate-1`（25.9 / 30 —— 领域模型深刻，但自陷 Win32 双窗口泥潭）
- **核心亮点**：
  - `Source`（原稿） / `Proof`（不可变毫米校样） / `Draft`（瞬态覆片） + `Origin { read, write, scope, call }` 的概念建模极为纯粹（[candidate-1/PROPOSAL.md](file:///D:/opencard/research/arena-opencard-nsh/candidate-1/PROPOSAL.md#L48-L90)），尤其是 `ExportJob::new(CommittedFreeze, ...)` 从类型系统层面杜绝把悬停试色 `Draft` 印进导出文件。
  - 精准抓出 macOS [nsh-platform-macos/src/native.rs:685](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-platform-macos/src/native.rs#L685) `warm_web_later` 在声明 `webview` 权限时会空闲预热 `WKWebView` 的隐蔽机制。
- **严重减分项**：
  1. **§10.1 过度设计了“自持 Win32 DWM 主框 HWND + 顶层透明 `AppView` 伴生窗口”双窗架构**：因误读“Windows 原生窗口控制”而抛弃标准 NSH `<Window>`，试图手写双 HWND 同步移动、焦点、Alt+Tab、Snap、IME 与自建 updater/单实例。事实上原版 OpenCard（`tauri.conf.json:17` `decorations: false` + `ShellTitleBar.vue:237`）本就是无边框自定义标题栏，且 Gate 4 已在真实 Win11 上用 6 个独立宿主窗口证明标准 NSH `<Window titleBar={{ style: "hidden" }} backdrop="sidebar">` 原生达成 `DWMWA_SYSTEMBACKDROP_TYPE = 4` 与 `WM_NCHITTEST = 2 (HTCAPTION)`。双 HWND 伴生窗是典型的反原作者洁癖的高危泥潭。
  2. 同样向题面妥协采用 `49 + 18` 主题轨道，并引入 `skia-safe` + `pdfium-render` 重型 C++ 依赖。

### 2.4 `candidate-3`（24.0 / 30 —— 纯 Rust 方向正确，但含多处未经验证的激进改写）
- **核心亮点**：纯 Rust 零 C++ 决心、Windows `SetDefaultDllDirectories` 防 DLL 劫持、`<OcGlassSurface>` 统一三端毛玻璃、`TriField` 三态建模清晰（[candidate-3/PROPOSAL.md](file:///D:/opencard/research/arena-opencard-nsh/candidate-3/PROPOSAL.md)）。
- **关键失分项**：
  1. **擅自更改 300 DPI 拼版 PDF 导出格式契约**：弃用原版 62 行确定性 `/DCTDecode` 整页栅格 PDF（[imagePdf.ts](file:///D:/opencard/main/opencard-app/src/features/exporting/imagePdf.ts)），改用 `krilla` 做“矢量路径/文字 + 局部 300 DPI 阴影/贴图栅格块”混合导出——这会在印刷 RIP 中引入透明混合组色差与拼接白缝，违背“100% 忠实不擅改产物契约”铁律。
  2. **主渲染押注尚未经本仓混合模式实测的 `vello_cpu 0.0.x`**（而 `tiny-skia 0.12` 已在 Gate 1 + Spikes 1/2/3 全线跑通）。
  3. **`oc-font-cloak` 改名注入 `register_font` 存在永久内存泄漏**：NSH `register_font` 全局只增不减，每次编辑/修复/切换项目字体若靠改写 `name` 表注册进 NSH 全局表，会导致字体内存无法回收；Spike 2 已证明完全无需 `register_font`，走私有字节流直接光栅化即可。
  4. `OcEventPump` 依赖主线程每帧轮询 `drain_coalesced()`（违背零轮询原则），且拆出 11 个细碎 crate。

---

## 三、全量技术主张实证审计（4 份提案 + 3 份脑暴 vs 真机证据与源码）

将 `candidate-1..4` 与三份探索备忘录（[astra-max-ideas.md](file:///D:/opencard/research/brainstorms/astra-max-ideas.md)、[helium-high-ideas.md](file:///D:/opencard/research/brainstorms/helium-high-ideas.md)、[neon-high-ideas.md](file:///D:/opencard/research/brainstorms/neon-high-ideas.md)）交叉置于实机数据与源码显微镜下，得出以下铁证清单：

### 3.1 被真机实测或源码**直接证伪**的假说（终局架构坚决剔除）

| 被证伪的主张 | 来源 | 真机 / 一手源码证伪铁证 |
| --- | --- | --- |
| **用 `<ScreenTransition>` 或整树 `<ShaderTransition>`（梯度猜前景 WGSL）实现 1.2s/0.6s 67 色主题切换** | `helium-high` 构想二、`neon-high` 方案 2B | **Spike 3 真机 ETW + WGC 直接证伪**（[SPIKE3_REPORT.md](file:///D:/opencard/research/nsh-spikes/spike3-theme-motion-grid-viewport/artifacts/SPIKE3_REPORT.md#L30-L79)、[measurements.json](file:///D:/opencard/research/nsh-spikes/spike3-theme-motion-grid-viewport/artifacts/measurements.json#L130-L246)）：① `<ScreenTransition>` 在复合宿主上每段 1.2s **仅产生 1 次 DXGI Present**，全程冻结无中间帧；② 整树 `ShaderTransition` 虽达 92.9 FPS，但首帧卡顿高达 **187.5 ms**，且因平面像素无语义 Token ID，WGC 实抓 `local-live-400.png` 中 **17/33 个离散色被误判混成脏灰**（`#cccccc` 变成 `#50545e`），同时会冻结或重影正在输入的文字与动态 Shader！ |
| **用 NSH `RichEditor` 的 Rust `pub trait MarkView` 渲染行内 `textStroke` / `fillSource` 小图片** | `neon-high` 方案 4 | **NSH 源码直接证伪**（[node_view.rs:193-198](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-base/src/rich_editor/view/node_view.rs#L193-L198)、[render.rs:2320-2325](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-base/src/rich_editor/view/render.rs#L2320-L2325)）：① `MarkView::create` 注释明示必须返回持有原字符的 `text` span 供逐字光标与选区定位，换成 `Image` 会摧毁段内逐字选区与软换行；② `marks.iter().find_map(...)` 遇到首个 `MarkView` 即短路返回，直接丢弃同段其他样式（粗斜体/高亮/瞬态试色装饰）并打断跨字连续 `fillSource` 平铺相位。 |
| **二值阈值 2D EDT 与原版 `paintSilhouetteOutline` 圆周叠印在数学上等价** | Gate 1 初版、`candidate-3`、`candidate-4` | **源码 + 数学反例证伪**（[paintSilhouette.ts:57-82](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/paintSilhouette.ts#L57-L82)、[astra-max-ideas.md §6.1](file:///D:/opencard/research/brainstorms/astra-max-ideas.md#L156-L176)）：原版是沿半径 $r$ 圆周等角采样 $N$ 次做 `source-over` 累积 $A = 1 - \prod (1 - \alpha_i)$ 再 `source-in` 上色；对半透明抗锯齿毛边（如 $\alpha = 64/255$），圆周叠印产出 `0.265` 柔和轮廓，二值阈值 EDT（$\alpha \ge 128$）直接抹零为 `0`，孤立 1px 亮点的内部空心环也会被圆盘 EDT 误填满。 |
| **需要在编辑框落盘格式中引入 `requiresJson` / 额外 JSON 存储 `DynamicStyle`** | Gate 2 临时桥接假设 | **OpenCard 源码直接证伪**（[tiptapBridge.ts:450-561](file:///D:/opencard/main/opencard-app/src/features/card-rendering/markup/tiptapBridge.ts#L450-L561)、[useRichTextEditor.ts:319-328](file:///D:/opencard/main/opencard-app/src/shared/ui/rich-text/useRichTextEditor.ts#L319-L328)）：`DynamicStyle` 仅是旧 HTML 粘贴遗留扩展，`tiptapBridge.ts` 序列化出口 100% 只输出纯 `Card Markup` DSL 字符串，严禁污染磁盘格式。 |
| **NSH 没写 `<WebView>` 标签就自动等于“三端安装包零 WebView”** | 朴素直觉、`candidate-3/4` 未深查处 | **NSH CLI 与平台源码核查推翻**：① Windows 开发宿主默认含 `webview2-com 0.39.1`（Spike 2 `host-graph.txt`），唯有打包时触发 `native_features.rs:197` 静态裁剪且禁动态未知 `import()` 才能剥离；② macOS 若 `capabilities` 含 `webview` 会触发 `native.rs:685` `warm_web_later()` 空闲预热 `WKWebView`；③ **最隐蔽的一处**：[nsh-cli/src/linux_pkg.rs:26-28](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-cli/src/linux_pkg.rs#L26-L28) 硬编码了 `const DEB_DEPENDS: &str = "libgtk-4-1, libwebkitgtk-6.0-4";` 与 `RPM_REQUIRES = &["gtk4", "webkitgtk6.0"]`！若不清洗包控制头，`apt/dnf` 安装时仍会强行拉下整个 WebKitGTK！ |
| **`nsh package` 在 Windows 会自动带齐 DXC 所需的全部 DLL** | 朴素直觉 | **NSH CLI 源码核查推翻**（[nsh-cli/src/windows.rs:61-66](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-cli/src/windows.rs#L61-L66)）：`DXC_FILES` 仅列出了 `dxcompiler.dll` 和 3 个许可证文件，**未包含配对的 `dxil.dll`**；且 Gate 4 真机已复现全局 PATH 中 Obsidian 旧版 `dxcompiler.dll` 引发 `0xc000001d` 崩溃（`initial-wer.xml`）。 |

### 3.2 经真机实测与源码**双向确认**的高价值工程基石（悉数吸纳）

1. **原生线性时钟 + 67 路 `Animator` 预烘焙色轨 + 相邻 `f32` 半程硬切**（`candidate-2` + Spike 3 §A）：零 `set_theme()` 样式缓存清空，真机 WGC 连续捕获 33/33 硬切色 100% 准确，帧率 72.7 Presents/s（Debug 宿主，Release 下更高）。
2. **Parley/HarfRust + `skrifa` + `tiny-skia` 统一富文本画布 + `1×lineHeight` 透明 `<Input>` IME Sink**（Spike 1 §A + `candidate-1/2/4`）：真机实测同框渲染 `RUNE` 外描边（3,740 px）、`ECHO` 柔和偏移阴影（7,212 px）、`TIDE` 波浪贴图填字（3,931 px）、`{{binding}}` 胶囊、`game-icons.ocpack` 着色图标、悬停试色 0 历史污染，单键脏段重绘 p50 **1.22 ms**、至 NSH `Image` Load 回执 p50 **5.16 ms**，光标与 `<Input>` 原点误差 **0 DIP**。
3. **跨线程 Waker 驱动的零轮询单消费者异步流**（Spike 1 §B）：基于 NSH `element/task.rs` 跨线程 `Waker` + `tokio::sync::mpsc`，50 批次往返延迟 p50 **0.191 ms**、p95 **0.234 ms**，2,006 ms 静默窗口内 **Waker/poll 增量严格为 0**。
4. **纯 Rust `hayro 0.10.0` PDF 渲染 + `hayro-interpret` Unicode 文本提取**（Spike 2 §A）：真机打开 Gate 1 的 21.3 MB / 17 页 300 DPI 拼版 PDF 仅 **9.96 ms**、100% 单页光栅中位 **30.48 ms**（峰值工作集 61.6 MiB），矢量中英曲线 `atlas.pdf` 单页 **4.78 ms** 且 `Ctrl+F` 搜索命中，单二进制净增仅 **6.55 MiB**，彻底淘汰 25 MB C++ PDFium。
5. **私有字节流字体隔离（零 `register_font`）**（Spike 2 §C + `candidate-2/4`）：每次构建隔离字体集合 + 指针/哈希校验 + `skrifa` 轮廓 + `tiny-skia` 出图，同名 `Microsoft YaHei`（400 vs 700）同屏对比产出 **32,477** 差异像素，左右互换/销毁重开交叉残差 **0 像素**，`Weak::upgrade() == None` 零字节滞留。
6. **单横向 `<Scroll>` + 冻结列反向抵消 + 纵向 `<List>` 转置表**（Spike 3 §C + `candidate-1/2`）：200×100 异构表在 6,720 条物理扫描线与 126 帧 WGC 运动捕获（22,400 次条带对比）中，表头与表体最大整像素相对错位 **0 px**（重心残差仅 `0.0064 px`）。
7. **双层相机解耦 2000% 视口**（Spike 3 §D + `candidate-4`）：手势中直接驱动原生 `Animator` `pan_values`（微基准 p50 **300 ns**，真机 240 Hz 手势提交间隔中位 **4.185 ms**），停手 80 ms 后台仅重栅 `1200×660`（3.02 MiB）可见 ROI 瓦片（耗时 **20.3–22.4 ms**），且为 `pixelated` 资产提供独立 `Nearest` 层消除预览期线性滤波发糊。
8. **脑暴备忘录中的三颗高杠杆暗金**：
   - **`ReadTicket` 同值截断与负读记录**（`astra-max` §4.1–4.3）：连“读取 `foo.png` 未找到”也记入依赖票；Excel 导入把公式 `=$F7` 改为字面量 `7` 时，换票后发现显示值未变，**只刷表格覆写底色与历史，卡面 0 像素重画**。
   - **5-Crate 无 NSH 编排层 + 附赠无头 `oc-cli`**（`neon-high` §II.5）：在纯核 `oc-render`/`oc-host` 之上设零 NSH 依赖的 `oc-workspace` 枢纽，既让 `ext/opencard-native` 薄至 < 1,500 行，又白捡一个无需桌面窗口即可跑百卡 300 DPI 金图对拍与 `.ocdocument` 零 Diff 回归的 `oc-cli`。
   - **`.ocpack` v3 内容寻址 ZIP 中央目录 `mmap` VFS**（`neon-high` §II.6）：校验 `opencard-resource-package-content\0v3\n` 指纹后直接内存映射读取 1,602 个图标/字体切片，根除 Windows NTFS + Defender 小文件解压风暴。

---

## 四、终审合成路线裁决（Architectural Synthesis）

没有任何单一候选方案能拿满分，但 **`candidate-2` 的数据/溯源/时钟骨架** 与 **`candidate-4` 的纯 Rust 同源渲染/预览脊柱** 恰好呈完美的**正交互补**，再嵌入 **`astra-max` 与 `neon-high` 的四项外科手术级增强**，即可铸就真正无可挑剔的终局方案：

1. **取 `candidate-2` 之骨（数据真相与时间几何）**：
   - 原文区间补丁 `Source + SpanIndex + Splice + TriField`（零 Git 噪声 Diff、严格保留未知字段与每类文件尾 LF 契约）；
   - 三地址溯源 `ReadAt { write, from, scope, span }` + `astra-max` `ReadTicket` 同值截断；
   - `nsh_base::rich_editor` 公开无头事务内核（`model/state/transform/commands`）提供久经考验的选区映射与列表命令，免去手搓富文本边界暗坑；
   - 单一原生 `AnimatedValue` 线性时钟 + `f32::from_bits(0.5f32.to_bits() - 1)` 半程零定时器硬切 + 单横向 `<Scroll>` 零错位转置表。
2. **取 `candidate-4` 之肉（100% 纯 Rust 一核通画与 `styles.css` 34+33 忠实度）**：
   - 彻底剔除 `skia-safe` 与 `pdfium-render` 两大 C++ 动态库包袱，全栈纯 Rust：`tiny-skia 0.12` + Fontations（`read-fonts` / `skrifa 0.44` / `harfrust 0.16`）+ `resvg` + `hayro 0.10.0` + 62 行流式 `/DCTDecode` PDF 写出器 + 复用 `src-tauri` 5,506 行成熟服务；
   - 严格执行原版 `styles.css` **34 连续渐变 + 33 半程（0.6s）前景文字与图标瞬切**；
   - 视口采用 `Under / Active / Over` 选中分层 GPU 矩阵直推 + 80ms 可见 ROI 瓦片高清重栅 + 独立 `Nearest` 像素层。
3. **补齐全场盲区与生产防爆盾**：
   - 保留原版 `paintSilhouetteOutline` 圆周 $N$ 次 `source-over` 半透明覆盖率语义（配非零包围盒裁剪 + SIMD 行叠印 + 未着色 Alpha 遮罩 LRU 缓存），拒绝二值 EDT 削平半透明毛边；
   - 5-Crate 纯核单向 DAG（兑现原作者 `RenderResourcePort` 遗愿，消灭全部 38 条架构违规与 24 个循环依赖）+ 无头 `oc-cli`；
   - 三端零 WebView 交付级闭环（Windows 裁剪 `webview` feature 并双绑 `dxcompiler.dll + dxil.dll` + `SetDefaultDllDirectories`；macOS 禁 `webview` capability 阻断 `warm_web_later`；Linux 打包后自动清洗 `.deb`/`.rpm` 硬编码的 `libwebkitgtk-6.0-4` / `webkitgtk6.0` 元数据依赖，零 Fork NSH）。

完整可执行工程蓝图见姊妹篇：[FINAL_ARCHITECTURE.md](file:///D:/opencard/research/arena-opencard-nsh/FINAL_ARCHITECTURE.md)。
