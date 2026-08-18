# git2-rs 具体功能与 OpenCard 接入设计

日期：2026-08-05

状态：底层 `git2-rs + libgit2` 选型已定；其余内容属于技术探索和开发阶段参考，不是当前产品 PRD 的代码实现合同

基线：最初基于 OpenCard `0.3.2 / main@4defa13`；`git2-rs + libgit2` 选型已在 OpenCard `0.3.3 / main@4fea8cb` 复核，具体接入细节仍留到真实开发阶段

## 1. 已确定的原则

1. 正式内嵌实现选择 `git2-rs 0.21.x + libgit2 1.9.x`。
2. Git 负责标准的 worktree、index、commit、tree、blob、ref、tag、status、diff、revision walk 和 checkout。
3. OpenCard 不实现另一套版本算法，只负责把这些操作接入现有项目、编辑会话、文件树和原版编辑器。
4. 第一阶段只做本地、单一线性历史；不启用 remote、HTTPS、SSH、branch、merge、rebase、stash、submodule 和 LFS。
5. `Ctrl+S` 仍表示“把当前文件写入磁盘”；“保存版本”表示“把整个项目磁盘状态创建为 Git commit”。二者不能混为一个动作。
6. Git index 只是内部提交工具，不向 OpenCard 用户提供暂存区和逐块暂存。

## 2. Cargo 依赖范围

计划依赖：

```toml
git2 = { version = "0.21", features = ["vendored-libgit2"] }
```

选择 `vendored-libgit2` 是为了让桌面安装包自行携带 libgit2，不要求用户预装 Git 或系统 libgit2。第一阶段不启用 `https`、`ssh`、`vendored-openssl` 和 `unstable-sha256`。

初始仓库使用 Git 默认 SHA-1 对象格式。这里的 SHA-1 是 Git 对象标识格式，不作为密码学安全机制使用。

## 3. 内部仓库位置建议

建议项目结构：

```text
PROJECT_ROOT/
  .opencard/
    history.git/
  .ocproject
  .ocfonts
  .ocicons
  .oclocale
  cards/
  assets/
  ...
```

理由：

- 历史随项目目录移动和复制。
- 不占用项目根 `.git`，可以与用户自己的开发仓库共存。
- OpenCard 可以完全控制内部 index、HEAD 和 refs。
- 不需要为项目另造全局 ID 与应用数据目录映射。

实现时使用独立 Git 目录，并把项目根绑定为 worktree。必须验证 `Repository::init_bare`、`Repository::set_workdir`、仓库配置和 index 的组合行为，确保不在项目根生成或改写 `.git` 文件。

强制排除：

- `/.opencard/`：内部历史和缓存。
- `/.git/`：用户已有开发仓库元数据。

项目自己的 `.gitignore` 继续按标准 Git 语义生效。被忽略文件仍可由 OpenCard 查看和编辑，但不进入版本历史；已经跟踪的文件即使后来被忽略，仍继续跟踪。

OpenCard 文件树和 `notify` watcher 也必须过滤 `.opencard` 与 `.git`，避免把内部 Git 对象显示给用户，或因 index/ref/object 写入触发刷新风暴。

## 4. Git 数据模型

### 4.1 固定 refs

```text
HEAD -> refs/heads/main
refs/heads/main                         手动保存版本的线性历史
refs/tags/v<project-version>            正式发布版本
refs/opencard/protection/<timestamp>    恢复等危险操作前的保护点
```

第一阶段不创建用户可见 branch。`main` 只是内部历史主线。

### 4.2 用户概念映射

| OpenCard 概念 | Git 真相 |
| --- | --- |
| 当前项目 | worktree |
| 当前更改 | worktree 与 `HEAD` tree 的差异 |
| 保存版本 | `refs/heads/main` 上的 commit |
| 版本文件 | commit 指向的 tree/blob |
| 版本列表 | 从 `refs/heads/main` 开始的 first-parent revision walk |
| 发布版本 | 指向保存 commit 的 annotated tag |
| 恢复 | 将目标 tree 写回 worktree，再在 main 上创建一个恢复 commit |
| 操作前保护点 | 不推进 main、由隐藏 ref 保活的 commit |

