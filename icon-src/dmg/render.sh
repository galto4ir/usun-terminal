#!/bin/zsh
# Renders background.html into src-tauri/dmg/background.tiff (1x + 2x for Retina)
# with headless Google Chrome. Run from anywhere: icon-src/dmg/render.sh
set -euo pipefail
here=${0:A:h}
out=$here/../../src-tauri/dmg
tmp=$(mktemp -d)
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for scale in 1 2; do
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=$scale \
    --window-size=660,400 --screenshot="$tmp/bg@${scale}x.png" "file://$here/background.html" >/dev/null 2>&1
done
mkdir -p "$out"
tiffutil -cathidpicheck "$tmp/bg@1x.png" "$tmp/bg@2x.png" -out "$out/background.tiff" >/dev/null
rm -rf "$tmp"
echo "Wrote $out/background.tiff"
