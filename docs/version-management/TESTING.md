# OpenCard 版本管理测试、回归与部署验收标准

文档状态：开发、回归与发布最终权威版 v6（重新验收，旧通过结论已撤回）

日期：2026-08-11

## 0. v6 纠偏声明

2026-08-11 的真实 release 手动检查在第一个 Card Diff 页面即发现：卡牌树遮挡历史画布、两侧初始缩放为 `116%/76%`、完整卡面不可同时观察、比较工作区分栏失衡。该状态违反本文件 17.2 的“不重叠、不截断”和 Card 共享布局合同。

因此：

- `FINAL-VALIDATION.md` 的原“全部通过”结论撤回，只保留其中可复核的构建与测试事实。
- 既有 Vitest、Rust、WDIO 结果是局部证据，不再被解释为完整产品验收。
- 当前 release 是待重新验收的 candidate，不是可交付 final。
- v5 的场景目录继续有效；本文件第 31-40 节新增的执行协议取代此前基于代表用例、代表截图和人工概括的收口方式。
- 新一轮先完成状态发现和红灯账本，再进入代码修复；未登记、未执行、未截图、未人工复核中的任一状态都会阻断通过。

当前基线：

- 上游：`main@182bb8c`
- 版本管理 fork：`integration/version-management-v0.4.0-upstream-182bb8c@64fcff7`
- 产品规格：`44-OpenCard版本管理系统开发版PRD.md`
- 本次真实故障审计：`49-版本管理Diff入口只读复现与代码链路审计-2026-08-10.md`
- 最新性：2026-08-10 已 fetch；本地 `main` 与 `origin/main` 均为 `182bb8c`
- 产品决策记录：`52-版本管理PRD最终未决问题目录.md`

## 1. 本轮决策

版本管理后续开发顺序固定为：

```text
确认产品合同
-> 建立测试资产和真实失败用例
-> 证明失败用例能稳定复现
-> 修复根因
-> 运行分层回归
-> 运行真实桌面闭环
-> 构建并安装部署包
-> 以普通用户方式重复闭环
-> 视觉与数据一致性验收
-> 形成可审查证据包
```

在真实失败用例建立前，不开始本次 Diff 入口修复。测试的目标不是增加一个会变绿的断言，而是证明用户实际获得了 PRD 承诺的行为。

## 2. 为什么旧验收方式失效

当前版本管理专项测试实测为：

- 前端 `src/features/versioning`：11 个测试文件、26 个测试。
- Rust：27 个测试，其中 24 个直接覆盖 `version_history`。
- 仓库尚未配置桌面 E2E 测试工具。
- GitHub release workflow 负责三平台构建与发布，但没有在构建前运行类型检查、Vitest、Rust 测试或桌面用户流程。

现有测试已经证明若干纯逻辑和组件行为，但存在以下替代错误：

| 已有证据 | 实际只证明 | 没有证明 |
| --- | --- | --- |
| `ChangeHistoryList.spec.ts` 点击后 emit | 列表组件发出了 intent | Shell 收到 intent、原生快照成功、Diff 页面出现 |
| `useVersioning.spec.ts` mock `prepareCompare` | composable 在成功返回时创建 session | 真实 Tauri command 和真实 sidecar 能返回成功结果 |
| `VersionDiffHost.spec.ts` 注入伪造 session | host 能读取两个给定路径 | compare lease、历史物化和当前快照真实存在 |
| Rust temp-dir compare 单测 | 纯 Rust fixture 的快照算法可工作 | 用户真实目录、应用数据 sidecar、WebView IPC 的组合可工作 |
| “更改”列表在桌面可见 | 初始化、查询和渲染大体可达 | 点击历史条目最终打开对应 Diff |
| `npm run tauri dev` 可启动 | 开发运行环境能启动 | release 二进制、安装包和冷启动用户流程正常 |

以后任何“已通过”结论必须注明它属于哪一层。上层证据可以覆盖下层的组合结果，下层证据不得代替上层真实流程。

## 3. 验收的第一性原理

### 3.1 每个用户承诺必须有完整观察链

关键操作至少同时观察以下四个平面：

1. **交互平面**：按钮、菜单、快捷键、鼠标、键盘焦点和页面切换是否符合预期。
2. **应用状态平面**：dirty、active session、版本 readiness、write state、compare session 是否正确。
3. **持久化平面**：项目文件、Local History、Git commit/ref/tag、compare lease 或 restore journal 是否正确。
4. **重启平面**：关闭并重新打开后，用户看到的状态是否仍与持久化结果一致。

涉及保存、版本、发布和恢复的用例，四个平面缺一项就只算局部证据。

### 3.2 测试观察结果，不观察偶然实现

- 组件测试可以断言 emit 和只读投影。
- 用例测试断言 service 请求、状态转换和错误结果。
- native 测试断言字节、对象图、refs、tags、事务和路径边界。
- 桌面 E2E 必须断言用户最终能看到并操作目标界面。
- 部署验收必须从安装包或 release 二进制启动，不借助 Vite、HMR 或 DevTools 才能成立。
- 除定位故障外，不以内部函数被调用作为最终用户功能通过标准。

### 3.3 测试数量由风险矩阵产生

本计划的最低新增场景目录为 190 个场景槽位，不要求 190 个测试文件，也不追求机械的一场景一文件。实现者可以将共享 setup 的场景组合在同一测试中，但每个场景 ID 都要有独立结果和证据。

| 领域 | 最低场景数 |
| --- | ---: |
| 基线与项目初始化 | 12 |
| 普通保存与 Local History | 20 |
| 保存项目版本 | 16 |
| 发布版本 | 12 |
| “更改”列表与固定底部 pane 布局 | 20 |
| 通用 Compare 生命周期 | 18 |
| 各编辑器 Diff | 24 |
| 单文件与项目恢复 | 20 |
| 项目切换、重启、并发和失败 | 14 |
| release 二进制与安装包 | 18 |
| 视觉、输入方式和可访问性 | 16 |
| **合计** | **190** |

这是最低覆盖目录，不是质量替代物。遗漏高风险行为时，即使测试数量超过该值也不视为完整。

## 4. 六套运行环境

### E0：静态与纯逻辑

- TypeScript 类型检查、UI lint、命名检查、Rust fmt/clippy、`git diff --check`。
- 纯函数、DTO、排序、版本号、配对、路径和序列化测试。
- 每次相关提交运行。

### E1：前端组件与用例层

- 继续使用仓库已有 Vitest、Vue Test Utils 和 jsdom。
- 覆盖控件投影、intent、表单、composable 状态矩阵、过期响应和 mutation gate。
- service 可使用 fake，但测试名称和报告必须明确标注 `fake-native`。

### E2：真实 Rust 存储集成

- 使用真实临时项目目录、真实 bare Git、真实 Local History 文件和真实字节。
- 不 mock git2、文件系统、journal 或 compare materialization。
- Windows 特有路径在 Windows runner 单独执行。

### E3：冷启动 Dev 桌面

- `npm run tauri dev`。
- 每条关键流程从完全退出的应用重新启动，不复用旧 HMR 会话。
- DevTools 只用于诊断；用户结果必须通过界面和磁盘证据判断。
- HMR 重载后的附加压力用例单列，结果不覆盖冷启动结果。

### E4：release 二进制

- 使用 `npm run tauri build -- --no-bundle` 生成的 release 应用。
- 没有 Vite、HMR 和开发控制台。
- 使用与用户相同的文件选择、保存、点击、关闭和重启方式。
- 该层用于提前发现 dev/release 优化、路径、资源和时序差异。

### E5：真实安装包

- 使用 `npm run tauri build` 生成 Windows NSIS setup 和 MSI。
- 在干净 Windows 用户或可还原的 Windows Sandbox/VM 中安装。
- 从开始菜单、文件关联和项目文件夹进入应用。
- 覆盖首次安装、普通启动、重启、覆盖安装/升级和卸载后的数据边界。
- 安装包测试操作真实 `%LOCALAPPDATA%`、`%APPDATA%`、用户目录和 WebView2，不使用开发目录替代。

Tauri 当前官方测试文档推荐通过 WebdriverIO 与 `@wdio/tauri-service` 驱动桌面应用，可用于 E3/E4 的稳定自动化；安装器自身仍需独立黑盒验证。正式引入时作为测试依赖单独评审，不把 WebDriver 代码放入生产功能。

