set -euo pipefail
target="$1"
cp nsh.json evidence/
cargo run -p verify-release-clean -- audit-app .
# Match the package build rather than auditing the empty default graph.
features=$(python3 - <<'PY'
import pathlib, re
log = pathlib.Path('evidence/package.log').read_text()
calls = re.findall(r'--no-default-features[\s"\x27]+--features[\s"\x27=]+([\w,/-]+)', log)
print(next((s for s in reversed(calls) if 'js' in s.split(',')), ''))
PY
)
echo "Package features: $features"
test -n "$features"
manifest=".nsh/rust/$target-app/Cargo.toml"
cp "$manifest" evidence/app-Cargo.toml
cargo tree --manifest-path "$manifest" --no-default-features --features "$features" -e normal > evidence/tree.txt
cargo tree --manifest-path "$manifest" --no-default-features --features "$features" -e normal,features > evidence/features.txt
if grep -Ei 'webkit6|webview2-com|feature "webview"' evidence/features.txt; then exit 1; fi
if [[ "$target" == macos ]]; then
  if grep -Ei 'WebKit\.framework|WKWebView' evidence/ours-macos-{otool,imports,strings}.txt; then
    echo "::error::WebKit framework, class or string reference found in macOS binary"
    exit 1
  fi
fi
