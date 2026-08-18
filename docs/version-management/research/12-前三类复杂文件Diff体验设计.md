# 前三类复杂文件 Diff 体验设计

> 记录日期：2026-08-05（Asia/Shanghai）  
> 当前状态：只细化 `.opencard`、`.dictionary`、`.opencardprojectprofile` 和图片/SVG 的用户侧差异查看。  
> 代码依据：`entities/card/model.ts`、`entities/card/schema.ts`、`entities/card/storage.ts`、`features/workspace/model/projectDictionary.ts`、`features/workspace/model/projectMetadata.ts`、`features/workspace/model/fileTypes.ts`。

## 1. 共同外壳

三种文件都使用同一个 Diff 页面外壳：

```text
文件名
版本 A  ->  版本 B
变化摘要
变化导航              变化详情
```

共同规则：

- 只显示有变化的项目。
- 旧值在左，新值在右。
- 新增文件显示“原版本不存在”。
- 删除文件显示“新版本不存在”。
- 解析成功时使用语义 Diff。
- 解析失败时自动退回原始文本 Diff，并保留错误提示。
- 详情页只读；需要编辑时返回当前文件对应的原编辑器。

“查看原始 JSON”作为辅助入口，不作为三种文件的默认视图。

## 2. `.opencard` 的问题是什么

Card 文件不是一段适合直接阅读的普通 JSON，而是同时包含：

```text
文档信息
正面 / 背面
Block 树和容器层级
位置、尺寸、样式和内容
Card 实例与实例覆盖
Data Table 配置
资源引用和绑定表达式
```

直接做 JSON 行 Diff 会产生三个问题：

1. Block 移动会被误读成大量删除和新增。
2. 一个属性变化会被埋在长 JSON 结构中。
3. 用户看见了文本变化，却不知道画面和实例数据怎样变化。

因此 `.opencard` 采用“结构导航 + 属性变化 + 前后渲染”的组合视图。

## 3. `.opencard` 默认界面

```text
main.opencard
版本 v2  ->  版本 v3
变化：正面 2 项，背面 1 项，实例 3 项，数据表 1 项
----------------------------------------------------
变化导航                  变化详情
文档信息                  选中的 Block/Instance 变化
正面      2               旧值             新值
  标题文本                  字体大小         16px -> 18px
  头像图片                  内容             old.png -> new.png
背面      1               前后 Card 预览
实例      3               [旧版本画面] [新版本画面]
数据表    1
资源引用  1
```

默认先展开有变化的节点，未变化的面、Block 和字段不显示。

## 4. Card 变化导航

### 4.1 文档信息

显示当前模型中的这些字段变化：

- name。
- description。
- notes。
- version。
- width、height。

`id`、`type`、`schemaVersion` 只有实际发生变化时才显示为技术警告；正常情况下隐藏稳定字段。

### 4.2 正面和背面

每一面是一个可展开节点：

```text
正面
  背景变化
  Block 树变化
背面
  背景变化
  Block 树变化
```

面节点下按现有 Card 树显示 Block 名称和类型。Block 的身份使用稳定 `id` 匹配，而不是使用数组位置：

- 相同 `id`：显示属性变化或位置变化。
- 只在新版本出现：显示新增。
- 只在旧版本出现：显示删除。
- `id` 相同但父容器变化：显示移动。
- `id` 相同但 type 变化：显示类型替换。

### 4.3 Block 详情

选中 Block 后，详情按现有 schema 的字段分类显示：

```text
内容变化
排版变化
外观变化
布局/位置变化
数据/绑定变化
自定义字段变化
```

字段只显示旧值和新值：

```text
字段       旧值                 新值
content    旧标题               新标题
fontSize   16px                 18px
color      #333333              #111111
x          12px                 20px
```

不同 Block 类型显示其真正有意义的字段：

- 文本/Markdown：文本内容、字体、颜色、对齐、行高、书写方向。
- 图片：图片路径、图片值、fit、尺寸和位置。
- 二维码：内容、纠错等级、前景色、背景色、留白。
- 形状：形状类型、填充、描边和几何样式。
- 简单容器：子 Block 增删、移动和容器样式。
- 流式容器：方向、间距、顺序、对齐和子 Block 变化。

