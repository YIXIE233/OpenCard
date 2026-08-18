# 时间线主导入口与 Diff 复用评估

状态：历史评估；关于 VS Code Timeline 不可直接作为独立 Vue 包的判断仍有效，但“项目级时间线唯一列表”方向已被推翻。当前设计见 `30-最新版工作台版本管理设计总览.md`

日期：2026-08-05

基线：`OpenCard 0.3.2 / main@4defa13`

## 1. 本轮问题

本轮讨论两个问题：

1. VS Code 的 Timeline 和 Diff 是否有可以直接复用的开源包。
2. 如果使用时间线作为入口，是否可以废弃之前设计的独立 Change 工作区。

本轮只讨论产品边界、复用判断和用户动线，不实现代码，也不设计 Vue、Rust、Store 或接口。

## 2. 结论先行

### 2.1 文本 Diff 可以直接复用

OpenCard 当前已经依赖 `monaco-editor`，现有 Monaco 文本编辑器也直接使用它。Monaco 官方公开 API 提供普通 Diff Editor，当前安装版本的类型声明还提供多文件 Diff Editor 入口。

因此，JSON、Markdown、TypeScript、CSS、配置文件等文本文件没有必要再引入第二套 Diff 包。继续使用 OpenCard 已有 Monaco 主题、语言识别、只读状态和编辑器外壳即可。

### 2.2 VS Code Timeline 没有适合直接嵌入的官方 UI 包

VS Code 的 Timeline 源码确实开源，位于 Code - OSS 的 `src/vs/workbench/contrib/timeline`，但它是 Workbench 的一部分，不是一个可以单独安装并放进 Vue/Tauri 页面的 Timeline 组件。

它依赖 VS Code 的 Workbench 服务、视图容器、菜单、上下文键、模型引用、历史提供者和主题协议。直接摘源码会把 VS Code Workbench 的内部耦合一起带入 OpenCard，仍然需要重做宿主适配和样式整合。

### 2.3 `@codingame/monaco-vscode-timeline-service-override` 不是现成 Timeline 页面

这个包提供的是 VS Code Timeline 服务的 Monaco 覆盖层，不是包含列表、行样式、侧栏行为和 Diff 打开动作的完整视图。其上层 `@codingame/monaco-vscode-api` 还会带入多个 VS Code service override、文件系统、扩展、宿主和布局能力。

它适合“我要在 Monaco 中搭一套接近 VS Code 的运行时和扩展平台”的项目，不适合只想给 OpenCard 增加一个版本时间线的场景。OpenCard 已经有自己的 Shell、文件树、编辑器宿主和主题，接入这条链会制造第二套 UI 运行时。

### 2.4 Change 工作区可以被撤销为主入口，但 Diff 不能被撤销

可以推翻之前“进入独立 Change 工作区”的主入口设计，改为：

```text
正常 OpenCard 工作台
  更改栏
    当前更改
    时间线

点击某项变化
  → 在原工作台中打开一个只读 Diff 编辑器标签
```

这里被删除的是“版本列表 + 对比文件树 + 独立版本工作区”这套入口形态；保留的是打开之后的只读 Diff 内容，以及特殊 OpenCard 编辑器的 A/B 对比能力。

## 3. 可复用对象评估

| 对象 | 能复用的部分 | 结论 |
| --- | --- | --- |
| `monaco-editor` | 文本模型、语法高亮、主题、逐行 Diff、只读 Diff、差异导航 | 直接复用；项目已经安装 |
| VS Code Code - OSS Timeline 源码 | 时间线的交互语义和事件模型参考 | 不直接嵌入；WorkBench 耦合太深 |
| `@codingame/monaco-vscode-timeline-service-override` | VS Code Timeline 服务兼容层 | 暂不采用；不是 UI，运行时成本过高 |
| `@codingame/monaco-vscode-api` | 大量 VS Code 服务和扩展 API | 不采用；会引入第二套编辑器运行时 |
| `vis-timeline` 等时间轴组件 | 通用时间轴、日期轴、区间和事件布局 | 不适合；OpenCard 要的是文件历史列表，不是横向时间轴 |
| `diff2html` 等文本 Diff 渲染器 | HTML 化的文本差异 | 不采用；与已有 Monaco 能力重复，主题和交互也不一致 |
| 通用 Vue Timeline 组件 | 垂直事件列表基础结构 | 暂不引入；现有 OpenCard 列表、图标和主题更匹配 |
| OpenCard 现有 Shell、列表、文件树和编辑器宿主 | 原版布局、图标、颜色、折叠、焦点、标签和编辑器生命周期 | 必须直接复用 |

