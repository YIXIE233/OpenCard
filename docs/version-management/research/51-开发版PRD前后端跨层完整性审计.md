# 开发版 PRD 前后端跨层完整性审计

日期：2026-08-10

审计对象：`44-OpenCard版本管理系统开发版PRD.md`

源码基线：`main@182bb8c`、`version-management@64fcff7`

## 结论

44 号 PRD 已升级为 v2，并成为面向开发者的自包含首期合同。它现在同时定义产品语义、所有可见组件与按钮、被动状态、Shell owner、composable/service、Tauri command、sidecar/Git/Local History、事务提交点、失败留存、刷新、焦点和重启结果。

当前没有遗留给实现者自行决定的首期产品问题。当前代码与 PRD 的差异被集中列为实现 gap，不再反向修改产品合同。

## 本次发现并修正的问题

1. 产品/代码基线仍停在 0.3.4 `98d0d5e`，已更新到 0.4.0 `182bb8c` 和当前 fork `64fcff7`。
2. 缺少 `.ocblocks/.ocblock`、Custom Block 库、运行时资源和 compare/restore 合同，已补齐白名单、owner、Diff、测试和刷新链。
3. PRD 使用不存在的 `useProjectVersioning`/旧文件命名，已对齐当前 `useVersioning.ts` 与 `model/versioning.ts`。
4. “更改”数据合同一处要求 native 聚合，当前实现又分两个 service 查询，已固定为两来源 IPC、`useVersioning` 编排、列表纯投影和稳定排序。
5. 保存版本/保存并发布确认框仍要求折叠路径列表，与最终简化选择冲突，已固定为只显示数量摘要。
6. Local History 仍保留“与上一条比较/显示内容”，与最终只比较历史到当前的边界冲突，已移除；行 action 固定为恢复和删除。
7. 顶部动作是否复制到文件菜单仍是条件句，已固定只放左侧顶部；普通保存菜单和 `Ctrl+S` 保持原义。
8. 版本信息的上一版本在跨页时缺数据来源，已给 `VersionRecordDto` 固定 `parentVersion` native 投影。
9. Compare header、loading/error/retry、替换历史条目、关闭/lease/focus 过去缺少完整合同，已补齐。
10. dirty 文件恢复、当前 tip 恢复、磁盘变化保护和三段项目恢复对话框过去没有逐控件串联，已补齐。
11. 列表搜索、来源过滤、刷新、更多、加载更多、空态、错误态、折叠和 UI state 持久边界过去不完整，已补齐。
12. 各 Diff 编辑器只写“observe-only”，没有列出可观察与写操作分类，已逐页面补齐按钮、快捷键、context menu、拖放和 viewport 行为。
13. 错误码只定义用户文案，没有固定具体显示位置、App Console 诊断保真和 committed-refresh-pending 行为，已补齐。
14. 测试仍以单元/Tauri dev 为主，已加入 desktop E2E、release exe、NSIS/MSI 和跨平台边界。

## 当前实现 gap

最终 gap 以 44 号 PRD 第 34 节为唯一清单，包括：

- 当前真实 Diff 打开故障。
- 更改栏工具、分页和错误状态。
- dirty 恢复保护、历史删除/move/find UI/API。
- 保存对话框路径列表移除。
- 版本信息/恢复完整链。
- Compare 实际来源 label 与 Retry。
- native 诊断字段保真。
- 最终合并式 Card Diff。
- 全编辑器 observe-only 穿透验证。
- desktop/release/installer E2E。

这些都是开发和验证任务，不是新的产品讨论入口。

## 审计判定

开发者现在可以从 44 号 PRD 独立获得：

```text
用户看到什么
-> 在什么状态出现或禁用
-> 点击/键盘/关闭如何表现
-> 哪个前端 owner 接收 intent
-> 调用哪个 service/Tauri command
-> 写入何种 sidecar/Git/文件状态
-> 哪一步是持久提交点
-> 成功刷新哪些 owner/UI
-> 失败留下什么数据和界面
-> 项目切换、外部变化和重启如何收尾
```

后续若源码出现新的写 action，按 44 号 PRD 第 35 节归类并补测试；这不构成首期交互重新设计。
