# 正常卡组文件使用面与 Change 系统设计

> 记录日期：2026-08-05（Asia/Shanghai）  
> 主题：区分正常卡组生产中真正会用到的文件、只提供支持查看的文件，以及适合 OpenCard 的 Changes/类 Git 用户功能。  
> 证据入口：`fileTypes.ts`、`editorRegistry.ts`、官方模板资源、`projectTemplateService.ts`。  
> 关联记录：[02-OpenCard项目版本管理-开发共识](./02-OpenCard项目版本管理-开发共识.md)、[03-项目文件范围与编辑器展示](./03-项目文件范围与编辑器展示.md)、[04-完整卡包展示夹具](./04-完整卡包展示夹具.md)

## 1. 先修正一个认识

“OpenCard 支持某种文件”不等于“正常卡组制作每天会编辑这种文件”。当前代码提供的是一个通用文件工作区；官方卡组样例使用的文件远少于完整文件类型集合。

### 1.1 官方模板的真实组成

| 模板/样例 | 当前内容 |
| --- | --- |
| `blank` | `.opencardprojectprofile` + `main.opencard` |
| `tactical-showcase` | `.opencardprojectprofile` + `tactical-showcase.opencard` + 3 张 PNG portrait |
| `playing-card-reskin` | 资源目录中存在，但当前 `templates/index.json` 未列入内置目录；内容是 profile + Card |

因此，正常官方卡组的主路径通常是：

```text
项目 profile
  + 一个或多个 .opencard
  + 被 Card 引用的图片资源
```

`.dictionary`、字体注册和字体文件是有效的扩展路径；Monaco 支持的代码、配置、环境文件和 Git 规则文件主要是项目工作区的辅助能力，不是官方样例的核心卡组编辑路径。

## 2. 文件按“对卡组的作用”分层

### 2.1 A 层：直接卡组内容

这些文件改变卡组定义本身，正常制作会直接或高频接触：

| 文件 | 作用 | 用户通常如何操作 |
| --- | --- | --- |
| `.opencard` | Card 文档、front/back、block 树、实例和 Data Table | 在 Card Designer 中长期编辑 |
| `.opencardprojectprofile` | 项目名称、描述、项目 version、字体注册、远程资源策略 | 创建项目时生成；需要时在项目配置编辑器调整 |

其中 `.opencard` 是真正的卡片主体；profile 更像项目上下文和资源声明，通常低频编辑但对整个项目有效。

### 2.2 B 层：渲染依赖和项目上下文

这些文件本身不一定是卡片结构，但会改变一张或多张卡的最终渲染：

| 文件 | 何时有效 | 影响方式 |
| --- | --- | --- |
| `.dictionary` | Card 使用 `dictionary:` binding 时 | key、语言、base/override 改变后，多张 Card 的文字/结果可能变化 |
| 图片资源 | Card 的 `image-block` 引用时 | 图片内容、尺寸、格式或路径改变后，Card 画面变化 |
| 字体文件 | profile 注册且 Card 使用该 family 时 | 字形、字重、换行、布局和视觉结果变化 |
| profile 中的字体注册 | 使用项目字体时 | family/source/weight/style 改变，影响字体加载和渲染 |
| profile 中的远程资源策略 | Card 使用远程资源时 | 资源允许、拒绝或加载结果改变 |

这类文件的特点是：用户可能从未在专用编辑器里打开它，但它的变化仍然是卡组变化。Changes 必须把“文件未改但渲染受影响”展示出来。

### 2.3 C 层：辅助项目文件

这些文件可编辑，但通常服务于项目说明、脚本、配置或开发协作，不直接参与当前 Card 渲染：

- `.txt`
- `.json`（不包括 profile/dictionary 的专用语义）
- `.md`
- `.ts`、`.tsx`
- `.js`、`.jsx`、`.mjs`、`.cjs`
- `.vue`
- `.html`
- `.css`、`.scss`、`.sass`、`.less`
- `.env` 系列
- `.gitignore`、`.gitattributes`

