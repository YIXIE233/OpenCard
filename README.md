# OpenCard NSH Mixed

OpenCard's standalone Native Shell workspace. The original application remains
unchanged; see [docs/FINAL_ARCHITECTURE.md](docs/FINAL_ARCHITECTURE.md) for
the migration contract and crate boundaries.

The Wave 0 shell uses NSH's native window and a Rust/Waker event stream. Its
50-event probe is a foundation diagnostic, not a migrated editor.

## Verify

    cargo test --workspace
    nsh check
    nsh test
    nsh test --target windows --headless
    cargo run -p check-arch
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
