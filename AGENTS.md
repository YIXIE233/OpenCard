# OpenCard NSH Mixed

Read [FINAL_ARCHITECTURE.md](docs/FINAL_ARCHITECTURE.md) before adding a module. Keep changes small and verify behavior at the real boundary.

- The five-crate DAG points down only: `oc-domain` is pure, `oc-render` and `oc-host` depend only on the domain among OpenCard crates, and `oc-workspace` composes all three. Only `ext/opencard-native` may link NSH, and it points to workspace/render. The CLI points only to workspace; tools are standalone.
- Pin each NSH dependency to git rev `d596c3c5da798b9abec6438bd854fea1f6b0d08e`, with default features disabled. No NSH fork, local checkout override, or WebView.
- TSX is a thin view shell: narrow read-only projections, structured intents, native pixels, cross-thread Waker events. No document mirror or timer polling.
- Rust ≤600 and TSX components ≤400 non-blank, non-comment lines per file; ≤140 Unicode characters per source line. Split rather than compress.
- Run workspace tests and `nsh check`. For UI or OS claims, test the native host and record evidence; explicitly flag any gate not run.
- OpenCard is the product name. Keep the original Tauri repo and reference projects read-only.
