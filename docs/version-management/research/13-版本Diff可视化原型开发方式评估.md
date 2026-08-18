# 版本 Diff 可视化原型开发方式评估

> 记录日期：2026-08-05（Asia/Shanghai）  
> 当前状态：只评估如何用真实 OpenCard 页面做可视化原型和反馈闭环，暂不实现版本 Diff。  
> 目标：用户能看到真实页面、点击真实交互、指出具体位置，开发修改后能立即看到结果，并保留回并入正式功能的路径。

## 1. 先回答“一比一提取”

真正的一比一方式不是把运行中的 DOM 抓成一个静态 HTML，也不是重新写一份相似页面。

可靠定义是：

```text
继续使用 OpenCard 原来的 Vue SFC
继续使用原来的 CSS、设计令牌和图标
继续使用原来的 Card 模型、解析器和渲染器
只增加一个开发入口和固定的原型数据
```

这样调整的是实际组件本身，原型确认后可以直接接入正式 Changes 工作区；静态复制页面会与真实代码产生两套实现，后续必然出现视觉和行为漂移。

## 2. 当前仓库适合什么

当前 `opencard-app` 已经是 Vue 3 + Vite + Tauri：

- `src/App.vue` 直接挂载 `OpenCardShell`。
- `vite.config.ts` 已有 Vite 开发服务器和 Vue 插件。
- `package.json` 已有 `npm run dev`、`npm run build`、Vitest。
- 当前没有 Storybook、Histoire 或 Playwright 依赖。
- 当前界面大量依赖 Tauri 文件系统、窗口和插件能力。

### 2.1 两种实际启动方式

项目的 `package.json` 将脚本 `tauri` 映射为 Tauri CLI，因此：

```text
npm run tauri dev
```

等价于执行 `tauri dev`。它读取 `src-tauri/tauri.conf.json`，先运行 `npm run dev`，等待 `http://localhost:1420`，再启动 Rust/Tauri 原生窗口。这个方式包含真实桌面窗口、Tauri API、文件系统插件和 Rust 层，属于正式应用的开发运行方式。

本轮 Diff 原型实际使用的是：