参考：

- https://v2.tauri.app/develop/tests/webdriver/
- https://v2.tauri.app/distribute/windows-installer/

## 5. 测试层与职责边界

| 层 | 主要对象 | 必须证明 | 典型禁止替代 |
| --- | --- | --- | --- |
| L0 静态 | 类型、lint、依赖、协议 | 编译与规则成立 | 不证明运行行为 |
| L1 model | 排序、版本号、配对、差异投影 | 输入到输出的完整边界 | 不证明 Vue 页面 |
| L2 component | `OcTree`、Dialog、编辑器 compare mode | UI 投影、intent、键盘、只读 gate | 不证明 native 成功 |
| L3 use-case | Shell + composable + fake service | 跨组件编排和状态转换 | 不证明 IPC/磁盘 |
| L4 native integration | git2、Local History、compare、restore | 真实字节和事务正确 | 不证明用户点击 |
| L5 desktop E2E | Tauri WebView + Rust +真实 sidecar | 用户主流程闭环 | 不用 emit 断言代替页面结果 |
| L6 packaged E2E | release/installed app | 部署环境真实可用 | 不用 Dev 结果替代 |
| L7 visual/manual | 页面布局、主题、指针、焦点 | 与原版浑然一致 | 不用单元快照替代人工观察 |

一个严重用户故障至少需要：一条最靠近根因的 L1-L4 回归测试，加一条 L5 用户闭环；涉及打包差异时再加 L6。

## 6. Fixture 体系

测试数据保持少而完整，避免每个测试临时拼一个不真实对象。

### F0：empty-project

空文件夹，用于验证版本系统天然初始化、零 commit、零 Local History。

### F1：minimal-card-package

最小合法 `.ocproject`、`.ocdocument` 和 `.oclocale`，用于快速主流程。

### F2：complete-card-package

现有 `_local_learning/fixtures/complete-card-package`，覆盖当前全部编辑器、结构化文件、文本、图片、SVG、字体、自定义块和嵌套目录。

### F3：history-rich-package

从 F2 通过真实用户动作生成，不直接复制伪造 sidecar：

- 至少 5 次普通保存。
- 至少 4 个保存版本。
- 其中 2 个发布版本。
- 至少一次单文件恢复和一次项目整体恢复。
- 包含新增、修改、删除和二进制替换。

### F4：path-boundary-package

包含中文、日文、空格、长文件名、大小写近似路径、嵌套目录，以及指向项目外的 symlink/junction 探针。

### F5：existing-git-package

项目自带用户 `.git`、未提交修改和自定义 refs，用于证明内建版本历史与用户 Git 隔离。

### F6：large-realistic-package

用于性能与容量，不扩大产品功能：大量卡牌、图片、字体和 Local History，规模由当前真实复杂卡包的 5-10 倍确定。

所有 fixture 都有 manifest，记录初始文件 SHA-256、期望受管路径、期望排除路径和预置历史。任何测试完成后可用 manifest 判断是否发生范围外改写。

## 7. 当前故障必须先建立的红灯用例

以下测试在修复前必须稳定失败，并且失败位置与当前用户现象一致。

### REG-DIFF-001：普通保存历史单击打开 Diff

环境：E3、E4，fixture F2。

步骤：

1. 打开普通文本文件，修改为状态 A 并使用 `Ctrl+S` 保存，形成历史条目 A。
2. 再修改为状态 B 并使用 `Ctrl+S` 保存，形成历史条目 B。
3. 确认“更改”同时存在 A、B 两条时间戳 Local History。
4. 单击较早的条目 A。

通过结果：

- Workbench 显示真实 Diff host，而不是仍停在普通编辑器。
- 历史侧为已保存状态 A，当前侧为已保存状态 B。
- 进入 Compare 没有修改文件、dirty 或 Local History。
- compare lease 建立；关闭 Diff 后 lease 释放。
- 关闭后回到原文件和原观察位置。

测试不得只断言 `select` emit、`openCompare` 被调用或 service mock 返回。

### REG-DIFF-002：保存版本历史单击打开 Diff

1. 创建 `v0.0.1`。
2. 修改并保存同一文件。
3. 在“更改”中单击 `v0.0.1`。
4. 断言历史 commit 内容与当前已保存内容同时真实显示。

### REG-DIFF-003：重启后打开既有历史 Diff

1. 完成 REG-DIFF-001/002 并退出应用。
2. 冷启动后重新打开同一项目和文件。
3. 单击既有 Local History 和 commit 条目。
4. 两类比较都能打开，且内容与退出前持久化结果一致。

### REG-DIFF-004：原生错误诊断保真

对 `version_prepare_compare` 人为提供一个确定失败 fixture，验证 native `code/phase/diagnosticId` 穿过 IPC 后仍可被应用错误系统记录。UI 可以使用产品化错误文案，但诊断证据不得只剩统一 `OC-E7005`。

### REG-DIFF-005：重复激活与关闭

- 单击后立即双击同一条目，不创建多个 compare session 或泄漏多个 lease。
- 关闭后再次单击仍可打开。
- 连续执行 20 次，sidecar 中没有残留 compare 目录。

最终 PRD 规定“单击、Enter、Space 激活更改记录并打开只读 Diff”，Q1=B2：次级动作只放精简右键菜单，行内不重复。必须验证鼠标、键盘和 context menu 的命中区域互斥，且一次手势只触发一个 intent。

## 8. 普通保存与使用习惯矩阵

### 8.1 保存入口等价性

以下入口必须到达同一个保存 owner，并产生一致 SaveReceipt 与 Local History 语义：

| ID | 用户动作 | 期望 |
| --- | --- | --- |
| SAVE-001 | `Ctrl+S` | 写入活动文件，记录一次 Local History |
| SAVE-002 | 文件菜单“保存” | 与 SAVE-001 相同 |
| SAVE-003 | 编辑器内保存 intent | 与 SAVE-001 相同 |
| SAVE-004 | 关闭 dirty 文件后选择保存 | source 为 close-guard-save，记录真实内容 |
| SAVE-005 | 保存版本流程批量保存 | source 为 save-version，不重复记录同一写盘 |
| SAVE-006 | 保存并发布流程批量保存 | source 为 save-and-publish，不重复记录 |

### 8.2 常见保存习惯

| ID | 场景 | 必须观察 |
| --- | --- | --- |
| SAVE-007 | 输入一段后连续按 5 次 `Ctrl+S` | 只在内容变化时产生历史；无重复条目 |
| SAVE-008 | 保存后立即继续输入 | 已保存历史对应旧 revision；新 draft 继续 dirty |
| SAVE-009 | 保存进行中继续输入 | 磁盘和历史是开始保存时内容；新 draft不被错误标 clean |
| SAVE-010 | 修改 A 后切到 B | A 保持 dirty；切换本身不写盘、不产生历史 |
| SAVE-011 | 修改 A、切 B、再回 A | draft 原样存在；历史仍只来自显式保存 |
| SAVE-012 | 多文件 dirty 后只保存当前文件 | 仅活动文件写盘并产生历史 |
| SAVE-013 | 多文件 dirty 后退出并部分保存 | 每个选择保存的文件各自产生正确历史；放弃项无历史 |
| SAVE-014 | 保存对话框取消 | 磁盘、历史和 dirty 都不被伪更新 |
| SAVE-015 | 写盘失败 | dirty 和保护状态保留；不生成成功历史 |
| SAVE-016 | 文件被外部程序改写后保存 | 按现有冲突合同处理；不得静默覆盖且伪造历史 |
| SAVE-017 | 结构化编辑器 serializer 校验失败 | 原编辑器错误保持；Local History 无成功记录 |
| SAVE-018 | 相同语义但序列化字节变化 | 以真正写盘字节为 Local History 内容 |
| SAVE-019 | 中文、日文、换行和 emoji 内容 | 保存、历史、读取和 Diff 字节/文本一致 |
| SAVE-020 | 应用崩溃前只有 dirty draft | 不把 dirty draft伪装成 Local History 或项目版本 |

### 8.3 保存类型覆盖

- 深度测试：`.ocdocument`、`.ocproject`、`.oclocale`、`.ocfonts`、`.ocicons`、`.ocblocks`、Monaco 文本。
- smoke：所有当前可写文本扩展名各至少一次保存和重启读取。
- 图片、字体和其他 contentless editor 的替换走项目文件写入语义；按照 PRD 不产生文本 Local History，但必须被“保存版本”捕获。

