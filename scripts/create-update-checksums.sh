#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-$(node -p "require('$ROOT/package.json').version")}"
DIST="$ROOT/dist"
OUTPUT="$DIST/SHA256SUMS-v$VERSION.txt"
DMG="IUMAN-$VERSION-arm64.dmg"
ZIP="IUMAN-$VERSION-arm64-mac.zip"

for asset in "$DMG" "$ZIP"; do
  if [[ ! -f "$DIST/$asset" ]]; then
    echo "Missing release asset: $DIST/$asset" >&2
    exit 1
  fi
done

(
  cd "$DIST"
  shasum -a 256 "$DMG" "$ZIP"
) > "$OUTPUT"

echo "Created $OUTPUT"
