# 内嵌 Git 套壳选型与功能映射

日期：2026-08-05

状态：已完成选型；正式内嵌实现确定为 `git2-rs + libgit2`，具体接入见文档 25

基线：OpenCard `0.3.2 / main@4defa13`，Tauri 2 + Vue 3 + Rust

## 1. 选型结论

从“尽量套用现成 Git 版本逻辑，OpenCard 只做编辑器集成和用户界面”的目标出发：

1. 正式选择：`git2-rs + libgit2`。
2. `gitoxide + gix` 保留为历史候选资料，不再进入当前实现路线。
3. Jujutsu、isomorphic-git、go-git、Dulwich、JGit 和 Sapling 不进入当前实现候选。
4. Git CLI / portable Git 只作为行为参照和兼容性测试基准，不作为正式内嵌方案。

`git2-rs + libgit2` 排第一的核心理由是 API 已直接覆盖 OpenCard 所需的大部分仓库操作：仓库初始化、工作目录、status、index、commit、revision walk、tree/blob、工作树与历史 Diff、树与树 Diff、重命名识别、checkout、reset、revert、tag、ref、reflog、notes、remote 和 pack。OpenCard 只需把一个用户动作编排为几次库调用，并把返回值转成前端数据。

`gix` 的优势是纯 Rust、许可证简单并贴合 Tauri；但官方仍将总入口 `gix` 及许多子 crate 标为 initial development。它适合“纯 Rust 是硬要求”的路线。对当前“少造版本管理代码”的目标，较低层和持续变化的 API 会增加集成与长期维护工作。

## 2. Git 对象与 OpenCard 功能的一一映射

| OpenCard 概念 | Git 内部机制 | 用户如何看到 |
| --- | --- | --- |
| 当前编辑内容 | worktree | 原版编辑器中的当前项目 |
| 当前更改 | worktree / index 相对 `HEAD` 的 status 和 diff | 文件树的新增、删除、修改、重命名标记 |
| 保存版本 | commit | 版本列表中的一项 |
| 版本内容 | commit 指向的 tree/blob | 只读打开某个历史版本 |
| 版本列表 | revwalk / commit graph | 按时间展示保存版本 |
| 两版比较 | tree-to-tree diff | 差异文件列表和各文件类型 Change 页 |
| 发布版本 | annotated tag 指向 commit | 版本上的“已发布”状态和发布信息 |
| 恢复版本 | 将目标 tree 写回工作树并创建恢复 commit | 当前项目恢复，同时历史仍可继续回退 |
| 自动恢复点 | hidden commit + `refs/opencard/recovery/*` | 正常版本列表外的恢复入口 |
| 版本元数据 | commit message、tag message，必要时 notes | 名称、说明、时间、发布信息 |

## 3. 必需的底层功能面

### 3.1 仓库和工作树

- 初始化或打开 OpenCard 内部 Git 仓库。
- 将打开的项目目录绑定为该仓库的工作树。
- 排除 OpenCard 自身的版本数据库、缓存和临时文件。
- 通过仓库锁或串行任务避免保存、恢复和文件监听同时写入。

### 3.2 当前更改

- 读取新增、删除、修改、重命名和类型变化。
- 包含未跟踪文件和嵌套目录。
- 区分文本与二进制，但最终展示方式由文件类型编辑器决定。
- 返回路径、旧路径、状态和左右 blob，而不是直接返回一段终端文本。

### 3.3 保存版本

- 将本次纳入版本的项目文件写入 index。
- 从 index 写 tree。
- 创建 commit 并推进 OpenCard 主历史 ref。
- 保存版本名称、说明、作者和时间。
- 文件完全无变化时不产生空版本，除非未来明确存在业务需求。

### 3.4 历史和版本读取

- revision walk 获取线性版本历史。
- 读取任意 commit 的 tree。
- 按相对路径读取 tree 中的 blob。
- 对大型图片、字体和其他二进制只在需要预览时读取内容。

### 3.5 版本比较

- 工作树与最近保存版本比较。
- 任意两个 commit/tree 比较。
- 识别新增、删除、修改、重命名和二进制替换。
- 文本行级 hunk 可直接交给 Monaco；OpenCard 结构化文件则读取左右完整 blob，交给原版解析器和编辑器比较。