## 9. 保存项目版本矩阵

| ID | 场景 | 预期 |
| --- | --- | --- |
| VER-001 | 空历史首次保存版本 | 自动版本 `v0.0.1`，一个 commit |
| VER-002 | 再次保存有变化项目 | patch 递增，严格单 parent |
| VER-003 | 没有业务变化点击保存版本 | 不创建空 commit |
| VER-004 | 说明保持默认文案直接确认 | 使用可见默认说明，不产生空说明 |
| VER-005 | 清空说明提交 | 阻止确认并保持焦点 |
| VER-006 | 打开确认框后继续编辑 | 摘要失效，要求重新确认，不提交旧 snapshot |
| VER-007 | 确认框打开后外部改文件 | expected snapshot/head 校验失败，历史不移动 |
| VER-008 | 多文件 dirty | 统一保存成功后形成一个项目 commit |
| VER-009 | 多文件中一个保存失败 | 项目 commit 不创建；成功/失败文件状态可解释 |
| VER-010 | 新增文件 | tree 和统计显示 added |
| VER-011 | 删除文件 | tree 和统计显示 deleted |
| VER-012 | 图片/字体替换 | 原始 bytes 进入 commit，round-trip hash 相同 |
| VER-013 | `.ocproject.version` 投影 | 与 commit 版本一致，且不制造独立业务变化 |
| VER-014 | 连续快速双击确认 | 只有一个 commit 和一个结果提示 |
| VER-015 | 保存过程中切换项目/退出 | 按 durable-write 状态合同等待或阻止，不产生跨项目写入 |
| VER-016 | 重启后读取 | 版本列表、HEAD、说明、统计保持 |

每个 VER 用例必须同时校验 UI 版本行、Git commit graph、项目字节和重启结果。

## 10. 发布版本矩阵

| ID | 场景 | 预期 |
| --- | --- | --- |
| PUB-001 | 发布最新未发布版本 | 增加 annotated tag，不增加 commit |
| PUB-002 | 保存并发布 | 仅一个内容 commit 和一个 tag |
| PUB-003 | 发布说明默认复制保存说明 | 默认值可见且提交一致 |
| PUB-004 | 修改发布说明 | tag metadata 更新；内容 commit 不复制 |
| PUB-005 | 最新干净未发布 tip 改号 | 按 PRD事务更新 tip 投影并发布 |
| PUB-006 | 发布历史未发布 commit | 版本号只读，项目内容和 HEAD 不改变 |
| PUB-007 | 重复发布 | 不生成第二行、第二 commit 或重复 tag |
| PUB-008 | 非法/重复/倒序版本号 | 阻止操作，历史和项目保持 |
| PUB-009 | 发布确认取消/Esc/关闭 | 无 tag、无保存、无导出 |
| PUB-010 | 连续双击发布 | 单次 durable 操作 |
| PUB-011 | tag 写入失败 | commit、版本号、投影和发布状态保持可解释的一致结果 |
| PUB-012 | 安装包重启后查看 | 已发布标识、首次发布时间和说明保持 |

发布测试额外断言：没有触发卡牌导出、模板导出、图标包导出、网络 push 或远端行为。

## 11. “更改”列表测试矩阵

“更改”是当前活动文件的历史列表，不是独立工作区，也不是项目变化文件列表。

| ID | 场景 | 预期 |
| --- | --- | --- |
| CHG-001 | 未选择文件 | 明确空态，无历史错配 |
| CHG-002 | 选择无历史文件 | 显示无历史状态 |
| CHG-003 | 文件存在 commit 历史 | commit 行显示版本号 |
| CHG-004 | 文件存在 Local History | Local History 行显示时间戳 |
| CHG-005 | 两来源同时存在 | 稳定按时间合并，不重复、不跳项 |
| CHG-006 | 切换活动文件 | 列表立即对应新路径，旧请求晚到也不覆盖 |
| CHG-007 | 当前文件 dirty | 列表仍可看；当前侧采用磁盘已保存内容 |
| CHG-008 | 当前文件删除 | 按 PRD隐藏项目 commit 历史；Local History找回仍可达 |
| CHG-009 | 单击条目 | 打开历史到当前已保存内容的 Diff |
| CHG-010 | 键盘选择并 Enter | 与单击相同，不破坏焦点 |
| CHG-011 | 双击/快速多击 | 不重复建立 session/lease |
| CHG-012 | 展开折叠与刷新 | action 可用，排序和选中状态正确 |
| CHG-013 | 分页/load more | cursor 稳定，无重复和漏项 |
| CHG-014 | 来源查询失败 | 显示错误状态；另一可用来源仍可见 |
| CHG-015 | 关闭 Diff | 回到来源文件、原 selection/scroll/viewport |
| CHG-016 | 重启后列表 | 两来源仍能读取并打开 |
| CHG-017 | 项目树足够长并滚到底 | 更改/版本栏头仍固定在侧栏底部 |
| CHG-018 | 更改折叠、版本展开 | 两栏栏头均可见；版本内容限高且内部滚动 |
| CHG-019 | 更改、版本同时展开 | 共享可用高度、各自滚动，不自动折叠或遮挡 |
| CHG-020 | 720px 高窗口与系统缩放 | 两栏栏头和设置始终可达；内容自适应缩短 |

Q3=A 的栏头动作必须逐项覆盖：刷新会废弃旧 cursor 和迟到请求；来源过滤在“全部/项目版本/Local History”间稳定切换；“查找要恢复的文件”只读 Local History 路径索引。首期没有 Pin、Open Timeline 或常驻文本搜索。

列表测试必须覆盖鼠标指针、hover、selected、focus、tooltip、滚动和窄侧栏截断；图标沿用原 OpenCard token 与 tone。固定底部布局使用至少 500 个项目树节点和足以超过 `--oc-list-max-height-md` 的两类历史记录，排除因 fixture 太短产生的假通过。

## 12. Compare 与 Diff 测试矩阵

### 12.1 通用生命周期

| ID | 场景 | 预期 |
| --- | --- | --- |
| CMP-001 | 准备 compare | 历史/current snapshot 描述符属于同一项目与请求 |
| CMP-002 | 打开 compare | 目标 Diff host 真实挂载 |
| CMP-003 | dirty draft 存在 | current 侧仍为磁盘已保存内容；draft 原样保护 |
| CMP-004 | 历史文件不存在 | 左侧空、右侧新增，标记纯加 |
| CMP-005 | 当前文件不存在 | 左侧真实历史、右侧统一 missing 占位，整体只显示红色减号/纯删除 |
| CMP-006 | 内容只有新增 | 只显示加号和绿色变化 |
| CMP-007 | 内容只有删除 | 只显示减号和红色变化 |
| CMP-008 | 同时增删 | 同时显示加减；中性部分不染色 |
| CMP-009 | 内容相同 | 无红绿变化，不伪造差异 |
| CMP-010 | compare 中点击写动作 | 入口不出现或被集中 mutation gate 阻止；磁盘不变 |
| CMP-011 | compare 中切换布局/缩放/平移 | 仅改变观察状态，不写项目 |
| CMP-012 | compare 中切换文件 | 释放旧 lease，按产品导航进入目标状态 |
| CMP-013 | compare 中切换项目 | 旧请求和资源全部释放，不污染新项目 |
| CMP-014 | 关闭 compare | 来源 session、dirty、selection、scroll、viewport 恢复 |
| CMP-015 | materialize 期间取消/关闭 | 晚到结果被丢弃；无残留 lease |
| CMP-016 | parser 失败 | 回退到明确只读文本/不可用状态，不显示空白成功页 |
| CMP-017 | 历史依赖资源缺失 | 显示 unavailable，不用当前资源冒充 |
| CMP-018 | 连续 20 次开关 | 无 lease、listener、Monaco model、字体或 object URL 泄漏 |

### 12.2 文件族覆盖

