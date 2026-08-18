# VS Code Timeline 行为与 OpenCard“更改”栏映射

文档状态：决策依据归档；Q1=B2、Q3=A、Q4.1=A 已确认

日期：2026-08-10

代码基线：VS Code `main` 在线源码；OpenCard `main@182bb8c`

## 1. VS Code Timeline 的正常动线

### 1.1 跟随对象与列表

- Timeline 位于 Explorer 底部，默认跟随当前活动编辑器的文件。
- 可以 Pin 当前 Timeline，使其不再跟随活动编辑器；Unpin 后恢复跟随。
- 多个 provider 的条目按时间聚合，例如 Git History 与 Local History。
- 默认分页 50；滚动到底或点击“Load more”继续加载。
- 条目显示 provider 图标、label、description、相对时间和 tooltip。

源码：

- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/browser/timelinePane.ts
- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/browser/timeline.contribution.ts

### 1.2 主激活

- Timeline item 自己提供默认 command。
- Local History 条目的默认 command 是“Compare with File”，即所选历史与当前文件比较。
- Git commit 条目的默认 command 是该 provider 解析出的 Open Comparison。
- TimelinePane 只监听 tree 的 `onDidOpen`，再执行 item command；鼠标单击还是双击由 VS Code 的全局 tree open mode 决定，默认是 single click。
- 通用 VS Code list 用 Enter 选中 focused item并触发 open；Space 在通用 tree 中用于折叠/展开，不是 Timeline 的默认打开键。

源码：

- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/localHistory/browser/localHistoryTimeline.ts
- https://github.com/microsoft/vscode/blob/main/src/vs/platform/list/browser/listService.ts
- https://github.com/microsoft/vscode/blob/main/src/vs/base/browser/ui/tree/abstractTree.ts

### 1.3 Local History 右键菜单

当前 VS Code Local History 为 Timeline item context menu 注册：

1. Compare with File。
2. Compare with Previous。
3. Select for Compare / Compare with Selected。
4. Show Contents。
5. Restore Contents。
6. Rename。
7. Delete。

这不是一套必须整体照搬的菜单；它服务于 VS Code 已经支持的任意历史配对、历史命名和单侧内容编辑器。

源码：

- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/localHistory/browser/localHistoryCommands.ts

### 1.4 Git commit 右键菜单

VS Code 文档列出的 Git Timeline 行动作包括：

- Open Changes。
- View Commit。
- Select for Compare / Compare with Selected。
- Copy Commit ID。
- Copy Commit Message。

其中 View Commit 是多文件 commit 视图，Copy Commit ID/Message 暴露 Git 概念；均不符合 OpenCard 首期隐藏 Git、只做当前文件历史的边界。

文档：

- https://code.visualstudio.com/docs/editing/userinterface#_timeline-view

### 1.5 栏头

当前 VS Code Timeline 栏头包括：

- Pin / Unpin Current Timeline。
- Refresh。
- Filter Timeline，按 provider source 勾选显示。
- `...` 菜单中的 `Local History: Find Entry to Restore...`。

此外，VS Code tree 有通用 find/filter-as-you-type 能力；它不等于 Timeline 自己新增一个常驻搜索按钮。Explorer 文件右键还有 Open Timeline，用于把 Timeline 指向该文件。

源码：

- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/browser/timelinePane.ts
- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/timeline/browser/timeline.contribution.ts
- https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/localHistory/browser/localHistoryCommands.ts

## 2. OpenCard 现有 `OcTree` 的键盘事实

`OcTree.vue` 当前固定处理：

```text
Enter 或 Space
-> selection.change(input=keyboard)
-> activationMode !== none 时 node.activate
```

这不是版本管理自创行为。当前使用实例包括：

- 项目文件树：鼠标双击激活；Enter/Space 激活打开文件。
- 最近项目：鼠标双击激活；Enter/Space 激活打开项目。
- Card Designer 结构树：鼠标双击激活；Enter/Space 激活。
- Project Font Registry：鼠标双击激活；Enter/Space 激活配置项。
- Custom Block Export 资源树：鼠标单击激活；Enter/Space 激活预览项。

定位：

- `opencard-app/src/components/standard/OcTree.vue`
- `opencard-app/src/features/shell/OpenCardShell.vue`
- `opencard-app/src/features/card-designer/CardDesignEditor.vue`
- `opencard-app/src/components/editors/ProjectFontRegistryEditor.vue`
- `opencard-app/src/features/workspace/components/CustomBlockExportDialog.vue`

因此：Enter 有 VS Code 与 OpenCard 双重依据；Space 不是 VS Code Timeline 的默认 open 键，但它是 OpenCard `OcTree` 的既有一致行为。“更改”若复用 `OcTree activation-mode="single-click"`，Enter/Space 同时激活是沿用 OpenCard，而不是额外实现快捷键。

## 3. Q1 推荐映射

首期已经排除任意 A/B、与上一条比较、显示单侧内容、历史重命名、Git hash 和多文件 commit view，因此 VS Code 菜单大部分不适用。

建议若保留右键，只映射已经存在的 OpenCard 动作：

```text
项目版本行
  与当前文件比较
  查看版本信息

Local History 行
  与当前文件比较
  ----------------
  恢复此内容
  删除此记录
```

- 主激活仍是单击、Enter、Space打开 Diff。
- 右键只提供同一 command 的显式文案和现有次级动作，不新增比较类型。
- `OcTree.contextActions` 和现有 context menu 基础设施足以承载，不增加新菜单组件。
- 推荐次级动作只放右键，不再在窄行内重复恢复/删除图标；整行保持唯一主激活。若更重视可发现性，也可选择右键与行内同时保留。

推荐有精简右键菜单且次级动作只放右键（Q1=B2），置信度 80%。理由不是机械复刻 VS Code，而是 OpenCard 已有 contextActions、Q2 已保留恢复/删除，并且右键能让危险动作离开整行主激活区。

## 4. Q3 推荐映射

建议 OpenCard“更改”栏头保留：

```text
刷新
来源过滤：全部 / 项目版本 / Local History
更多：查找要恢复的文件…
```

建议首期省略：

- Pin/Unpin：产品合同已固定“更改”跟随活动文件，Pin 会引入第二种跟随状态。
- Open Timeline：OpenCard 的“更改”栏目已经固定存在，不需要从文件树重复打开。
- 常驻文本搜索：VS Code 当前对应的是通用 tree find/filter，不是 Timeline 专属搜索按钮；OpenCard `OcTree` 也没有同一通用能力。首期数据量和来源过滤已经足够。
- Provider 扩展框架：OpenCard 只有项目版本与 Local History 两个固定来源。

推荐上述三项，置信度 95%。这是对 VS Code 栏头任务的等价裁剪，不是视觉或源码的机械移植。

## 5. 对 PRD 的直接结论

- Q2=A：只保留与当前比较、恢复、删除所需的功能集合；排除其他比较与管理功能。
- Q5=A：保存版本与发布只位于左侧顶部。
- Q6：当前 tip 不显示“恢复到此版本”；首期不增加项目级“丢弃至最近版本”。
- Q7=A：状态变化 + 就地错误 + App Console。
- Q4=C：已删除文件选择历史后打开标准 Diff，左侧历史、右侧文件缺失，占纯删除；Q4.1=A，恢复入口位于 Diff 顶栏。