```text
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

然后在浏览器打开：

```text
http://127.0.0.1:5173/?dev=diff-lab
```

它只启动 Vite/Vue 浏览器页面，利用开发查询参数挂载 `VersionDiffPrototype`，不启动 Tauri 原生窗口，也不调用真实文件系统。这样更适合当前的页面圈点和 Playwright 验证。`1420` 在当前环境遇到端口监听限制，所以使用了 `5173`；正式 `tauri dev` 仍按配置要求使用 `1420`。

两者关系：Vite 浏览器版适合快速看 UI 和 Diff 交互；`npm run tauri dev` 适合最终确认桌面窗口、原生能力和真实项目动线。当前我们用的是前者，不是后者。

Vite 官方将开发服务器和 Vue HMR 作为现有能力；组件文件修改后可以保留页面状态并快速更新。[Vite Getting Started](https://vite.dev/guide/)、[Vite HMR API](https://vite.dev/guide/api-hmr)

## 3. 方案比较

### 方案 A：直接运行 Tauri 开发版

```text
npm run tauri dev
```

特点：

- 使用真实 `OpenCardShell`、真实 Tauri API、真实窗口和文件树。
- 与最终应用的外观和行为最接近。
- 适合确认标题栏、侧栏、Card Designer、文件打开和现有交互。
- 反馈主要依靠截图、录屏和人工描述。
- DOM 元素定位、自动截图和浏览器检查相对不方便。

适合：确认完整工作台是否像真正产品。

### 方案 B：Vite 开发服务器 + 开发专用 Diff Lab

在同一份 Vue 源码中增加一个只在开发环境出现的入口，例如：

```text
http://localhost:1420/?dev=diff-lab
```

入口使用真实的：

- `ShellWorkspaceFrame`。
- `CardViewport` / Card 渲染器。
- `Card` 解析器和模型。
- profile/dictionary 解析器。
- 现有 `OcTree`、按钮、面板、颜色和间距变量。

只把真实版本数据替换成 `_local_learning/fixtures` 中的两份或多份固定样本，避免调用真实 Tauri 文件系统。

特点：

- 页面是浏览器可见的真实 Vue 页面，不是静态仿制。
- Vite HMR 更新快。
- Playwright、Chrome DevTools 和浏览器截图都容易使用。
- 可以固定展示复杂 Card、dictionary、profile 的各种变化状态。
- 需要为 Tauri 依赖提供很薄的 fixture/adapter，避免页面一打开就触发原生命令。

适合：开发和讨论三个复杂 Diff 的主要方案。

### 方案 C：Storybook

Storybook 官方支持 Vue 3 + Vite，定位就是在隔离环境中开发、查看和测试组件，也支持在 UI 中回放交互。[Storybook Vue + Vite](https://storybook.js.org/docs/get-started/frameworks/vue3-vite/?renderer=vue)、[Storybook Interaction Tests](https://storybook.js.org/docs/writing-tests/interaction-testing)

适合的内容：

- Card Diff 的单个 Block 变化详情。
- dictionary key 表格的新增/删除/修改状态。
- profile 字体注册表和远程资源策略状态。
- 空状态、解析失败、文件删除、资源缺失等边界状态。

代价：

- 需要新增 Storybook 配置和依赖。
- OpenCard 的 Tauri、i18n、全局主题和 store 需要装配。
- 完整 `OpenCardShell` 动线仍然要另做 fixture。

结论：适合组件稳定后的长期展示和回归测试，不适合第一步拿来复刻完整工作台。

### 方案 D：Histoire

Histoire 是 Vue 组件故事和文档工具，定位类似但比 Storybook 更轻；官方文档支持 Vue story 和 Markdown 文档。[Histoire Vue Guide](https://histoire.dev/guide/vue3/getting-started)

结论：可以作为 Storybook 的轻量候选，但当前仓库没有它，新增工具仍然需要处理同样的 Tauri 和全局依赖问题。当前阶段不需要同时引入 Storybook 和 Histoire。

### 方案 E：静态 HTML、截图或 Figma 原型

适合表达布局草图，适合讨论“这里应该有什么”，但它们不具备真实 OpenCard 的：

- Card 结构和渲染行为。
- 字典生效规则。
- profile 字体和资源影响。
- 文件状态和版本切换。

结论：可以作为草图或参考图，不能作为这次 Diff 功能的主原型。

## 4. 推荐组合

推荐采用：

```text
主原型：方案 B，Vite 开发专用 Diff Lab
整体验收：方案 A，真实 Tauri 开发版
交互/定位：Chrome DevTools + Playwright
组件稳定后：按需增加 Storybook 或 Histoire story
```

核心原则：Diff Lab 引用正式组件，正式组件不引用 Diff Lab。原型入口可以删除，组件和样式直接留下。

## 5. 建议的反馈闭环

### 第一步：打开真实原型

启动 Vite 开发服务器后打开 Diff Lab，预置几个固定状态：

```text
Card：新增 Block、移动 Block、属性变化、实例变化、资源缺失
dictionary：base 变化、语言覆盖变化、active language 变化
profile：字体变化、策略变化、解析失败
```

页面显示真实组件和真实渲染结果，不让用户先配置数据。

### 第二步：用户直接操作和截图

用户可以：

- 点击变化导航。
- 点击左右旧版/新版预览。
- 展开属性变化。
- 切换 Card、dictionary、profile 样本。
- 截图并圈出问题区域。

建议每次截图同时保留：

```text
当前样本名称
浏览器窗口尺寸
操作前后状态
用户圈点和一句话意见
```

### 第三步：把圈点映射到真实元素

浏览器工具可以直接帮助定位：

- Chrome DevTools Inspect mode 可以悬停并选中页面元素，查看 DOM、尺寸、颜色、字体、间距和可访问性信息。[Chrome Inspect mode](https://developer.chrome.com/docs/devtools/inspect-mode?hl=en)
- Playwright Locator 可以按角色、文本、标签、标题或测试标识定位元素。[Playwright Locators](https://playwright.dev/docs/locators)
- Playwright Codegen 可以通过“Pick Locator”悬停和点击元素，生成对应定位器。[Playwright Codegen](https://playwright.dev/docs/codegen)

因此用户可以说：

```text
右侧新版预览中，圈出的标题块太小；
左侧 dictionary 的语言分组顺序不直观；
profile 的字体来源应该显示成文件名。
```

开发时可以把临时 `data-oc-prototype` 或可访问名称加到原型元素上，让截图、DOM 和代码位置稳定对应；原型确认后保留有价值的语义标识，删除纯调试标识。

### 第四步：热更新复看

修改真实 Vue 组件或样式后，Vite HMR 更新浏览器；用户继续在同一个样本和页面状态中复看。若修改触发完整刷新，固定 fixture 仍会把页面恢复到同一测试状态。

### 第五步：交互和视觉验证

Playwright 可以记录截图、视频和 trace；Trace Viewer 能回看每次操作前后的 DOM 快照、截图、控制台和网络状态。[Playwright Trace Viewer](https://playwright.dev/docs/trace-viewer)

最终每个已确认状态至少保留：

```text
一个固定 fixture
一个浏览器入口
一张目标截图
一条关键交互路径
```

## 6. 如何并回正式功能

原型确认后按下面顺序收敛：

1. 将 Diff Lab 中已经稳定的页面组件移动或提取到正式 `features/...` 目录。
2. 将 fixture 适配器替换为正式版本历史和文件服务接口。
3. 把正式 Changes 入口接到现有 `OpenCardShell` 的 `CHANGES_LIST_KEY`。
4. 保留真实 Card/profile/dictionary 解析和渲染调用，不复制原型数据逻辑。
5. 删除只服务 Diff Lab 的入口和临时夹具；保留通用 fixture、组件测试和必要的视觉截图。
6. 用 `npm run build`、现有 Vitest、Tauri 开发版和 Playwright 关键路径复核。

这样“原型确认”和“正式合并”之间是组件接线变化，不是重新重写一遍页面。

## 7. 需要避免的做法

- 从运行中的页面复制 HTML/CSS 到一个新页面。
- 在 `_local_learning` 外制作一套与正式组件无共享的静态 Demo。
- 先引入 Storybook、Histoire、Figma 和多个截图服务，再决定页面结构。
- 让用户通过文字描述猜测元素对应的源码位置。
- 只看截图，不保存固定数据状态和可复现操作路径。

## 8. 最终判断

```text
最适合当前 OpenCard：真实组件 + Vite Diff Lab + 浏览器截图/圈点 + Playwright 复核
最接近最终产品：Tauri 开发版
最适合长期组件维护：Storybook 或 Histoire，后置引入
最不适合作为主方案：静态重写页面
```

这条路线能同时满足“看见真实 OpenCard”“边改边看”“指出具体元素”“最后接回正式功能”，并且把原型代码和项目正式代码保持在同一套组件来源上。

## 9. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-08-05 | 评估真实 Tauri、Vite Diff Lab、Storybook、Histoire、静态原型和浏览器检查器方案；推荐真实组件 + Vite 开发入口 + 浏览器圈点 + Playwright 复核。 |
| 2026-08-05 | 明确启动方式：朋友建议的 `npm run tauri dev` 是真实桌面开发运行；本轮实际使用 `npm run dev -- --host 127.0.0.1 --port 5173` 加浏览器 Diff Lab，二者不等价但共享同一 Vue 源码。 |

## 10. 原型阶段的仓库策略

这里的“Fork”若指本地独立副本，则不需要复制整个目录或重新克隆一份。工作树已经是上游仓库的本地克隆：`main` 与 `origin/main` 对齐，远程仍指向 `POPCORNBOOM/OpenCard`。GitHub Fork 是另一件事，适合后续需要推送远程分支、发 PR 或与上游权限隔离时再做。

如果希望原始目录保持不动，开始 Tauri 版原型时建议创建一个独立的本地 worktree 和开发分支，例如：

```text
codex/diff-lab-tauri
```

它的作用是隔离原型改动、保留上游 `main` 作为对照，并不要求现在提交或推送。概念上相当于“本地 Fork”，但多个 worktree 共享同一份 Git 对象库，不会复制 `.git`、历史和依赖目录。

当前工作树已有未提交的 Diff 原型改动；真正迁移时需要先把这些改动带到新 worktree（可以使用本地 stash，不必创建正式提交），再在新目录运行 Tauri。当前不执行迁移。

几种方式的取舍：

| 方式 | 适合度 | 说明 |
| --- | --- | --- |
| 同目录切 Git 分支 | 可以 | 最快，但原目录工作树仍会被原型改动占用 |
| `git worktree` 独立目录 | 推荐 | 原目录和原型目录并存，历史共享，隔离清楚 |
| 重新 clone 一份 | 可用但偏重 | 产生重复 `.git`、依赖和历史下载 |
| 直接复制文件夹 | 不推荐 | 容易出现 Git 状态、依赖和代码版本漂移 |

原型阶段需要保留的最低工程约束：

- 优先复用现有 Shell、树、渲染器、设计令牌和类型。
- 原型入口限定在开发环境，不改变正式启动路径和用户数据流程。
- 不复制一套静态编辑器，不提前实现版本历史、保存、发布和回退后端。
- 每次改动至少通过 TypeScript/build 和关键 Tauri/浏览器启动验证。
- 不要求现在完成最终目录抽象、生产级数据适配器、完整测试矩阵或 PR 文案。

正式 PR 前再做第二阶段收敛：把固定 fixture 换成真实版本数据接口，补齐类型、测试、lint、Tauri smoke test，并把只服务原型的入口清理或正式化。这样速度和后续可维护性不会互相绑死。

## 11. 本地提交与合并关系

可以把原型分支上的正式改动提交为本地 commit，之后再合并回本地 `main`；这不要求推送，也不要求立刻创建 GitHub PR。典型流程是：

```text
main（基线）
  └─ codex/diff-lab-tauri（原型开发和本地 commits）
       └─ 验证通过后 merge 到本地 main
