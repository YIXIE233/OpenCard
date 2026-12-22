# OpenCard → NSH Mixed 终极架构蓝图（FINAL_ARCHITECTURE）

> **目标基线**：OpenCard `main`（commit `f5b7b65f`，`v0.5.0+`） → NSH Mixed（Rust + TSX，`longbridge/nsh` 锁定 CLI/crate rev `d596c3c5da798b9abec6438bd854fea1f6b0d08e`）
> **目标平台**：Windows 10/11、macOS、Linux（X11 / Wayland）
> **三大铁律**：**100% 视觉/动效/交互/磁盘契约零降级 · 三端交付物真零 WebView · 零 Fork NSH 上游**

---

## 一、核心架构命题与心智模型（Core Architectural Thesis）

### 「原稿留痕 · 一版通印 · 覆片试笔 · 窄桥同钟」

原版 OpenCard 在浏览器宿主里被迫将同一份作品拆成了五套互相追赶的解释器：DOM/CSS 画壳、Canvas 2D 画卡面、TipTap/HTML `-webkit-text-stroke` 画富文本框、`<iframe>` 借浏览器看 PDF、WebGL1 跑三个孤立着色器。

如果原作者（Yigu Wang / Mihua）精通 Rust 与 NSH，他绝不会把 165 个 `.vue` 机械翻译成 165 个重组件，也绝不会再拼一套“Skia + PDFium + WebView 替身”的五头怪。他会沿着自己在 [架构地图.md](file:///D:/opencard/main/docs/架构地图.md#L18-L35) 里写下却尚未在 TS 中彻底完成的理想，将整个软件收敛为 **四个不可混淆的一等概念**：

1. **原稿（`Source`）—— 唯一的持久真相**：
   内存持有文件的原始 UTF-8 字节与 CST 语法区间索引（`SpanIndex`）。读取是按继承链与作用域求值的只读投影，顺手留下**读票（`ReadTicket`）**与**三地址溯源签（`ReadAt { read, write, scope }`）**；修改只对目标字节区间做可逆外科切片（`Splice`），未知字段、原始键序、转义与文件尾换行（`.ocdocument` 无尾 LF、`.ocstate`/`.ocblock` 有尾 LF）天然零漂移。
2. **印版（`Proof`）—— 一次排版、六处同源出图的不可变毫米校样**：
   同一份 `Proof`（`f64` 毫米场景图 + HarfRust/Skrifa 定好字位的 `GlyphRun` + 反查定位表 `PlaceMap`）由纯 Rust 光栅核 `tiny-skia` 回放，同时驱动 **① 卡牌交互视口、② 百卡 300 DPI 导出、③ 富文本所见即所得画布、④ 同名字体隔离样张/Diff、⑤ 项目图标（含 `<mask>`/裁切/像素风/染色）、⑥ `.ocstate` 桌游实体舞台**。屏幕、编辑框与印刷机看到的是同一笔墨迹。
3. **覆片（`Overlay`）—— 试笔不留痕的瞬态草稿**：
   颜色选择器悬停预览、中文输入法拼音预编辑、画布拖拽/旋转几何、转置表焦点展开，在类型系统上全部属于 `Overlay`——只叠加于当前帧的求值或矩阵之上，**绝不改写 `Source`、绝不压入 `ContentHistory`、且在类型上无法传入只接受 `CommittedFreeze` 的导出器**。
4. **窄桥同钟（`NarrowBridge & SingleClock`）—— QuickJS 只管声明式骨架，像素与动画永不过 JS**：
   TSX 仅组合 40pt 壳层、树、表单与弹窗，订阅窄摘要 `Signal` 并发送结构化 `Intent`；像素直走 `ImageSrc::rgba` / `GpuView`，67 色双速主题与 3D 翻牌共饮窗口内同一枚原生 `AnimatedValue` 线性时钟，后台事件经跨线程 `Waker` 零轮询直达。

> **架构洁癖兑现**：通过 Cargo 编译期单向依赖，一次性彻底清零原仓 [architecture-baseline.json](file:///D:/opencard/main/opencard-app/scripts/architecture-baseline.json) 中的 **38 条方向违规**与 **24 个循环依赖成员**，并将 2,919 行的 `CardViewport.vue` 与 1,847 行的 `CardDesignEditor.vue` 拆解至原作者严守的 **组件 ≤ 400 行、模块 ≤ 600 行、单行 ≤ 140 列** 预算之内。

---

## 二、Workspace / Crate 拓扑、单向依赖 DAG 与 Rust↔TSX 边界契约

### 2.1 仓库目录与 5-Crate + 1-CLI 单向拓扑

吸收“纯核零 NSH 污染”原则，在纯渲染层（`oc-render`）与系统 I/O 层（`oc-host`）之上设立纯 Rust 业务编排层 `oc-workspace`（**零 `nsh-*` 依赖**），使唯一接触 NSH 的 `ext/opencard-native` 保持在 `< 1,500` 行的极薄胶水层，同时免费获得无窗口 `oc-cli` 供 CI 跑百卡金图对拍与磁盘零 Diff 回归：

```text
opencard-nsh/
├── nsh.json                     # Mixed 应用配置（singleInstance、4 类 fileTypes、零 webview capability）
├── App.tsx                      # NSH TSX 根挂载入口
├── src/                         # TSX 薄表现壳（每个组件 ≤ 400 行，base ≤ 12 props，standard ≤ 18 props）
│   ├── foundation/              # Token 枚举、快捷键路由、i18n、globalTooltip 客户端锚点
│   ├── components/
│   │   ├── base/                # OcButton, OcSwitch, OcFieldInput, OcIcon, OcRow, OcSkeleton...
│   │   └── standard/            # OcDialog, OcTree, OcColorPicker, OcTutorial, OcGlassSurface, OcScaleBar...
│   └── features/                # shell, card-designer, card-properties, exporting, version-control, settings, ocstate
├── crates/                      # 100% 纯 Rust 核心（零 nsh-* 依赖，cargo test 秒级全量跑完）
│   ├── oc-domain/               # Layer 0：领域模型、Source/Splice/TriField、CardMarkup DSL、matrix2d、lengthMath、3-seed 主题推导
│   ├── oc-render/               # Layer 1A：RenderResourcePort、FontVault/oc-sfnt、HarfRust+Skrifa 排版、Proof、tiny-skia 画家、hayro PDF
│   ├── oc-host/                 # Layer 1B：FS 原子写、notify 120ms 批监听、git2 服务、.ocpack v3 mmap VFS、oc-xlsx、HKCU 文件图标
│   └── oc-workspace/            # Layer 2：实现 RenderResourcePort、Session/ContentHistory、ReadTicket 增量失效、RichText 会话、ExportRunner
├── ext/
│   └── opencard-native/         # Layer 3：唯一链接 nsh-* (锁定 rev d596c3c5) 的 nshm 扩展 (< 1,500 LOC)
├── bins/
│   └── oc-cli/                  # 无头验证与批处理 CLI（链接 oc-workspace，零 GUI / 零 NSH）
└── scripts/
    ├── check-arch.rs            # 守卫 crate DAG、文件 ≤ 600 行、组件 ≤ 400 行、零裸色值/时长
    └── verify-release-clean.rs  # 三端打包后置校验：DXC+DXIL 注入、Linux .deb/.rpm 剥离 webkitgtk 依赖、零 WebView 二进制审计
```

```mermaid
flowchart TD
    TSX["src/** (TSX 声明式工作台壳)\n零大对象副本 · 零布局算法 · 组件 ≤ 400 LOC"]
    NATIVE["ext/opencard-native (#[native_module('opencard-native')])\n唯一链接 nsh-core / nsh-base / nsh-gpu (rev d596c3c5)"]
    CLI["bins/oc-cli (无窗口回归 / 百卡批导出 / 零 Diff 校验)"]

    subgraph PURE_RUST["纯 Rust 核心工作区（Zero nsh-* · Zero C++ · 可独立编译测试）"]
        WS["oc-workspace\nSession · ContentHistory · ResourceEnv (实现 RenderResourcePort)\nReadTicket 调度 · RichTextController · ExportRunner"]
        RENDER["oc-render\nFontVault · oc-sfnt · HarfRust/Skrifa · layout_text_block\nProof · tiny-skia 四通道画家 · 圆周环印 · hayro PDF"]
        HOST["oc-host\n原子写盘 · notify 批监听 · git2 仓库服务\n.ocpack v3 mmap VFS · rust_xlsxwriter + quick-xml · OS 图标"]
        DOMAIN["oc-domain\nSource/SpanIndex/Splice · TriField · 继承求值 & ReadAt\nCardMarkup LL(2) · matrix2d/OBB · lengthMath · 67 色主题数学"]
    end

    TSX --> NATIVE
    NATIVE --> WS
    NATIVE --> RENDER
    CLI --> WS
    WS --> RENDER
    WS --> HOST
    WS --> DOMAIN
    RENDER --> DOMAIN
    HOST --> DOMAIN
```

**编译期硬红线**：
1. `oc-domain` 零 I/O、零平台依赖、零渲染库；`oc-render` 与 `oc-host` **互不依赖**，彻底根除原仓 `card-rendering → workspace` 的 22 条反向耦合；
2. `ext/opencard-native/Cargo.toml` 中所有 `nsh-*` 依赖统一锁定 `git = "https://github.com/longbridge/nsh", rev = "d596c3c5da798b9abec6438bd854fea1f6b0d08e", default-features = false`，严禁混用本地 `path`，从根源杜绝双 `nsh-core::Registry` 类型冲突。

### 2.2 Rust ↔ TSX 三车道数据流契约

遵循 NSH “QuickJS 仅作控制面，重数据不出 Rust” 铁律，所有跨桥通信严格走以下三条正交车道：

| 车道 | 传输机制 | 承载内容与并发协议 | 明确禁止事项 |
| --- | --- | --- | --- |
| **1. 状态投影窄信号（Rust → TSX）** | `#[module]` 方法返回只读 `Signal<T>`（TSX 侧 `Accessor<T>`）+ `#[class]` 不透明句柄（底层 `AnyValue` `Rc<dyn Any>`） | 标签栏摘要、当前选中块属性表单切片、撤销/脏状态、错误计数、导出进度。每条投影含单调字符串版本号 `rev`（防 JS `f64` 精度溢出）。 | **严禁**将整份 `.ocdocument` JSON、20,000 格表数据或任何像素/字形数组序列化进 JS 堆。 |
| **2. 结构化意图命令（TSX → Rust）** | `#[module]` 强类型 `dispatch(Intent, &mut ModuleCx) -> Result<Ack, OcError>` | 携带 `(session_id, session_epoch, base_rev, client_seq, FieldAddr, EditOp)`；Rust 单写者队列校验 `base_rev`，返回 `Committed { new_rev } \| Queued { job_id } \| Conflict(Diagnostic)`。注意 `Signal` 在下一轮 JS tick 可见，连续命令以 `Ack.new_rev` 串联。 | **严禁** TSX 侧自建第二份可写文档 Store 或手拼 JSON Patch。 |
| **3. 零轮询后台事件与像素直出（Worker → Engine/Screen）** | `#[class] OcEventStream`（跨线程 `Waker` + 有界 `tokio::sync::mpsc`）与 `ImageSrc::rgba` / `GpuView` | 后台 `notify` / `git2` / `rayon` / `hayro` 线程只产 `Send` 数据；像素经引擎线程直接绑定原生 `Image` 或 `GpuFrame`，**全程不经 JS、不编解码 PNG/base64**。 | **严禁**跨线程传递 `!Send` 的 `Callback<A, R>`，**严禁** `setInterval` 轮询。 |

---

## 三、八大硬核子系统确定性工程决策

### 3.1 卡牌渲染、合成、排版与精确剪影语义（`oc-render`）

- **唯一光栅底座**：选定 **100% 纯 Rust `tiny-skia 0.12` + Google Fontations（`read-fonts` + `skrifa 0.44` + `harfrust 0.16`）+ `resvg` + `qrcode`**。
  - *证据支撑*：Gate 1 实测 100 张 300 DPI 卡牌 CLI 导出中位数 **`1.445 s`**（峰值工作集 `197.4 MiB`），与 C++ `skia-safe`（`1.387 s`、`207.1 MiB`）性能区间重叠，同时彻底规避三端 C++ 预编译 ABI 与矩形核 `dilate` 膨方缺陷，保证 Win/Mac/Linux 三端像素逐位确定一致。
- **8 种块类型与 `custom-block` 展开作用域**：
  - 完整实现 `text`、`image`、`qrcode`（锁定原版分段与掩码选择策略，静区 2、模块 `+0.1` 补缝）、`shape`（矩形/椭圆/三角/菱形/直线；`inside` 描边采用原版圆角路径 `clip` + 双倍线宽 `strokeWidth * 2`）、`slot`（正式导出不上墨；编辑与预览态按 [slotFrames.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/slotFrames.ts) 合并为单条 `4:4` 虚线路径做一次 `#FFFFFF` `BlendMode::Difference`，杜绝交点二次反色）、`simple-container`、`flow-container`（按 `index` 稳定排序，隐藏项不占 `gap`，排版序与 `zIndex` 绘制序分离）。
  - `custom-block` 使用**调用栈帧（`CallStack`）**展开：压栈前检查当前祖先链环路、深度上限 **`MAX_DEPTH = 32`** 与单次整面展开节点预算 **`MAX_NODES = 10,000`**（允许两个兄弟节点合法复用同一模板，绝不用全局 `visited` 误杀第二次调用），超限产出 `limited` / `source-unavailable` 结构化诊断；保留包作用域与 `publicFields` 写边界映射。
- **6-Slot 字体回退与 OpenCard 专属排版器（`layout_text_block`）**：
  - **绝不把断行权交给通用段落库的黑盒默认规则**，而是用 `harfrust` 做复杂脚本字形塑形（获取 `glyph_id, advance, offset, cluster`）、`skrifa` 提取精确浮点矢量轮廓（彻底告别浏览器防基线吸附的 `GLYPH_UNSNAP_ANGLE = 5e-4` 补丁），上方直接运行 1:1 移植自 [layoutTextBlock.ts](file:///D:/opencard/main/opencard-app/src/features/card-rendering/text-layout/layoutTextBlock.ts) 的纯函数排版器：
    1. **6-Slot 与组合字体覆盖率**：每个项目字体含 `300/400/700 × upright/italic` 六槽；组合字体按每个槽位独立计算 `(font_cmap ∩ declared_ranges) − claimed_by_earlier_members`（复刻 [projectFontLoader.ts:80-115](file:///D:/opencard/main/opencard-app/src/features/workspace/services/projectFontLoader.ts#L80-L115)），缺字按完整扩展字素簇（含 ZWJ / 变体选择符）向下回退至系统 `fontique` 兜底，并记录期望字面 vs 实测命中字面供诊断。
    2. **禁则悬挂与尾字距扣除**：CJK 逐字、西文保词（超行宽才拆字），`NO_LINE_START`（`，。、；：！？）】」』》〉”’·…—～`）在行末溢出时允许悬挂于该行尾；`letterSpacing` 按码点数累加到 `advance`，但在计算居中/右对齐/两端对齐剩余空间 `extra` 时**精确扣除行尾最后一个文本单元的 `letterSpacing`**。
    3. **右起竖排 `vertical-rl` / `vertical-lr`**：列从右向左推进；CJK 直立居中占 `1em + spacing`，非 CJK 段顺时针旋转 `+π/2` 绕 run 中心对齐；行内 `@icon` 默认 `1em`（基线 `0.85 / 0.15`，宽高比取裁切后真实比例），行内 `@img` 支持 `start / center / end` 基线对齐。
- **四通道文字与精确圆周剪影（拒绝二值 EDT 失真）**：
  - 严格保持 `① 背景高亮 → ② 逐 run 剪影阴影 + 外描边 → ③ 主填充 / 图标 / 图片 → ④ 下划线与删除线` 四通道顺序。
  - **`fillSource` 跨字连续图片填字**：若源为带 `crop` 的项目图标，先切出独立子 `Pixmap`（复刻 `iconTile`），再构建绑定**块局部坐标系**的 `SpreadMode::Repeat` 图案画刷填充 `skrifa` 字形路径，确保横排跨 run、跨瓦片平铺相位绝对连续。
  - **精确圆周环印描边（`oc_ring_outline`）**：忠实实现 [paintSilhouette.ts:57-82](file:///D:/opencard/main/opencard-app/src/features/card-rendering/painter/paintSilhouette.ts#L57-L82) 的 $N = \text{clamp}(\lceil 2\pi r \cdot \max(s_x, s_y) \rceil, 8, 128)$ 圆周等角 `source-over` Alpha 累积 $A = 1 - \prod_{i=0}^{N-1}(1 - \alpha(p - d_i))$，再 `BlendMode::SourceIn` 填色。通过**非零 Alpha 紧包围盒裁剪 + SIMD 行混色 + 未着色 Alpha 遮罩 LRU 缓存**（改描边颜色时 0ms 直接复用遮罩），兼顾半透明毛边 100% 物理保真与毫秒级速度。
  - **柔和剪影阴影（`oc_silhouette_shadow`）**：取**含自身外描边与装饰线**的完整不透明掩膜，按 `max_scale = min(1.0, 16.0 / shadow_blur)` 降采样至受限分辨率离屏层（复刻原版 `SHADOW_BLUR_MAX_DEVICE_PIXELS = 16`），执行 $O(W \cdot H)$ 三趟可分离盒式高斯卷积（标定 Canvas `shadowBlur → σ = 0.5 * blur`），`SourceIn` 一次着 `shadowColor` 后双三次插值贴回。

---

### 3.2 10%–2000% 交互视口、OBB 命中、3D 翻牌与百卡 300 DPI 导出

- **相机数学与逐帧平滑**：
  - 严格复刻 `screen_pt = pan + mm * (96.0 / 25.4) * zoom`（`zoom ∈ [0.1, 20.0]`），滚轮 `δ = clamp(delta, -240, 240)` 以鼠标锚点更新**目标相机** `next_zoom = target_zoom * exp(-0.0015 * δ)`，每显示帧 `current += (target - current) * 0.25` 直至残差 `< 0.001` 归位（不擅改弹簧物理）。
- **双层相机解耦 + 拖拽三层分离视口（`OcCardStage`）**：
  - **永不分配整卡 2000% 巨型位图**（63×88mm 在 2000% × DPR 2 下整图高达 `483 MiB`，而可见窗口仅 `~3–8 MiB`）。
  - **平移/缩放手势期（0ms 跟手）**：直接通过 NSH 原生 `Animator` `pan_values` 变换当前已缓存的 `512×512` 物理像素瓦片组（Spike 3 微基准 `300 ns`，240 Hz 真机手势提交中位 `4.185 ms`）；**`pixelated: true` 的像素风图层在预览变换期单独挂载 `Nearest` 采样器**（消除 Spike 3 报告指出的低清缓存放大发糊窗口）。
  - **停手 80ms 高清重栅**：后台 `spawn_blocking` 按最新 `camera_generation` 仅重放与当前可视区（外扩描边/阴影/采样反向计算的精确 `halo`）相交的绘制指令，全局相位矩阵仅在末端减去瓦片整数物理原点，确保图案、渐变、虚线跨瓦片零接缝，完成后经 `ImageSrc::rgba` 原子换代（禁淡入过渡）。
  - **块拖拽/旋转期**：按下瞬间拆分为 `Under`（下层静态缓存）、`Active`（选中块）、`Over`（上层静态缓存）三层，移动鼠标全程仅更新 `Active` 层的仿射矩阵与矢量辅助层（8 控制柄、44pt 旋转臂、解析式平滑衰减 15° 旋转刻度盘、8pt 吸入 / 12pt 释放双阈值吸附线），松手提交单条几何 `Intent`。
- **OBB 命中测试**：在 `oc-domain::geometry` 中以 `f64` 逆绘制序遍历，世界 AABB 粗筛后乘节点逆世界矩阵落回局部盒，并逐级校验所有 `clip == true` 祖先的有向多边形包含关系；框选采用分离轴定理（SAT）精确判定旋转平行四边形相交。
- **3D 正反面翻牌**：
  - 复刻 [useCdeFaceFlip.ts](file:///D:/opencard/main/opencard-app/src/features/card-designer/useCdeFaceFlip.ts)：锁定视口指针，预热正反两面当前相机瓦片，仅旋转卡牌舞台（标尺与 HUD 不动）。
  - 单条原生线性时钟（总长 `--oc-duration` 默认 `150ms`，随过渡速度缩放，`off` 或 `reduceMotion` 直接瞬切）：前半 `0 → 90°`（`ease-in`），后半 `-90° → 0°`（`cubic-bezier(0.1, 0.8, 0.2, 1)`），透视距 `perspective = 3 * stage_width`；正反两面可见性用 `f32::from_bits(0.5f32.to_bits() - 1)` 互斥断点在 `90°` 投影零宽帧原子翻转，彻底告别浏览器首帧发糊与 `nextTick` 等待。
- **百卡 300 DPI 三模式导出（`oc-workspace::export`）**：
  - 点击导出即冻结不可变的 **`CommittedFreeze`**（拒绝任何 `Overlay` 草稿，导出途中用户在 UI 切主题、翻面、改字均不影响导出批次）。
  - **有界内存流水线**：A4 300 DPI 单页 RGBA 约 `33.19 MiB`，采用**页级滑动许可证窗口（最多 `K = 2` 页在途，`~66 MiB` 封顶）** + `rayon` 线程池（预留 1 核给 UI 交互），静态母版隔离层跨实例复用，每面/每页检查 `CancelToken`，取消即清理临时文件绝不留半成品。
  - **三种产物严格保真**：① **单图**：`px = round((mm + 2 * bleed) * dpi / 25.4)`，PNG 保透明，JPEG 先铺 `#FFFFFF`；② **300 DPI 拼版 PDF**：严格执行 [exportImposition.ts](file:///D:/opencard/main/opencard-app/src/features/exporting/exportImposition.ts) 背页整纸坐标镜像（`backX = W - cellX - cellW`，不翻牌面文字）、出血外 1mm 起长 3mm 裁切线（剔除穿邻卡段）、线宽 `max(1, 0.09 * dpi / 25.4)`（300 DPI 下 `1.063 px`）、`0.95` 质量 JPEG 编码（[composeExportPage.ts](file:///D:/opencard/main/opencard-app/src/features/exporting/composeExportPage.ts)），由流式 `Write` 改造的 65 行 PDF 1.4 写入器逐页落盘 `/DCTDecode` 图像流与 `xref`；③ **实体对象（`.ocobject/`）**：生成目录与正反无出血成品图 + `object.json`（声明全部槽位，仅可见槽位写入保留三位小数的毫米世界 AABB `layout`，绝不混入阴影包围盒）。

---

### 3.3 所见即所得富文本编辑器（`OcRichTextEditor`）

**核心决策：借 NSH `rich_editor` 公开无头 ProseMirror 状态机之“脑”，配 `oc-render::paint_text_block` 同源光栅之“眼”，挂 `1×lineHeight` 原生透明 `<Input>` 之“耳”。**

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ TSX 工具栏：撤销/重做 · 字体/字号补全 · 粗斜下划删除 · 列表 · {{}} · 图标 · 取色器 │
├─────────────────────────────────────────────────────────────────────────┤
│ MarkupSheet (Rust 原生组件)                                             │
│  ├─ 底层墨迹层 (ImageSrc::rgba)：直接调用 oc-render 四通道文字/剪影绘制器 │
│  │    · 100% 真实渲染 textStroke 圆角外描边、textShadow 柔影、fillSource  │
│  │    · 100% 真实渲染 {{binding}} 胶囊、着色/裁切 ProjectIcon、列表标号  │
│  │    · 按段落缓存布局与位图，单键仅重绘脏段 (Spike 1 实测 p50 = 1.22ms) │
│  ├─ 覆盖交互层：选区高亮（失焦保留 28% accent 选区）、独立闪烁光标、预编辑下划线 │
│  ├─ 透明原生 <Input> (1pt × lineHeight, opacity 0.01)：精确钉在光标物理坐标 │
│  └─ 左下固定 <OcScaleBar>（96/25.4 DIP/mm 物理比例尺，OpenCard Numeric） │
└─────────────────────────────────────────────────────────────────────────┘
```

1. **为什么不用全自研编辑状态机，也不用内置 `RichEditor` 视图？**
   - 内置 `RichEditor` 的 `TextSpan` 与 `MarkView` 无法绘制跨字连续贴图填字与圆角外描边；而从零手写列表缩进/拆分、跨原子节点选区映射与软换行光标亲和性极易踩坑。
   - [nsh-base/src/rich_editor/mod.rs:26-35](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-base/src/rich_editor/mod.rs#L26-L35) 已将无视图依赖的 **`model / state / transform / commands / extensions`** 全部 `pub` 公开！直接复用其 `EditorState` 与 `StepMap` 处理选区、列表与分段 mark 切分，既省去 2,000 行脆弱状态机代码，又让画面 100% 由 `oc-render` 掌控。
2. **零丢失 `Card Markup` 磁盘编解码与双向定位尺（`Stops`）**：
   - 存储唯一真相是 `Card Markup` DSL（已过 Gate 2 120/120 微分测试，包含 80 正常 + 40 诊断样本）；文档未发生编辑时原样返回 `initialSource`（零规范化扰动），富文本/源码双模式按 [useRichTextSession.ts](file:///D:/opencard/main/opencard-app/src/shared/ui/rich-text/useRichTextSession.ts) 单写者 `flush` 交棒，源码态坏输入保留原文本与行列诊断。
   - 每个段落维护稀疏双向定位表 `Stops`：`DSL UTF-8 字节区间 ⇄ PM UTF-16 位置（原子占 1） ⇄ HarfRust 字素簇 ⇄ 视觉插入点坐标 + 行首尾 Affinity`，点击、拖选、双击选词、上下行保持目标 X 坐标、IME 候选锚点全部查同一张表。
3. **非历史瞬态颜色悬停预览（`EphemeralPreviewOverlay`）**：
   - 打开 `OcColorPicker` 时捕获 `SelectionBookmark`（随 `Transaction::mapping` 左右映射，跨删除自动失效）并绘制失焦保留选区；鼠标滑过色盘只更新 `Overlay` 的瞬态 `InlineStyleSpec` 触发重绘，**0 次事务入历史栈**（Spike 1 实测悬停/取消 `Undo/Redo = 0/0`）；点击确认才提交单条 `setMark` 事务（纯色前景自动清除 `fillSource`，改背景保留 `fillSource` 与描边）。
4. **三端中文输入法（IME）四态幂等协议**：
   - `Idle` → `Composing(ticket, bookmark, baseline)`（预编辑串作为临时片段排入当前段落让后续文字真实让位并画下划线，屏蔽快捷键/补全抢 `Enter`/`Esc`、禁止受控回写 `input.value`）→ `Ending`（按 NSH “先 `onChange` 后 `onCompositionEnd`” 时序，以同一 `ticket` 对比 `baseline` 一次性合并提交单条撤销记录，不能按字面去重以免吞掉连续输入的“人人”；无变更则为 `Esc` 取消，零历史）→ `Flush`（切源码或保存前调 `commitComposition()` 并等待终态回执）。
   - 双击或选中按 `Enter` 激活 `{{binding}}` 胶囊时，在胶囊精确包围盒弹出带引用自动补全的内联 `<Input>`；选中 `ProjectIcon` 时锚定浮出替换条。

---

### 3.4 无损零噪声磁盘持久化与撤销/重做架构（`oc-domain` + `oc-workspace`）

1. **原文区间外科切片（`Source + SpanIndex + Splice`）**：
   - 使用 `jsonc-parser`（关闭注释与尾逗号扩展的严格 JSON CST 模式）解析出有序对象成员与数组元素的精确字节偏移 `SpanIndex`，原始字节 `Arc<[u8]>` 常驻会话基线。
   - **未改不写、局部只切脏区间**：打开后未编辑或撤销回初始版本绝不写盘；修改单个属性仅替换该值的 value token 区间；新增/删除键在所属父对象缩进层级内拼接相邻逗号；新生成的有限浮点数采用 **`ryu-js`** 格式化以 100% 匹配 V8 `JSON.stringify` 数字词法。
   - **文件尾换行严格对齐原版 writer**：新建 `.ocdocument` **不带末尾 `\n`**（[storage.ts:17](file:///D:/opencard/main/opencard-app/src/entities/card/storage.ts#L17)）；`.ocstate`、`.ocblock`、`.opencard/exports/*.json` **带末尾 `\n`**；存量文件保持其原有换行符（LF/CRLF）与未知字段纹丝不动，实现真正的 **Git 零噪声 Diff**。
2. **三态继承求值（`TriField<T>`）与 `ReadAt` / `ReadTicket` 增量引擎**：
   - `TriField<T>` 显式区分 `Absent`（继续沿 `extends` DFS 后序继承链查找）、`ExplicitNull`（从投影移除该键，取字段 schema 默认值）、`Present(T)`（当前实例覆写）；重置操作（Reset）严格编译为**删除键（`Absent`）**而非写入 `null`。
   - 每次求值产出 `ReadAt { read_origin, write_target, resource_scope, span_id }` 并向当前片段登记 `ReadTicket`（包含“某资源路径查找未命中”的负读票）。当字段变更时**先换票、再比输出值**：例如在表格中将继承母版的 `7` 显式覆写为常量 `7`，换票后该格 `origin` 变为 `Own`（表格底色与重置按钮立即刷新），但因求值结果仍为 `7`，**直接同值截断，卡牌排版与光栅 0 次重算**！
3. **统一资源地址与单队历史（`AddressAdapter` + `ContentHistory`）**：
   - 继承 [resourceAdapters.ts](file:///D:/opencard/main/opencard-app/src/features/workspace/services/resourceAdapters.ts) 思想：`.opencard/project.json`、`fonts/fonts.json`、`blocks/blocks.json`、`locale.json` 及拆分为多目录的 `icons/<series>/icon-set.json` 统一暴露为规范文本地址。
   - `ContentHistory` 保存正逆字节补丁 `Splice`、前后选区及关联资源租约，300ms 窗口内仅合并相同 `(family, target)`，总预算 `32 MiB`；保存采用**同目录临时文件 + `sync_all` + 原子重命名替换**，并以 `(path, post_write_blake3)` 精确抵消 `notify` 监听回声（绝不用时间窗盲吞外部并发修改）；保存 `rev B` 途中若用户继续输入 `rev C`，落盘回执仅将 `saved_rev` 推进到 `B`，界面保持 `C` 为 dirty，撤销回 `B` 时自动变干净。

---

### 3.5 67 色双速主题（34+33）、窗口材质、3 枚着色器、Linux 毛玻璃与浮层

1. **原汁原味 `styles.css` 34+33 双轨原生主题时钟（`OcThemeClock`）**：
   - **端点精确复刻**：将 [theme.ts:139-256](file:///D:/opencard/main/opencard-app/src/shared/ui/foundation/theme.ts#L139-L256) 的 3-seed（`--oc-bg-base`、`--oc-fg-default`、`--oc-accent` + `accentNeighborAngle`）sRGB 分量混合、HSL `-50°` 邻色、`1.2` 亮暗偏置、WCAG `4.5:1` 可读对比度收敛及 OKLCH 图标色完整移植入 `oc-domain::theme`，编译期静态断言 67 个颜色 Token 一字不漏。
   - **零 `set_theme()` 缓存抖动**：每窗口持有唯一原生 `AnimatedValue` 线性进度 `u ∈ [0.0, 1.0]`，总时长 `1200ms / speed`（`0.5x→2400ms`、`1x→1200ms`、`2x→600ms`、`off` 或 `reduceMotion` 瞬切）。**过渡全程 0 次 `set_theme()` 调用**（彻底避开 `nsh-core/src/core/classes.rs:1574` 全树 `resolved_styles.clear()` 重算卡顿）：
     - **连续轨（34 个底色 / 边框 / 强调 / 滚动条 / Diff 边框色）**：因 NSH `Animator` 底层按 `u8` 通道分段线性插值（`graph.rs:2673`），切换起点处由 Rust 将 `bezier(0.2, 0, 0, 1)(u)` 作用下的预乘色彩曲线采样为 48 段高精度色标喂给 `u.interpolate_colors(...)`，绑定至视图 `background / border_color` 与 Shader uniform。
     - **半程瞬切轨（33 个文字前景 `--oc-accent-fg`、`--oc-fg-*` 与全部语义/文件/块图标色）**：按**未经缓动的墙钟 `u = 0.5`**（1x 下精确 `600ms`）采用相邻浮点数断点：
       ```rust
       let pre_half = f32::from_bits(0.5_f32.to_bits() - 1); // 0.49999997
       let discrete = u.interpolate_colors(&[0.0, pre_half, 0.5, 1.0], &[old, old, new, new]);
       ```
       零定时器、零脏中间帧，在底色越过中点的同一帧利落翻转文字与图标对比度（Spike 3 真机验证 33/33 全部命中）；中途反向切主题时读取当前 `u.value().await` 采样瞬时展示色作新起点无缝衔接。
2. **40pt 隐藏标题栏、系统材质与 75% 薄纱**：
   - 标准 NSH `<Window titleBar={{ style: "hidden", height: 40, controls: "system" }}>` + `<TitleBar>` 自动避让系统按钮与拖拽区（严禁自建双 HWND 伴生窗）。
   - **Windows 11 (Build ≥ 22621)**：设置 **`backdrop="sidebar"`**（对应 [shell.rs:325](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-platform-windows/src/shell.rs#L325) `DWMWA_SYSTEMBACKDROP_TYPE = 4` **Mica Alt**，Gate 4 真机已验；Win10 自动退回实色底并按原版置灰开关）。
   - **macOS**：透明窗口根视图设置 `macos={{ backdrop: { material: "underWindowBackground", blending: "behindWindow", state: "followsWindowActiveState" } }}`。
   - **75% 主题底色薄纱**：仅在系统材质生效时，于窗口根底铺**唯一一层** `with_alpha(bg_base, 0.75)`，撤去内层 `base` 底色；全局 `--oc-border-width = 1.0 / dpr` 实现物理 1px 锐利边线；构建期将 `JetBrainsMono-numeric.woff2` 解包为 TTF 一次性注册为 `"OpenCard Numeric"` UI 专用读数字体。
3. **三枚实时着色器 + 五处统一毛玻璃 `<OcGlassSurface>`**：
   - **`WelcomeGravityField`**（`GpuView`）：Rust 端按 `dt ≤ 0.05s`、最大子步 `1/240s` 积分 16 颗平方反比下落球（`GM = 0.01`）+ 6 颗反向交错边缘起伏球，写入 `array<vec4f, 22>` uniform；WGSL 累加场 `r² / max(d², 1e-8)`，用 `fwidth(field)` 屏幕导数计算抗锯齿边与 `5px * dpr` 磨砂过渡带（`grain = 0`）。
   - **`AppearanceShaderPreview`**（`<Shader>`）：1:1 移植 `waterfall`（桶形畸变 + 逐行随机速度栅格导轨）与 `dot-noise`（4 倍频 FBM 流动圆点阵），主题色 uniform 直连 `OcThemeClock`。
   - **`OcPhaseImage`**（`GpuView`）：绑定 `phase_map`、可选 `brightness_map`（无图时绑中性占位纹理）与 256×1 循环 OKLab 调色板纹理，精确执行 `fract(luma * span - phase)`、`0.72..1.18` 亮度调制、`smoothstep(0.02, 0.98, alpha)` 与 `contain/cover/fill` 裁切，离屏或 `reduceMotion` 时自动停帧（`animating = false`）。
   - **五处局部毛玻璃 `<OcGlassSurface>`**（仅用于 `OcCard` / `OcAlbum` / `OcPanel` / `ProjectCoverField` / `SettingsPageContent`，绝不塞进滚动列表行）：按 [theme.ts:320](file:///D:/opencard/main/opencard-app/src/shared/ui/foundation/theme.ts#L320) 强度 $I \in [0, 100]$ 映射 $\text{blur} = 0.24I\text{ pt}$、$\text{saturate} = 100\% + 0.4I\%$、面板色不透明度 $100\% - 0.4I\%$（$I=0$ 直接实色）。Win/Mac 走原生局部 `backdropFilter`；**Linux GTK4 走底层扩大 $3\sigma$ 采样框的 `<Shader>` `sample_backdrop(uv)`**（预乘空间对称高斯/Vogel 采样 → 解预乘 → 饱和度矩阵 → 叠 `bg-surface` 薄纱 → 圆角 SDF 裁回，前景文字置于兄弟上层绝不自糊；静止/遮挡期停采，无 GPU 自动退回主题半透明实底）。
4. **欢迎页 3D 封面墙、全部 13 个微动效与三大交互标准件**：
   - **3D 封面墙**：保留启动随机种子、10×6 周期八邻域无重复排布与隔行隔列项目封面混入，`perspective: 900pt` + `rotateX(6°)` + `rotateY(-9°)` + `scale(1.2)` + `240s` 线性周期无缝漂移，侧栏悬停项目去模糊放大至 `1.18`。
   - **13 个 `@keyframes` 全量原生销账**：`oc-switch-thumb-on/off`（固定盒内双边独立推进 `12→18→12pt` 胶囊，拒绝圆角拉伸变形）、`selection-frame-enter`、`selection-handle-enter`（8 柄 12ms 错峰 `scale 0.7→1`）、`card-viewport-status-flash`、`card-info-value-highlight`、`oc-skeleton-shimmer`（离屏即停的扫光 Shader）、`settings-focus-pulse`、`oc-tree-drag-flow`、`oc-overflow-text-pan`（实测溢出宽度后 4s 首尾各停 15% 往返）、`about-content-enter`、`welcome-cover-wall-cover-in/drift` 全部接入 `OcMotion` 倍速表。
   - **浮层秩序与标准件**：严格锁定 `内容(0) → 壳浮控(10) → 拖拽预览(20) → 浮层(100) → 文件拖放(200) → 模态(1000+) → 提示(2000)`；`OcTutorial` 用圆角矩形 SDF `min` 并集挖孔（多洞重叠不反填）+ 实时锚点连线 + 同几何指针拦截盾；`OcColorPicker` 用 12 行 WGSL 物理整数格棋盘替代 `repeating-conic-gradient`；`globalTooltip` 单例状态机精确执行 `350ms` 首显、`400ms` 同组热窗零淡入瞬切、`80ms` 跨缝桥接与省略号自动补全。

---

### 3.6 200×100 异构转置数据表格（`OcTransposedGrid`）与双向 `.xlsx`

1. **单横滚 + 反向抵消冻结列 + 双轴前缀尺（真机已证 0 px 错位）**：
   - 弃用定高禁指针的 NSH `DataTable`，采用 Spike 3 §C 在 126 帧高速横滚下实测 **0 px 整像素偏差**的黄金结构：
     ```text
     Scroll(horizontal, scrollValue = x)                  ← 全表唯一横向物理滚动源（整树天然 -x）
       └─ View(width = fieldColW + ΣcardColW + tailColW)
            ├─ HeaderRow: [Corner 绑 translateX(+x)] [F: Blueprint] [G..: 卡牌实例列] [+]
            └─ List(vertical, scrollValue = y)            ← 全表唯一纵向虚拟化滚动源
                 └─ VirtualRow(face-header | block-header | field-row):
                      [不透明冻结字段列 绑 translateX(+x), z 置顶截断点击] [可见列窗口 firstCol-2 .. lastCol+2]
     ```
   - **双轴前缀数组定位**：列边界按 `X[j] = round(dpr * Σw[0..j]) / dpr` 统一舍入防亚像素缝隙；行纵轴采用 `Y[i] = Σbase_h[0..i] + (i > focused_multiline_row ? expanded_delta : 0)`——既支持 `face-header`（36pt）、`block-header`（28pt）、`field-row` 及多行富文本聚焦展开，又无需挂载 20,000 个控件即可 `O(log N)` 二分直达任意 `revealCell(cardId, blockId, fieldKey)`（含 1600ms 身份绑定高亮）。
   - **单活动编辑租约**：可视区单元格渲染真实轻量化属性控件与覆写重置动作条；同一时刻仅一个活动输入租约持有焦点与 IME，行滚出可视区时保活至组合提交完毕，绝不串入回收槽位。
2. **双向 `.xlsx` 工作簿（`oc-host::xlsx`）**：
   - **导出（`rust_xlsxwriter 0.107`）**：100% 对齐 [cardDataWorkbook.ts](file:///D:/opencard/main/opencard-app/src/features/card-designer/cardDataWorkbook.ts)——`Card Data` 冻结 `F3`、隐藏第 1 行 ID 与 A/B 列（`blockId`/`fieldKey`）、写入 Agent 说明、C/D 列按面与块合并（先清空从属格再合并）、三层交替主题淡底色与田字细边框、中西文双宽估算列宽、布尔/枚举下拉数据验证、数据格与右侧新增卡牌拓展列解锁并启用允许插列的工作表保护、注释行下方直至 `1,048,576` 行写入单条 `ROW()>noteRow` 的 `FormatPattern::LightUp` 斜线条件格式，以及 `veryHidden` 且受保护的 `_OpenCard` 元数据表（`opencard-data-table` / `version = 1` / `documentId`）。**仅直接继承母版的格子写 `=$F<row>` 公式 + 缓存结果**；继承自其他卡牌的格子写当前值。
   - **导入（`calamine 0.40` + 流式 `quick-xml` `<f>` 提取器）**：先校验 ZIP 容量与 `_OpenCard` 元数据，经 `workbook.xml.rels` 定位真实 worksheet XML（不硬猜 `sheet1.xml`），流式解析 `<c r="..."><f>`（含 `t="shared" si="..."` 共享公式坐标展开），再结合 `calamine` 缓存值：
     - 实例格为空或公式规范化后等于 `F<row>` → 产出 `reset: true`；
     - 母版格含公式或出现其他非法公式 → 精确报单元格地址错误并整体回滚；
     - 继承自其他卡牌的格子若值未改则保持原继承，若用户在 Excel 中将母版继承公式改写为**同值纯文本字面量**则精确识别为显式覆写；无 `cardId` 但第 2 行有列名则批量创建新卡牌实例；同一读写核通过列参数同时复用给词典工作簿（`B` 列继承）。

---

### 3.7 纯原生 PDF 预览、代码编辑 + Diff + `OcCodeMinimap`、同名字体隔离与 SFNT 修复

1. **纯 Rust 零 WebView PDF 预览（`oc-render::pdf` — `hayro 0.10.0`）**：
   - 采用 Spike 2 实机验过的 **`hayro 0.10.0` + `hayro-syntax` + `hayro-interpret` + `hayro-cmap`**（纯 Rust、零 C++、无 AGPL 传染，净增仅 `~6.55 MiB`）。
   - **交互与内存护栏**：纵向 `<List>` 虚拟化页流，支持页码跳转、适宽、整页、`25%–400%` 缩放与滚轮页内平移/边缘翻页；缩放时先做图层几何拉伸，64ms 防抖后由后台单活动任务按物理 `DPR` 补偿倍率光栅化（单页上限 `8192px` / `2000 万像素`，结果入 `128 MiB` 页/瓦片 LRU，按递增 `request_rev` 丢弃过期帧）；`Ctrl+F` 通过自定义 `hayro_interpret::Device` 收集 `GlyphRun::as_unicode()` 与页内坐标框实现当前页/跨页文本搜索与高亮，扫描/纯图页明确提示“无文本层”；遇到极罕见加密或损坏外部 PDF 显式展示错误码诊断条与“使用系统默认应用打开”按钮。
2. **原生代码编辑器、并排 Diff 与 `OcCodeMinimap`**：
   - 主编辑器与并排对比直接采用 NSH `nsh/base` 的 **`Editor`**（`13pt / 20pt`、`Consolas` 等宽栈、折叠、搜索替换、诊断装饰、1-based 状态栏行列联动）与 **`DiffView`**（`Split` 并排只读、行内词级高亮、未变区折叠）。
   - **`OcCodeMinimap`（`~200` 行 Rust 软画布组件）**：复用 `two-face + syntect` 与 `EditorToken::from_scope` 将代码行按主题色采样至 `92pt` 宽（高度封顶 `4096px`）的 RGBA 缓冲，仅在文本、折叠表或主题变化时增量重绘；滚动期零重绘，仅由 `onScroll(offset, contentSize, size)` 移动独立半透明视口滑块；Diff 模式下读取 `DiffView::hunkBounds()` 与 `visible_range` 多区间表精确对齐增删空白占位行；**针对 Spike 2 实测到的并排 Diff 连续拖动最慢 `31 ms` 回调**，在 Minimap 拖拽端加入**每渲染帧最多一次（16ms/8ms 节流合并）的 `setScrollOffset` 闸门**与单向 `epoch` 防回环锁，消除滚动事件积压合帧。
3. **同名字体字节隔离（`FontVault`）与纯 Rust 字体修复（`oc-sfnt`）**：
   - **铁律：项目字体与 Git 历史字体一律禁止调用 NSH 全局 `register_font`！**
   - `FontVault` 以 `(ScopeId, Blake3Digest, FaceIndex, VariationAxes)` 为唯一物理键。`FontPreviewEditor` 与 `FontDiffView`（三档 `1 : 0.5 : 0.25` 试排 + `8×4` 字形覆盖网格）每次在独立内存字体上下文（`fontique::Collection { shared: false, system_fonts: false }` + `skrifa` + `harfrust` + `tiny-skia`）中将左右两版同名字体字节各自光栅为 `ImageSrc::rgba`（Spike 2 真机验证左右差异 `32,477` 像素、互换与重开串扰 **0 像素**、关闭后 `Weak::upgrade() == None` 零滞留）。
   - **`oc-sfnt`（纯 Rust 移植 [trueTypeFontRepair.ts](file:///D:/opencard/main/opencard-app/src/features/workspace/services/trueTypeFontRepair.ts)）**：支持 `.ttc/.otc` 集合多字面拆包（`≤ 256` 面）；当字体加载校验失败时，自动对 `glyf` 型 TTF 取 `repaired_count = min(maxp.numGlyphs, loca_entries - 1)`，裁齐 `maxp / hhea / hmtx / loca / glyf`，用 `read-fonts` 提取有效码点映射重建 Format 12 `cmap`，重算全表 4 字节对齐校验和与 `0xb1b0afba - sum` 的 `head.checkSumAdjustment`，经塑形器复验通过后生成内存修复副本（不静默篡改用户原文件，显式保存才落盘）。

---

### 3.8 零轮询异步通道、Git/监听/`.ocpack` 服务、打包、DXC 守卫与三端零 WebView 核验

1. **零轮询异步事件流（`#[class] OcEventStream`）与三级背压策略**：
   - 采用 Spike 1 §B 真机验证的 NSH `Instance` 异步方法 + 跨线程 `Waker` 唤醒模式（往返 p50 `0.191 ms`，空闲 `0` poll）：TSX 挂起单个 `await stream.nextBatch()`，后台线程有数据时唤醒 Waker，组件卸载时严格遵循 **`stream.close() → await loopExit → stream.dispose()`** 生命周期。
   - **三级背压分流（绝不乱丢可靠事件）**：
     - *可靠有序道*（命令回执、保存完成、外部打开 `OpenRequest`、任务终态）：有界 FIFO 队列，绝不丢弃；
     - *路径归并道*（`notify 6.1` 文件监听）：复刻 [lib.rs:26-40,145-195](file:///D:/opencard/main/opencard-app/src-tauri/src/lib.rs#L26-L40) 的 **120ms 窗口 / 256 条上限**、过滤 `.git` 但**保留 `.opencard/packages/`**、`structure > content` 升级合并；若极端操作溢出上限，置位一次 `needs_full_rescan = true` 触发目录增量重扫，绝不静默漏文件；
     - *最新覆盖道*（导出百分比、网络下载字节进度）：按 `job_id` 仅保留最新一帧快照。
2. **无缝继承 `src-tauri` 5,506 行成熟服务 + `.ocpack` v3 `mmap` VFS**：
   - 原仓 `git_service.rs`（`git2 0.21`，每仓 `RwLock` 写串行、只读 revision 物化快照租约、泳道分色分页树状时间线）、`project_directory.rs`（单层 256 条游标分页、自然序目录优先排序、徽章数到 `100` 即停显示 `99+`）、`network_resource.rs`（100 MiB 限额、10 次重定向、流式取消）、`app_storage.rs` 剥离 `#[tauri::command]` 外壳后直接迁入 `oc-host` 并在 Tokio 多线程 `block_in_place` / `spawn_blocking` 下运行（Gate 5 已实测通过）。
   - **`.ocpack` v3 内容寻址 `mmap` VFS**：完整保留 `opencard-resource-package-content\0v3\n` 指纹域、NFC 路径规范化、排除 `.opencard/fingerprint.txt` 自身及防压缩炸弹限额（归档 64 MiB / 展开 256 MiB / 10,000 项 / 深度 32 / 压缩比 200）；校验通过后以 `<cache>/packs/<sha256>.ocpack` 内容寻址存储，通过 `memmap2` 映射并建立内存 ZIP 中央目录索引供渲染器与图标集直读，**消灭 Windows 上数千小文件解压风暴**（仅外部编辑器打开时按需懒物化单文件）。
   - **Markdown 文档预览**：采用 `pulldown-cmark`（`html = false`、开启 GFM 表格/删除线与软换行 `breaks`）加前置 `[[icon:...]]` 范围扫描器，直接映射为 NSH 原生块组件与内联 `OcProjectIcon` 图像附件，彻底覆盖文档页、关于页与更新日志（`RELEASE_NOTES.md`）。
3. **系统集成与 Windows DXC+DXIL 双 DLL 防爆盾**：
   - **单实例与 4 扩展名关联**：`nsh.json` 开启 `singleInstance: true`，精确注册原仓 [tauri.conf.json:53-111](file:///D:/opencard/main/opencard-app/src-tauri/tauri.conf.json#L53-L111) 与 [external_open.rs:92](file:///D:/opencard/main/opencard-app/src-tauri/src/external_open.rs#L92) 的 4 类外部关联：**`.ocdocument`、`.ocblock`、`.ocpack`、`.octemplate`**（同时支持打开 `.opencard/{project,fonts,locale,manifest}.json` 与拖拽任意盘符/UNC 跨卷项目目录）；启动先订阅 `openFiles / secondInstance` 再排空冷启动参数。
   - **Windows 独立文件图标与 `explorer.exe` 定位**：原样保留 `file_type_icons.rs` 启动时幂等写 HKCU `DefaultIcon`（为 `.ocblock` / `.ocpack` 绑定独立 `ocblock.ico` / `ocpack.ico` 并按指纹触发 `SHChangeNotify`），以及 `explorer.exe` `raw_arg("/select,\"path\"")` 引号外置逻辑。
   - **Windows DXC + DXIL 双锁定守卫**：鉴于 Gate 4 真机复现 PATH 中旧版 `dxcompiler.dll` 引发 `0xc000001d` 崩溃，且实查 `nsh-cli/src/windows.rs:61-66` 仅复制 `dxcompiler.dll` 未复制 `dxil.dll`，构建打包脚本 `verify-release-clean.rs` 在生成安装包与 `.zip` 升级包**之前**，强制将经过 SHA-256 校验的同版 Windows SDK x64 **`dxcompiler.dll` + `dxil.dll`** 及许可证一并注入 `OpenCard.exe` 同级目录，并在原生扩展初始化早期调用 `SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)` 锁死加载顺序。
   - **自动更新**：使用 `nsh update-manifest` 对注入完所有 sidecar 后的最终三端归档生成 `latest.json` + `latest.json.sig`，内置固定公钥验签更新。
4. **三端交付物「真·零 WebView」四重审计门禁（含 Linux 包元数据清洗）**：
   - **第 1 道（编译期特性裁剪）**：TSX 严禁出现 `<WebView>` 或动态未知 `import()`，使 `nsh-cli/src/native_features.rs:197` 自动裁掉 `webview` feature；CI 对生成的 `.nsh/rust/*-app/Cargo.toml` 执行 `cargo tree -e normal` 断言零 `webview2-com` / `webkit6`（Spike 2 `app-graph.txt` 已验证）。
   - **第 2 道（macOS 零空闲预热）**：`nsh.json` 的 `capabilities` 严禁声明 `webview`，确保 [nsh-platform-macos/src/native.rs:685](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-platform-macos/src/native.rs#L685) `warm_web_later()` 在首行 `!access.allows_webviews()` 即直接返回，绝不在空闲帧初始化 `WKWebView` 或 `WKWebsiteDataStore`。
   - **第 3 道（Linux `.deb` / `.rpm` 元数据去 WebKitGTK 清洗 —— 零 Fork NSH）**：针对一手查出的 [nsh-cli/src/linux_pkg.rs:26-28](file:///D:/opencard/research/nsh-ecosystem/nsh/crates/nsh-cli/src/linux_pkg.rs#L26-L28) 硬编码 `DEB_DEPENDS = "libgtk-4-1, libwebkitgtk-6.0-4"` 与 `RPM_REQUIRES = &["gtk4", "webkitgtk6.0"]`，由应用侧后置打包工具 `scripts/verify-release-clean.rs` 在 `nsh package --target linux` 产出 `.deb`（纯 `ar` + `control.tar.gz`）与 `.rpm` 后，原地解开控制头将依赖精确重写为仅 `libgtk-4-1` / `gtk4` 并重算校验摘要（后再执行 `nsh update-manifest` 签名），确保无 WebKitGTK 的干净 Linux 发行版 `apt/dnf` 直接安装启动，完全无需 Fork NSH！
   - **第 4 道（二进制导入表与运行期进程/模块扫描）**：CI 检查 Win PE 导入表无 `WebView2Loader.dll`、Linux ELF `DT_NEEDED` 与运行期 `/proc/self/maps` 无 `libwebkitgtk-6.0.so.4`、三端遍历打开全部编辑器（含 PDF、代码 Diff、富文本、Markdown、更新日志）期间无任何 WebView 子进程或内存模块加载。

---

## 四、外科手术级自造小轮子总账（Surgical Mini-Wheels Ledger）

致敬原作者写作 `matrix2d.ts`（60 行）、`imagePdf.ts`（62 行）、`resourceAdapters.ts`（88 行）的极简主义，全仓仅自造 **9 枚边界锋利、零外部框架耦合、一屏可读的小轮子**（合计约 **1,820 行纯 Rust + 40 行 WGSL**）：

| # | 小轮子名称 | 所属模块 | 单一职责 | 代码预算 | 替代掉的重型依赖或丑陋妥协 |
| --- | --- | --- | --- | ---: | --- |
| 1 | **`Splice & TriField`** | `oc-domain::source` | 基于严格 JSON CST 区间的正逆字节补丁 + 缺失/`null`/值三态投影 | ~240 LOC | 会打乱未知键顺序、丢失转义与尾 LF 约定的全树 `serde` 重序列化 |
| 2 | **`ReadAt & ReadTicket`** | `oc-workspace::eval` | 记录每个字段/资源的（读源、写目标、作用域）三地址与负读票，同值截断 | ~180 LOC | 全量响应式重算或预览/表格/Excel 三套各自为政的继承状态判断 |
| 3 | **`oc_ring_outline`** | `oc-render::silhouette` | 非零包围盒裁剪 + SIMD 圆周 $N$ 次 `source-over` 叠印 + 未着色遮罩缓存 + 16px 封顶三趟盒模糊 | ~160 LOC | `skia-safe` 矩形核 `dilate`（圆角变方）及二值 EDT（削平半透明毛边） |
| 4 | **`layout_text_block` & `Stops`** | `oc-render::text` | 禁则悬挂标点、尾字距扣除、`vertical-rl` 混排 + UTF-8⇄UTF-16⇄字素簇⇄坐标双向尺 | ~380 LOC | 依赖浏览器 Canvas 测宽或把印刷断行交给不兼容竖排/尾字距的黑盒库 |
| 5 | **`oc_sfnt`** | `oc-render::font` | `.ttc` 拆包、`min(maxp, loca-1)` 坏表截断修复、Format 12 `cmap` 重建与 `head` 校验和 | ~240 LOC | Node `fontkit` 依赖，或污染 NSH 全局表的 `register_font` 改名泄漏方案 |
| 6 | **`oc_pdf_stream_writer`** | `oc-workspace::export` | 流式逐页写出 PDF 1.4 3 对象 `/DCTDecode` JPEG 流与 `xref` 偏移表 | ~75 LOC | 重型 PDF 生成库或将全部百卡高清页积压在单一内存 `Vec<u8>` 中 |
| 7 | **`oc_xlsx_formula_reader`** | `oc-host::xlsx` | 经 `workbook.xml.rels` 流式扫描 `<c><f>`（含 `shared` 公式展开）补足 `calamine` | ~180 LOC | 重型全驻留表格库，或因只读缓存值导致母版继承公式 `=$F7` 退化为死常量 |
| 8 | **`OcThemeClock` & `OcGlassSurface`** | `opencard-native` | 单线性 `AnimatedValue` + 相邻 `f32` 半程硬切驱动 34+33 色轨；40 行 `sample_backdrop` WGSL 玻璃 | ~175 LOC + 40 LOC WGSL | 每帧 `set_theme()` 全树缓存雪崩、误混色的整屏截图 Shader、Linux 毛玻璃降级 |
| 9 | **`OcCodeMinimap` & `OcEventStream`** | `opencard-native` | 92pt 语法/Diff Hunk 软画布缩略条（带 16ms 拖动节流）+ 跨线程 Waker 三级背压异步通道 | ~190 LOC | 塞回 WebView Monaco，或跨线程误调 `!Send` `Callback` 与 `setInterval` 空转轮询 |

---

## 五、并行实施蓝图（Waves 0–5 Worktree-Parallelizable Blueprint）

设计严格的模块目录所有权切分，支持多实现 Agent 在独立 Git Worktree 中零冲突并行推进，每一波均设客观、可自动化重放的硬门禁（Go/No-Go）：

| 波次 | 并行分片（Worktree Ownership） | 交付范围 | 客观自动化验收门禁（不达标不进下一波） |
| --- | --- | --- | --- |
| **Wave 0：地基、构建锁与交付排雷** | 单主干短冲刺（`Cargo.toml`, `nsh.json`, `ext/opencard-native` 空壳, `scripts/`） | 锁定 `nsh-*` rev `d596c3c5`；打通 `OcEventStream`；接入 `dxcompiler.dll + dxil.dll` 双绑与 `SetDefaultDllDirectories`；写好 `check-arch.rs` 与 `verify-release-clean.rs` | 1) `nsh check` + `nsh package` 跑通且 `cargo tree` 零 `webview2-com`、Linux `.deb` 控制头零 `libwebkitgtk`、macOS 零 `webview` capability；<br>2) 恶意旧 `dxcompiler.dll` 置于 PATH 首项时实窗启动零崩溃；<br>3) `OcEventStream` 空闲 2s 内 Waker/poll 增量为 `0`。 |
| **Wave 1：纯核双翼并行（零 UI）** | **WT-1A（`crates/oc-domain`）**<br>**WT-1B（`crates/oc-host`）**<br>**WT-1C（`crates/oc-render` 字体与排版）** | **1A**：`Source/Splice/TriField`、继承求值、`CardMarkup` 120 样本编解码、`matrix2d`/`lengthMath`、`theme.ts` 67 色推导；<br>**1B**：迁移 `src-tauri` 全部服务、`.ocpack` v3 `mmap` VFS、`oc-xlsx` 读写；<br>**1C**：`FontVault`、`oc-sfnt` 修复、`harfrust+skrifa` 六槽排版与 `Stops`。 | 1) 原仓全部 `.ocdocument / .ocstate / .ocblock` 读入写回 **`git diff` 严格 0 字节**，单字段修改后 Undo 逐字节复原；<br>2) `CardMarkup` 120/120 微分测试全绿；<br>3) `src-tauri` 原 45 项测试 + `.ocpack` 1,602 条目校验 + `.xlsx` `10,100` 格双向公式往返（与 ExcelJS 交叉验）全绿；<br>4) 同名字体并发渲染串扰 `0 px`、坏 TTF 自动修复复验通过。 |
| **Wave 2：印版画家、导出器与无头 CLI** | **WT-2A（`crates/oc-render` 画家 & `hayro` PDF）**<br>**WT-2B（`crates/oc-workspace` & `bins/oc-cli`）** | **2A**：8 种块编译为 `Proof`、四通道文字、`fillSource` 连续平铺、`oc_ring_outline` 圆周剪影、`slotFrames`、`hayro` 页渲染与 Unicode 搜索；<br>**2B**：`RenderResourcePort` 注入、`ReadTicket` 同值截断、`ContentHistory`、`ExportRunner`（单图/拼版 PDF/实体）与 `oc-cli`。 | 1) `oc-cli` 跑通整幅渲染 vs 随机 `512×512` 切片回放对比，核心区 **RGBA 差异 0 像素**（零瓦片接缝）；<br>2) 100 张 300 DPI 不重复素材卡拼版导出（`K = 2` 页内存窗口），校验 MediaBox、`0.09mm` 裁切线、背页整纸镜像及峰值 RSS；<br>3) `ReadTicket` 增量与每步清缓存全量求值在 1,000 步随机编辑序列下输出 100% 一致。 |
| **Wave 3：视觉壳、双速主题与核心舞台并行** | **WT-3A（`src/foundation`, `src/components/{base,standard}`, `src/features/{shell,settings}`）**<br>**WT-3B（`OcCardStage` 视口 + `MarkupSheet` 富文本）** | **3A**：40pt 隐藏标题栏、Mica Alt / Vibrancy + 75% 薄纱、`OcThemeClock`（34+33）、3 枚 WGSL/GPU 着色器、`<OcGlassSurface>`、3D 封面墙、13 微动效、`OcDialog`/`OcTutorial`/`OcColorPicker`/`globalTooltip`；<br>**3B**：10%–2000% 双层视口（含 `Under/Active/Over` 拖拽、OBB/吸附、3D 翻牌、像素图 `Nearest` 层）与 `OcRichTextEditor`（无头 PM + 同源画布 + 透明 `<Input>` IME + 瞬态试色）。 | 1) 真机时钟截停 `0 / 400 / 599 / 600 / 700 / 1200 ms` 及连续播放捕获：**33/33 前景与图标在 600ms 精确硬切、零脏中间色**；<br>2) 2000% 缩放停手重栅文字/圆环覆盖率 MAE `< 0.01`，`pixelated` 图全程硬边 4 色；<br>3) 富文本框同参数输出去除光标后与卡面文字块像素一致，悬停试色/取消历史深度增量为 `0`，三端物理中文输入法实敲通过。 |
| **Wave 4：全量工作台与专业编辑器矩阵** | **WT-4A（`OcTransposedGrid` + 属性/词典/注册表工作台）**<br>**WT-4B（`OcPdfViewer` + 代码/Diff/`OcCodeMinimap` + `FontDiff` + `.ocstate` + Git UI + Markdown）** | **4A**：200×100 单横滚转置表、内联控件、Excel 导入导出弹窗、项目/字体/图标/自定义块/包构建器页面；<br>**4B**：PDF 预览与搜索页、代码与并排 Diff + 节流版 `OcCodeMinimap`、同名字体并排 Diff、桌游实体舞台、Git 树状时间线与分屏比较、Markdown 行内图标文档页。 | 1) 200×100 转置表高速横纵斜滚扫描线对齐误差 **0 px**，复用槽零串格；<br>2) 代码与并排 Diff 连续拖动 Minimap 回调耗时稳定受控，折叠与增删占位行定位准确；<br>3) Git 历史分屏同时打开旧版与工作区的同名字体、卡面与代码 Diff 零串台。 |
| **Wave 5：三端真机封装、升级闭环与终验** | 全栈集成收口与三端干净机器实测 | 三端 `nsh package` 安装包与签名更新清单 `latest.json.sig`、4 扩展名双击关联与独立图标、跨盘拖拽、全仓 287 份原 spec 行为清册逐条核销 | 1) 干净无开发环境的 Windows 10/11、macOS、Linux（X11 & Wayland）空机安装、打开跨盘项目、编辑、导出、覆盖升级、卸载全链路绿灯；<br>2) `check-arch.rs`（0 违规、0 超长文件）与 `verify-release-clean.rs`（三端零 WebView 静态+动态四重审计）100% 通过。 |

---

## 六、诚实残余风险登记簿（Honest Residual Risk Register）

严格恪守原作者 [AGENTS.md](file:///D:/opencard/main/AGENTS.md#L13) *“未在真实应用中验证，不得声称完成”* 的工程诚信，将**已在 Windows 11 真机证毕的事实**与**签发最终版本前必须在三端真机闭合的残余风险**明确划界：

### 6.1 已在 Windows 11 真机（Build 26300, 150% DPI, 240 Hz）实证闭合的事实
- NSH `d596c3c` 锁定编译、单 `Registry` 挂载、Windows `DWMWA_SYSTEMBACKDROP_TYPE = 4`（Mica Alt）与 `HTCAPTION` 40pt 隐藏标题栏命中、75% 底色薄纱与物理 1px 边框对齐（Gate 4）；
- Windows SDK `dxcompiler.dll + dxil.dll` 优先加载修复 `0xc000001d` 崩溃，以及 3 枚 WGSL / `GpuView` 着色器实时帧渲染与 `reduceMotion` 静止一致性（Gate 4）；
- `OcThemeClock` 67 色原生 `Animator` 驱动在 `0..1200ms` 定点与 WGC 连续抓取下 **33/33 前景+图标半程硬切零误差**，3D 翻牌透视远近边反转及微动效几何（Spike 3 §A/B）；
- 200×100 单横滚转置表在 6,720 条扫描线与 126 帧 WGC 动态捕获下 **0 px** 横向错位，以及 `rust_xlsxwriter` + XML `<f>` 公式与 ExcelJS 双向往返（Gate 3 & Spike 3 §C）；
- 2000% 双层视口 `300 ns` 原生平移绑定、`20–22 ms` 可见 ROI 重栅锐度恢复，以及百卡 300 DPI `tiny-skia` 拼版 PDF 导出 `1.445s` CLI / `2.385s` Dev 宿主耗时（Gate 1 & Spike 3 §D）；
- `Parley + skrifa + tiny-skia` 富文本画布同框绘制描边/柔影/贴图填字/胶囊/图标、非历史试色预览（`0/0` 历史污染）、单键脏段 `1.22 ms` 重绘与跨线程 Waker 零轮询通道 `0.191 ms` 往返（Spike 1）；
- 纯 Rust `hayro 0.10.0` 17 页拼版 PDF + 中英矢量 PDF 光栅与文本搜索、原生 `Editor`/`DiffView` + `OcCodeMinimap`、以及同名字体字节隔离 **0 px 串扰**（Spike 2）；
- `git2` + Tokio、`notify`、`.ocpack` v3 1,602 条目 SHA-256 指纹校验与 `nsh package` / `update-manifest` 签名打包（Gate 5）。

### 6.2 签收前必须在三端真机专项核销的 6 项残余风险

| # | 残余风险项 | 当前真实证据边界 | 具体工程预案与止损门禁（Wave 0 / Wave 3 执行） |
| --- | --- | --- | --- |
| **1** | **三端物理中文输入法候选窗跟随与边界提交时序** | Gate 2 与 Spike 1 均通过 NSH 测试代理 `compose` / `commitComposition` 合成输入验证，**尚未由真人在 Win 微软拼音/搜狗、macOS 原生拼音、Linux IBus/Fcitx5（X11+Wayland）下敲击物理键盘验证候选窗坐标与跨屏 DPI 切换**。 | Wave 0 首周即在三端真机用物理输入法测试“长段滚屏中选词、跨 125%↔200% 显示器拖窗、快速双词连敲、选词中点保存/Esc”。若某平台公开 `<Input>` 候选窗锚点存在偏移，仅在该平台通过 NSH 公开的原生组件扩展注册 ~150 行平台输入接收器（Win TSF / macOS `NSTextInputClient` / Linux `GtkIMContext`），不动上层 `MarkupSheet` 状态机。 |
| **2** | **Release 宿主下 67 路 `Animator` 与并排 `DiffView` 的帧率尾部延迟** | Spike 3 67 色 `native` 路径（p95 `28.2 ms`）与 Spike 2 并排 `DiffView` 拖动（最慢 `31 ms`，带 debug reactive 警告）均测于 **未开全量优化的 Dev 宿主**，尚未在 `nsh package` 产出的 **Release 宿主**上复测 ETW 帧间隔。 | ① Wave 0 在 Release 二进制上重跑 ETW `Present_Start` 基准，且只为当前挂载控件实际用到的语义色槽建立 `Animator` 绑定（静止态 `0` Present）；② 为 `OcCodeMinimap → DiffView` 拖拽加装 16ms 帧合并节流，消除连续 `setScrollOffset` 队列堆积。 |
| **3** | **Linux GTK4（Wayland / X11 / 核显 / 软渲染）下 5 处 `<OcGlassSurface>` `sample_backdrop` 读回带宽** | NSH Linux `shader.rs:30` 已实现 `sample_backdrop(uv)`，但其机制涉及绘制前序节点并经 `GdkMemoryTexture` 读回上传，**尚未在 Linux 真机测量同屏多块玻璃叠加动态背景时的帧耗时**。 | Wave 0 在 Linux 集显/Wayland 真机实测：`<OcGlassSurface>` 默认在 $0.5\times$ 降采样域计算大半径高斯并缓存静止背景（底层无脏区时不重采），同层邻接无交叠面板合并采样；若低端软渲染适配器（`llvmpipe`）帧耗时超 `16.7 ms`，自动触发设置中的材质降级开关退回高质感半透明主题纯色底，绝不掉帧卡死。 |
| **4** | **HarfRust/Skrifa 与原版 Chromium/DirectWrite/CoreText 在临界行宽 `±0.1mm` 处的换行断点细微差异** | 新端在三端之间 100% 确定一致，但与旧版不同 OS 浏览器的系统字体度量在恰好卡住行宽临界点时可能出现“早/晚换一个字”。 | 建立原仓示例项目在 Win/Mac 下的行断点金样对比台：锁定相同字体字节、`face_index`、关闭 DPI hinting 依赖，逐级比对 `glyph advance → 行断点 → 像素`，在排版测试集中显式固化校准度量，不靠像素平移掩盖。 |
| **5** | **`hayro 0.10.0` 面对外部加密、罕见非嵌入 CID 字体或复杂 Knockout 透明组 PDF 的覆盖边界** | Spike 2 已证 OpenCard 自产 17 页高分 PDF 与中英曲线 PDF 完美通过，但 `hayro` 上游明确不覆盖密码加密与极少数冷门 PDF 特性。 | OpenCard 自产拼版 PDF 纳入 100% 必过 CI 门禁；对外部不支持/加密 PDF 捕获 `hayro` 错误码，渲染清晰诊断面板并提供一键调用 `open_path` 交系统默认阅读器打开——**严守纯 Rust 轻量与零 WebView 底线**。 |
| **6** | **macOS 与 Linux 真机全链路打包、签名公证与文件关联双击冷/热拉起** | Gate 5 仅在 Windows 11 实测了 `nsh package` Inno 安装包与 `latest.json.sig`，macOS `.app`/`.dmg` 公证与 Linux `.deb`/`.rpm`/AppImage 清洗脚本尚待对应 OS 宿主实跑。 | Wave 0 即在 CI 三端矩阵（Win10/11 + macOS arm64/x64 + Ubuntu/Fedora X11/Wayland）接入 `verify-release-clean.rs`，所有平台必须通过真机空机安装、双击 4 类关联文件、进程模块零 WebView 扫描后方可准入合并。 |
