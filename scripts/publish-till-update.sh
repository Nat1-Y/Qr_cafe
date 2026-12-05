#!/usr/bin/env bash
# Copies a till release from the private QR-Cafe repo to the public
# qrcafe-till-updates repo, where installed tills look for new versions.
#
#   scripts/publish-till-update.sh 0.4.9
#
# Run it after the "Release till" workflow has finished. Needs the gh CLI,
# signed in with write access to both repos.
set -euo pipefail

V="${1:?usage: $0 <version, e.g. 0.4.9>}"
V="${V#v}"
SRC=NYT-Software-Solutions/QR-Cafe
DST=NYT-Software-Solutions/qrcafe-till-updates

if gh release view "v$V" -R "$DST" >/dev/null 2>&1; then
  echo "v$V is already published in $DST." >&2
  exit 1
fi

DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT

gh release download "v$V" -R "$SRC" -D "$DIR" \
  -p "QR-Cafe-Till-$V-setup.exe" -p "QR-Cafe-Till-$V.msi" -p latest.json

# The feed must point at this version's installer in the public repo.
node -e '
  const f = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const want = `https://github.com/${process.argv[2]}/releases/download/v${process.argv[3]}/QR-Cafe-Till-${process.argv[3]}-setup.exe`;
  if (f.version !== process.argv[3]) throw new Error(`latest.json is for ${f.version}, not ${process.argv[3]}`);
  for (const p of Object.values(f.platforms)) {
    if (p.url !== want) throw new Error(`latest.json points at ${p.url}, expected ${want}`);
    if (!p.signature) throw new Error("latest.json has no signature: was the build signed?");
  }
' "$DIR/latest.json" "$DST" "$V"

gh release view "v$V" -R "$SRC" --json body -q .body > "$DIR/notes.md"

gh release create "v$V" -R "$DST" \
  "$DIR/QR-Cafe-Till-$V-setup.exe" "$DIR/QR-Cafe-Till-$V.msi" "$DIR/latest.json" \
  --title "Till app $V" --notes-file "$DIR/notes.md" --latest

echo "Published: https://github.com/$DST/releases/tag/v$V"
