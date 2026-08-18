# OpenCard 版本管理正式开发 Phase 0 开工准备清单

文档状态：正式执行前的有限准备门禁

日期：2026-08-10

基线：

- 上游 golden mirror：`main@182bb8c`
- 当前版本管理实现：`integration/version-management-v0.4.0-upstream-182bb8c@64fcff7`
- 产品权威：`44-OpenCard版本管理系统开发版PRD.md` v5
- 测试权威：`47-版本管理系统测试与视觉验收标准.md` v5

## 1. Phase 0 的目的

Phase 0 只把现有研究和半成品转换成可持续执行的开发现场：

```text
冻结产品真相
-> 锁定代码基线与工作分支
-> 建立当前行为基线
-> 建立真实失败红灯
-> 准备可重复 fixture / E2E / 视觉证据
-> 将 14 项实现差距排成垂直切片
-> 立即进入开发
```

它不是新一轮产品讨论、架构重写或测试框架建设。达到第 8 节退出条件后，下一动作必须是第一个红灯修复。

## 2. 冻结权威输入

开工前完成一次机械核对：

1. PRD 状态为最终权威版，Q1=B2、Q2=A、Q3=A、Q4=C、Q4.1=A、Q5=A、Q6 省略、Q7=A。
2. 测试方案引用同一组行为，不残留候选分支。
3. 研究文档只作证据索引，不与 PRD 竞争权威性。
4. 实现中出现新产品选择时登记单项问题；已确认条款不重新讨论。

## 3. Git 与工作目录

正式执行时：

1. fetch 并确认 `main`、`origin/main` 与 PRD 基线关系。
2. `D:\opencard\main` 保持只读 golden mirror 和视觉对照源。
3. 从当前集成实现建立 `stabilize/version-management-v0.4.0-final`。
4. 开工前记录 base、HEAD、tag、submodule、Node/Rust/Tauri/WebView2 版本。
5. 每个提交只关闭一个可陈述的差距或垂直切片；不混入研究文档和无关格式化。
6. 本地 commit，不 fork、不 push。

若执行开始时上游出现新提交，先形成一次显式基线更新提交并重跑 characterization，再进入功能修复；不在后续切片中零散混入上游变化。

## 4. 当前实现账本

把 PRD 第 34 节 14 项差距建立为执行账本，每项固定记录：

```text
gap id
用户现象
当前 owner / 调用链
目标 PRD 条款
修复前红灯
允许修改文件
明确不触碰范围
提交 SHA
分层测试结果
桌面证据
```

先核对当前分支真实代码，不从旧报告推断仍然存在。已经被上游或当前实现解决的条目用测试关闭，不重复实现。

## 5. Characterization 与红灯

### 5.1 上游基线

在 `main@182bb8c` 记录：

- `npm run lint:ui`
- `npm run build`
- `npm test -- --reporter=dot`
- Rust fmt/clippy/test
- `npm run tauri dev` 冷启动 smoke
- 主要原编辑器在深色/浅色、1920x1080 下的截图基线

### 5.2 当前分支基线

在 `64fcff7` 运行同一组命令，结果按以下三类记录：

- 上游已有失败。
- 版本管理引入的回归。
- 当前明确待修复故障。

### 5.3 第一组必须稳定的红灯

- 普通保存形成两条 Local History 后，点击较早条目没有打开真实 Diff。
- 项目版本条目点击未能完成真实 Tauri compare。
- `version_prepare_compare` 的 `OC-E7005` 原生 phase/diagnosticId 证据。
- 更改/版本随长项目树滚出视口。
- 当前 compare 页面与最终 Card/Project/Dictionary 等页面合同的结构差距。

红灯必须因产品故障失败，而不是 selector、fixture、HMR 或启动时序失败。

## 6. Fixture、环境和证据

### 6.1 Fixture

准备不可变源 fixture，并为每个场景复制临时工作副本：

- empty-project
- minimal-card-package
- complete-card-package
- history-rich-package
- path-boundary-package
- existing-git-package
- large-realistic-package