### 4.3 Commit 与 tag 元数据

保存版本的 commit：

- subject：用户填写的版本说明；为空时由 OpenCard 生成时间型默认说明。
- body：可选详细说明。
- author / committer：第一阶段使用固定本地身份 `OpenCard User <local@opencard.invalid>`，不读取系统 Git 配置。
- 时间：Git commit time。

发布版本的 annotated tag：

- tag 名：`v` + `.ocproject.version`，例如 `v1.2.0`。
- tag message：发布说明。
- target：一个已经保存的 commit。

第一阶段不使用 Git notes，也不建立平行的版本数据库。版本名称、时间、说明和发布号都从 commit/tag 读取。

## 5. 后端使用的 git2-rs 功能

### 5.1 仓库生命周期

| 用途 | git2-rs 功能 |
| --- | --- |
| 初始化内部仓库 | `Repository::init_bare` 或 `Repository::init_opts` |
| 打开内部仓库 | `Repository::open_bare` / `Repository::open_ext` |
| 绑定项目工作树 | `Repository::set_workdir` |
| 建立内部主线 | `Repository::set_head("refs/heads/main")`、`Repository::reference` |
| 读仓库状态 | `Repository::state`、`Repository::is_empty`、`Repository::head` |
| 内部忽略规则 | `Repository::add_ignore_rule`、`Repository::status_should_ignore` |

仓库 handle 不跨 Tauri command 长期共享。每个阻塞任务在 Rust 后台线程中打开仓库，并使用“每项目一把锁”串行化写操作；因为 `git2::Repository` 是 `Send` 但不是 `Sync`。

### 5.2 当前更改

使用：

- `Repository::statuses`
- `StatusOptions::include_untracked(true)`
- `StatusOptions::recurse_untracked_dirs(true)`
- `StatusOptions::renames_index_to_workdir(true)`
- `StatusOptions::renames_from_rewrites(true)`
- `StatusOptions::exclude_submodules(true)`
- `Repository::diff_tree_to_workdir_with_index`
- `Diff::find_similar` + `DiffFindOptions::renames(true)`

用途分工：

- `statuses` 生成侧栏“更改”文件列表和数量。
- `diff_tree_to_workdir_with_index` 提供 HEAD 到当前工作树的完整文件差异。
- `DiffDelta` 提供新增、删除、修改、重命名、类型变化、旧路径、新路径、OID 和文件大小。

由于 OpenCard 不暴露 staging，正常稳定状态下内部 index 必须与 HEAD 一致。

### 5.3 创建保存版本

使用：

- `Repository::index`
- `Index::read_tree`
- `Index::update_all`
- `Index::add_all`
- `Index::write`
- `Index::write_tree`
- `Repository::find_tree`
- `Repository::find_commit`
- `Repository::commit`
- `Signature::now`

完整顺序：

```text
1. flush 当前挂载编辑器的待处理内部状态
2. 保存所有 workspace 脏会话到磁盘
3. 获取项目版本写锁
4. 重新读取 HEAD tree 到内部 index
5. update_all：同步已跟踪文件并纳入删除
6. add_all：加入新增和修改文件，同时遵守 ignore 规则
7. write_tree
8. 若新 tree 与 HEAD tree 相同，返回“没有变化”
9. commit(Some("refs/heads/main"), ..., parents=[HEAD])
10. 刷新 status 和版本列表
```

“所有 workspace 脏会话”不包含没有项目路径的全局草稿。当前“新建 OpenCard”会创建 `resourceKind = draft` 且 `path = null` 的会话，它尚不属于打开项目，保存项目版本时既不弹出项目外保存位置，也不把它纳入 commit。只有用户先把草稿保存到当前项目目录、使其变为 workspace session 后，它才进入项目版本。

首次保存没有 parent；所有项目文件相对空 tree 显示为新增。Git 操作失败时，把 index 重新读回 HEAD tree，避免残留内部暂存状态。

### 5.4 版本列表

使用：