### 4.4 前后 Card 预览

右侧详情同时保留旧版本和新版本的只读渲染：

```text
旧版本预览                    新版本预览
[ Card 面 ]                    [ Card 面 ]
```

规则：

- 旧版本使用旧文件和旧资源渲染。
- 新版本使用新文件和新资源渲染。
- 变化的 Block 在两侧使用同一颜色标记。
- 点击结构树中的 Block，左右预览同步定位。
- 资源缺失时显示占位框和缺失路径，结构 Diff 仍然保留。

预览是默认内容，不要求用户先在“结构 Diff”和“画面 Diff”之间选择；结构列表解释“改了什么”，前后画面解释“看起来怎样”。

### 4.5 Instance 和 Data Table

实例变化单独列在 Card 变化导航中：

```text
实例
  instance-a   名称、数量、覆盖字段变化
  instance-b   新增
  instance-c   删除
```

选中实例后显示：

- name、amount。
- 哪些 Block 被覆盖。
- 覆盖字段的旧值和新值。
- 该实例的旧/新渲染预览。

Data Table 变化使用表格差异：

```text
Block       字段             旧配置       新配置
title       content          未导出       已导出
title       score            无           新增
```

`exportInstanceIds` 变化单独显示为导出范围变化。

## 5. Card 的辅助视图

Card Diff 顶部提供两个低频入口：

```text
查看原始 JSON
查看资源引用
```

原始 JSON 用只读 Monaco Diff；资源引用列出图片、字体、字典 key 和绑定表达式。它们是排查和维护入口，不替代默认的结构与预览视图。

## 6. `.dictionary` 的问题是什么

当前 dictionary 结构是：

```json
{
  "active": "zh-CN",
  "base": { "title": "标题" },
  "languages": {
    "en-US": { "title": "Title" }
  }
}
```

用户真正关心的是：

- 哪些 key 新增、删除或改了文本。
- 哪种语言发生变化。
- 当前 active language 是否变化。
- 最终 Card 显示的文本是否变化。

因此 dictionary 使用 key 表格，不使用 JSON 行 Diff 作为默认入口。

## 7. `.dictionary` 默认界面

```text
.dictionary
zh-CN  ->  en-US
变化：基础词条 2 项，语言覆盖 3 项
----------------------------------------------------
变化导航                  变化详情
语言设置                  active: zh-CN -> en-US
基础词条  2               key       旧值       新值
语言覆盖  3               title     标题       Title
  en-US                   subtitle  副标题     Subtitle
  ja-JP
```

### 7.1 变化行

每条 key 显示：

```text
语言层级   Key       旧值       新值       状态
基础       title     标题       标题文本   修改
en-US      title     Title      Heading    修改
ja-JP      title     -          タイトル   新增覆盖
```

- 新增：旧值显示空白。
- 删除：新值显示空白。
- 修改：旧值和新值并排，并高亮文本变化。
- 未变化 key 默认隐藏。

### 7.2 最终生效值

如果 active language 发生变化，顶部显示：

```text
当前语言从 zh-CN 切换为 en-US
```

选中某个 key 后额外显示：

```text
旧版本最终值：标题
新版本最终值：Title
```

如果 base 发生变化但 active language 有覆盖，显示：

```text
基础值发生变化，但当前语言覆盖了它；当前 Card 最终显示未变化。
```

这是 dictionary Diff 最有价值的解释，避免用户只看到 base 行变化却误判画面一定变化。

### 7.3 受影响 Card

选中 key 后，在表格下方显示静态解析到的使用位置：

```text
使用此 key 的 Card：3
main.opencard · 正面 · 标题 Block
promo.opencard · 背面 · 描述 Block
```

动态绑定无法精确定位时显示“可能影响”，不隐藏 key 变化。

### 7.4 原始内容和错误

默认解析失败时，页面顶部显示：

```text
字典结构无法解析，以下内容按原始文本比较。
```

随后直接显示只读 Monaco Diff。解析恢复后再回到 key 表格。

## 8. `.opencardprojectprofile` 的问题是什么

当前 profile 包含三组不同性质的信息：

```text
项目身份：name / description / version
字体注册：fonts -> family / faces / source / weight / style
远程资源：deny / allowlist / allow-all
```

