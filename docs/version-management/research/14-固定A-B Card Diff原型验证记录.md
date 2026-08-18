# 固定 A/B Card Diff 原型验证记录

> 记录日期：2026-08-05（Asia/Shanghai）  
> 当前状态：可视化原型已打开并可操作。  
> 本轮范围：保留项目文件入口，观察三个固定文件的两个版本 Diff；不扩展版本切换或版本管理栏目。

> 动线状态：历史验证稿。独立 Diff 页面和“变化树 -> 单条变化详情”不是当前有效目标；新的目标见 [15-原版编辑器只读对比模式共识](./15-原版编辑器只读对比模式共识.md)。

## 1. 本轮明确收窄

原型只保留：

- 原编辑器式项目文件树：`all-features.opencard`、`.dictionary`、`.opencardprojectprofile`。
- 两个固定版本：`Version 2`（A，旧）和 `Version 3`（B，新）。
- `.opencard` 使用原 `OcTree`、`CardFaceRenderer`，两个版本的 Card 画布并排预览。
- `.opencard` 点击变化节点后同步高亮左右画布，并显示旧值/新值属性说明。
- `.dictionary` 和 `.opencardprojectprofile` 使用同一 A/B 框架，以语义表格展示键/字段、旧值、新值和状态。

本轮移除：

- 版本历史、版本选择和任意版本比较。
- 保存版本、发布和回退流程。
- 额外的 JSON 模式切换和独立的版本选择栏目。

## 2. 当前原型入口

```text
http://127.0.0.1:5173/?dev=diff-lab
```

开发入口由 `App.vue` 的开发环境查询参数触发；正式入口仍然挂载原来的 `OpenCardShell`。

组件路径：

```text
opencard-app/src/features/version-diff/prototype/VersionDiffPrototype.vue
```

本原型直接复用正式的 `ShellTitleBar`、`ShellSidebar`、`ShellWorkspaceFrame`、`OcTree`、`OcIcon` 和 `CardFaceRenderer`；A/B 数据只在组件内部提供固定的可渲染夹具。

复用边界需要明确：这里是基于真实 Shell 和真实卡牌渲染器的 Diff 组合，不是把需要完整编辑会话、工具栏和编辑状态的 `CardDesignEditor` 整页只读挂载。因此它已经摆脱上一版自绘外壳，但仍不是原编辑器页面的一比一运行实例。

## 3. 已验证交互

验证时间：2026-08-05。

- Vite 在 `5173` 端口正常启动；`1420` 端口因当前环境限制改用备用端口。
- 浏览器可以打开原型页面并显示完整工作区。
- 左侧 `Header Title` 默认选中，左右画布和属性面板显示对应变化。
- 点击 `Accent Shape` 后，左侧节点激活，左右画布高亮框和旧/新属性值同步变化。
- 点击 `.dictionary` 后显示 4 条词典键变化，包含 `ja-JP.title` 新增。
- 点击 `.opencardprojectprofile` 后显示版本、字体注册和远程资源策略变化。
- 切换文件时，第二棵变化树同步切换为当前文件的键/字段列表，不混入 Card 节点。
- 回到 `all-features.opencard` 后仍可继续点击结构变化节点。
- 页面浏览器控制台无 error/warn。
- `npm run build` 通过。

## 4. 当前观察目的

当前页面不是最终 Diff 功能，也不是版本系统实现。它只用于回答：

```text
把两个 Card 画布并排放置是否直观？
左侧变化树是否符合原编辑器动线？
点击结构变化后同步高亮是否容易理解？
旧值/新值属性面板放置是否合适？
```

后续调整以用户对这一个页面的圈点和反馈为准，再决定是否调整三类文件各自的 Diff 表现。

## 5. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-08-05 | 首版验证固定 A/B Card Diff。 |
| 2026-08-05 | 根据反馈保留原项目文件树，加入 `.dictionary` 与 `.opencardprojectprofile` 两个固定文件的 A/B 语义 Diff；仍不加入版本选择和版本管理入口。 |
| 2026-08-05 | 根据样式反馈改用真实 `ShellTitleBar`、`ShellSidebar`、`ShellWorkspaceFrame`、`OcTree` 和 `CardFaceRenderer`；明确当前不是完整 `CardDesignEditor` 的整页挂载。 |
| 2026-08-05 | 修正文件切换后的变化树，使其分别显示 Card 节点、dictionary 键和 profile 字段。 |