它们通过 Monaco 编辑器提供工作区内查看和编辑，但当前 OpenCard 没有把这些文件当成 Card 运行时输入。典型用途是：

- 项目说明和维护文档。
- 外部数据/脚本/工具配置。
- 未来扩展或开发者自己的辅助工具。
- Git 规则和环境记录。

这些文件依然可以进入项目版本，但默认不应该占据 Card 工作区的视觉中心。

### 2.4 D 层：只读预览/兜底支持

| 文件 | 当前编辑器 | 作用 |
| --- | --- | --- |
| 图片 | Image Preview | 查看资源、尺寸、缩放和加载状态；当前不在 OpenCard 内编辑像素 |
| 字体 | Font Preview | 查看字体样本和加载状态；当前不修改字体二进制 |
| 未知文件 | Unsupported File | 只读文本、二进制摘要或交给系统默认程序 |

图片和字体虽然是只读编辑器，但可能属于 B 层的高影响依赖；未知文件通常只是支持查看。

## 3. “编辑器支持”与“正常使用频率”

### 3.1 正常卡组主流程

```text
打开/创建项目
  -> Card Designer 编辑 .opencard
  -> 需要资源时导入图片/字体
  -> 需要多语言或统一文案时编辑 .dictionary
  -> profile 调整项目声明和资源策略
  -> 预览、实例切换、Data Table、导出
```

### 3.2 频率和重要性判断

| 类别 | 正常频率 | 对卡片结果的影响 | 结论 |
| --- | --- | --- | --- |
| `.opencard` | 高 | 直接 | 主编辑对象 |
| 图片资源 | 中高 | 间接但视觉直接 | 重要依赖 |
| `.dictionary` | 按项目而定 | 间接且可影响多卡 | 可选但应纳入版本核心 |
| profile | 低 | 项目级间接影响 | 项目控制文件 |
| 字体及注册 | 低到中 | 间接且可能改变布局 | 有自定义字体时重要 |
| Markdown/JSON/代码/配置 | 低 | 通常无渲染影响 | 辅助文件 |
| `.env` | 低 | 当前通常无 Card 运行影响 | 辅助/敏感文件 |
| `.gitignore/.gitattributes` | 低 | 影响版本规则，不改变 Card 画面 | 版本系统配置 |
| 未知文件 | 偶发 | 取决于外部用途 | 兜底支持 |

## 4. Changes 不能只做“文本变更列表”

Changes 的用户目标不是回答“哪些文件字节变了”这一件事，而是回答四个问题：

1. 哪些卡片内容直接变了？
2. 哪些依赖文件变了，导致哪些卡片可能变？
3. 哪些变化只是项目辅助文件？
4. 哪些文件存在冲突、缺失、未保存或无法比较？

### 4.1 Changes 的默认分组

#### 卡片内容变化

- `.opencard` 新增、修改、删除、移动、重命名。
- Card 文档字段、block、face、instance、Data Table 的变化。
- 直接影响卡片结构和实例结果。

#### 渲染依赖变化

- 图片、字体、字体注册、dictionary、远程资源策略变化。
- Card JSON 未改，但最终预览可能改了。
- 展示受影响 Card、face、instance 和问题变化。

#### 项目辅助变化

- Markdown、普通 JSON、代码、HTML、CSS、env、Git 规则和未知文件。
- 仍可进入项目版本，但默认以“辅助文件变化”折叠展示。

#### 文件生命周期变化

- 新增、删除、重命名、移动。
- 外部修改、冲突、文件缺失、路径失效、只读和不可访问。

### 4.2 文件状态和影响状态要分开

同一文件需要同时有两个维度：

```text
文件状态：clean / modified / untracked / deleted / renamed / conflict
影响状态：direct-card / render-dependency / support-only / unknown-impact
```

例如：

- `assets/portraits/oracle.png`：`modified + render-dependency`。
- `cards/tactical-showcase.opencard`：`modified + direct-card`。
- `README.md`：`modified + support-only`。
- `.dictionary`：`modified + render-dependency`，即使当前没有打开它。

### 4.3 Changes 的默认用户界面