## 4. 为什么不直接搬 VS Code Timeline

“开源”不等于“可低成本嵌入”。VS Code 的开源仓库是完整 Code - OSS，Timeline 只是其中一个 Workbench contribution。它的视觉结果依赖：

- Workbench 视图容器。
- VS Code 的命令、菜单和上下文键系统。
- Timeline provider 和 URI 模型。
- VS Code 的文件历史、本地历史和 Git 扩展。
- VS Code 主题 token、图标和字体协议。
- VS Code 自己的编辑器组与 Diff 打开服务。

如果只摘出 Timeline 的几个 Vue/HTML 结构，最终会再次变成“模仿 VS Code 的页面”；如果连服务一起搬，则会把 OpenCard 的 Shell 变成 VS Code Workbench 的子系统。两种都不符合“复用 OpenCard 原版页面”的目标。

可复用的是它已经验证过的产品语义：当前文件历史、点击事件打开本次变化、历史事件上下文菜单和可选的两项比较；视觉和宿主继续使用 OpenCard。

## 5. 新的入口模型：Timeline-first

### 5.1 正常工作台不切换到 Change 模式

保留原版 OpenCard 工作台：

```text
打开的编辑器
项目文件
更改
```

“更改”展开后包含两个区段：

```text
当前更改
  M cards/main.ocdocument
  + assets/new-cover.png

时间线 · 当前文件
  当前工作区
  #12 调整主卡布局
  #9 补充日文内容
```

不再点击“打开版本工作区”，也不把普通文件树整体替换成“版本 / 对比文件”。

### 5.2 当前更改仍然存在

时间线不能替代当前更改，因为时间线回答“过去发生了什么”，而当前更改回答“我现在还没有保存成版本的内容”。

当前更改列表仍保留，但它只在“更改”栏内部出现，不再把用户带入一个新的 Change 页面。

### 5.3 时间线是版本历史的唯一紧凑列表

不再设置独立的常驻“版本列表”。时间线负责快速浏览版本；需要任意 A/B 时通过时间线事件操作进入一次性比较，不再打开完整版本工作区。

发布、恢复和版本详情也从时间线记录的更多操作进入，而不是从另一个版本管理页进入。

## 6. 新的点击动线

### 6.1 点击当前更改文件

```text
更改 → 当前更改 → cards/main.ocdocument
  → 打开只读 Diff 标签
  → A = 最近保存版本
  → B = 当前工作区
```

Diff 标签仍位于 OpenCard 原有编辑器区域，保留标签、窗口、缩放、关闭、侧栏和主题行为；它不是第二个应用页面。

### 6.2 点击文件时间线记录

```text
更改 → 时间线 · cards/main.ocdocument → #12
  → 打开只读 Diff 标签
  → A = #11
  → B = #12
```

默认展示该版本相对上一版本为当前文件引入的变化。用户不需要先理解 A/B，也不需要先打开版本列表。

### 6.3 点击项目时间线记录

没有活动文件时，时间线显示项目级记录。点击某个版本后，不进入 Change 工作区，而是在时间线记录下展开“本次版本变化的文件”：

```text
#12 调整主卡布局
  M cards/main.ocdocument
  M .dictionary
  + assets/new-cover.png
```

点击其中一个文件，再打开对应只读 Diff 标签。项目版本的完整变化通过展开文件列表访问，不需要常驻一整套对比文件树。

### 6.4 任意两个版本

时间线记录的更多菜单提供：

- 选择此版本进行比较。
- 与已选择版本比较。

这采用 VS Code 式的两步操作，但默认界面不显示两个常驻下拉框：

```text
时间线记录 A → 选择为比较基准
时间线记录 B → 与所选版本比较
  → 打开只读 Diff 标签
```