它没有 Card 那样的画布，也没有 dictionary 那样的语言回退，因此使用“分组字段表 + 影响提示”。

## 9. profile 默认界面

```text
.opencardprojectprofile
变化：项目信息 1 项，字体 2 项，远程资源策略 1 项
----------------------------------------------------
变化导航                  变化详情
项目基本信息              名称      旧值       新值
字体注册                  version   0.1        0.2
远程资源                  字体变化列表
                          远程资源策略变化
```

### 9.1 项目基本信息

显示：

- name。
- description。
- version。

`version` 在这里明确标注为“项目 profile 的版本字段”，避免和版本历史中的 v1、v2 混淆。

多行 description 用左右文本框显示，内容较长时支持展开；不显示整份 JSON。

### 9.2 字体注册

按 font id 和 face 展示：

```text
字体 ID     字段       旧值                  新值
display     family     Noto Sans             Noto Serif
display     source     fonts/a.ttf           fonts/b.ttf
display     weight     normal                700
display     style      normal                italic
```

字体注册新增、删除和路径变化使用清晰的状态标签。若 source 路径指向的字体文件同时发生变化，显示关联提示：

```text
字体注册路径未变，但字体文件本身也发生变化
查看字体文件 Diff
```

### 9.3 远程资源策略

使用用户能直接理解的文字：

```text
远程资源：禁止  ->  仅允许 2 个域名
允许域名：old.example.com -> cdn.example.com
```

策略变化使用醒目的提示色，因为它可能导致 Card 中的远程图片或字体无法加载、或新增可访问来源。

### 9.4 受影响内容

profile 详情底部显示：

- 使用变化字体的 Card。
- 使用远程资源的 Card。
- 因资源策略变化可能出现加载差异的 Card。

profile 自身没有前后画布，因此影响解释比预览更重要。

### 9.5 解析失败

profile 解析失败时使用与 dictionary 一致的降级方式：顶部提示结构错误，主体显示原始 Monaco Diff，保留打开当前文件入口。

## 10. 图片和 SVG 的边界判断

当前 `fileTypes.ts` 将 PNG、JPG、GIF、WebP、SVG 等统一识别为 `image`，编辑器是 `image-preview`，不是可写的图像编辑器。对 OpenCard 用户而言，这些文件在应用内通常是“查看和被 Card 引用的资源”，而不是在此处逐笔修改的文档。

因此建议使用“资源替换”语义：

- 同一路径内容变化：显示“资源已替换”，左右预览旧图/新图。
- 路径变化：Card Diff 显示引用路径变化，文件 Changes 同时显示旧资源删除和新资源新增。
- 资源新增/删除：显示单侧预览和引用影响。
- SVG 默认仍显示视觉预览，不把源代码 Diff 放在主界面。

图片/SVG Diff 仍有价值：外部设计工具可能改写文件，用户需要在保存版本或发布前确认视觉变化，也需要能从历史版本恢复旧资源。它们只是“替换级 Diff”，不需要伪装成可编辑的文档 Diff。

## 11. 三种文件的共同降级规则

```text
可解析       -> 专用语义 Diff
可渲染       -> 增加前后预览
只能查看     -> 预览 + 元数据/影响
解析失败     -> 原始文本 Diff
二进制未知   -> 状态、大小、哈希
```

用户始终能看到“文件发生了什么”，只是解释精度随文件能力变化。

## 12. 当前建议结论

```text
.opencard              = 结构树 + 属性字段 + 前后 Card 预览
.dictionary            = key/语言表格 + 最终生效值 + 受影响 Card
.opencardprojectprofile = 分组字段表 + 字体/远程资源影响
图片/SVG               = 资源替换 + 左右预览，不做编辑型 Diff
```

三种复杂文件都不以原始 JSON 行 Diff 作为默认体验；原始文本 Diff 只作为解析失败或维护排查入口。

## 13. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-08-05 | 确定 Card 使用结构导航、属性变化和前后渲染；dictionary 使用 key/语言/最终生效值表格；profile 使用项目字段、字体注册和远程资源策略分组比较；图片/SVG 定义为资源替换级 Diff。 |