默认先显示项目级摘要：

```text
当前项目：N 个文件变化
直接卡片变化：N
渲染依赖变化：N
辅助文件变化：N
冲突/缺失/恢复问题：N
```

随后是按项目相对路径排列的变化列表，而不是把所有文件做成同等重要的平铺表。每行显示：

- 相对路径和类型图标。
- 文件状态。
- 影响分类。
- 受影响 Card 数量。
- 是否有未保存 draft、自动恢复点或冲突。
- 进入对应 diff 的入口。

默认过滤器应优先提供：

- 直接卡片变化。
- 影响渲染的依赖变化。
- 全部项目文件。
- 辅助文件。
- 冲突/缺失/恢复。

## 5. Diff 必须按文件作用选择展示方式

### 5.1 `.opencard`

同一文件提供多个只读比较视图：

- 画布视觉 diff。
- front/back diff。
- Structure Tree diff。
- Property diff。
- instance/Data Table diff。
- 原始 JSON diff。

Changes 列表里它只出现一次；点击后在 Card diff 内切换视图。

### 5.2 `.dictionary`

- key 新增、删除、重命名。
- base、language override、active language 变化。
- 显示受影响的 Card 和最终有效文案变化。
- 同时提供结构 diff 和解析结果 diff。

### 5.3 profile、字体和图片

- profile：字段、字体注册、远程策略的语义 diff。
- 字体：注册声明 diff + 样本文字视觉比较 + 二进制摘要。
- 图片：并排、叠加、擦除、闪烁、SVG 源文本和摘要。
- 依赖变化旁边显示“影响哪些 Card”，避免用户误以为只改了一个孤立资源。

### 5.4 Monaco 和未知文件

- Monaco：行/词 diff、变化导航、hunk 恢复。
- `.env`：默认给出敏感值提醒。
- 未知文本：只读文本 diff。
- 未知二进制：大小、类型、摘要和整体恢复。

## 6. 类 Git 功能的核心模型

OpenCard 不需要把用户强行带入完整 Git 术语，但底层用户语义需要接近 Git：

```text
工作区 Working Tree
  = 当前磁盘文件 + 编辑器 draft

暂存区 Index
  = 用户选择要纳入下一次项目版本的变化

项目版本 Commit/Snapshot
  = 不可变的项目文件快照

发布 Tag/Release
  = 对某个项目版本的正式标记和交付信息
```

### 6.1 必须具备的本地能力

#### 状态 Status

- clean、modified、untracked、deleted、renamed、moved。
- dirty draft、自动保护、外部变化、冲突、只读、缺失依赖。
- 区分相对当前磁盘保存状态和相对最近项目版本的状态。

#### 比较 Diff

- 工作区 vs 最近项目版本。
- 当前 draft vs 磁盘。
- 项目版本 A vs 项目版本 B。
- 项目版本 vs 正式发布。
- 文件文本、Card 语义、资源视觉和依赖影响四种比较。

#### 暂存 Stage

用户可选择：

- 整个文件。
- Card 的 face、block、instance、Data Table 字段或 cell。
- 文本文件的 diff hunk。
- 资源文件整体。

底层项目版本仍然保存完整文件快照；“部分暂存”是用户选择变化范围的方式，不把一个 `.opencard` 物理拆成多个版本文件。

#### 创建版本 Commit/Save Version

创建前显示：

- 将纳入的文件和变化。
- 未纳入的变化。
- 未保存编辑器。
- 外部冲突。
- 依赖影响和缺失资源。

创建后记录名称、说明、作者、时间、变化摘要和项目快照。版本内容不可静默改写。

#### 历史 Log

- 按项目显示版本时间线。
- 展示版本说明、变化摘要、作者、标签和发布关系。
- 可从历史版本进入只读项目预览。
- 可对比任意两个版本。

#### 恢复 Restore

- 整个项目恢复。
- 文件恢复。
- Card 语义对象恢复。
- 字典 key/value、profile 字段和资源整体恢复。
- 恢复前创建保护点，恢复后仍可回到恢复前状态。

