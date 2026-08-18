# Git 实现候选评估：嵌入与 Rust 重实现

日期：2026-08-05

状态：候选评估已完成；最终选择 `git2-rs + libgit2`

基线：OpenCard `0.3.2 / main@4defa13`，Tauri 2 + Vue 3 + Rust

## 1. 先分清“Git 重构”的三种含义

| 类型 | 代表 | 实际含义 |
| --- | --- | --- |
| 原生 Git 实现外壳 | Git CLI / bundled Git | OpenCard 调用成熟 Git 可执行文件，自身不实现 Git 格式 |
| Git 嵌入库 | libgit2 + git2-rs | 使用成熟 C Git 库，通过 Rust 绑定调用 |
| Git 纯 Rust 重实现 | gitoxide + gix | 从 Git 协议、对象、索引、工作树等方面用 Rust 重新实现 |

Jujutsu 要单独看：它是一个 Git-compatible VCS，不是一个可直接替换 `gix` 或 `git2` 的 Git 库。

## 2. OpenCard 实际需求

### 2.1 版本系统必需的 Git 基础

1. 发现或创建项目内部的历史存储。
2. 将项目全部文件作为一次一致快照写入。
3. 读取任意历史快照中的文件、目录、blob 和元数据。
4. 比较当前工作树与最近快照，或比较任意两个快照。
5. 返回某个版本的文件树，包括新增、删除、重命名、二进制 blob。
6. 为正式发布建立稳定指针：Git tag、ref 或应用自己的版本记录。
7. 为后续远端能力保留 fetch/push 和远端认证接口，但初期不把远端做成前提。

### 2.2 需要谨慎分离的东西

- Git 的 commit/tree/blob/index/ref 是底层版本基础。
- OpenCard 的“保存版本”、“发布版本”、“当前更改”和“恢复点”是产品语义，不应直接把 Git 术语暴露给用户。
- 结构化 Change 页是在两个资源版本上重新解析 OpenCard 文件，不是 Git 库自动提供的功能。

## 3. 候选实现横向比较

> Star 和发布版本是 2026-08-05 通过 GitHub API、官方 GitHub 页面、crates.io 和 pkg.go.dev 复核的当时数据，会随时间变化。评分是针对 OpenCard 桌面项目版本功能的工程判断，不是项目方的自我宣称。

| 方案 | 语言 / 形态 | Star | 当前版本证据 | 轻量性 | 功能契合 | 集成定位 |
| --- | --- | ---: | --- | ---: | ---: | --- |
| Git CLI | C / 外部进程 | 无典型仓库标度 | 跟随 Git 官方发布 | 5/5 | 5/5 | 兼容性最高，但需处理安装、打包、子进程和文本输出 |
| libgit2 + git2-rs | C + Rust 绑定 | 10.5k / 2.1k | libgit2 v1.9.6；Rust crate `git2` v0.21.0 | 4/5 | 4.5/5 | 最成熟的嵌入库路线，API 不等于完整 Git CLI |
| gitoxide + gix | 纯 Rust | 11.8k | gitoxide v0.56.0；crate `gix` v0.86.0 | 4/5 | 3.5/5 | 最贴合 Tauri Rust，模块化好，但需锁定子包版本并补充未覆盖的高层流程 |
| Jujutsu / jj-lib | 纯 Rust + Git 后端 | 30.8k | jj v0.43.0；`jj-lib` v0.43.0 | 3/5 | 2.5/5 | 新 VCS 语义，适合重新设计工作流，不适合当作透明 Git 存储层 |
| go-git | 纯 Go | 7.6k | GitHub stable v5.19.2；v6 仍是 alpha 分支 | 3/5 | 3.5/5 | 功能广，但需额外 Go 二进制或服务进程，与 Tauri Rust 不同语言 |
| isomorphic-git | 纯 JavaScript | 8.3k | v1.40.0 | 4/5 | 3/5 | 前端可用、且 API 范围广，但 Tauri WebView 没有直接 Node fs，需额外文件系统适配 |
| Dulwich | 纯 Python（可选 Rust 扩展） | 2.3k | dulwich 1.2.12 | 2/5 | 3/5 | 成熟且兼容 Git 格式，但需 Python 运行时，与 Tauri 集成成本高 |
| JGit | 纯 Java | 415 | 官方项目页标注 Mature；7.7.0 为 2026-06 发布线 | 2/5 | 4/5 | 很成熟、功能全，但 JVM 不适合 OpenCard 桌面包体 |
| Sapling | Rust + Python，独立 VCS | 7.0k | `0.2.20260522-084851+1e764c94` | 2/5 | 2/5 | 更像另一套开发工作流，不是 OpenCard 需要的透明 Git 后端 |

## 4. 重点方案分析

### 4.1 Git CLI / bundled Git

