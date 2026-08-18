# 版本 Diff 实现基线重置与原版页面复用共识

日期：2026-08-05（已按 `main@4defa13` 刷新基线）

## 结论

前一轮 `VersionDiffWorkbench` 及其 `CardDiffEditor`、`DictionaryDiffEditor`、`ProjectProfileDiffEditor` 等页面属于原型设计草图，不作为后续实现基线。`D:\opencard-diff-lab` 中的未提交代码仍停留在旧基线 `acde88d`，对当前 `main@4defa13` 已过期，不应继续修补或直接合并。

版本 Diff 开发预览的正确基线是原版完整页面链路：

```text
OpenCardShell
  -> ShellTitleBar / ShellSidebar / ShellWorkspaceFrame / WorkspaceBottomPanel
  -> 原版文件树与文件选择行为
  -> 原版编辑器宿主及文件类型路由
  -> CardDesignEditor / DictionaryEditor / ProjectConfigEditor / ProjectFontRegistryFileEditor / ProjectIconRegistryFileEditor / Monaco / ImagePreviewEditor / FontPreviewEditor
  -> 原版领域模型、解析器、渲染管线、store 与交互服务
```

Diff 只作为原版页面上的一个只读开发预览入口，采用 A/B 两个原版编辑器实例或原版编辑器内部的 compare mode。新增内容只能是：

- A/B 版本外层标识与只读边界；
- 文件、卡牌、结构节点的差异标记；
- 原版编辑器已存在字段、画布、文本、图片和字体视图上的差异高亮；
- 对比所需的最小 fixture 数据和版本映射。

## 已落地的结构调整

- `App.vue` 的 `?dev=diff-lab` 现在仍挂载 `OpenCardShell`，不再绕开原版 Shell。
- `OpenCardShell` 只增加开发预览入口、差异文件树分支和工作区内容分支；标题栏、侧栏折叠/缩放、菜单、底部问题面板、窗口行为均继续由原版组件与 composable 驱动。
- `VersionDiffPreview.vue` 直接挂载原版 `CardDesignEditor`、`DictionaryEditor`、`ProjectConfigEditor`、`ImagePreviewEditor`、`FontPreviewEditor`；没有再实现一套相似的 Profile、Dictionary 或 Card 页面。
- 卡牌和项目文件数据通过原版领域类型及 `serializeCardDocument` 生成；文件树图标通过原版 `resolveEntryIcon` 解析，并保留 `tone -> iconTone` 映射，避免回退成白色。
- `useShellWindow` 增加浏览器预览的无 Tauri 窗口回退，使开发预览可在 Vite 内置浏览器打开；Tauri 运行仍使用原生窗口对象。
- 旧原型文件已删除，不参与编译和运行。

## 代码合并原则

后续真正实现 Card/Dictionary/Profile/Font Registry/Icon Registry/Text Diff 时，优先在对应原版编辑器增加可选 `readOnly`、`compare` 或 `diffContext` 输入，并复用原版模板、class、composable、store 协议和测试；只在原版组件无法承载时增加很薄的 compare wrapper。禁止把原版页面再复制一份后长期分叉。

`v0.3.2` 后的固定文件是 `.ocproject`、`.ocfonts`、`.ocicons`、`.oclocale`，卡牌文档是 `.ocdocument`。旧名 `.opencardprojectprofile`、`.dictionary`、`.opencard` 不再是当前设计和 fixture 的基准。

## 当前仍待完成

- A/B 原版编辑器内部的字段级、结构树级、卡面级差异高亮尚未全部接入；当前已具备原版完整页面双实例和文件树差异标记。
- 需要为最新原版 `CardDesignEditor`、`DictionaryEditor`、`ProjectConfigEditor`、`ProjectFontRegistryFileEditor`、`ProjectIconRegistryFileEditor` 建立正式的 compare 输入协议，再逐一接入差异状态。
- 需要增加针对“开发预览入口、文件切换、只读边界、差异标记”的组件测试和 Playwright 交互验收。
