# OpenCard NSH Mixed

OpenCard's standalone Native Shell workspace. The original application remains
unchanged; see [docs/FINAL_ARCHITECTURE.md](docs/FINAL_ARCHITECTURE.md) for
the migration contract and crate boundaries.

Run `nsh run --target windows` from this directory. The desktop entry point
mounts the shell, editor registry and a Rust/Waker event stream. Per-user
settings, session state, update metadata and feedback receipts live under
`~/.opencard`. “Try tutorial” creates a reusable example there; tests use a
separate temporary workspace and skip file-type registration.

## Verify

    cargo test --workspace
    nsh check
    nsh test App.test.tsx src/features/shell/shell.test.tsx
    cargo run -p check-arch -- .
    nsh test --target windows --headless App.e2e.test.tsx
    python tools/windows_qa.py artifacts/qa
    nsh package --target windows -o artifacts/win5-final -v
    cargo run -p verify-release-clean -- audit-app .

The generated `.nsh` tree is transient and gitignored. A package-tree audit is
reported as unavailable until NSH has generated `.nsh/rust/*-app`.

Convert the bundled numeric WOFF2 font with
`python tools/convert_numeric_font.py` (requires FontTools with Brotli
support). The original WOFF2 remains the authoritative asset.

Windows release staging is explicit:
`cargo run -p verify-release-clean -- stage-dxc "<SDK x64 dir>" "<path>/OpenCard.exe"`
or pass a directory to stage a local test host.
It copies the SDK's `dxcompiler.dll` and `dxil.dll` adjacent to the executable
and verifies each SHA-256 after copying.

Before the Windows E2E test, stage both DLLs in the Cargo target's `debug`
directory. The interactive test needs a Windows 11 desktop even with
`--headless`. It captures the 1440 × 900 logical window at desktop DPI,
including a live export to PDF and a Git repository initialized in the
temporary project. The ten PNGs in `artifacts/qa` are not source assets.
The font comparison also requires Windows' Microsoft YaHei regular and
bold files (`msyh.ttc` and `msyhbd.ttc` in `C:/Windows/Fonts`). It uses
separate native font identities; no system font is copied into the package.

Windows packaging writes a directory and ZIP by default (NSH 0.10 does
not accept `--format zip`). Stage the DLL pair in that directory, then
rebuild the ZIP and audit every packaged PE import table, including delay
imports. The Python checks require Pillow and pefile.

    cargo run -p verify-release-clean -- stage-dxc "<SDK x64 dir>" artifacts/win5-final/OpenCard
    python tools/windows_qa.py artifacts/win5-final/OpenCard --sdk "<SDK x64 dir>"

After staging, recompile the generated Inno Setup script so the installer
contains the same DLLs as the ZIP. From the output directory, run
`ISCC.exe /O. OpenCard.iss` with Inno Setup 6 on PATH.

Also check the exact feature set printed by the verbose package build,
not Cargo's development defaults. For the Windows runner here:

    cd .nsh/rust-describe/windows-app
    cargo tree -e normal --no-default-features --features js,shader,editor,highlight,svg,net,webp
