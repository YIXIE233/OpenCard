# 工作区与 EXE 版本状态

状态：2026-08-06 更新、重组、构建与运行实测

## 1. 最终目录结构

```text
D:\opencard\
├─ main\                 干净上游参考与后续正式开发基线
├─ experiment\           本地实验分支工作树
└─ _local_learning\      研究、讨论和设计记录，不属于任何 Git 工作树
```

`D:\opencard` 本身不是 Git 仓库。Git 根目录分别是 `main` 和 `experiment`，因此 `_local_learning` 不会进入任一仓库，也不依赖 `.gitignore` 或 `.git/info/exclude`。

旧路径 `D:\opencard-diff-lab` 已迁入 `D:\opencard\experiment`。原先占用旧目录的 VS Code 窗口已正常关闭，后续应重新打开 `D:\opencard`，以便同时看到三部分。

## 2. 上游和两个工作树

已拉取并清理远端引用，当前 `origin/main` 为：

```text
4defa139bbaf9193bbd6b33aaf488c2c6b930cd5
4defa13 docs: note network project testing as in development
```

| 工作树 | 路径 | 分支 | HEAD | 相对上游 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 主工作树 | `D:\opencard\main` | `main` | `4defa13` | `+0 / -0` | 干净 |
| 实验工作树 | `D:\opencard\experiment` | `codex/diff-lab-tauri` | `4defa13` | `+0 / -0` | 干净 |

`git worktree list --porcelain` 已确认两个路径都由同一仓库管理，工作树指针已修复到新位置。

## 3. 旧 Diff 原型的保留方式

实验工作树原有未提交原型没有合入、没有提交，也没有带回新基线；它被完整保存为本地 stash：

```text
stash@{0}
e68f749241ac59b7764d19f398058e2d496c3b32
On codex/diff-lab-tauri: archive old diff prototype before upstream update 2026-08-06
```

该存档包含 18 个文件、758 行新增、39 行删除，仅作为旧原型证据。后续正式实现不应直接恢复这份代码；需要查看时可用 `git stash show` 或指定文件读取。

## 4. 依赖与工具链

两个 `opencard-app` 均已执行 `npm ci`：

```text
Node.js  v24.18.0
npm      11.16.0
rustc    1.97.1
cargo    1.97.1
依赖数   404 packages
```

npm 当前报告 7 个依赖漏洞：2 个 moderate、5 个 high。本轮没有执行会改变锁文件和依赖大版本的 `npm audit fix --force`。

## 5. 最新 EXE

两个工作树均执行了独立的 release 构建：

```text
npm run tauri build -- --no-bundle
```

| 工作树 | EXE | 版本 | 大小 | SHA-256 |
| --- | --- | --- | ---: | --- |
| 主工作树 | `D:\opencard\main\opencard-app\src-tauri\target\release\OpenCard.exe` | `0.3.2` | 20,747,264 B | `381986F6CF34C7666422D11D065BBD36B63F6848E1052A031FF44FD21BD93C31` |
| 实验工作树 | `D:\opencard\experiment\opencard-app\src-tauri\target\release\OpenCard.exe` | `0.3.2` | 20,747,264 B | `DEADCF7857152F57DE40349E12BAD42175DC7BE3E098510B8A5F53D745771F36` |

两个 EXE 分别启动 7 秒，均保持运行、创建主窗口并正常结束；进程级冒烟测试通过，没有遗留 OpenCard 进程。

哈希不同不代表源码版本不同：两个工作树路径、构建时间和本地编译元数据不同，版本与产物大小一致，源码 HEAD 完全相同。

## 6. 主工作树安装包

完整 bundle 构建已生成：

```text
D:\opencard\main\opencard-app\src-tauri\target\release\bundle\msi\OpenCard_0.3.2_x64_en-US.msi
D:\opencard\main\opencard-app\src-tauri\target\release\bundle\nsis\OpenCard_0.3.2_x64-setup.exe
```

| 产物 | 大小 | SHA-256 |
| --- | ---: | --- |
| MSI | 12,623,872 B | `533D5663B6FA5996562F368E55760011103AB64AE67154F33DD517273C786417` |
| NSIS | 11,070,730 B | `D02956515FC51C3C0875F6770C374C5B0B5F8525DF392198A6A281525A73E0D9` |

安装器本体已生成，但完整命令在 updater 签名阶段因本机未配置 `TAURI_SIGNING_PRIVATE_KEY` 返回 1。该私钥属于发布凭据，未在本地伪造；日常开发和独立 EXE 使用不受影响，正式发布前需要维护者提供对应签名环境。

## 7. 构建问题与处理

目录迁移后，旧 Rust `target` 中保留了绝对路径，且两个 release 同时编译曾造成 LLVM 内存压力。处理方式是：

1. 分别执行 `cargo clean --release`，移除旧路径缓存。
2. 设置 `CARGO_BUILD_JOBS=2`。
3. 两个工作树顺序构建，不并发争抢内存。

最终两次 `--no-bundle` 构建都以退出码 0 完成。

## 8. 当前边界

- 没有创建本地提交，没有推送远端。
- `main` 与 `experiment` 的跟踪文件均干净。
- `_local_learning` 位于工作区根目录，不会进入底下的 `main`。
- 旧原型仅在本地 stash 中保留，不是当前实验分支代码。
- 日常开发从 `D:\opencard\experiment` 进行；`D:\opencard\main` 保持为上游参考，待正式开发内容成熟后再按分支/提交粒度处理。