| 文件族 | 深度变化 | 必须验证 |
| --- | --- | --- |
| Monaco 文本 | 行新增、删除、修改、整文件新增/删除 | 原生 Diff、全量未修改行、行内高亮、主题、只读 |
| `.ocdocument` | 卡、蓝图、实例、结构节点、属性、资源 | 原页面复用、一套树/属性区、共享选择、卡面布局、资源隔离 |
| `.ocproject` | 名称、说明、远程资源、导出、版本投影 | 原配置页完整 section；业务变化着色；版本投影中性 |
| `.oclocale` | key、语言列、Base、覆盖、日文整列新增 | union 表格；所有真实新增单元格标绿；未变化中性 |
| `.ocfonts` | 字体、字体集、字重、源文件替换 | 两侧真实字体 bytes、样本文本、命中与回退 |
| `.ocicons` | series/icon、spritesheet、crop、rotation | 两侧真实 atlas、pixelated、旋转和多选观察 |
| `.ocblocks/.ocblock` | 注册项和包内容 | 当前原编辑页面的只读 compare 语义 |
| 图片/SVG | 替换、尺寸、透明度 | 左右真实 bytes、缩放/平移/适应；无伪文本 Diff |
| 字体文件 | 替换、加载失败 | 同一样本文本与明确加载状态 |
| 未知 binary | 替换 | 文件名、大小、hash/替换状态；不伪造文本 |

每个结构化编辑器至少覆盖：无变化、只增、只删、增删并存、顺序变化、选择变化、关闭返回六类状态。文件族深度场景合计不得少于 24 个。

## 13. 恢复测试矩阵

### 13.1 单文件恢复

| ID | 场景 | 预期 |
| --- | --- | --- |
| RF-001 | 从 Local History 恢复存在文件 | 原子替换目标文件，其他文件不变 |
| RF-002 | 恢复已删除文件 | 先打开历史到 missing 的标准 Diff；通过顶栏“恢复此文件”确认后在原相对路径重新创建 |
| RF-003 | 当前文件 dirty，选择保存后恢复 | 先产生真实保存历史，再恢复目标 |
| RF-004 | 当前文件 dirty，选择放弃后恢复 | draft不进入磁盘；恢复目标正确 |
| RF-005 | 当前文件 dirty，取消 | 项目与历史零变化 |
| RF-006 | 恢复前文件被外部改写 | digest/CAS 冲突，保护外部内容 |
| RF-007 | 恢复写入失败 | 原文件保持，临时文件被清理 |
| RF-008 | 恢复后编辑器刷新 | 内容、dirty、历史和文件树一致 |
| RF-009 | 恢复后再次保存 | 新 Local History 顺序正确 |
| RF-010 | 重启后 | 恢复内容和历史保持 |

### 13.2 项目整体恢复

| ID | 场景 | 预期 |
| --- | --- | --- |
| RP-001 | 恢复到旧版本 | 当前历史末端新增 restored commit |
| RP-002 | 恢复目标就是当前内容 | 按 PRD不制造无意义版本 |
| RP-003 | 多文件 dirty，全部保存后恢复 | 保存结果被保护，恢复事务完整 |
| RP-004 | dirty 中选择放弃/取消 | 分别验证恢复或零变化 |
| RP-005 | 目标版本含新增/删除/二进制 | 白名单文件完整对应目标 tree |
| RP-006 | 用户 `.git` 存在 | `.git` 的 refs/index/worktree 字节保持 |
| RP-007 | 非受管文件存在 | 不被删除或覆盖 |
| RP-008 | watcher burst | 恢复中不污染 live store；结束后单次 reconcile |
| RP-009 | journal 各阶段失败 | 回滚或下次启动收尾，不留混合项目 |
| RP-010 | 进程中断后重启 | 根据 journal 恢复到明确一致状态 |

恢复用例必须对恢复前后所有 fixture 文件做 hash manifest，对 Git graph、journal、rollback 和 UI session 分别取证。

## 14. 生命周期、竞态和失败测试

至少覆盖：

1. 项目 A 初始化尚未返回时切换项目 B。
2. 项目 A compare 尚未返回时切换项目 B。
3. 保存过程中继续编辑同一文件。
4. 保存版本确认期间继续编辑或外部改文件。
5. 发布时重复点击、退出或切项目。
6. restore 中 watcher 事件晚到。
7. compare 物化期间关闭文件、项目或应用。
8. Local History 查询期间删除/移动目标文件。
9. sidecar identity 不匹配、schema 不兼容、HEAD/tag 损坏。
10. Local History 单条 content 缺失与 metadata 损坏。
11. 项目目录只读、磁盘空间不足、文件被占用。
12. 中文 Windows 用户名、中文项目路径、UNC/长路径。
13. 用户项目包含自己的 `.git` 和未提交修改。
14. 应用连续冷启动 10 次，版本 readiness 与历史一致。

失败测试必须断言：用户项目数据、sidecar 数据、UI 状态、错误提示和下一次启动结果，而不是只断言抛出异常。

## 15. 部署版真实用户验收

### 15.1 release 二进制

必须完成以下 8 条：

1. 从 release exe 冷启动并打开空项目。
2. 打开完整卡包，编辑、`Ctrl+S`、查看 Local History Diff。
3. 保存 `v0.0.1`，继续修改，再从“更改”打开 commit Diff。
4. 保存并发布，确认一 commit 一发布标记。
5. 单文件恢复后重启。
6. 项目整体恢复后重启。
7. 连续打开/关闭不同类型 Diff，确认资源和 lease 释放。
8. 无 DevTools 情况下错误仍有用户可见结果与 App Console 诊断。

### 15.2 安装包普通用户流程

必须完成以下 10 条：

1. 干净用户安装 NSIS setup。
2. 从开始菜单启动。
3. 通过“打开项目”选择目录。
4. 双击已关联 `.ocproject/.ocdocument` 进入应用并定位项目。
5. 完成“编辑 -> 保存 -> 更改 -> Diff -> 关闭 Diff”。
6. 完成“保存版本 -> 版本详情 -> 发布”。
7. 完成“修改 -> 保存 -> 单文件恢复”。
8. 完成“多个版本 -> 项目整体恢复 -> 重启”。
9. 覆盖安装/升级到同一候选构建，历史和项目保持。
10. 卸载应用，确认项目文件不受影响；应用数据保留/清理行为按安装器既有合同记录，不先扩展产品语义。

安装包验收必须由用户可见点击完成关键路径。自动化可负责重复和截图，但至少进行一次人工鼠标/键盘复核，确认自动选择器没有绕过真实交互层。

## 16. 点击、键盘与对话框专项

对所有新增入口统一验证：

- 单击只触发一次业务 intent。
- 快速双击不产生重复 durable write。
- 键盘 Tab 顺序、Enter 确认、Esc 取消符合现有 `OcDialog/OcTree`。
- 按钮 disabled 时鼠标、键盘和快捷键都没有旁路。
- 对话框打开后初始焦点正确，关闭后焦点回到来源按钮/列表行。
- loading/busy 期间按钮和关闭行为与事务阶段一致。
- 页面现存的 action rail/menu 中每个 action 都有实际结果；没有空 action 或看似可用的按钮。
- “更改”行右键只出现 Q1 最终确认的现有 command，不出现上一条比较、任意配对、显示内容、重命名或 Git 专属动作；菜单选择一次只触发一次结果。
- 列表行 hover、selected 与 activated 不互相冒充。
- “更改”单击激活必须以 Diff host 出现为最终断言。
- “版本”单击必须以版本信息对话框出现为最终断言。

必要时增加稳定 `data-oc-*` 标记，但沿用现有 DOM 所有权；不为了测试复制页面或增加平行测试 UI。

## 17. 视觉验收

### 17.1 基线

在同一机器、主题、DPI、窗口尺寸、fixture 和页面状态下采集：

- 上游原编辑页面。
- fork 普通编辑页面。
- fork Diff 页面无选中状态。
- fork Diff 页面选中真实变化状态。
- 深色与浅色主题。
- 1280x720、1440x900、1920x1080、2560x1440。

### 17.2 判定

- 普通模式与上游页面不应出现版本功能之外的布局漂移。
- Diff 页面从完整原编辑页面扩展，不以仿制页面替代。
- 原有图标 token、tone、控件、字体、间距、滚动条、焦点环和指针逐项一致。
- 未变化内容保持中性。
- 纯增显示绿色加号，纯删显示红色减号，增删并存同时显示；标记描述内容变化，不偷换成对象身份含义。
- 结构化属性只高亮真实变化字段。
- Monaco 使用现有主题和原生 Diff 视觉。
- Card 只保留一套卡牌树、结构树和属性区；画布对比布局控制只在 Diff 出现。
- 所有按钮均可操作或处于明确 disabled/readonly 状态。
- 不出现重叠、截断、异常空白、无效滚动区和布局跳动。