这是“最少实现代码”方案：通过 Tauri Rust `Command` 运行 `git status` / `git diff` / `git commit` / `git show` / `git restore` / `git tag`。

优点：

- 与用户现有 Git 完全兼容，包括未来的外部 Git、GitHub fork、PR、Git LFS 和其他工具。
- Git 的差异、重命名、二进制、历史、tag 和远端行为由 Git 自身保证。
- OpenCard 只需实现一层稳定的产品适配器，把用户语义映射到 Git 命令。

代价：

- 依赖用户安装 Git，或需随应用打包 portable Git。
- 子进程取消、输出解析、环境变量、凭证、CRLF和系统 Git 版本要经过平台测试。
- 让 Git 操作直接触碰用户的 `.git/index` / HEAD，需设计与用户外部 Git 并行时的边界。

### 4.2 libgit2 + git2-rs

libgit2 是可链接的纯 C Git 库，官方明确提供 object、tree、blob、commit、revision walk、index、ref、config、工作树和超过 175 个 API。官方也说明它不追求取代 Git CLI，高层用户命令需由上层应用组合。

对 OpenCard 意味着：

- 本地快照、历史遍历、树/blob 读取、结果方案都很合适。
- Rust 网络层可用 `git2` 绑定，有 `vendored-libgit2` / HTTPS / SSH 特性选择。
- 和原生 Git 行为不完全同步，需为用户需要的命令自行封装。

关键边界：libgit2 采用 GPLv2 + linking exception；OpenCard 引入前需让维护者单独核对分发、静态链接、修改库代码和声明义务。`git2-rs` 自身是 Apache-2.0/MIT，但不改变 libgit2 本体许可条款。

### 4.3 gitoxide + gix

gitoxide 的 `gix` 是当前最贴合 Rust/Tauri 的纯 Rust 候选：不需 CMake 或外部 Git 进程，包装时能做成一个 Tauri 二进制。官方提供 `gix` 库入口，并已覆盖 clone、fetch、push、status、blob/tree diff、commit、refs、index、worktree、ignore/attributes 等方向。

但官方 crate status 仍把 `gix` 记为 initial development，不同子包的成熟度不一致；高层 CLI `gix` / `ein` 官方明说可能始终不稳定，不应当作脚本合同。所以实际集成应使用定版 `gix` 库 API，不调 `gix` 或 `ein` 可执行文件。

### 4.4 Jujutsu

Jujutsu 有两个很诱人的用户语义：工作副本自动成为一个 commit，并且内部使用 Git 作存储层。这与 OpenCard 想做“无暂存、快照、恢复”很像。

但它不是简单的内置 Git：

- bookmark 和其他高层元数据不全部保存在 Git 里。
- 工作副本和操作历史是它的自有语义。
- 官方明确它仍然相对年轻，1.0 前会变更存储格式，且子模块等重要功能仍在完善。

它适合“OpenCard 转成一套全新 VCS 语义”的方向，不适合只是为了复用 Git 存储而引入。

### 4.5 go-git / Dulwich / isomorphic-git / JGit

- `go-git`：纯 Go、Apache-2.0、API 广，但当前 v6 仍是 alpha，官方文档也说主要读操作较全，合并等高层 porcelain 仍有缺口。对 Tauri 来说要外加 Go 进程、静态二进制或额外 IPC。
- `Dulwich`：纯 Python 并且声称与 C Git 仓库格式互操，但需 Python 运行时；官方默认还会构建可选 Rust 扩展。对 OpenCard 没有语言集成优势。
- `isomorphic-git`：纯 JS、MIT，适合 Node 和浏览器；官方明说浏览器需注入自己的 fs 与 HTTP 适配，GitHub 还受 CORS 限制。Tauri 中必须额外建立 JS 文件系统与原生文件桥。
- `JGit`：Eclipse 官方标注为 Mature，但需 JVM；它适合 Java 应用，不适合 OpenCard 已定型的 Tauri/Rust 包。

## 5. 从 OpenCard 角度的暂定排名

### 如果第一目标是“用户与标准 Git 互通”

1. Git CLI / portable Git
2. libgit2 + git2-rs
3. gitoxide + gix
4. go-git
5. isomorphic-git

### 如果第一目标是“不依赖外部进程、全 Rust、尽量贴合 Tauri”

1. gitoxide + gix
2. libgit2 + git2-rs（代价是 C 库与许可证审查）
3. Git CLI 随应用打包
4. 其他语言库

### 如果第一目标是“改变用户工作流、让工作副本自动成为版本”

1. Jujutsu
2. gitoxide + OpenCard 产品层封装

第三类是产品重新定义，不是底层实现替换。

## 6. 还没决定、但必须先问清的底层问题

