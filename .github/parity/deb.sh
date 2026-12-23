set -euo pipefail
deb=$(find artifacts/linux-pkg -name '*.deb' -print -quit)
test -f "$deb"
dpkg-deb -I "$deb" | tee evidence/before.txt
cargo run -p verify-release-clean -- sanitize-deb "$deb"
cp "$deb" evidence/
dpkg-deb -I "$deb" | tee evidence/after.txt
dpkg-deb -c "$deb" > evidence/contents.txt
root="$RUNNER_TEMP/deb"
dpkg-deb -x "$deb" "$root"
du -sk "$root" | tee evidence/ours-size.txt
bin=$(find "$root" -type f -executable -exec file {} \; | awk -F: '/ELF .*executable/ {print $1; exit}')
test -x "$bin"
readelf -d "$bin" | tee evidence/readelf.txt
ldd "$bin" | tee evidence/ldd.txt
if grep -Ei 'webkit|not found' evidence/{after,readelf,ldd}.txt; then exit 1; fi
python3 .github/parity/x11.py ours "$bin"