#### 标签和发布 Tag/Release

- 给项目版本加正式版本号、名称、说明和发布备注。
- 生成可复制/导入的项目包或发布产物。
- 发布记录不可原地修改，修订形成新的发布记录。
- 应用自身升级版本和项目发布版本保持独立。

#### 忽略规则 Ignore

- `.gitignore` 等规则文件可编辑。
- 内部版本目录、恢复池、缓存和临时文件有系统保留规则。
- Changes 中提供“已忽略/内部文件”诊断入口，避免用户误以为文件丢失。

### 6.2 需要保留的协作/分支语义

即使暂时只有本地用户，也应保留这些概念的用户形态：

- 从某个版本创建命名实验。
- 在实验中产生独立版本。
- 将选择的文件或 Card 变化合并回当前项目。
- 合并时提供三方比较和冲突解决。
- 把某个版本标为发布、交付或基准。

UI 上可以使用“实验”而不是直接暴露 branch；底层仍需要版本之间的父子关系和合并来源。

### 6.3 不属于正常 Card 用户核心词汇的 Git 能力

以下功能对维护者或代码型项目有价值，但不应成为普通卡组用户的默认入口：

- rebase。
- cherry-pick。
- submodule。
- amend commit。
- 钩子脚本和复杂远端仓库配置。
- 代码项目级的编译 CI 状态。

它们可以属于维护者模式或外部 Git 集成，而不是卡组编辑器的主工作流。

## 7. 版本边界和依赖规则

### 7.1 默认版本单元

默认一次项目版本是整个项目文件集合的快照，包含：

- profile。
- dictionary（存在时）。
- 所有纳入规则的 Card。
- 被纳入的图片、字体和其他资源。
- 用户选择纳入的辅助文件。

版本不包含：

- 编辑器 tab、光标、viewport、面板布局。
- 应用设置和最近项目。
- 自动恢复副本本身。
- 内部缓存、临时目录和系统状态。

### 7.2 依赖闭包提示

用户可以只暂存一个图片或字典文件，但系统要明确提示：

```text
该资源被 3 个 Card 引用；Card JSON 未修改，预览仍会变化。
```

用户选择是否把受影响 Card 作为版本变化一起说明或一起暂存；系统不能把依赖影响伪装成 Card JSON 已发生修改。

### 7.3 外部文件和恢复层

- `resourceKind = external` 的文件拥有会话保护和冲突提示，但不自动进入项目版本。
- 无路径 draft 先进入恢复/草稿层，正式保存到项目目录后才进入工作区状态。
- 自动恢复副本不自动变成 commit；恢复后正式保存再参与版本。

## 8. 对当前 OpenCard 的最终判断

当前项目需要的不是“所有文件都像代码一样做 diff”，而是：

```text
Card 文件是主内容
资源/config 是渲染依赖
Monaco/未知文件是辅助或兜底支持
Changes 是按影响解释项目变化
类 Git 是按项目快照管理这些变化
```

完整卡包夹具用于验证所有入口；官方示例则说明正常用户的主路径相当集中。两者都重要，但用途不同：

- 官方示例：验证真实产品的默认心智和主要工作流。
- 完整夹具：验证编辑器注册、文件类型、解析、渲染、Data Table 和未来 Changes 的边界。

## 9. 待继续决策

- Changes 默认是否只展开 A/B 层，C/D 层是否折叠。
- 是否给用户显示“渲染影响”而不是传统 Git 的“modified”单一状态。
- 暂存是否支持 Card semantic hunk，还是先以文件为最小单位。
- 项目版本是否必须包含所有辅助文件，还是允许项目级纳入规则。
- 实验是否在 UI 中直接称为 branch、workspace copy 或 experiment。
- 发布产物是否包含历史、只包含当前项目内容，或两种都支持。
- 外部 Git 仓库是内置后端、可选同步，还是仅提供导出/导入。

## 10. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-08-05 | 基于官方模板和当前代码，确认正常卡组主路径、文件作用分层、Changes 分组、依赖影响和类 Git 核心能力。 |

