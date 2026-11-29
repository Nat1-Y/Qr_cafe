#!/usr/bin/env bash
# Rebuild every till app icon (Windows, macOS, Linux, Android, iOS) and the
# favicon from the NYT sources in this folder. Run from app/: icon-source/build.sh
# Needs ImageMagick 7 (`magick`).
#
#   icon.png                1024px white rounded tile with the NYT mark (desktop, iOS)
#   android-foreground.png  NYT mark alone, sized for Android's circle mask
set -euo pipefail
cd "$(dirname "$0")/.."

npx tauri icon icon-source/icon.json

# Tauri cuts the old round Android icon (Android 7) out of the rounded tile,
# which clips its corners. Draw it as a white circle with the mark instead.
res=src-tauri/gen/android/app/src/main/res
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  magick -size 1024x1024 xc:white icon-source/android-foreground.png -composite \
    \( -size 1024x1024 xc:black -fill white -draw "circle 511.5,511.5 511.5,0" \) \
    -alpha off -compose CopyOpacity -composite \
    -filter Lanczos -resize "${d##*:}x${d##*:}" -type TrueColorAlpha \
    "PNG32:$res/mipmap-${d%%:*}/ic_launcher_round.png"
done

magick icon-source/icon.png -filter Lanczos -define icon:auto-resize=48,32,16 public/favicon.ico
