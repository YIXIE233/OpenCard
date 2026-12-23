# Wave 6B · macOS 源码对照（非实机验收）

仅检查源码，未构建、启动、签名或检查产物。补充 [WAVE6B_PARITY.md:71–77](WAVE6B_PARITY.md#L71)，
不复述其他平台结果和 [既有材质、预热设计](FINAL_ARCHITECTURE.md#L205)。行号固定在以下版本：

- **O** = 原版 `f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2` 的 `opencard-app/`。
- **M** = Mixed `befed3869ea0ce047c88acbbe355a3fc7ea1e3d1` 根目录。O、M 的 **shell/** 均简写自 `src/features/shell/`。
- **N** = NSH `d596c3c5da798b9abec6438bd854fea1f6b0d08e` 的 `crates/`，核实了 Cargo checkout 的 HEAD，
  未用研究目录的其他版本。**Mac/**、**Core/**、**CLI/** 分别指 N 下 `nsh-platform-macos/src/`、
  `nsh-core/src/`、`nsh-cli/src/`。

## 1. ⌘Q 与红灯是两条入口

**原版可证的是窗口关闭保护，不是 ⌘Q 一定弹窗。** O `shell/composables/useShellWindow.ts:99–105,148–155`
先阻止默认关闭；`shell/OpenCardShell.vue:173–183`、`shell/composables/useApplicationActions.ts:53–58`
转交应用关闭。下列文件均在 O `shell/composables/`：

- `useWorkbenchCloseCoordinator.ts:62–65,102–108` 先 flush 所有目标会话；
  `useUnsavedSessionGuard.ts:52–54,83–109,209–245` 保护未修改草稿和脏文件，保存不成功不关。
- `createWorkbenchPage.ts:245–247` 等导出取消并释放项目资源；
  `useAppPages.ts:38–44` 刷新应用状态后销毁窗口。O `src-tauri/src/lib.rs:480–492` 的 run 回调只处理
  macOS Opened；未找到应用层单独拦截 ExitRequested 或 ⌘Q。不能由红灯推断系统 Quit 或最后一窗的进程行为。

**⌘Q 缺口（优先修，可能丢修改）。** Mac `chrome.rs:1671,1738–1779` 的系统 Quit 走 `terminate:`；
`app.rs:1017–1025,1285–1323,1377–1381` 处理菜单、⌘Q、Dock 退出。没有监听时直接进入
`finish_running`，不要求先经过 `windowShouldClose:`。M `App.tsx:8–26`、`shell/OpenCardShell.tsx:177–195`
只接窗口关闭；`src/bridge/nativeAppBridge.ts:132–145` 只订阅文件和二次启动，没有 `quitRequest`。

**红灯已有保护，收尾不等价。** M 显式 `<Window id="main" closeOnPress={false}>` 是应用自建窗口，
不是 NSH 隐藏宿主。Mac `window.rs:3020–3031,2577–2595,1763–1784` 发 ClosePress，不自动关；
M `shell/OpenCardShell.tsx:192–195,228–232` 记尺寸，`shell/controller.ts:95–102,115–132,309–315`
等确认和 `store.flush()` 后才 `win.close()`。但忙时请求直接返回，只看 dirty，不先提交编辑器输入；
`src/features/app-state/store.ts:70–74` 刷的是状态写队列，不是会话；
`src/bridge/nativeAppBridge.ts:248–256` 在卸载时才异步清理导出和文档。⌘W 在有编辑器时另绑关闭标签
（`shell/OpenCardShell.tsx:44–62`），不能代替红灯或 ⌘Q 测试。

**最短修法：** 在应用根注册并清理 `Application.on('quitRequest', …)`，与红灯共享一次可等待的关闭决定。
先提交在编输入、检查草稿及 dirty，确认后等保存、导出停止、资源与状态收尾；区分批准、取消、忙和失败。
仅批准退出调用 `Application.quit()`；取消或失败调用 `Application.cancelQuitRequest()`，忙时合并或明确拒绝，
不能把现有 `Promise<void>` 的正常返回视为批准。不要用不可阻止退出、最多等 200 ms 的 `quit` 做确认。
若要保护系统注销，另设 `setQuitRequestOptions({system:true})`；默认不含注销，超时 110 秒，须作废迟到的批准。
`mainWindowClose` 不是 v2 红灯修法（Core `runtime/desktop.rs:60–105,165–190`，Mac `app.rs:1325–1337`）。

**关完最后一窗：** N `nsh-engine/src/lib.rs:3603–3609`、Core `core/windows.rs:242–269`、`desktop.rs:40–65`
规定显式窗口默认 macOS 驻留。M 没设 quitMode，也没接 reopen；窗口内订阅会随卸载移除
（`shell/OpenCardShell.tsx:285–290`）。Mac `app.rs:1027–1065` 发 Reopen 不等于重建业务窗口。
先测 O：若原版末窗即退，启动时设 `application.quitMode: "lastWindowClosed"`；若驻留，则在窗口外保留
reopen、openFiles 和待处理队列，按需重建主窗或恢复最小化并聚焦。两种策略都要单独守住 ⌘Q。

## 2. Finder 冷、热多文件

- O `src-tauri/src/lib.rs:482–491` 转换整个 URL 列表；`src-tauri/src/external_open.rs:24–56,79–96`
  过滤、入队、通知、显示、取消最小化并聚焦。O `shell/services/externalOpenService.ts:14–29,35–69`
  先监听再排空；`shell/composables/useApplicationActions.ts:64–85` 逐项 await，单个失败继续。
- Mac `app.rs:863–932,951–983` 分发每个 URL、启动前暂存；Core `core/components.rs:8619–8649`、
  `file_type.rs:20`、`runtime/desktop.rs:141–159,761–780` 转本地绝对路径，未监听时最多积压 64 个，
  超出丢最早项。macOS 走 openFiles 而非 secondInstance，不保证整次 Finder 操作等于一次回调。
- M `src/bridge/nativeAppBridge.ts:59–64,132–145,227–239` → `ext/opencard-native/src/workspace_bridge/os.rs:22–34,55–70`
  按路径投递可靠事件，drain 清理副队列；JS 每个接收批次按字符串去重。临时测试宿主跳过此入口。
  `shell/OpenCardShell.tsx:177–183,263–277` 等初始化和已排队请求；
  `shell/controller.ts:240–251` 逐个传 `[uri]`，故桥只读 `uris[0]` 并非整批只开一个。
- **偏差：** O `features/workspace/store/editorSessionManager.ts:48–68`（相对 `O/src/`）允许项目外卡片作为
  external 会话共存。M `src/bridge/nativeAppBridge.ts:108–121,146–166`、`src/bridge/nativeFiles.ts:68–85`、
  `shell/controller.ts:152–165` 对外部卡片推断项目甚至退到父目录，跨根切换会清掉前一组会话；
  模板导入未传回选中项（`shell/ShellDialogs.tsx:49–56,73–79`）。O Rust 接受 .ocblock，但上面 O 的
  TS 分类器未分派它；M 显式走 card-designer，不能写成原版已支持。未见 M 显式恢复最小化并聚焦。
- **最短修法：** 复用串行队列，在应用根尽早订阅并保留到退出；窗口恢复和路径处理分开。外部卡片用独立
  绝对路径身份和相应文档上下文，避免为每张卡切项目；只对明确项目入口执行受保护切换。传递导入模板 ID。
  将 .ocblock 行为差异单列确认。若要求冷开超过 64 个无损，应用层事后去重无法补回，需上游交付保证。

## 3. 标题栏与交通灯

O `src-tauri/tauri.macos.conf.json:6–18` 是原生装饰、透明 Overlay、隐藏标题、交通灯配置 (14,22)，
初始/最小 1280×720；`shell/shell.css:10–13,72–74` 高 40、左留 78；`shell/OpenCardShell.vue:239–257`
保留全屏，不画三枚自定义按钮。M `nsh.json:46–54` 声明 app 控件，但实际窗口使用
`App.tsx:20–26`、`shell/OpenCardShell.tsx:140,228–232` 的 macOS system + hidden；
`src/features/app-state/appState.ts:11–16` 和 `shell/ShellTitleBar.tsx:152–170,188–191` 已对齐尺寸、留白及按钮分工。

**未对齐的是定位约束，不是已测出的像素差。** M 未传 `controlsOffset`。Core `desktop/window.rs:180–207`、
Mac `chrome.rs:499–515,1432–1512` 默认保留 AppKit 横距、纵向居中；显式 offset 指按钮左上角，
全屏另行布局。先量 O 的红灯框相对内容顶边的点坐标，再只在共享 `shellTitleBar` 的 macOS 分支传
`controlsOffset`；不要把原版配置 y 当作已核实的 NSH 顶距，也不要靠改 78 留白移动原生按钮。
材质核对点：O `shell/services/windowBackdropMaterial.ts:24–31,79–90`，M `shell/OpenCardShell.tsx:96–98,228–232`。

## 4. 零 WebView 与打包：三个独立检查

1. **已知关联冲突。** O `src-tauri/tauri.conf.json:52–117` 四类均为 Editor/Owner。M `nsh.json:16–45,55–96`
   有四类声明与导出 UTI，但 CLI `package.rs:1303–1335,3469–3500` 在生成 plist 后固定写 Alternate 再签名；
   `apple.rs:360–375` 将 CFBundleDocumentTypes 列为保留项。M `tools/verify-release-clean/src/macos.rs:63–88,242–243`
   要求每个扩展名的 UTI 对应 Owner。按此 pin 原样产出会被拒，不是已经跑过的失败日志。
   最短修法：在最终签名之前，对暂存 .app 按四个 UTI 严格匹配改 rank，缺失或重复即停，再验收、签名、
   公证、重制分发及更新归档；不改已签发行包，不改验收为 Alternate。
2. **不预热 ≠ 无代码引用。** M `nsh.json:1–97` 未授权 webview，`ext/opencard-native/Cargo.toml:7–9,25–29`
   关默认特性。Mac `app.rs:537–539` 调预热，`native.rs:685–700` 会因无授权返回；但
   `native.rs:711–740,1464–1510` 仍有 WKWebView 类名及动态加载 WebKit 路径。
   N `nsh-platform-macos/Cargo.toml:21–63`、CLI `rust_app/features.rs:136–152,193–223` 没有 Windows/Linux
   那样的 macOS webview 开关。M `tools/verify-release-clean/src/macos.rs:91–141,160–168` 同查 Mach-O 原始字节
   及所有架构的 otool 输出。仅无静态链接不能过关；是否保留字符串须查实包。若命中，保留证据并阻断发布，
   需上游提供可裁剪后端并经批准更新 pin；不 fork、不抹字符串、不放宽检查。
3. **依赖图可能查错。** CLI `rust_app/mod.rs:543–554`、`rust_app/crates.rs:823–851`、
   `rust_app/build.rs:364–402`、`package.rs:2593–2612` 区分 release 工作区和实际选用特性。
   M `tools/verify-release-clean/src/macos.rs:170–202` 固定查 `.nsh/rust/macos-app` 默认图；
   同目录 `graph.rs:7–80` 的带日志入口查 `.nsh/rust-describe/macos-app`，未逐架构指定 target。
   最短修法：从同一次打包锁定 manifest、lock、实际 runner 参数，按每个 Mach-O slice 重放
   `--locked --target <triple> --no-default-features --features <实际列表> -e normal`，缺图即失败。

## 5. 实机复核清单（全部未执行）

1. 同一 Mac、同系统/缩放/主题/动效、隔离用户数据，分别装 O 与 M，避免同 bundle ID 抢关联。
   留版本、架构、包哈希和完整录屏。两个脏编辑器、未改草稿、输入法未提交、正在导出时分别点红灯、
   ⌘Q、菜单 Quit、Dock Quit；每种重试取消、保存失败、保存、放弃及连按。核对只问一次、取消和失败
   保留内容、成功后磁盘重读一致；记末窗后 PID、Dock 重开和最小化再开文件。另测 ⌘W。
2. Finder 冷/热分别多选同根和跨根卡片、四类关联、空格/中文路径、重复项、夹一个损坏包；
   再测 64/65 个冷开。记录系统交付顺序、每批路径、标签/当前项目、模板选择及导入次数，失败后下一项仍处理。
3. 按同窗口位置和内容尺寸录制首帧、拖拽、按钮悬停/点击、双击空白、缩放、跨屏、失焦、全屏进出及顶栏显隐。
   记录三灯边框、激活材质、点击区域，全帧原尺寸逐像素比较并逐帧检查动效；不掩码、裁切、缩放或放宽阈值。
4. 在对应源码根保留完整单次 verbose 打包日志及原始 .app。检查 `plutil -p "$APP/Contents/Info.plist"`、
   `lipo -archs "$EXE"`，运行 `verify-release-clean audit-app . "$LOG"` 和
   `verify-release-clean audit-macos-app "$APP"`。若 Owner 先失败，仍单独留每个 Mach-O 的
   `otool -arch all -L` 及原始字节检查结果，不把未执行的后续检查算通过。最终包另验签名与公证。
   冷启动、空闲、逐个编辑器及导出期间采集 `vmmap "$PID"` 和进程树，关联到该应用检查 WebKit 映射及
   WebContent/Networking 等辅助进程；一次启动采样不能证明全程无加载。