### 3.6 发布

- 只允许指向一个已存在的保存 commit。
- 用 annotated tag 保存正式版本号、发布时间和说明。
- 发布包生成、导出目录和未来上传属于 OpenCard 发布流程；Git tag 负责稳定标记发布所对应的内容版本。

### 3.7 恢复

- 恢复前检测当前工作树变化。
- 有变化时先建立隐藏保护点。
- 将目标 commit 的完整 tree 写回项目目录。
- 在当前主历史末端创建“恢复到某版本”的新 commit，而不是丢弃后续历史。
- 单文件恢复可以使用同一逻辑，只把选中路径从目标 tree 写回工作树，再由用户保存版本。

### 3.8 自动恢复和空间控制

- 自动恢复点使用单独 hidden ref，不混入手动版本列表。
- 按时间、数量和总空间保留有限恢复点。
- 删除超出保留范围的 refs 后，由仓库维护任务清理不可达对象并重新打包。
- libgit2 的 pack、对象数据库和引用接口已存在，但完整清理策略与跨平台崩溃恢复仍需做专项验证。

## 4. 用户呈现逻辑

### 4.1 三种状态分开

1. 当前更改：最近保存 commit 与当前工作树的差异。
2. 保存版本：主历史上的 commits。
3. 发布版本：带正式 tag 的保存版本。

自动恢复点属于容错机制，只在恢复场景出现，不占用正常版本列表。

### 4.2 文件列表只是 Git 状态的 OpenCard 视图

Git 返回路径和状态，OpenCard 在现有文件树上显示：

- 新增：绿色加号。
- 删除：红色减号。
- 修改：统一的修改标记。
- 重命名：旧路径到新路径。
- 无变化：不显示差异标记。

文件被点击后，根据扩展名进入原版编辑器的只读比较状态，而不是让 Git 决定展示页面。

### 4.3 Change 页的数据路径

```text
用户选择左右版本
  -> git2-rs 解析两个 commit/tree
  -> libgit2 返回差异文件和左右 blob
  -> OpenCard 按文件类型解析 blob
  -> 原版编辑器进入只读比较状态
```

Git 负责“哪些字节发生变化”；OpenCard 原有解析器负责“这些字节代表哪张卡、哪个组件或哪个字段”。

## 5. 当前排除的 Git 产品能力

OpenCard 的项目版本管理先维持单一主历史，不把下列开发协作能力放进用户界面：

- staging area 的逐块暂存交互。
- branch 管理。
- merge、rebase、cherry-pick 和冲突解决器。
- stash 列表。
- Git 远端、账号、push 和 pull。
- submodule。
- blame。

底层库保留这些能力不构成问题；等 OpenCard 出现真实协作或远程发布需求时，再决定是否开放。当前“发布版本”首先是本地 tag 加 OpenCard 交付物生成，不等同于 Git push。

## 6. 仍待决定

1. 内部 Git 数据随项目移动，还是存放在应用数据目录。
2. 项目已有 `.git` 时，OpenCard 内部仓库如何共存。
3. 哪些文件默认纳入保存版本，哪些内部文件永久排除。
4. 版本作者信息来自项目、应用设置还是本机用户。
5. 自动恢复点的时间、数量和空间上限。
6. 发布 tag 的命名规则，以及发布包与 tag 的关系。
7. 是否在正式选型前用同一套行为测试分别验证 `git2-rs` 和 `gix`。

## 7. 依据

- [libgit2 官方仓库与能力说明](https://github.com/libgit2/libgit2)
- [git2-rs 官方仓库](https://github.com/rust-lang/git2-rs)
- [git2 Repository API](https://docs.rs/git2/latest/git2/struct.Repository.html)
- [git2 StatusOptions](https://docs.rs/git2/latest/git2/struct.StatusOptions.html)
- [git2 DiffFindOptions](https://docs.rs/git2/latest/git2/struct.DiffFindOptions.html)
- [gitoxide 官方仓库与 crate 状态](https://github.com/GitoxideLabs/gitoxide)
- [gix Repository API](https://docs.rs/gix/latest/gix/struct.Repository.html)