自动截图差异用于发现问题，人工复核负责判断每一处新增像素是否来自 PRD。像素阈值不得掩盖错误图标、错误颜色或结构重排。

## 18. 性能与资源验收

首期不预设复杂性能优化，但必须记录并阻止明显回归：

- F2 项目准备、历史列表、打开文本 Diff、关闭 Diff的耗时基线。
- F6 下保存版本、版本列表和项目恢复的耗时与峰值内存。
- 连续 20 次 Compare 后 WebView/Rust 进程内存不持续单向增长。
- compare lease、object URL、Monaco model、字体加载项、临时目录最终归零。
- 普通编辑、滚动、卡面拖动和输入响应不因后台历史查询出现明显卡顿。

性能阈值在首次稳定实现上测量后锁定；在有基线前不凭空制定毫秒数字。

## 19. 自动化建议

### 19.1 立即复用

- Vitest + Vue Test Utils：前端 model、component、composable。
- Rust `#[test]` + `tempfile`：真实 git2、文件、compare、restore。
- Monaco 已有 `createDiffEditor`：测试产品集成，不测试 Monaco 自身算法。
- 现有 `OcTree/OcDialog/editorSessionStore` 测试模式：保持 OpenCard 风格。

### 19.2 后续新增测试依赖

- 优先评估 Tauri 官方推荐的 WebdriverIO + `@wdio/tauri-service`。
- E2E 放在独立测试目录和独立 npm script，不进入生产 bundle。
- 安装/卸载/升级使用 Windows 原生脚本或 CI VM 编排；应用内操作仍复用同一 E2E 场景定义。
- 视觉截图使用 E2E 固定窗口、主题和 fixture；人工复核结果写入证据包。

不引入第二套前端渲染、静态 Diff Lab 或仅浏览器可运行的伪 Tauri 服务作为最终验收工具。

## 20. CI 与本地门禁

### 20.1 修复前

```text
1. 当前全量测试保持绿
2. REG-DIFF-001/002/003 在当前 bug 上稳定红
3. 红灯的失败原因是 Diff 没有出现，不是测试环境故障
4. 真实 sidecar、fixture 和操作证据已归档
```

### 20.2 每个修复提交

```text
npm run lint:ui
npm run build
npm test -- --reporter=dot
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets --all-features -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
git diff --check
相关 E3 desktop E2E
```

### 20.3 合并前

- 全量 L0-L4。
- 核心 E3 E2E 连续三次冷启动通过。
- E4 release 全部 8 条通过。
- E5 安装包全部 10 条通过。
- 所有结构化编辑器 Diff 视觉签字。
- 所有 P0/P1 故障回归测试通过。
- 没有范围外入口、依赖、自动保存、远端 Git、任意 A/B 或平行编辑器体系。

CI 后续应把测试与 lint job 放在 Tauri release build 之前，使构建发布不再是第一道质量门。三平台 CI 负责编译和纯测试；Windows runner 负责当前首要的 desktop/installer E2E。

## 21. 证据包

```text
_local_learning/test-evidence/versioning/<run-id>/
  environment.md
  commit-and-build.md
  fixture-manifest/
  automated/
  dev-desktop/
  release-binary/
  installed-app/
  visual/
  persistence/
  logs/
  failures/
  final-report.md
```

每条关键用例至少记录：

- 场景 ID、commit SHA、构建类型、Windows/Node/Rust/WebView2 版本。
- fixture 和初始 manifest。
- 用户操作步骤、预期、实际。
- 页面截图或短录屏。
- 项目文件 hash、Local History 条目、Git HEAD/tag、lease/journal 状态。
- 重启后的复核结果。
- 失败时的 OpenCard error code、native phase 和 diagnosticId。

## 22. PRD 逐条追踪与结果账本

测试实现前先从 PRD 建立机器可检查的追踪表，不依靠开发者记忆：

```text
requirementId
-> user promise
-> visible owner
-> use-case owner
-> native command / durable state
-> positive scenario IDs
-> cancellation / failure / restart scenario IDs
-> visual state IDs
-> evidence paths
```

最低映射规则：

- VM-01 至 VM-10 每项至少有一个成功闭环、一个取消或无副作用闭环、一个确定失败闭环和一个重启复核。
- PRD 第 29 节九类可见面中的每个可操作控件至少有一个鼠标场景和一个键盘场景。
- PRD 第 33 节每个 native command 至少有真实存储集成测试；每个写 command 还要有提交点前失败、提交点后刷新失败和重复请求测试。
- PRD 第 32 节每种 Diff 编辑器同时有“观察能力保留”和“写入能力不可达”证据。
- PRD 第 34 节十四项当前差距逐项关联修复前红灯、修复提交和修复后绿灯。

追踪表缺行视为规格或测试缺口，不以“代码看起来覆盖到了”关闭。

## 23. 所有可见界面与控件验收

| 可见面 | 必测内容 | 最终用户断言 |
| --- | --- | --- |
| 左侧顶部动作 | 保存版本、发布版本的显示、禁用、文案、tooltip、Tab、单击 | 不和普通保存混淆；状态切换不跳位 |
| “更改”栏头 | 固定底部、折叠、刷新及 Q3 最终保留动作 | 项目树滚动时仍可见；没有项目时状态明确 |
| “更改”行 | 两来源图标、主标签、说明、相对时间、选中、Q1 action 位置、分页 | 激活打开真实历史到当前 Diff；次级 action 不串触发 |
| “版本”栏头 | 固定底部、折叠、刷新、加载、局部错误 | 始终位于更改下方；历史倒序、旧行保留到新数据成功替换 |
| “版本”行 | 当前/已保存/已发布状态、相对时间、单击、分页 | 一 commit 一行；发布只更新原行 |
| 保存/保存并发布 | 初始值、必填、变化数量、stale 摘要、busy、取消 | 没有变化路径列表；取消无隐式保存 |
| 版本信息/发布/说明 | parentVersion、时间、说明、统计、条件动作、对话框切换 | 单一可交互 modal；返回焦点正确 |
| 恢复/删除/查找 | dirty guard、两层保护、路径搜索、确认、失败重试 | 每层副作用与用户已经确认的动作一致 |
| Compare host | 真实来源标签、关闭、重试、只读标识、编辑器类型 | 打开成功才替换页面；失败保留来源工作区 |

通用断言还包括：所有图标来自当前 OpenCard 图标语义 token；业务图标 tone 不被状态色替换；可点击处使用正确指针；只读字段、disabled 按钮和中性内容在 hover 时不伪装成可编辑。

## 24. 对话框状态机与副作用验收

每个对话框逐状态测试 `closed -> preparing -> ready -> committing -> committed/failed/cancelled`，并验证：

1. `preparing` 期间迟到结果按 projectId、generation、operationId 丢弃。
2. `ready` 期间用户继续编辑或外部文件变化，使摘要失效并要求重新准备。
3. `committing` 到达不可取消提交点后，Esc、关闭按钮、项目切换和退出遵循同一 busy 规则。
4. 取消只取消尚未确认的当前动作；此前独立成功的保存、Local History 或 commit 保留。
5. 失败保留用户输入、明确恢复路径和可重试动作；成功前对话框不提前关闭。
6. 版本信息进入发布、编辑说明或恢复子流程时，DOM 中只有一个可交互 modal；取消子流程返回版本信息与来源焦点。
7. “保存并发布”commit 成功而 tag 失败时，界面进入“已保存、未发布”恢复态；重试只补发布标记。

测试同时读取项目文件、HEAD/tag 和 dialog state，排除界面成功但持久化尚未提交的假阳性。

## 25. Native command、事务与 IPC 全覆盖

