# 原版全文件 Diff 实现验证记录

## 1. 本轮目标

在不加入版本列表、版本切换、保存、发布、回退等功能的前提下，使用 OpenCard 原版前端外壳和编辑器组件，做一个固定 A/B 版本的全文件只读 Diff 页面。

当前实现只作为本地原型工作树存在，不改动 `D:\opencard` 的原版工作树，也不提交、不推送远端。

## 2. 工作树与入口

| 项目 | 值 |
| --- | --- |
| 原版仓库 | `D:\opencard` |
| 本地 Diff 工作树 | `D:\opencard-diff-lab` |
| 分支 | `codex/diff-lab-tauri` |
| 基线 | `acde88d` |
| Tauri 入口 | `opencard-app` |
| 临时开发端口 | `5174` |
| 浏览器入口 | `http://127.0.0.1:5174/?dev=diff-lab` |
| 启动方式 | `npm run tauri dev -- --config <临时 JSON>` |

临时配置只在命令行传入，未写回仓库配置；正式版 `D:\opencard` 的 release 进程保持独立运行。

## 3. 已实现视图

### 3.1 项目外壳

- 使用 `ShellTitleBar`、`ShellSidebar`、`ShellWorkspaceFrame`，保留原版标题栏、菜单、项目文件树、设置尾栏和工作区边界。
- 项目树覆盖卡包文件、`.dictionary`、`.opencardprojectprofile`、Markdown、JSON、TypeScript、图片和字体。
- 文件树直接选择文件进入对应 Diff 视图，没有额外的 Changes 列表或版本选择器。

### 3.2 `.opencard`

- 使用原版 `OcCard`、`OcTree`、`CardViewport`、`CardFaceRenderer`、`OcViewportControls`。
- 左侧保留卡牌树和预览，中心改为 A/B 两个完整卡面画布，右侧保留结构树和属性面板。
- 两个画布都可以独立拖动、缩放、重置；点击卡面块或结构树节点会同步右下角字段 Diff。
- 通过 `CardViewport` 的 `readOnly` 分支关闭移动、缩放块、尺寸拖拽和快捷操作，保留查看、选中、平移和缩放。

### 3.3 `.dictionary`

- 使用原版 Dictionary 编辑器的“记录 × Base/语言列”组织方式。
- A/B 两个只读表格并列显示，禁用输入框保留原版字段形态；改变的单元格使用 Diff 底色。

### 3.4 `.opencardprojectprofile`

- 使用原版 Profile 编辑器的字段表单、字体注册、远程资源、字典四个内容区块。
- A/B 两个只读面板并列显示，字段区块与变化内容高亮。

### 3.5 文本与资源

- Markdown、JSON、TypeScript 使用动态加载的 Monaco `IStandaloneDiffEditor`，左旧右新、全文件只读、逐行 Diff。
- 图片和字体保留文件树入口，采用 A/B 资源预览占位，不把不可直接编辑的二进制强行伪装成文本 Diff。

## 4. 代码入口

| 文件 | 职责 |
| --- | --- |
| `src/App.vue` | `?dev=diff-lab` 入口，普通路径仍走 `OpenCardShell` |
| `src/features/version-diff/VersionDiffWorkbench.vue` | 全文件选择和视图路由 |
| `src/features/version-diff/components/CardDiffEditor.vue` | Card A/B 原版编辑器布局 |
| `src/features/version-diff/components/DiffPropertyPanel.vue` | 结构块属性 A/B 字段对比 |
| `src/features/version-diff/components/DictionaryDiffEditor.vue` | Dictionary 原版表格形态 A/B 对比 |
| `src/features/version-diff/components/ProjectProfileDiffEditor.vue` | Profile 原版表单区块 A/B 对比 |
| `src/features/version-diff/components/MonacoDiffEditor.vue` | 文本文件 Monaco Diff 封装 |
| `src/features/version-diff/versionDiffFixture.ts` | 固定 A/B 文件树、卡面和文本夹具 |
| `src/features/card-rendering/components/CardViewport.vue` | 原组件只读行为守卫 |

## 5. 交互烟测

Playwright 连接 `http://127.0.0.1:5174/?dev=diff-lab`，结果如下：

| 操作 | 结果 |
| --- | --- |
| 初始打开 Card Diff | 通过；标题栏、项目树、左右卡面、卡牌树、预览、结构树、属性均存在 |
| 点击 `.dictionary` | 通过；A/B 语言表格出现，输入框 disabled，变化单元格可见 |
| 点击 `.opencardprojectprofile` | 通过；A/B 字段、字体、远程资源和字典区块出现 |
| 点击 `README.md` | 通过；Monaco 全文件 Diff 出现，控制台无错误 |
| 控制台错误 | 0 errors；Monaco 初始化产生的既有 warning 不影响渲染 |
| Tauri 调试进程 | 通过；工作树进程与正式 release 进程分离 |

## 6. 构建与测试

```text
npm run build
通过：1897 modules transformed，Vite build 成功。

npm test -- --run --reporter=dot
通过：128 test files，694 tests。

Invoke-WebRequest http://127.0.0.1:5174/?dev=diff-lab
通过：HTTP 200。
```

## 7. 当前边界

- A/B 数据仍是 `versionDiffFixture.ts` 的固定夹具，尚未接入真正的项目快照、Git 对象或文件系统版本。
- 外壳菜单目前只保留原版视觉和位置，没有接入保存、发布、回退等命令；这是本轮明确排除的范围。
- Card 属性区域使用只读 Diff 面板，尚未把原版可编辑 `PropertyEditor` 改造成真正的双值模型。
- 图片/字体当前展示资源 Diff 入口和 A/B 语义，尚未加载真实二进制资源预览。

以上是原型当前已证实的实现边界，不应当表述为已经完成项目版本管理后端。