- `Repository::revwalk`
- `Revwalk::push_ref("refs/heads/main")`
- `Revwalk::simplify_first_parent`
- `Revwalk::set_sorting(Sort::TOPOLOGICAL | Sort::TIME)`
- `Repository::find_commit`
- `Repository::tag_names`、`Repository::references_glob("refs/tags/*")`

前端只需要 commit OID、短 OID、subject、body、时间、父 commit、tree OID，以及是否存在发布 tag。

版本列表分页按 revision walk 结果游标实现，不一次读取所有历史文件。

### 5.5 任意两个版本比较

使用：

- `Repository::find_commit`
- `Commit::tree`
- `Repository::diff_tree_to_tree`
- `Diff::find_similar`
- `DiffDelta::old_file` / `new_file`
- `Tree::get_path`
- `TreeEntry::to_object`
- `Object::peel_to_blob`
- `Blob::content`

Git 只输出“哪些文件发生了变化”和左右 blob。具体页面逻辑：

- Monaco 文件：把左右完整文本交给 Monaco Diff Editor；不直接照搬 libgit2 的行级渲染。
- `.ocdocument`：把左右完整 JSON 分别交给现有 Card Designer 解析链。
- `.ocproject`、`.ocfonts`、`.ocicons`、`.oclocale`：把左右完整 JSON 分别交给对应原版编辑器数据模型。
- 图片、SVG、字体和其他二进制：读取左右 blob 并进入对应原版预览器。

### 5.6 历史版本资源预览

为了完整复用原版编辑器，不能只读取当前打开的一个历史文件。历史 `.ocdocument` 可能引用同一版本中的图片、字体、图标和字典。

建议提供：

```text
prepare_version_preview(project, commit_oid) -> readonly_temp_root
release_version_preview(preview_token)
```

后端通过 `Tree::walk`、`TreeEntry` 和 `Blob::content` 将目标 tree 物化到应用缓存中的只读临时目录。原版编辑器仍接收正常的 `filePath` 和 `resourceRootPath`，因此原有资源解析、字体加载、图标加载和图片预览逻辑可以直接工作。

当前工作树一侧直接使用项目根；历史版本一侧使用临时根。A/B 都是历史版本时准备两个临时根。缓存以 commit OID 为键，在页面关闭或达到空间上限时删除，不写入项目目录。

### 5.7 发布版本

使用：

- `Tag::is_valid_name`
- `Repository::tag`（annotated tag）
- `Repository::tag_names`
- `Repository::find_tag`
- `Repository::tag_delete`（仅用于发布事务失败后的内部回滚；第一阶段不提供用户删除发布）

流程：

```text
1. flush 并保存工作区会话
2. 若 worktree 有变化，先执行“保存版本”
3. 校验 .ocproject.version 和 tag 重名
4. 从该 commit 生成临时发布交付物
5. 交付物成功后创建 annotated tag
6. 原子移动交付物到最终位置
7. 刷新该版本的“已发布”状态
```

Git tag 只负责稳定指向内容版本；发布包格式、导出位置和未来上传仍属于 OpenCard 发布流程。

### 5.8 整体恢复

使用：

- 上述 index/tree/commit API 创建保护点
- `Repository::checkout_tree`
- `CheckoutBuilder`
- `Index::read_tree`
- `Repository::commit`

不使用 `Repository::reset(Hard)` 作为用户恢复功能，因为 hard reset 会把主历史指针移回旧 commit，破坏“恢复以后仍可找回后续版本”的直觉。

恢复顺序：

```text
1. flush 并保存所有 workspace 会话
2. 若当前 worktree 相对 HEAD 有变化，创建 protection commit + hidden ref
3. 暂停项目 watcher
4. checkout 目标 commit 的 tree 到 worktree/index
5. checkout 成功后，在 main 末端创建一个以旧 HEAD 为 parent、tree 等于目标 tree 的恢复 commit
6. 重新加载项目配置、字体、图标、字典、文件树和编辑会话
7. 重启 watcher 并刷新 status/versions
```

如果 checkout 后、恢复 commit 前应用中断，旧 HEAD 与保护 ref 仍在，重启后会看到一个可恢复的脏工作树，而不是丢失旧历史。