| 组 | Commands | 必测事务性质 |
| --- | --- | --- |
| 初始化/状态 | `version_prepare_project`、`version_get_status`、`version_preview_changes` | 幂等、generation、只读预览零落盘、残留 journal 收尾 |
| commit/列表 | `version_create`、`version_list`、`version_list_file_history` | CAS、单 parent、分页 cursor、parentVersion、真正影响路径的历史 |
| 发布 | `version_publish`、`version_edit_release_description` | annotated tag、tip 改号原子性、历史发布不移 HEAD、首次时间保持 |
| Compare | `version_prepare_compare`、`version_release_compare` | 同源快照、lease 生命周期、错误 phase/diagnosticId、幂等清理 |
| 项目恢复 | `version_restore_project` | backup/apply/verify/commit/rollback/reconcile、重启收尾 |
| Local History | `record/list/read/restore/delete/move/find_files` | 原子 content/metadata、去重/合并/容量、CAS、路径迁移、删除文件找回 |

每个 command 至少覆盖：合法请求、缺字段或无效字段、stale generation、错误 projectId、重复 operationId、路径逃逸、提交点 failpoint、序列化 round-trip、前端错误 DTO 保真。写 command 完成后强制重新打开 sidecar 验证，不从内存对象推断成功。

IPC 契约测试必须确保组件不直接 invoke；`versioningService` 一一适配 command 且不吞错；`useVersioning` 负责单飞、刷新和过期响应；Shell 只转发 intent。测试使用真实 Tauri 的场景还要核对 native `phase` 与 `diagnosticId` 已进入 App Console。

## 26. 只读 Diff 的反向操作清单

除验证“看得到”，还必须逐项尝试所有原编辑器写入口并证明它们在 Compare 中不可达：

- 全局：普通保存、另存、undo/redo、剪切、粘贴写入、删除、导入、导出、拖放替换、context menu 写命令和编辑快捷键。
- Card Designer：增删卡、增删/复制/移动节点、属性输入、画布拖动对象、批量选择 mutation；保留树选择、节点选择、pan/zoom/fit 和比较布局。
- Project Config：文本域、字体/远程资源/允许域名增删、字典入口和所有导入动作；保留完整 section、滚动和字体渲染观察。
- Dictionary：新增/删除 key 或语言、编辑单元格、粘贴批量写；保留 union 表格、横向滚动和单元格观察。
- Fonts/Icons/Custom Blocks：注册、删除、编辑、导入、导出、裁切保存和拖放；保留列表选择、字体样本、spritesheet/crop 观察与包结构浏览。
- Monaco：内容键入、批量替换和保存；保留原生 Diff 导航、折叠、搜索、滚动和主题。
- 图片/SVG/字体/fallback：替换、另存和系统写操作；保留 PRD 指定的缩放、平移、适应和元数据观察。

每项测试记录“控件未渲染”“控件明确 readonly/disabled”或“集中 mutation gate 拦截”中的一种真实机制，并同时断言项目 hash、dirty、Local History、HEAD/tag 均未变化。

## 27. 持久化、边界与恢复性审计

关键写场景结束后使用独立检查器读取，而非复用应用 service：

1. 受管项目 manifest：逐路径 SHA-256、文件类型、大小、存在性。
2. 私有 Git：HEAD、commit graph、tree/blob OID、metadata、refs/tags、不可达对象与 fsck 结果。
3. Local History：entries、content digest、容量、排序、移动后的路径和孤立内容。
4. 临时状态：compare lease、preview root、transaction journal、rollback 目录必须符合阶段预期。
5. 用户边界：项目自带 `.git`、非白名单文件、应用设置和项目外文件 hash 保持。
6. 重启恢复：在每个 failpoint 后强制结束进程，再冷启动观察 prepare 收尾结果。

Windows 专项覆盖大小写不敏感路径、中文用户名、空格、长路径、只读/占用文件、junction/reparse point、不同盘符、UNC 能力边界和 WebView2 冷启动。路径边界错误必须给出项目相对定位，且不形成部分 commit 或部分恢复。

## 28. 回归、范围控制与升级验收

版本管理之外的上游功能至少运行以下回归：

- 新建/打开/关闭/切换项目和文件关联。
- Card、Project、Dictionary、Fonts、Icons、Custom Blocks 的普通编辑、保存、撤销和资源加载。
- 当前模板、卡牌、字体、图标与自定义区块导入导出。
- updater、App Console、设置、主题/locale、窗口状态和应用退出保护。
- Windows debug、release、NSIS、MSI；Linux/macOS 至少通过现有编译与纯测试门禁。

范围反测试明确断言首期没有新增：项目自动保存、Crash Recovery、远端 Git、用户可见 Git 术语/哈希、分支/暂存区、任意 A/B 选择、项目变化文件列表、独立 Change 工作区、发布后自动导出、平行编辑器或静态 Diff Lab。

升级验收至少覆盖：上游原版项目首次启用版本管理、旧版本管理候选 sidecar schema、同版本覆盖安装、候选版本升级安装和卸载后重装。任何数据迁移都要有向前成功、失败保持原数据和重复执行幂等证据。

## 29. 已确认行为与剩余测试分支

已确认并直接进入权威场景：

| 问题 | 最终关键验收 |
| --- | --- |
| Q2=A | Local History 不出现上一条比较、任意配对、显示内容和重命名；保留当前比较、恢复、删除 |
| Q4=C | 已删除路径选择历史后建立真实 compare lease；左历史、右 missing、纯删除；预览本身零写入 |
| Q5=A | 保存版本/发布版本只有左侧顶部入口；文件菜单和快捷键没有重复入口 |
| Q6 | 当前 tip 不显示整体恢复；只有历史版本进入两层保护 |
| Q7=A | 成功由状态变化表达；错误就地保留输入并写 App Console；无新增 toast |

最终补充决策测试：

| 问题 | 最终关键验收 |
| --- | --- |
| Q1=B2 | 单击/Enter/Space开 Diff；次级动作只在精简右键复用现有 command，行内不重复 |
| Q3=A | 刷新、来源过滤、查找恢复各自有真实结果；没有 Pin/Open Timeline/常驻文本搜索 |
| Q4.1=A | deleted-file Compare 顶栏条件式恢复；取消恢复留在 Diff，关闭返回查找路径历史 |

测试与生产代码只实现上述最终分支，不保留未采用方案或隐藏配置。

## 30. 通过定义

版本管理只有同时满足以下条件才进入 PR 收口：

1. PRD 中的普通保存、Local History、保存版本、更改、Diff、版本、发布、单文件恢复和项目整体恢复都有对应场景 ID。
2. 当前真实 Diff 入口故障由修复前红灯和修复后绿灯共同证明。
3. 所有写操作完成交互、应用状态、持久化和重启四平面验证。
4. Dev、release 二进制和真实安装包分别验收，不互相替代。
5. 全部受支持文件族有 smoke，复杂结构化编辑器有深度 Diff 用例。
6. 常见保存习惯、取消、重复点击、切文件、切项目、退出、外部修改和失败事务均有覆盖。
7. 普通编辑页面与上游保持一致；Diff 只增加 PRD 指定的只读比较表达。
8. 没有未解释的数据改写、残留 lease/journal、重复 commit/tag 或范围外功能。
9. 证据包可由另一位开发者在干净环境复现。

任何一项只在 mock、静态页面或旧 HMR 会话中通过，都只记录为对应层级结果，不写成“版本管理功能通过”。

## 31. v6 的完整性定义

“面面俱到”不再按测试数量定义，而按一个有限、可枚举、可审计的产品合同状态空间定义：

```text
当前源码能产生的可见面
× 每个可见面的合法状态
× 每个状态中的可操作控件
× 每个控件支持的输入方式
× 会改变结果的文件/历史/生命周期状态
× 规定的主题、locale、窗口、DPI 和构建形态
```

对无限文本、任意文件字节和任意系统组合不做没有工程意义的逐值枚举；它们使用等价类、边界值、属性测试和真实大 fixture。必须穷举的是产品合同中所有离散状态、转换和可观察结果。

完整验收同时满足：

1. **发现完整**：当前源码中的每个可见 owner、动作、菜单、对话框、Diff editor、native command 都进入机器清单。
2. **合同完整**：每个清单项有明确预期，不以“看起来差不多”判定。
3. **执行完整**：结果账本中 `expected = executed = passed = visuallyReviewed`，`failed = skipped = quarantined = flaky = 0`。
4. **观察完整**：写行为同时检查交互、应用状态、磁盘/sidecar 和冷重启；只读行为同时检查可观察能力和零写入。
5. **环境完整**：Dev、release、NSIS、MSI 分开执行；普通页面还要和 main 做差分回归。
6. **证据完整**：每个状态有原始结果，不用汇总数字替代具体页面和动作。
7. **测试有效**：已知历史故障和人工注入的代表性错误都能稳定把对应门变红。

