# OpenCard NSH · 给原作者的交接说明

**交给你的是可以继续开发的原生版本，还不是可替代原版的发布版。** 当前产品代码在 [main · a894860](https://github.com/YIXIE233/opencard-nsh/tree/a89486076c1b5b2c7b78c0058da32ab6f4e0a9c2)。本分支 `handoff/author-transfer-history` 只存交接材料，产品改动请从主线继续，不要把会话资料合进主线。

[分阶段阅读讨论](history/README.md) · [119 个子任务及回报](AGENT_DISPATCH_LEDGER.md) · [主线 139 个提交](history/main-commits.tsv) · [行为与架构审查](ARCHITECTURE_REVIEW_AND_UIUX_LOCK_20261224.md)

## 希望保留的是什么

Rust + NSH Mixed 替换原版的宿主和 WebView，不替换作者设计的交互。视觉上以同环境叠图看不出差异为目标；逻辑、入口顺序、按钮语义、焦点、撤销、回退、动效和打断恢复都要按原版逐条核实。早期按页面和功能拆分，能打开、能操作就被误认为“已经复刻”。一个例子是文件栏的文件夹图标：原版用来在文件管理器显示，不是用来打开文件。局部测试只验证旧入口能点，可能反而固定了错误体验。

纠偏后改为先看原版源码和真实轨迹，再检查同一输入下每一步的状态与反馈。这里不把开发者的推断写成原作者的认可。讨论见[第 13 段](history/main/13.md#p4825)。

## 整个项目到哪一步

模块 | 已落地，或有阶段证据 | 下一道验收
---|---|---
工程与依赖 | Wave 0–2 建立纯领域、文件与 Git、字体与绘制、工作区会话和 CLI。保留原文拼接、未知字段和历史的语义。 | 保持向下依赖；不能从架构检查通过推断存储兼容性。继续用原版项目的真实读写、撤销和重开作验证。
界面与集成 | Wave 3–5 接入组件库、原生桥、Shell、设计器、表格、富文本、媒体、PDF、资源与导出。Wave 6A 三条线已并入主线，见下。 | 每个编辑器分别验证输入法、菜单、焦点、跨页状态和原生系统动作。现有入口不等于每条操作已等价。
协作、设置、项目树 | 6B 后继续修正提交时序、活动编辑器、筛选、移动、重命名、多选、回收站确认和包预览。部分有 Windows 开发宿主回归。 | 系统拖放、原生剪贴板、系统回收站、键盘与动效仍不能只靠模拟端口或截图签收。
卡牌设计器 | 已有实例编辑、主卡与继承树、卡牌到表格、预览背景、视口与缩放修正；部分保存重开有逐字节检查。 | 补原版与 NSH 相同环境的导航框、失焦、滚轮锚点和拖动中断轨迹。视觉差异仍在，详见审查 §3.8–3.9。
Welcome 与项目生命周期 | 已修复启动恢复、切换时关闭顺序、新建后激活失败保留表单。已有只读适配检查与可选准备钩子。 | **待接通旧项目迁移**，包括真实 Git 快照、文件转换、错误恢复和设置入口。不能把钩子当成已实现。
平台与交付 | Windows 与 WSLg GTK4/X11 有部分真实宿主路径，包含 GL / Cairo 阶段记录。macOS 有源码对照，CI 支线独立。 | 尚无三端同一版本的打包、实机、输入、视觉和动效全量验收。macOS 不以源码检查冒充运行。

6A 合入点：Shell / 设置 `ea5c787`（`e407da1`）、宿主 / 编辑器 `5be2703`（`e246ffd`）、设计器 / 表格 `4a09423`（`68fe4d1`）。CI 试验 `2b1ceb0` 在 [ci/parity-macos-linux](https://github.com/YIXIE233/opencard-nsh/tree/ci/parity-macos-linux)，不计入上述 139 个提交。

**没有可信的全项目完成百分比。** [Windows 初始教程的阶段对拍](ARCHITECTURE_REVIEW_AND_UIUX_LOCK_20261224.md#39-设计器预览背景与视口导航headless-数学控件回归通过原生完整旅程未通过)仍有 983,073 / 2,916,000 个 RGB 像素不同；其中 691,648 个最大通道差为 1。参照是原版 Vue 加模拟 IPC，不是完整 Tauri 文件链，也不是最新提交全应用的得分。树拖动的两帧对照也未通过。历史上磁盘不足造成过构建失败，后续已有 Rust 392/392、普通 headless 393/393、Windows 开发宿主五文件 29/29 的分阶段记录（§3.7）。这些不是对 `a894860` 的整体验收；最后三行钩子改动提交时仅做了差异检查。

## 如果从停工点接手

1. 用 [原版固定版本](https://github.com/OpenC4rd/OpenCard/tree/f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2) 单独检出对照。这里的仓库根就是 NSH 实现；文档中的 `main/opencard-app` 指当时旁边的原版工作树，**不在本仓库内**。同理 `artifacts/` 是本地取证目录，克隆不会得到截图或日志。
2. 读 [审查 §8](ARCHITECTURE_REVIEW_AND_UIUX_LOCK_20261224.md#8-welcome--打开项目当前行为契约) 和 [原版适配流程](https://github.com/OpenC4rd/OpenCard/blob/f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2/opencard-app/src/features/shell/services/projectAdaptationFlow.ts)。§8 的“当前事实”写在最后一次提交之前：[controller](../src/features/shell/controller.ts) 现在已有可选 `prepareProject`，但生产桥仍未实现它。
3. 先验证顺序：目录预检 → 当前未保存项确认 → 准备目标 → 关闭旧项目 → 激活。取消未保存项确认不触碰目标；拒绝迁移仍打开；接受先做快照，再迁移自定义块集合和图标集目录并提交。出错恢复并中止；新版本项目不降级。欢迎页、最近项目、外部打开和设置页手动适配复用同一流程。
4. 按 [README](../README.md) 检查 Rust、NSH 和架构，再跑相应 native 路径，最后与原版同环境成对复放。保留失败记录，别把无窗口测试当作实机验收。

## 资料与权限

- [架构定稿](FINAL_ARCHITECTURE.md) 是设计目标；[审查与 UI/UX 约束](ARCHITECTURE_REVIEW_AND_UIUX_LOCK_20261224.md) 区分已验与待验；[Wave 6B](WAVE6B_PARITY.md) 和 [macOS 对照](WAVE6B_MACOS.md) 保留各自版本边界。
- [会话索引](history/README.md) 说明脱敏、空占位、追加委派和前序 Gemini 分享的边界。文档中的旧结论以交接时仓库和后续纠正为准。
- 仓库已改名为 [YIXIE233/opencard-nsh](https://github.com/YIXIE233/opencard-nsh)。截至 2026-12-25（东八区）归档核对时，已向 [POPCORNBOOM](https://github.com/POPCORNBOOM) 发出写权限邀请，仍待接受。协作邀请不改变仓库所有权。