### 5.9 单文件恢复

使用 `Tree::get_path` 读取目标 blob，再把该路径写回当前工作树。单文件恢复只形成当前更改，不自动创建 commit；用户检查后通过“保存版本”统一提交。

## 6. Tauri 后端命令边界

建议直接建立一个 `project_history` Rust 模块，不为单一实现增加 repository interface 或 factory。

最小命令面：

```text
history_open(project_path)
history_status(project_path)
history_save(project_path, message)
history_list(project_path, cursor, limit)
history_diff(project_path, left_revision, right_revision)
history_read_file(project_path, revision, relative_path)
history_prepare_preview(project_path, revision)
history_release_preview(preview_token)
history_publish(project_path, commit_oid, release)
history_restore(project_path, commit_oid)
history_restore_file(project_path, commit_oid, relative_path)
```

这是对 git2-rs 的薄编排，不建立可替换多后端框架。

### 6.1 前端 DTO

```text
ProjectHistoryState
  initialized
  head
  changeCount

ProjectVersion
  id
  shortId
  subject
  description
  createdAt
  parentId
  releaseTag

ProjectFileChange
  status: added | deleted | modified | renamed | typeChanged
  path
  oldPath?
  oldOid?
  newOid?
  oldSize?
  newSize?
  binary

VersionFileContent
  revision
  path
  oid
  binary
  text? / bytes?
```

前端不接收 `git2::Repository`、`Commit`、`Tree` 或其他带 Rust 生命周期的对象。

## 7. 与当前 OpenCard 代码的接入位置

### 7.1 Rust 后端

当前 `src-tauri/src/lib.rs` 已承担文件监听和系统命令。后续增加：

- `mod project_history;`
- 每项目写锁状态。
- 上述 Tauri commands。
- watcher 对 `.opencard` / `.git` 的路径过滤。

Git 调用是阻塞文件 IO，应使用 `tauri::async_runtime::spawn_blocking`，不阻塞前端 command runtime。

### 7.2 前端服务和状态

新增一个版本功能域，而不是塞进 `projectStore`：

```text
src/features/version-control/services/projectHistoryService.ts
src/features/version-control/store/projectHistoryStore.ts
```

职责：

- service：Tauri invoke 与 DTO。
- store：当前 status、版本列表、左右版本、刷新状态和命令 busy/error。

`projectStore` 只在 `setProjectPath` 完成后调用 `history_open`，并在文件事件后触发防抖 status 刷新。

### 7.3 保存版本与当前会话

当前 `editorSessionStore` 明确区分：

- `draftContent`：编辑器内最新文本。
- `savedContent`：磁盘已保存文本。
- `isDirty`：二者是否不同。

因此 Git commit 前必须通过现有 `useShellEditorHost.flushAffectedSessions` 与 `saveSession` 完成落盘。Git 后端不读取 Vue store，也不接受前端传来的一组虚拟文件内容；它只提交磁盘工作树，保持 Git 与项目目录同一个真相。

### 7.4 侧栏呈现

现有 Shell 已有 `CHANGES_LIST_KEY` 空栏目，直接用于当前工作树变化：

- 内容来自 `history_status`。
- 标题显示变化数量。
- 点击文件默认打开 `HEAD ↔ worktree` Change。
- 列表动作提供“保存版本”。

版本历史另设独立可折叠列表，不把 commits 和 changed files 混在“更改”中：

- 单击版本默认查看“该 commit ↔ parent”的变化。
- “与当前版本比较”查看“该 commit ↔ HEAD”。
- 任意 A/B 的具体选择器留在完整 Change 工作区设计中确认。

现有顶部“发布版本”按钮直接接 `history_publish` 工作流；存在项目且已有保存版本时启用。

### 7.5 编辑器复用

当前 `editorRegistry` 已统一 `editorId -> component`，`useShellEditorHost` 已统一注入 `modelValue`、`filePath`、`resourceRootPath`、主题和编辑器 UI 状态。Change 模式应扩展这条宿主链，使同一个已注册编辑器接收左右资源和 `readonly/compare` 状态，而不是建立平行编辑器页面。

## 8. 不用 git2-rs 做的事情