## 32. 先建立机器可检查的产品清单

### 32.1 源码发现清单

验收开始前由只读扫描器从最终源码生成以下清单，不靠开发者手工回忆：

- `ShellPage`、editor registry 和 workspace resource kind 的全部变体。
- 所有 `OcButton`、`OcActionMenu`、`OcTree.contextActions`、`OcDialog`、快捷键和 drag/drop 入口。
- 所有 `CompareSession` editor kind 与 fallback 分支。
- 所有 versioning service 方法、Tauri commands、错误码和持久提交点。
- 所有版本管理 locale key、图标 token、可见状态文案。
- 所有 `access="observe-only"`、`readOnly`、`disabled` 和 mutation gate 分支。

扫描结果形成 `surface-registry.json`、`action-registry.json`、`command-registry.json`。最终测试启动时重新生成并与已审核清单比较；新出现但没有场景映射的项直接失败。

### 32.2 可见面清单

至少包含以下 owner，不允许只抽代表页面：

| 组 | 必须枚举的可见面 |
| --- | --- |
| Shell | 无项目、项目初始化、项目就绪、项目失败、文件树、普通 editor host、Compare host、设置入口 |
| 顶部动作 | 保存版本、发布版本各自 hidden/disabled/enabled/busy/error |
| 固定 pane | 更改栏头、版本栏头、单独展开、双展开、双折叠、内部滚动、长项目树 |
| 更改内容 | 未选文件、无历史、仅 Local History、仅 commit、两来源、过滤、分页、局部失败、当前文件删除 |
| 版本内容 | 无版本、单版本、多版本、当前、已保存、已发布、分页、刷新失败 |
| 对话框 | 保存版本、保存并发布、版本信息、发布、编辑发布说明、Local History 恢复/删除/查找、项目恢复三段保护、错误重试 |
| Compare 通用 | preparing、ready、loading、loaded、missing-left、missing-right、parse-error、resource-error、retry、closing |
| Diff editor | Monaco、Card、Project、Dictionary、Fonts、Icons、Custom Block registry、Custom Block package、图片、SVG、字体文件、未知 binary/fallback |

### 32.3 控件清单

每个渲染出的交互元素必须满足下面二选一：

- 在 `action-registry` 中声明支持的输入、状态转换和副作用；或
- 在合同中声明为只读/disabled，并有不可写断言。

运行时爬取 `button`、`[role=button]`、`menuitem`、`treeitem`、输入控件、可拖动区域和快捷键 owner。出现未登记控件、失效按钮、可点击指针却没有动作、只读控件使用编辑指针，均直接失败。

## 33. 视觉合同必须先变成可比较基准

### 33.1 普通页面基准

同一 fixture、主题、locale、窗口、DPI 和选择状态下，分别启动：

1. 洁净 `main@182bb8c`。
2. 当前版本管理分支的普通编辑模式。

自动重放相同操作并采集 WebView DOM、可访问性树、真实桌面窗口截图和文件 hash。除已批准的顶部版本动作与固定 pane 外，任何布局、控件、图标、指针、滚动或行为差异都需要逐项解释；没有白名单解释的像素漂移失败。

### 33.2 Diff 页面基准

Diff 没有上游页面可直接比较，因此每种复杂 editor 必须先制作并由用户/维护者确认一份真实运行 golden：

- Card Designer
- Project Config
- Dictionary
- Fonts
- Icons
- Custom Block registry/package
- Monaco
- 图片/SVG/字体/fallback

Golden 必须来自原 owner 的真实页面和真实 fixture，不来自静态原型。确认内容包括面板位置、默认比例、默认缩放、显示/隐藏的原控件、差异 marker、选中状态、滚动归属和只读表达。Golden 未确认前，该页面只能记录为“待确认”，不得通过视觉验收。

### 33.3 三重视觉判定

每张状态截图同时经过：

1. **几何规则**：读取所有关键 owner 的 `getBoundingClientRect`，检查越界、意外相交、遮挡、0 尺寸、文本溢出和不可达滚动区。
2. **像素/结构差异**：与 golden 做像素差异和 DOM/可访问性树差异；阈值只过滤抗锯齿，不忽略结构变化。
3. **人工逐图签字**：逐个唯一状态检查图标、颜色、层级、间距、指针、焦点、滚动条和视觉直觉。机器通过但人工发现问题仍失败。

弹出层只允许遮挡合同明确允许的内容，例如 context menu、tooltip 和 modal backdrop；固定卡牌树、结构树、属性面板不属于允许遮挡。

## 34. 环境与显示矩阵

### 34.1 真实环境

| 维度 | 值 |
| --- | --- |
| 构建 | Dev cold start、裸 release、NSIS fresh install、MSI fresh install |
| 窗口 | 1280x720、1440x900、1920x1080、2560x1440 |
| Windows 缩放 | 100%、125%、150%、200%，使用真实 VM/系统设置，不用 CSS zoom 冒充 |
| 主题 | dark、light |
| locale | zh-CN、en-US |
| 项目规模 | empty、minimal、complete、history-rich、large-realistic |
| 项目树 | 短树、500+ 节点长树、深层路径、底部选中项 |

### 34.2 执行强度

- 每个唯一可见状态至少在 `release + 1920x1080 + 125% + dark + zh-CN` 完整执行和截图一次。
- 所有布局敏感状态在窗口、DPI、主题、locale 的完整 4×4×2×2 矩阵执行，共 64 个显示环境。
- 每个 editor 的无变化、纯增、纯删、增删、重排、资源缺失六种拓扑都进入布局矩阵。
- 全部关键用户闭环分别在 Dev、裸 release、NSIS、MSI 执行，不用一个构建形态替代另一个。
- 低风险且不改变可见结构的环境组合允许使用覆盖数组，但必须在账本中显示被覆盖的组合；Card、固定 pane、dialog、Monaco 和所有结构化 Diff 不使用该缩减。

最终截图数量由机器清单计算，预期为数千张；数量本身不是目标，`unreviewed = 0` 才是目标。

## 35. 功能与行为使用模型

### 35.1 每个动作的四平面观察

每个动作场景记录：

```text
初始界面与焦点
-> 用户输入
-> 可见状态变化
-> 前端 session/store 状态
-> 项目文件与 sidecar 独立检查
-> 退出/冷启动后的状态
```

只断言 emit、service mock、函数调用或 DOM 出现都不构成完整闭环。

### 35.2 输入方式

每个动作按其合同逐项执行：

- 单击、双击和快速重复点击。
- Tab/Shift+Tab、Enter、Space、Escape、方向键。
- 右键菜单及菜单键。
- Ctrl+S、编辑快捷键和只读模式中的反向快捷键。
- wheel、横向滚动、拖动、pan、zoom、fit。
- 窗口 resize、最大化/还原、主题与 locale 即时切换。

一次输入只允许产生一个 intent 和一次 durable mutation。键盘与鼠标结果必须等价，焦点返回位置必须明确。

### 35.3 状态机路径

每个 dialog 和异步动作遍历：

```text
closed
-> preparing
-> ready
-> committing
-> success
-> failed/retry
-> cancelled
-> stale because project/file changed
```

不是每个动作拥有所有状态；不存在的转换也要由测试证明不可达。所有合法转换至少执行一次，所有非法转换至少有一个阻断断言。

### 35.4 模型化序列

除单步用例外，自动生成真实用户序列，例如：

```text
编辑 -> 保存 -> 再编辑 -> 切文件 -> 回来 -> 打开 Diff -> 切布局
-> 关闭 -> 保存版本 -> 发布 -> 重启 -> 恢复旧版本 -> 再重启
```

模型在每一步比较应用状态和独立持久化检查器的事实，覆盖单用例难以发现的顺序依赖。

## 36. 所有 Diff editor 的强制状态矩阵

每个文件族都执行下列共同状态：

| 维度 | 状态 |
| --- | --- |
| 存在性 | 两侧存在、仅历史存在、仅当前存在 |
| 内容 | 相同、纯增、纯删、增删、顺序变化 |
| 选择 | 无选择、选未变化对象、选新增对象、选删除对象、切换对象 |
| 资源 | 正常、历史资源缺失、当前资源缺失、解析失败 |
| 生命周期 | 初次打开、替换另一个 Diff、关闭返回、重启后重开 |
| 只读 | 所有原写入口、快捷键、拖放和 context mutation 逐项尝试 |