这是高级操作，不影响普通用户单击一次查看一次版本变化的主路径。

## 7. 特殊 OpenCard 编辑器的位置

时间线和 Monaco 只负责“从哪个历史事件打开哪个对比”。它们不负责解释 OpenCard 文件内部结构。

打开特殊文件后，仍由对应的原版编辑器承担展示：

- `.ocdocument`：原版卡牌设计器的双版本只读对比。
- `.dictionary`：原版字典编辑器的双版本只读对比。
- `.opencardprojectprofile`：原版项目配置编辑器的双版本只读对比。
- 其他结构化文件：对应原版编辑器的只读对比。

只有这些编辑器需要新增“左右资源、字段差异、节点差异和只读行为”能力；不再额外建立一个与原版平行的 Change 页面。

文本文件直接使用已经存在的 Monaco Diff 能力；图片、SVG、字体和未知二进制继续使用各自的资源对比视图。

## 8. 保存、发布和恢复入口

### 保存版本

仍在“当前更改”顶部显示“保存版本”。保存成功后：

- 当前更改清空。
- 新记录出现在项目时间线顶部。
- 当前打开的普通编辑器不被切换。

### 发布版本

发布入口保留在现有顶部或文件菜单；时间线记录上显示发布标识。发布不打开独立 Change 页面。

### 恢复版本

从时间线记录的更多菜单进入恢复：

- 默认是整体恢复。
- 必须先提示当前未保存更改的处理方式。
- 恢复完成后仍回到普通工作台。
- 恢复动作形成新的保存版本记录，不重写历史。

单文件恢复属于时间线记录的文件操作，恢复后只产生当前更改，用户检查后再保存版本。

## 9. 这次重构实际删除什么

删除以下“入口形态”：

- 独立 Change 工作区页面。
- 进入 Change 工作区时替换普通项目树的版本列表。
- 常驻的对比文件树页面。
- 常驻的 A/B 版本选择栏。
- 将当前更改、版本历史和 Diff 集中到一个大页面的流程。

保留以下“能力”：

- 当前更改文件列表。
- 保存版本、发布和恢复。
- 版本历史时间线。
- 任意 A/B 比较。
- 文件级和项目级变化浏览。
- 原版 OpenCard 编辑器的只读双版本对比。
- Monaco 文本 Diff。

所以这不是删除 Change 功能，而是把 Change 从“页面”降为“从时间线和当前更改进入的只读编辑标签”。

## 10. 主要收益与边界

### 收益

- 日常编辑始终留在原版工作台。
- 不再维护“普通编辑器”和“Change 工作区”两套壳。
- 不再重复显示项目树、版本列表和对比文件树。
- 文本 Diff 直接复用已安装的 Monaco。
- 特殊 OpenCard Diff 只需要接入原版编辑器的只读对比。
- 时间线、保存版本、Diff、发布和恢复形成单一路径。

### 边界

- 时间线仍然不是普通保存记录；首版只显示保存版本和当前工作区。
- 项目级版本点击需要展开本次变化文件，不能只显示一个无法继续操作的项目节点。
- 任意 A/B 比较需要一次额外的“选择为比较基准”操作。
- 多文件版本审阅不再拥有独立页面，需要通过项目时间线记录展开文件。
- 特殊编辑器仍然需要真实的 A/B 数据适配和只读行为，不能由 Monaco 或通用 Timeline 包代替。

## 11. 当前建议

推荐正式收敛为：

```text
git2-rs：提供版本、历史、Diff 数据
OpenCard Shell：提供原版工作台和时间线宿主
Monaco：提供文本 Diff 编辑器
OpenCard 原版编辑器：提供结构化文件 Diff
时间线列表：使用 OpenCard 自己的列表/图标/主题，不引入第三方 Timeline UI 包
```

这条路线同时满足“不要重复造轮子”和“不要把 VS Code 或仿制页面塞进 OpenCard”：底层版本和文本 Diff 复用成熟能力，时间线只做符合 OpenCard 文件和版本语义的薄入口，特殊编辑器才增加领域差异展示。

## 12. 参考依据