### 8.1 高频崩溃自动恢复

高频自动恢复点不放进永久项目历史仓库。libgit2 提供对象数据库和 packbuilder，但没有等同完整 `git gc` 的一键维护流程；持续创建再删除 hidden refs 仍会留下不可达对象，滚动池未必真正缩小。

因此：

- 手动保存版本和正式发布：Git 仓库。
- 危险操作前的少量保护点：Git hidden ref。
- 高频、有限容量、可随时丢弃的崩溃缓存：应用缓存目录中的独立滚动缓存。

这不是重复实现 Git，而是把“永久版本历史”和“短期防崩缓存”按生命周期分开。

### 8.2 结构化字段 Diff

git2-rs 不理解 OpenCard schema。它提供左右 blob，卡牌树、结构树、属性字段、字典单元格、字体和图标差异继续由现有 OpenCard 解析器和编辑器完成。

### 8.3 发布包

Git tag 不等于发布交付物。卡包生成、资源校验、导出和未来上传仍由 OpenCard 发布模块负责。

## 9. 第一阶段明确不调用的 git2-rs 功能

- `Repository::clone`、fetch、push、remote credentials。
- branch 创建与切换。
- merge、rebase、cherry-pick。
- stash。
- submodule。
- blame。
- Git LFS。
- 用户可见 index/staging。
- destructive hard reset。

## 10. 实现前必须通过的最小行为验证

在临时目录用同一套自动测试覆盖：

1. 项目内独立 `history.git` 不创建或修改根 `.git`。
2. 首次保存、普通保存和无变化保存。
3. 新增、修改、删除、重命名、目录移动。
4. UTF-8/中文路径、空格路径和 Windows 大小写行为。
5. `.gitignore`、`.opencard` 和现有 `.git` 排除。
6. JSON、Markdown、PNG、SVG、TTF 和未知二进制 blob。
7. 任意 A/B tree diff 与左右 blob 读取。
8. annotated tag 发布和重名处理。
9. 有脏工作树时的保护恢复、恢复 commit 和中断恢复。
10. watcher 不响应内部 Git 写入。
11. 两个保存/恢复请求并发时只执行一个写事务。
12. 历史预览临时目录可完整解析版本内相对资源，并能被清理。

这些验证通过后，再把 Git 功能接入正式 Vue 界面。

当前已完成一个隔离试验：`_local_learning/artifacts/git2-rs-spike`。Windows 下以 vendored libgit2 实际验证了独立 `.opencard/history.git`、不改根 `.git`、内部目录排除、首次/后续 commit、删除与重命名、annotated tag，以及恢复旧 tree 后继续追加恢复 commit，试验通过。

## 11. 仍需继续讨论的产品细节

底层 API 已足以支撑功能，下一步讨论集中在：

1. “保存版本”对话框只填说明，还是还显示自动生成的版本序号。
2. 版本历史列表在侧栏的密度、排序和单击默认行为。
3. A/B 版本选择器的最终位置。
4. 发布时 `.ocproject.version` 的填写、校验和自动保存行为。
5. 整体恢复后的编辑器会话是全部重新打开、就地刷新，还是回到空工作区。
6. 单文件恢复是否在第一批功能中出现。

## 12. 官方 API 依据

- [git2-rs](https://github.com/rust-lang/git2-rs)
- [git2::Repository](https://docs.rs/git2/latest/git2/struct.Repository.html)
- [git2::Index](https://docs.rs/git2/latest/git2/struct.Index.html)
- [git2::StatusOptions](https://docs.rs/git2/latest/git2/struct.StatusOptions.html)
- [git2::DiffFindOptions](https://docs.rs/git2/latest/git2/struct.DiffFindOptions.html)
- [git2::Revwalk](https://docs.rs/git2/latest/git2/struct.Revwalk.html)
- [git2::Tree](https://docs.rs/git2/latest/git2/struct.Tree.html)
- [git2::Reference](https://docs.rs/git2/latest/git2/struct.Reference.html)
- [libgit2 repository workdir](https://libgit2.org/docs/reference/main/repository/git_repository_set_workdir.html)
