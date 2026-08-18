# PR 草稿：为 OpenCard 0.4.0 加入内建版本管理

## 标题

`feat(versioning): add integrated project and file history`

## 摘要

本 PR 在 OpenCard 现有 Shell、编辑器 owner 与 Tauri 边界内加入完整版本管理：显式文件保存产生 Local History，保存版本产生内建 Git commit，发布标记现有版本；“更改”和“版本”作为固定底部 pane 提供历史、Diff、信息、发布和恢复入口。

实现基于 `main@182bb8c`，不依赖环境 Git，不包含旧 Diff Lab、静态原型或平行编辑页面。

## 用户能力

- 每次成功的显式保存记录当前文件 Local History；列表支持比较、恢复、删除、查找已删除文件、来源过滤和分页。
- “保存版本”创建递增语义版本 commit；“保存并发布”在同一 commit 上发布，不重复保存内容。
- “版本”列出全部 commit，显示当前/已发布状态，可查看信息、发布最新版或将旧版本内容恢复为新的当前版本。
- 更改记录始终与当前已保存文件比较；鼠标、Enter、Space 使用同一主动作。
- 单文件恢复复用未保存编辑器守卫；删除文件可从 Diff 顶栏恢复。
- 项目恢复保留历史并追加新版本；当前磁盘变化可先保存或放弃。

## 实现原则

- Rust 使用 vendored `git2-rs` bare repository 与项目身份 sidecar，不触碰项目已有 `.git`，不调用 Git CLI。
- Local History 和项目版本只追踪 OpenCard 支持的项目内容；项目外状态和敏感文件不进入 snapshot。
- 复用 `ShellSidebar`、`ShellList`、`OcTree`、`OcDialog`、Monaco、Card Designer、Project Config、Dictionary、Fonts、Icons 与 Custom Blocks。
- 文本 Diff 复用现有 Monaco `createDiffEditor`；结构化编辑器在原 owner 中增加 observe-only/compare 能力。
- 保存版本与项目恢复使用 CAS、原子写入和 journal；这些只覆盖真实持久化提交边界。
- 前端产品运行时依赖零新增；桌面 E2E 依赖只在 devDependencies。

## 关键正确性修复

- 修复 compare request 的 `local-history` casing 导致的 `OC-E7005`。
- 修复保存后文件历史初始查询竞态、旧请求覆盖新请求和切换文件污染。
- 修复删除文件从当前活动历史恢复时找不到目标记录。
- 修复 OpenCard 内重命名/移动后 Local History 停留在旧路径。
- 修复项目版本恢复前的 dirty editor 与磁盘变化保护。
- 修复 Card compare 双画布列、共享树图标、属性刷新和专用资源 snapshot。
- 文件更改历史增加 50 条 cursor 分页，失败保留已加载记录。

## 验证

- Vitest：204 files / 1095 tests passed
- Rust：32 tests passed
- `npm run lint:ui`、`npm run build`、`cargo check --locked`、Clippy `-D warnings` 通过
- Dev、裸 release、NSIS 实际安装、MSI 每用户实际安装各执行 2 specs / 7 desktop E2E，共 28 条全部通过（其中 packaged desktop 21 条）
- 深/浅主题、1280x720、1920x1080、125% 系统缩放与固定底部 panes 已截图人工验收

桌面场景覆盖中文/空格路径、保存习惯、Local History、鼠标/键盘 Diff、保存/发布不重复 commit、项目恢复、删除文件恢复、冷启动、项目切换和历史隔离。

## 审查建议

建议按提交顺序审查：先 compare contract 与固定 pane，再审 Local History 和项目版本闭环，随后审各原编辑器 owner 的 compare 能力，最后审 packaged E2E、长路径和分页。每个提交保持单一目的，可独立审查或 cherry-pick。

`cargo fmt --check` 唯一差异来自未修改的上游 `external_open.rs`；干净 main 有相同结果，本 PR 未顺手格式化该文件。

## 交付打包执行计划

### 1. 交付基线冻结

- 以 `version-management` 当前 `stabilize/version-management-v0.4.0-final@5d6fe62` 作为交付候选，不处理远端继续前进的问题。
- 冻结基线时记录 `origin/main@182bb8c`、当前 HEAD、工作树状态、依赖锁文件摘要和构建产物 SHA-256。
- 不重置、不强行 rebase、不改写现有 80 个功能提交；这些提交已经按功能修复、测试和构建问题拆分，保留它们有利于原作者逐个审查和 cherry-pick。
- 在本地建立交付分支，例如 `delivery/version-management-v0.4.0`，它只是当前 HEAD 的交付指针，不改变 `main`、干净参考目录或实验目录。
- 同时创建本地 `git bundle` 和补丁备份，保证没有远端操作时也可以完整交给作者恢复历史。

### 2. 资料分层

PR 中只放能长期维护、对原作者有直接价值的正式资料，不把 `_local_learning` 的 57 份讨论历史、旧 Diff Lab、静态原型、过期截图和本机绝对路径直接提交进源码仓库。

