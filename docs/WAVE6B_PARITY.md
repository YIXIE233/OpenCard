# Wave 6B: integration checkpoint, not release acceptance

Reference: read-only OpenCard `f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2`.
NSH pin: `d596c3c5da798b9abec6438bd854fea1f6b0d08e`. Local logs below are relative to
`artifacts/parity/wave6b-repeat/`; artifacts are not part of Git.

## Work split and repeatability

- Common base `d2285c5`: shell/explorer `a0ec031`, grid/preview `b42b825`, resources `57c63ff`.
  Integrate by scenario, not by individual file. Report the reference behavior, owned paths,
  commit, checks, and untested cases. Do not compile three independent copies of the native host.
- Generate types once on the main tree with `nsh check`. Freeze that contract until the scene
  checks finish. Run `tools/scene_check.py` from the main tree for each UI worktree.
  The temporary tsconfig uses the scene's sources and the integration tree's NSH declarations.
  A branch changing native inputs since the common base is not eligible for this shortcut.
  `pinned/scene-check.log`: all three historical worktrees were checked against the same bridge;
  the native-change negative control was rejected. These are post-integration diagnostics only.
- After integration run `cargo test --workspace --locked`, `nsh check`, `check-arch .` and
  `nsh test App.test.tsx src/**/*.test.ts src/**/*.test.tsx` (Bash globstar). Create
  `artifacts/qa` before running E2E. Serialize captures on each display. Use a fresh
  evidence directory for each build and renderer.

## Interaction and image evidence

- The merged tree `38a9395` lost the grid edit bar on face/card changes and lost search
  on sidebar expansion. `e3f0ea9` stabilizes both conditional mounts and fixes a selector.
  Windows NSH: 317/317 (`pinned/combined-all.log`). No architectural or type errors.
- Windows 11: `e3f0ea9` native Images and Desktop tutorial scenarios passed, including
  image switching, drag/fit, menu opening, edits, saving, print export and version control.
  Logs: `pinned/e3f0ea9-{images,desktop}.log`.
- WSLg Ubuntu, X11/GTK4: the same two flows passed under GL and Cairo; see
  `linux/e3f0ea9/{gl,cairo}-x11-Images.log`, `gl-x11-Desktop-2.log`, `cairo-x11-Desktop.log`.
  The headless attempt lacked Xvfb; the first GL run lacked a screenshot directory.
  These are real X11 runs, not Wayland or a comparison to the reference build.
- Windows diagnostic: light tutorial, reduced motion, original frontend with simulated IPC,
  1440 × 900 DIP at 150%, two independent captures per version. Same-version repeats
  matched. Cross-version full 2160 × 1350 RGBA8 comparison **failed**. No masks, scaling,
  cropping or tolerance. At `d2285c5` and `e3f0ea9` respectively: grid 764,460 then
  59,860 changed pixels; collaboration 32,753 both times. See
  `pinned/{rows-d2285c5,merged-e3f0ea9}/diff/pixels.csv`, heat maps and 50% overlays.
  The original frame hashes are identical across runs. This cannot certify live animation or IPC.

## Distribution evidence

- Rust suite after `e18ecb0` changes: Windows 383/383, Linux 379/379
  (`pinned/x11-win-rust.log`, `linux/x11-rust.log`). Check the actual package features
  with `verify-release-clean audit-app . <verbose-package.log>` on the build host.
  Do not confuse a developer host graph with a release graph.
- Windows ZIP **at bb2fe69**, not the later merged UI: `win-bb2fe69/`. The development
  graph includes webview2-com. The release feature graph excludes it. After the Linux-only
  dependency change, the stale generated lock failed closed; regenerating via `nsh check`
  produced a byte-identical Windows graph (`release-normal.txt`, `current-normal.txt`).
  Normal/delay PE imports: no WebView2Loader. Extracted ZIP startup with isolated profile:
  one window, 94 loaded modules, no matching WebView library or child process at sample time
  (`pe.log`, `startup.json`). Installer and all-editor runtime coverage remain open.
- Linux raw deb at `d2285c5`: incorrect X11 identity and an unwanted WebKit package
  dependency. Rebuilt from tree `48b7620847976d2701efb6badea7f80faf947dce`
  (see `linux/deb-x11/source-from-e3f0ea9.patch`; native code before rustfmt).
  The original deb is retained. Run `verify-release-clean sanitize-deb <copy.deb>`,
  then `verify-release-clean audit-deb <copy.deb>` on Linux with md5sum and readelf.
  The tool updates the desktop class and its checksum, checks the exact launcher symlink
  and actual ELF, and audits before replacing the copy.
- `linux/deb-x11/sanitized.deb` SHA-256
  `1e6fa8ba6a03659d4929ce8b5c69d4b65fdeaa3efb1944140e344be43c8b7d08`.
  Only libgtk-4-1 declared. All md5sums verified. Libraries, bundled assets and icons
  unchanged. X11 launch of the unpacked copy: both WM_CLASS fields and StartupWMClass
  are OpenCard. Four desktop MIME entries matched. No WebKit seen in readelf, ldd,
  process maps or child list at startup. See `checked-xprop.log`, `checked-maps.log`,
  `checked-children.log`, `verified.desktop` and `md5check.txt`. Not an install/uninstall test.

## Still required

Keep the zero-difference gate. Compare the live reference under matched conditions,
including frame timing, input and file round trips. Check draft versus immediate creation,
single-click preview, import rollback and unsupported font formats. Verify the current
Windows package and Linux desktop associations, Wayland, and runtime modules across editors.
macOS remains source-only: traffic lights, dirty quit, materials and packaging unverified.