- [VS Code Source Control 与 Timeline](https://code.visualstudio.com/docs/sourcecontrol/overview/)
- [VS Code Timeline 用户界面与 Local History](https://code.visualstudio.com/docs/editing/userinterface)
- [VS Code Code - OSS 仓库](https://github.com/microsoft/vscode)
- [VS Code Timeline 源码目录](https://github.com/microsoft/vscode/tree/main/src/vs/workbench/contrib/timeline)
- [Monaco Editor 仓库与公开 API说明](https://github.com/microsoft/monaco-editor)
- [CodinGame monaco-vscode-api](https://github.com/CodinGame/monaco-vscode-api)

## 13. 待确认事项

1. 是否接受废弃独立 Change 工作区，只保留原工作台中的只读 Diff 标签。
2. 是否接受时间线成为版本历史的唯一紧凑入口。
3. 项目级时间线记录是否采用“展开本次变化文件，再打开 Diff 标签”的方式。
4. 任意 A/B 是否采用“选择为比较基准 → 与所选版本比较”，而不是常驻 A/B 下拉框。

## 14. “从 Monaco / VS Code 挖出 Timeline 再拼回 OpenCard”的可行性

### 14.1 先纠正当前代码来源

OpenCard 当前 Shell、侧栏列表、图标和主题并不是从 Monaco 组件中取得的。它们只是整体气质接近桌面代码编辑器，实际代码来源如下：

| OpenCard 部分 | 当前真实来源 |
| --- | --- |
| 应用 Shell | OpenCard 自己的 Vue `OpenCardShell`、`ShellSidebar` 和 `shell.css` |
| 侧栏折叠列表 | OpenCard 自己的 `ShellSidebar` 与 Shell list 数据 |
| 树形列表 | OpenCard 自己的 `OcTree` |
| 图标组件 | OpenCard 自己的 `OcIcon` 和语义 icon token |
| 图标图形 | token 最终映射到 `@mdi/js` 的 SVG path |
| 应用主题 | OpenCard 自己的 `--oc-*` CSS token 和主题注册表 |
| 文本编辑器 | `monaco-editor` |
| Monaco 主题 | OpenCard 把 `--oc-*` token 映射成 Monaco editor color |

主题关系的方向是：

```text
OpenCard 主题 token
  → createOcMonacoTheme
  → Monaco 编辑器主题
```

不是 Monaco 主题生成 OpenCard Shell。默认深色背景使用类似 VS Code 的 `#1e1e1e`，并不能说明 Shell 来源于 Monaco。

### 14.2 Timeline 不在 Monaco Editor 中

Monaco 对应 VS Code 的编辑器核心层，提供文本模型、代码编辑、Diff、语言能力和编辑器主题。Explorer、Timeline、菜单、侧栏和编辑器组属于 VS Code Workbench。

因此：

- 可以从 `monaco-editor` 直接使用文本 Diff。
- 在 `monaco-editor` 包中找不到可直接取出的 VS Code Timeline 面板。
- 要挖 Timeline，目标仓库必须是 `microsoft/vscode` 的 Code - OSS Workbench，而不是 `microsoft/monaco-editor`。

### 14.3 当前 VS Code Timeline 源码规模

2026-08-05 对 Code - OSS `main` 的只读检查结果：

| 文件 | 当前规模 |
| --- | ---: |
| `timelinePane.ts` | 约 1378 行、45 KB、54 个直接 import |
| `timeline.contribution.ts` | 约 105 行、18 个直接 import |
| `timelineService.ts` | 约 143 行、9 个直接 import |
| `timeline.ts` | 约 159 行、10 个直接 import |
| `timelinePane.css` | 约 2.6 KB |

`timelinePane.ts` 的直接依赖包括：

- `ViewPane` 和 `WorkbenchObjectTree`。
- ActionBar、菜单和上下文菜单。
- 命令系统和上下文键。
- 配置、存储、进度和悬浮服务。
- 编辑器打开服务和 Side-by-side editor。
- 主题、Codicon 和图标注册。
- 扩展服务、URI identity 和 Timeline provider。
- VS Code 自己的 DOM、事件、生命周期、过滤和日期工具。

这 54 个只是第一层 import，不是完整传递依赖数量。因此，`timelinePane.ts + CSS` 不能脱离 Workbench 直接放进 Vue。

### 14.4 三条可行路线

#### 路线 A：嵌入 VS Code Workbench / monaco-vscode-api

做法是引入 `@codingame/monaco-vscode-api` 及 Timeline service override，让 OpenCard 页面内运行一部分 VS Code 服务。

可行性：技术上可行。

代价：

- 需要第二套文件、宿主、布局、命令、菜单和扩展服务。
- VS Code 服务只能初始化一次，生命周期会影响现有 Monaco 使用方式。
- 需要额外处理 Vite CSS、worker、虚拟文件系统和服务初始化顺序。
- Timeline service override 本身仍不是现成可见面板。
- 最终界面容易变成“OpenCard 内嵌一块 VS Code”，而不是原版 OpenCard。

适用条件：未来产品决定整体改成基于 VS Code Workbench 的 IDE 壳。

当前判断：不采用。

#### 路线 B：复制 Code - OSS Timeline 源码并逐项替换依赖

Code - OSS 使用 MIT 许可证，按许可证保留版权和许可声明后，可以复制并修改源码。

可行性：法律层面可行，工程层面接近重写。

需要替换：

- `ViewPane` → OpenCard `ShellSidebar` 内容。
- `WorkbenchObjectTree` → OpenCard 列表或 `OcTree`。
- Codicon → OpenCard `OcIcon`。
- VS Code theme token → OpenCard `--oc-*` token。
- command/menu/context key → OpenCard 当前动作与菜单逻辑。
- editor service → OpenCard 编辑器会话和标签逻辑。
- Timeline provider → git2-rs 提供的项目历史。
- storage/config/extensions → OpenCard 自己的状态和设置。

替换完这些以后，原 `timelinePane.ts` 中真正保留下来的主要是排序、筛选、相对时间、选择状态和“加载更多”等普通列表逻辑。为保留这些逻辑而携带一份上游 Workbench 源码，会形成难以跟随 VS Code 更新的私有分叉。

当前判断：可以做研究性移植，不适合作为正式方案。

#### 路线 C：复用交互规则，使用 OpenCard 原生控件实现薄 Timeline

保留 VS Code 已验证的行为：

- 自动跟随当前文件。
- 新到旧排列。
- 相对时间与准确时间提示。
- 单击版本查看该版本引入的变化。
- “选择进行比较 / 与所选版本比较”。
- 项目记录展开变化文件。
- 加载更多。

显示层直接使用 OpenCard 已有 Shell、列表、图标、主题、焦点和编辑器标签。Git 历史只有 git2-rs 一个来源，不建立 VS Code 式多 provider 扩展框架。

可行性：高。

当前判断：推荐。

### 14.5 哪些源码值得直接复用

可以直接复用：

- `monaco-editor` 的公开 Diff Editor API。
- OpenCard 当前 `ShellSidebar`、`OcIcon`、`OcTree`、主题 token 和编辑器宿主。
- git2-rs/libgit2 的 commit、status、tree diff 和 blob 数据。

可以阅读并转化为产品规则，但不直接复制：

- VS Code Timeline 的点击、筛选、分页、比较和当前资源跟随逻辑。
- VS Code Timeline 的键盘与无障碍行为。

复制价值很低：

- `timelinePane.ts` 的 Workbench DOM 与服务注入代码。
- VS Code 菜单、上下文键和 view contribution 注册。
- VS Code 专用 CSS 与 Codicon 绑定。

### 14.6 最终判断

“挖出来改造拼回去”有三种含义：

1. 从 Monaco 取 Timeline：目标不存在。
2. 把 VS Code Workbench Timeline 整块搬来：可运行方向存在，但与 OpenCard 当前架构不匹配。
3. 读透 VS Code Timeline，把交互契约移植到 OpenCard 原生列表：可行，并且是当前推荐方案。

这个判断不违背“避免重复造轮子”：

- Git 历史机制不重写，使用 git2-rs。
- 文本 Diff 不重写，使用 Monaco。
- OpenCard Shell 不重写，使用现有组件。
- Timeline 只剩很薄的产品编排层，它必须理解 OpenCard 的项目版本、当前工作区、发布和特殊编辑器，任何通用包都不能替代这一层。