建议在仓库新增一组正式文档并单独提交：

- `docs/version-management/README.md`：用户能力、入口、状态边界和不做事项。
- `docs/version-management/ARCHITECTURE.md`：Shell、编辑器 owner、前端 composable、Tauri service、Rust `git2`/Local History/restore journal 的真实代码映射。
- `docs/version-management/TESTING.md`：实际命令、测试层次、fixture、证据目录、已验证范围和仍待验证范围。
- `docs/version-management/PR-REVIEW-GUIDE.md`：按提交顺序阅读代码、关键文件、数据保护不变量和审查重点。
- 必要时增加第三方来源说明，登记 vendored `git2` 和 Code OSS Timeline 行为参考的版本、许可证和适配范围。

完整研究记录和原始证据包另行保存在 `_local_learning` 或交付压缩包中，作为背景材料而非仓库规范；交付包内必须有索引，明确哪份文档是权威版本，避免作者读到被推翻的旧决策。

### 3. 代码与文档审计

- 逐文件检查 `origin/main...HEAD`，确认版本管理之外没有实验入口、旧 `dev=diff-lab` 页面、调试日志、临时 fixture、构建产物或本机路径。
- 核对 `package.json`、`package-lock.json`、`Cargo.toml`、`Cargo.lock` 的新增依赖都由当前功能直接使用；保留 `git2` 的 vendored 配置和现有 Monaco，不增加前端 Diff 依赖。
- 检查 README 和 Release Notes 中仍声称“版本管理尚未形成”的文字，功能进入正式 PR 后应改成准确的 0.4.0 状态，不能让仓库入口文档与实现相互矛盾。
- 检查所有新增 Tauri command、错误码、i18n key、CSS token、公共类型和测试 fixture 是否有对应的正式文档或代码归属。
- 任何发现的范围外改动单独列入 PR 说明；不在交付前顺手修无关技术债。

### 4. 验证门禁

按三层执行并分别记录结果，不把“脚本存在”当作“功能通过”：

1. 定向门禁：版本管理 Vitest、Rust version-history 测试、命名/UI lint、TypeScript/Vite build、`cargo fmt --check`、`cargo check --locked`、Clippy。
2. 跨层门禁：真实 fixture 的保存、Local History、项目版本、发布、Diff、单文件恢复、项目恢复、项目切换、退出重启和 lease 清理。
3. 交付门禁：Dev、裸 release、NSIS、MSI 的用户可见启动和关键入口；安装包重点覆盖开始菜单、文件关联、打开项目、覆盖安装、卸载和项目数据边界，不机械重复全部行为矩阵。

每项结果都绑定最终交付 HEAD，不沿用较早提交生成的结果。报告要区分 `passed`、`covered`、`not-run` 和 `known-gap`，不能把映射审阅数量写成测试通过数量。

### 5. 视觉材料

- PR 只附少量代表性截图和一个截图索引：普通编辑无 Diff、深色/浅色 Diff、卡牌/Project/Dictionary/Monaco/资源五类 owner、固定底部“更改/版本”、版本信息和恢复确认。
- 自动截图矩阵保留在本地证据包；人工复核必须记录具体截图、窗口尺寸、主题、DPI、场景和判定，不使用统一脚本文字代替人工签字。
- README、文档和截图不展示 sidecar、项目绝对路径或本地用户目录。

### 6. 本地交付物

最终不触碰远端时，交付目录应至少包含：

- `opencard-version-management-v0.4.0.bundle`：包含 `origin/main..delivery` 的完整 Git 历史。
- `source-patch/`：按现有提交导出的可审查补丁，可选但便于离线审查。
- `verification/`：最终提交绑定的测试摘要、构建产物 SHA-256、截图索引和已知缺口。
- `README-for-maintainer.md`：如何从 bundle 恢复分支、如何运行测试、按什么顺序审查。
- 仓库工作树中的正式 `docs/version-management/` 文档。

### 7. 未来远端 PR 路径

本轮不创建 GitHub fork、不 push。以后正式交给原作者时：

1. 在个人 GitHub 创建 `POPCORNBOOM/OpenCard` 的 fork。
2. 为本地仓库增加个人 fork remote，保留 `origin` 指向上游。
3. 从交付分支推送同名或明确命名的 feature branch，不推送 `main`。
4. 创建目标为上游 `main` 的 Pull Request；PR 描述引用正式文档、测试摘要、已知缺口和审查顺序。
5. 原作者要求修改时，在同一 feature branch 追加目的单一的修复提交；不重写已经被审查的历史，除非双方明确同意整理提交。

### 8. 交付前最终判断

当前版本可以作为“功能基本完成的 0.4.0 版本管理 PR 候选”打包，但不能在交付说明中声称百分之百覆盖所有环境。PR 应明确：核心主链路已实现，仍有的桌面边界、视觉人工复核和安装入口证据按测试复盘记录标注。这样原作者拿到的是可恢复、可审查、可运行、知道证据边界的完整变更，而不是把本地研究过程误当成产品源码。
