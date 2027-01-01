#!/bin/sh
# Packs dist/nboviewer-linux-* as archives ready to be offered for download. Run after ./build.sh all.
set -e
cd "$(dirname "$0")/../.."; V=$(sed -n 's/.*version *= "\(.*\)"/\1/p' cmd/nboviewer/main.go)
for a in amd64:x86_64 arm64:arm64; do N="NBO-Viewer-$V-linux-${a#*:}"; T=$(mktemp -d); P="$T/nbo-viewer-$V"; mkdir "$P"
  cp "dist/nboviewer-linux-${a%:*}" "$P/nbo-viewer"; cp tools/linux/install.sh "$P/"; chmod 755 "$P/nbo-viewer" "$P/install.sh"; cp THIRD-PARTY.md "$P/"; cp assets/icon-256.png "$P/icon.png"
  cp tools/linux/README.md "$P/"; [ ! -f LICENSE ] || cp LICENSE "$P/"; [ ! -d licenses ] || cp -r licenses "$P/"
  tar -C "$T" --owner=0 --group=0 -czf "dist/$N.tar.gz" "nbo-viewer-$V"; rm -rf "$T"; done
cd dist && sha256sum NBO-Viewer-"$V"-linux-*.tar.gz > "NBO-Viewer-$V-linux-SHA256.txt" && cat "NBO-Viewer-$V-linux-SHA256.txt"
