#!/bin/sh
# Builds every version of NBO Viewer. Needs Go 1.26+, Node 20+ and Python 3.
set -e
cd "$(dirname "$0")"; V=$(sed -n 's/.*version *= "\(.*\)"/\1/p' cmd/nboviewer/main.go)
(cd web && { [ -d node_modules ] || npm ci; } && npm run build)
python3 tools/winres.py "$V"
mkdir -p dist; export CGO_ENABLED=0; F="-s -w"
GOOS=windows GOARCH=amd64 go build -trimpath -buildvcs=false -ldflags "$F -H windowsgui" -o "dist/NBO Viewer.exe" ./cmd/nboviewer
[ "$1" = all ] || exit 0
GOOS=windows GOARCH=arm64 go build -trimpath -buildvcs=false -ldflags "$F -H windowsgui" -o dist/nboviewer-windows-arm64.exe ./cmd/nboviewer
for a in amd64 arm64; do GOOS=linux GOARCH=$a go build -trimpath -buildvcs=false -ldflags "$F" -o dist/nboviewer-linux-$a ./cmd/nboviewer; GOOS=darwin GOARCH=$a go build -trimpath -buildvcs=false -ldflags "$F" -o dist/nboviewer-macos-$a ./cmd/nboviewer; done