1. OpenCard 是否要兼容用户已有 Git 仓库，还是只保证自己的版本管理？
2. 版本数据放在项目根 `.git`、专用隐藏目录（例如 `.opencard/`），还是用独立 bare repository？
3. 是否允许 OpenCard 操作用户的 index、HEAD、branch？如果共用 `.git`，外部 Git 和 OpenCard 同时操作时怎么显示冲突？
4. “保存版本”是否要生成标准 Git commit，让用户在 GitHub/Git CLI 看到？
5. “发布版本”是 annotated tag、lightweight tag、专用 ref，还是应用层的元数据？
6. 项目是否需要 Git LFS？图片、字体和大型图集会直接导致历史体积增长。
7. 是否要保证保存、发布、恢复在崩溃或断电后不留混合状态？这是底层仓库之外的事务要求。

## 7. 已确认的架构边界

### 7.1 Git 是版本机制内核，OpenCard 是编辑器集成与界面外壳

OpenCard 的目标不是重新实现一套版本控制算法，而是把标准 Git 版本机制嵌入现有编辑器。默认应优先采用 Git 已有的基本操作，再由 OpenCard 决定何时触发、如何命名、如何保护工作区以及如何呈现：

- 保存版本：通常对应一次 Git commit，提交信息和用户看到的版本名称由 OpenCard 生成或收集。
- 文件变化：通常来自工作树相对最近保存 commit 的 status，或两个 commit/tree 之间的 diff。
- 版本对比：直接使用两个 Git tree/blob 的差异，再投影为卡牌、字典、项目配置或 Monaco 的具体展示。
- 恢复版本：调用 Git 的 checkout/reset/写回工作树能力；恢复前是否自动创建保护 commit 属于 OpenCard 的交互策略。
- 发布版本：可以映射为 Git tag 或专用 ref；发布按钮、发布信息和交付物仍由 OpenCard 负责。

OpenCard 自己增加的是集成层而不是另一套 VCS：文件树入口、按钮、只读编辑器状态、左右视窗、结构化字段 Diff、发布/恢复确认和错误提示。`create_snapshot` 之类的名字只是应用层入口，内部最终应委托给 `gix` 或 `git2-rs` 的 init/index/commit/tree/blob/ref/diff/checkout 等标准操作。

### 7.2 建议的分层边界（只是讨论基线）

```text
OpenCard Vue 界面
  -> OpenCard 版本产品层
    -> 文件状态、保存版本、发布、恢复、自动恢复点
      -> 文件类型 Diff 投影
        -> 原版编辑器的只读 compare 模式
          -> Rust 版本存储适配层
            -> 内部 Git 实现（gix 或 git2-rs）
```

Rust 适配层应只暴露稳定的 OpenCard 内部操作，例如：

```text
open_version_store(project)
create_snapshot(project_state, message)
list_snapshots(project)
read_snapshot_tree(snapshot_id)
read_snapshot_file(snapshot_id, path)
compare_snapshots(left_id, right_id)
restore_snapshot(snapshot_id, target)
set_release_marker(snapshot_id, release_metadata)
```

这些是应用层的薄封装，目的是把页面与底层库解耦；它们不替代 Git 语义，而是把一个用户动作组合成一组标准 Git 调用，并把结果转换成 OpenCard 页面需要的数据。

## 8. 暂时建议（不是定案）

OpenCard 当前最值得做底层行为验证的两条路线是：

- **稳妥优先**：先以 Git CLI / portable Git 作为参考真相，建立功能行为测试；再以 `git2-rs` 或 `gix` 实现同一组操作并对照。
- **Rust 优先**：以定版 `gix` 建立最小存储层试验，只测试 init/add/commit/tree/blob/revwalk/diff/restore/tag；一旦发现版本或高层操作缺口，不继续自己涉入 Git 协议事件。

在内部存储仓库位置、现有 `.git` 是否共存、快照是否标准 Git commit 等问题明确前，这两条只是评估路线，不建立正式底层实现。

## 7. 来源

- [gitoxide / gitoxide](https://github.com/GitoxideLabs/gitoxide)
- [libgit2 / libgit2](https://github.com/libgit2/libgit2)
- [rust-lang / git2-rs](https://github.com/rust-lang/git2-rs)
- [isomorphic-git / isomorphic-git](https://github.com/isomorphic-git/isomorphic-git)
- [go-git / go-git](https://github.com/go-git/go-git)
- [jelmer / dulwich](https://github.com/jelmer/dulwich)
- [eclipse-jgit / jgit](https://github.com/eclipse-jgit/jgit)
- [jj-vcs / jj](https://github.com/jj-vcs/jj)
- [Eclipse JGit project releases](https://projects.eclipse.org/projects/technology.jgit)
- [crates.io: gix](https://crates.io/crates/gix)
- [crates.io: git2](https://crates.io/crates/git2)
- [crates.io: jj-lib](https://crates.io/crates/jj-lib)
- [pkg.go.dev: go-git v6](https://pkg.go.dev/github.com/go-git/go-git/v6)
