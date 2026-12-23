set -euo pipefail
name="$1"
out="evidence/$name-macos"
if [[ "$name" == orig ]]; then
  url=https://github.com/POPCORNBOOM/OpenCard/releases/download/v0.5.0/OpenCard_0.5.0_aarch64.app.tar.gz
  curl -fLsS --retry 3 "$url" -o "$RUNNER_TEMP/original.tar.gz"
  echo "3fe28cf4c4b9db6e45f6edc4de659fe679c3392f6ac38844a35d97aaed17beaa  $RUNNER_TEMP/original.tar.gz" | shasum -a 256 -c -
  tar -xzf "$RUNNER_TEMP/original.tar.gz" -C "$RUNNER_TEMP"
  app="$RUNNER_TEMP/OpenCard.app"
else
  app="$PWD/artifacts/macos-pkg/OpenCard.app"
  ditto -c -k --keepParent "$app" evidence/OpenCard.app.zip
fi
du -sk "$app" | tee "$out-size.txt"
plutil -p "$app/Contents/Info.plist" > "$out-plist.txt"
bin="$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw "$app/Contents/Info.plist")"
file "$bin"
otool -L "$bin" | tee "$out-otool.txt"
codesign -dv --verbose=2 "$app" 2>&1 | tee "$out-signature.txt" || true
if [[ "$name" == ours ]]; then
  nm -u "$bin" > "$out-imports.txt"
  (strings -a "$bin" | grep -Eo 'WKWebView|WKWebsiteDataStore|WebKit\.framework' | sort | uniq -c || :) > "$out-strings.txt"
fi
"$bin" > "$out-runtime.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 10
if ! kill -0 "$pid"; then tail -50 "$out-runtime.log"; exit 1; fi
ps -p "$pid" -o pid,rss,etime,comm | tee "$out-rss.txt"
"$RUNNER_TEMP/window" "$pid" "$out-startup.png"
sips -g pixelWidth -g pixelHeight "$out-startup.png"
if [[ "$name" == ours ]]; then
  codesign --verify --deep --strict "$app"
  hdiutil create -quiet -volname OpenCard -srcfolder "$app" -format UDZO evidence/OpenCard.dmg
  hdiutil verify evidence/OpenCard.dmg
fi
