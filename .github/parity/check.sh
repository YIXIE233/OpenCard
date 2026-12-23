set -euo pipefail
mkdir -p evidence
exec > >(tee evidence/checks.log) 2>&1
git rev-parse HEAD
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal
rustc -Vv
# The nightly tag moves. Use the project's actual SHA, with its lockfile.
if ! nsh --version 2>/dev/null | grep -q d596c3c; then
  cargo install --locked --debug --git https://github.com/longbridge/nsh --rev "$NSH_REV" nsh-cli
fi
nsh --version | tee evidence/nsh.txt
grep -q d596c3c evidence/nsh.txt
result=0
gate() {
  echo "::group::$*"
  "$@" || { echo "::error::Failed: $*"; result=1; }
  echo "::endgroup::"
}
gate cargo test --workspace
gate cargo run -p check-arch -- .
gate nsh check
gate nsh test App.test.tsx
exit "$result"