文件族特有矩阵继续沿用 12.2 和 26 节，且必须对真实内容取证：

- Card：卡牌、蓝图、实例、结构节点、属性、Data Table、资源、布局方向。
- Project：所有 section、字体/图标/字典入口、远程资源、导出配置和版本投影。
- Dictionary：key union、Base、每个语言列、整列新增/删除和横向滚动。
- Fonts：字体、字体集、字重、样本文本、真实历史 bytes 与加载失败。
- Icons：series、icon、spritesheet、crop、rotation、pixelated、预览和多选。
- Custom Blocks：registry 顺序、包内容、接口哈希、缺失包。
- Monaco：全量未修改行、行/词级高亮、搜索、滚动、minimap、主题。
- 资源：透明图片、SVG、动画/静态资源、字体和未知 binary。

### 36.1 当前首个发布阻断红灯

新增 `VIS-CARD-LAYOUT-001`：

- 环境：release、1920x1080、Windows 125%、dark、zh-CN。
- fixture：complete-card-package，`v0.0.1 -> 当前`，更改与版本均展开。
- 状态：Card Diff、卡牌树展开、结构树展开、属性面板展开、蓝图选中。
- 断言：卡牌树/结构树/属性/两画布互不遮挡；两侧完整卡面可见；初始比较比例符合 golden；同尺寸文档的默认 fit/scale 一致；布局控制只有合同规定的一套；marker 与对象存在性和内容变化一致。

用户截图是该场景当前的失败证据，修复前该测试必须稳定红。

## 37. 数据正确性、竞态和故障注入

### 37.1 独立持久化检查器

测试不能使用产品 service 自证成功。独立检查器读取：

- 项目全文件 SHA-256 manifest。
- 私有 Git HEAD、parents、tree/blob、refs/tags、metadata 和 `git fsck`。
- Local History metadata/content、digest、容量、排序、移动路径和孤立对象。
- compare lease、preview、journal、rollback 和临时目录。
- 用户 `.git`、非白名单文件、应用设置和项目外路径。

### 37.2 确定性并发

对所有异步链路控制响应顺序，至少覆盖：

- 项目 A 初始化/历史/compare 晚到项目 B。
- 保存完成与旧历史查询交错。
- 连续打开两个 Diff，旧 materialize 后返回。
- dialog ready 后继续编辑或外部改写。
- 发布、恢复、删除中的重复点击、关闭、退出和切项目。
- watcher burst 与 restore reconcile 交错。

使用受控 promise/native failpoint，不依赖随机 sleep 制造竞态。

### 37.3 持久提交点故障

在 Git commit/tag、profile 投影、Local History metadata/content、restore backup/apply/verify/commit/cleanup 的每个真实提交阶段注入故障，并分别验证：

- 当前进程中的用户可见状态。
- 项目和 sidecar 字节。
- 强制结束进程后的下次启动收尾。
- 重试是否重复 commit/tag/history。

磁盘满、只读、占用、长路径、中文用户名、junction、已有 `.git` 和 schema/identity 不兼容使用真实文件系统边界，不构造正常产品链路不可达的伪状态。

## 38. 普通功能、部署与升级回归

### 38.1 main 差分重放

在 main 和 candidate 上重放普通编辑全流程：新建/打开/切换项目，各编辑器打开、修改、保存、撤销、导入导出、主题、locale、设置、关闭和退出。

比较：

- 页面截图与可访问性树。
- 项目文件 hash。
- 用户操作结果和错误提示。
- CPU/内存和明显响应退化。

只有 PRD 明确增加的版本入口和 pane 可以进入差异白名单。

### 38.2 安装形态

NSIS 与 MSI 在可还原 VM 中分别覆盖：

- 新用户首次安装。
- 默认路径与自定义路径。
- 开始菜单、桌面入口和文件关联。
- 同版本覆盖、候选升级、卸载后重装。
- 卸载时项目文件和私有历史的保留边界。
- 普通用户权限、中文 Windows 用户名和 WebView2 冷启动。

安装包 payload 必须执行与裸 release 同一份用户场景定义；仅验证安装返回 0 不构成应用通过。

## 39. 防止测试再次产生虚假信心

### 39.1 已知故障回放

最终套件必须稳定捕获至少以下故障：

- `local-history` casing 导致 Compare 打不开。
- 保存后历史查询竞态导致更改为空。
- 删除文件恢复找不到活动历史。
- 发布生成第二个重复 commit。
- stale 项目/文件请求覆盖当前状态。
- observe-only editor 仍可写入。
- Card 树遮挡画布和两侧默认缩放失衡。
- fixed pane 被长项目树滚出视口。
- restore journal 在中断后留下混合项目。

### 39.2 代表性 fault seeding

在临时 worktree 中逐个注入上面的真实错误形态，确认对应测试必红，再丢弃临时 worktree。若测试仍绿，说明该测试只验证了替代事实，必须重写。

### 39.3 禁止性规则

- final run 使用 `bail=0`，收集全部失败；开发阶段可 fail-fast。
- retry 不把 flaky 变成通过；任何首次失败都进入失败账本，先定位再重跑。
- 没有 `skip`、`todo`、`xfail`、quarantine 或“人工认为无影响”。
- 不允许仅凭 Vitest/Rust 总数、E2E 总数或几张代表截图写“全部通过”。
- 自动截图 diff、DOM 规则和人工签字三者互不替代。

## 40. 证据账本与最终报告生成

每次 run 使用不可覆盖的 run-id：

```text
test-evidence/versioning/<commit>-<timestamp>/
  inventory/
  contracts/
  results.jsonl
  screenshots/<scenario-id>/<environment-id>/
  videos/
  accessibility/
  persistence/
  dev/
  release/
  nsis/
  msi/
  failures/
  review-signoff.csv
  generated-report.md
```

`results.jsonl` 每行必须含：scenario ID、requirement ID、surface、action、environment、fixture、expected、actual、四平面证据、截图 hash、人工 reviewer 和状态。

最终报告由账本生成，人工只补充解释，不手改通过数量。报告必须显示：

```text
inventoryTotal
mapped
executed
passed
failed
skipped
flaky
screenshotsExpected
screenshotsCaptured
screenshotsReviewed
actionsExpected
actionsExercised
commandsExpected
commandsExercised
```

任一 expected 数与实际数不相等，报告状态自动为 failed。

## 41. 新一轮执行顺序与最终门禁

### 41.1 执行顺序

1. 冻结 candidate 和 main，生成源码发现清单。
2. 将 PRD、当前源码和 fixture 合并为完整状态/动作/command 账本。
3. 为所有复杂 Diff 制作真实 golden，逐个让用户/维护者确认。
4. 建立几何、截图、可访问性、持久化和故障注入执行器。
5. 在当前 candidate 上跑完整矩阵，只记录红灯，不边跑边宣布通过。
6. 按 owner 垂直切片修复，每个真实问题先留下最接近根因的测试和桌面回归。
7. 完整矩阵从洁净状态重跑，所有环境 `bail=0`。
8. 在全新 Windows VM 由独立脚本复现 release、NSIS、MSI。
9. 人工逐图完成 `review-signoff.csv`，未审图片为 0。
10. 由结果账本生成最终报告，再决定是否重新标记完成。

### 41.2 最终通过条件

只有同时满足以下条件才使用“全部功能与界面符合契约”：

- 产品清单中没有未映射 surface、action、command、error 或 editor kind。
- 所有合同状态和合法转换均执行；所有非法写入路径均被阻断。
- 所有写操作通过四平面验证和冷重启验证。
- 所有结构化 Diff 的 golden 已确认，几何/像素/人工三重视觉检查全绿。
- Card `VIS-CARD-LAYOUT-001` 及本轮发现的每个红灯均有修复前后证据。
- 普通模式与 main 的非白名单视觉和行为差异为 0。
- Dev、release、NSIS、MSI 全矩阵通过；安装/升级/卸载边界通过。
- fault seeding 能稳定打红对应测试。
- `failed/skipped/flaky/unreviewed/unmapped` 全部为 0。
- 另一台干净环境可从命令和 fixture 重现同一结果。

该门禁没有“整体看起来没问题”“已有很多测试”“核心流程通过”等替代语句。