fixture manifest 记录受管路径和初始 SHA-256。历史丰富 fixture 通过真实用户动作生成，不手写伪 sidecar。

### 6.2 测试运行面

- Vitest/Vue Test Utils：纯投影、组件与 use-case。
- Rust `#[test]` + `tempfile`：真实 git2、Local History、compare、restore。
- Tauri desktop E2E：真实 WebView + IPC + sidecar。
- release exe：无 HMR/DevTools 的用户闭环。
- NSIS/MSI：安装、升级、重启和文件关联。
- 固定主题、窗口、DPI 与 fixture 的视觉截图。

E2E 依赖先做一条“启动 -> 打开项目 -> 选择文件 -> 退出”的 smoke；这条稳定后再迁移业务场景，避免先建设庞大的自动化封装。

### 6.3 证据根

```text
_local_learning/test-evidence/versioning/<run-id>/
```

记录构建信息、场景结果、截图、项目 hash、HEAD/tag、Local History、lease/journal 和 App Console 诊断。

## 7. 开发切片与提交边界

执行顺序以先打通真实主链、再扩文件类型、最后恢复与部署为原则：

1. **S0 基线与红灯**：测试基础、fixture、真实 compare 失败证据。
2. **S1 保存边界**：SaveReceipt、Local History 真实写盘接入、去重/容量。
3. **S2 真实 Compare 主链**：更改点击 -> service -> Tauri -> lease -> host -> close。
4. **S3 固定底部 panes**：ShellSidebar 通用分区、限高、内部滚动、响应式验证。
5. **S4 版本/发布**：列表、信息、commit、tag、改号、说明和对话框状态。
6. **S5 通用只读协议**：CompareSession、历史/当前资源、集中 mutation gate。
7. **S6 编辑器 Diff**：Monaco、Card、Project、Dictionary、Fonts、Icons、Custom Blocks、图片/SVG/字体/fallback。
8. **S7 Local History 恢复**：当前文件、删除查找、missing Diff、顶栏恢复、删除/移动。
9. **S8 项目恢复**：dirty guard、journal、原子恢复、reconcile、重启收尾。
10. **S9 部署收口**：全量回归、release、安装包、视觉签字、清理和证据包。

每个切片遵循：

```text
红灯
-> 最小实现
-> 局部绿灯
-> 全量受影响回归
-> 真实桌面 smoke
-> 审查 diff / 删除冗余
-> 单一目的 commit
```

## 8. Phase 0 退出条件

以下全部成立后结束准备：

- PRD 与测试方案均为最终权威版，产品问题为零。
- golden main 和正式开发分支的身份、状态、工具版本已记录。
- 14 项差距账本已建立，每项有 PRD 和测试映射。
- 上游与当前分支的静态、前端、Rust 基线结果已归档。
- REG-DIFF 主故障和固定底部 pane 故障已形成稳定红灯。
- fixture 可重复复制，测试不会污染源数据。
- desktop E2E 最小 smoke 已跑通，或有明确的单一环境安装任务。
- 视觉基线已经采集，普通编辑页面有可比较的上游截图。
- S0-S9 提交边界已确认。

Phase 0 的输出是“可立即修改第一个根因的工作现场”，不是新的大报告。

## 9. 明确省略的准备工作

- 不另建版本管理通用平台、provider SDK 或事件总线。
- 不重写 Shell、editor registry、project store 或所有编辑器。
- 不预先抽象尚未出现第二个真实使用点的接口。
- 不为每个组合生成机械测试；共享行为只在最低有效层证明一次，再用桌面闭环证明组合。
- 不构造产品链路不可达的内部状态。
- 不引入通用 retry/fallback/telemetry/remote Git/autosave。
- 不在 Phase 0 修复无关代码风格、旧债务或上游问题。

必须保留的原子写、CAS、路径边界、project generation、restore journal 和中断恢复属于版本数据正确性，不归入过度防御。