```

当前仓库的原版基线是一个真实的本地 commit：

```text
acde88d chore(release): reset notes after v0.2.16
```

此时 `HEAD -> main` 与 `origin/main` 都指向它。需要区分三层状态：

- commit：已经被 Git 记录、可回到的快照；
- branch：指向某个 commit 的可移动名称，如 `main` 或 `codex/diff-lab-tauri`；
- working tree：当前目录里的未提交改动。

当前 `main` 的 commit 仍是原版基线，但工作树不是干净原版，因为存在未提交的 `App.vue` 修改和 `version-diff` 新目录。将来若在独立 worktree 中提交原型，确认后可以在原目录执行本地 merge；若放弃，则删除原型 worktree/分支即可，不影响基线 commit。

## 12. Fork + PR 的正式开发路径

如果最终要通过个人 GitHub Fork 向朋友的仓库提交 PR，推荐使用下面的远程关系：

```text
upstream -> https://github.com/POPCORNBOOM/OpenCard.git
origin   -> https://github.com/<YOUR_GITHUB_NAME>/OpenCard.git
```

当前本地 `origin` 仍然指向上游仓库；创建个人 Fork 后再整理一次远程名称：

```powershell
git remote rename origin upstream
git remote add origin https://github.com/<YOUR_GITHUB_NAME>/OpenCard.git
git fetch upstream
git fetch origin
git branch --set-upstream-to=upstream/main main
```

之后的完整路径：

1. 从上游同步基线：`git fetch upstream`，确认 `main` 对齐 `upstream/main`。
2. 将当前未提交原型迁移到独立 worktree，例如 `D:\opencard-diff-lab`，分支名使用 `codex/diff-lab-tauri`。
3. 在该目录安装依赖并运行真实桌面开发版：`npm ci`、`npm run tauri dev`。
4. 原型确认后，把代码改动拆成可读的本地 commits；研究记录仍由 `.git/info/exclude` 排除，不进入 PR。
5. 推送个人 Fork：`git push -u origin codex/diff-lab-tauri`。
6. 在 GitHub 创建 PR：目标仓库选择 `POPCORNBOOM/OpenCard`，目标分支选择 `main`；来源选择 `<YOUR_GITHUB_NAME>:codex/diff-lab-tauri`。开发中可先创建 Draft PR。
7. 继续修改后追加本地 commit 并 `git push`，同一个 PR 会自动更新。
8. 若上游在开发期间有新提交，先 `git fetch upstream`，再在功能分支执行 `git rebase upstream/main` 或按维护者要求合并上游变更，验证后再次推送。
9. PR 合并后同步本地和个人 Fork：`git switch main`、`git pull --ff-only upstream main`、`git push origin main`；最后删除已合并的远程和本地功能分支，并移除原型 worktree。

推荐的提交边界是“一个可说明、可验证的功能单元”，例如先提交 Diff Lab 外壳和固定 fixture，再提交 Tauri 启动接线，最后提交真实数据适配；不要把研究笔记、构建产物、`node_modules` 或临时截图放进 PR。

如果朋友直接给了上游仓库写权限，也可以跳过 Fork，直接推送个人分支并创建 PR；但 Fork 路径仍然成立，且个人分支和上游权限隔离更清晰。

## 13. 当前开始顺序

当前第一步不是继续改 Diff UI，而是建立可回退的仓库边界：

1. 创建个人 GitHub Fork，保留朋友仓库作为 `upstream`。
2. 将本地 `origin` 调整为个人 Fork，并验证 `upstream/main`、`origin/main` 和本地 `main` 的指向。
3. 把当前未提交的 Diff 原型用本地 stash 保留，创建独立 `codex/diff-lab-tauri` worktree；让 `D:\opencard` 回到原版基线，让新目录承载原型。
4. 在新目录先运行一次未改动的 `npm run tauri dev`，确认原版桌面应用能启动，再接入 Diff Lab 开发入口。
5. 在 Tauri 外壳中复用现有 Shell 和渲染组件，恢复当前固定 A/B 原型，最后再进行视觉和交互迭代。
6. 每个可验证功能形成一个本地 commit；确认后推送个人 Fork 并创建 Draft PR。

因此当前需要用户先提供或创建个人 Fork 地址；在此之前不应重命名远程、迁移 worktree 或推送任何内容。

## 14. 本地-only 原型工作区已建立

本轮暂时完全不处理远端，已完成本地隔离：

```text
D:\opencard              main，基线 acde88d，工作树干净
D:\opencard-diff-lab     codex/diff-lab-tauri，承载未提交 Diff 原型
```

已执行：

```text
npm ci
```

默认 `npm run tauri dev` 会因当前环境拒绝监听 `0.0.0.0:1420` 而停止；使用 `127.0.0.1` 仍会遇到 `1420/1421` 端口限制。随后通过 Tauri CLI 的一次性 `--config` 覆盖，将本次开发端口改为 `5174`，并设置临时 identifier 避开已运行正式版的 single-instance：

```text
npm run tauri dev -- --config {"identifier":"per.yiguwang.opencard.diff-lab","build":{"beforeDevCommand":"npm run dev -- --host 127.0.0.1 --port 5174","devUrl":"http://127.0.0.1:5174/?dev=diff-lab"}}
```

该命令已完成前端 Vite、Cargo/Rust、WebView2 和 Debug `OpenCard.exe` 启动验证；临时配置没有写入仓库文件。当前 Tauri 开发进程保持运行，后续可以在此本地实例继续接入和调整 Diff Lab。
