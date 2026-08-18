# OpenCard 0.3.2 上游更新与 Diff 影响

日期：2026-08-05

## 更新结果

- `D:\opencard` 的 `main` 从 `acde88d` 快进到 `4defa13`，当前与 `origin/main` 对齐。
- 最新发布标签从 `v0.2.16` 变为 `v0.3.2`，应用版本为 `0.3.2`。
- 上游区间包含 33 个提交、212 个变动文件，约 `13498` 行新增、`2752` 行删除。
- `D:\opencard-diff-lab` 仍停留在旧基线，其未提交原型没有被快进、重基或覆盖。

## 当前文件格式

| 用途 | 旧名 | 0.3.2 当前名 |
| --- | --- | --- |
| 卡牌文档 | `.opencard` | `.ocdocument` |
| 项目配置 | `.opencardprojectprofile` | `.ocproject` |
| 项目字体 | `.fontreg` / 原 Profile 内 `fonts` | `.ocfonts` |
| 项目图标 | `.iconreg` / 原 Profile 内 `iconSeries` | `.ocicons` |
| 全局字典 | `.dictionary` | `.oclocale` |
| 项目模板 | `.opencardtemplate` | `.octemplate` |
| 应用主题 | `.opencardtheme` | `.octheme` |

旧文件不会自动迁移，需要按新后缀重命名才会被当前编辑器识别。

## 主要功能变化

1. 项目注册表拆分。`.ocproject` 只保留项目信息与远程资源策略；字体、图标和本地化分别由 `.ocfonts`、`.ocicons`、`.oclocale` 独立负责。
2. 新增字体注册表和图标注册表的独立编辑器，并由 `editorRegistry` 正式路由。
3. 图标系统增加图集工作台、单图裁切、网格裁切、快速筛选、虚拟树和项目图标目录，并接入 Markdown/富文本补全与渲染。
4. 字体系统分为字体文件与字体组合，支持组合引用、缺字回退预览和统一工作台。
5. 全局字典改用共享 Data Grid 交互，支持固定表头/键列、列宽、多选、TSV 复制粘贴、批量清除，并可导入导出 Excel。
6. 项目配置页增加右侧区段导航和折叠状态，并作为字典、字体、图标独立文件的创建/打开入口。
7. 文件树会优先排列四个项目根文件，显示真实文件名并以文件类型作尾注；`OcTree` 增加可选固定行虚拟化。
8. 根 README 重写为 Early Access 产品说明，明确项目版本管理、发布、协作和网络项目测试仍在开发。

## 对版本 Diff 开发的直接影响

- 旧 fixture 的 `.opencard`、`.dictionary`、`.opencardprojectprofile` 必须更名并拆分，否则不代表最新项目。
- “三类复杂 Diff”已变成至少五个原生结构化编辑器：卡牌、项目配置、字体注册表、图标注册表、全局字典。
- Project Profile Diff 不再包含字体字段；只比较项目信息、远程资源策略以及链接文件的存在状态。
- Dictionary Diff 应基于最新 Data Grid 的行、列、选择和滚动行为，而不是旧表格或自制左右面板。
- 图标注册表 Diff 必须考虑图标集顺序、图标键、裁切框、网格和引用冲突；字体 Diff 必须考虑字体文件、字体组合与回退链。
- 旧 `D:\opencard-diff-lab` 上的原型代码应仅作为交互草图参考。后续应从最新 `main` 新建干净开发分支，逐层复用完整 Shell、编辑器宿主和原版页面行为。

## 验证

更新后执行：

```powershell
cd D:\opencard\opencard-app
npm ci
npm run build
npm test -- --reporter=dot
```

验证结果：

- `npm run build` 通过。
- `npm test -- --reporter=dot` 通过：150 个测试文件、827 个测试。
- `npm run lint:ui` 通过：naming、icons、controls 全部通过。
- `cargo check --manifest-path src-tauri/Cargo.toml` 通过。
- `git status --short --branch` 为 `main...origin/main`，跟踪工作树干净。

`npm ci` 报告 7 个依赖漏洞（2 个 moderate、5 个 high），本轮未执行可能改动版本锁的自动修复。
