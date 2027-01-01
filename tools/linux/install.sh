#!/bin/sh
# Adds NBO Viewer to the menu of applications of this account. No administrator rights. "./install.sh remove" undoes it.
set -e
D="${XDG_DATA_HOME:-$HOME/.local/share}"; A="$D/nbo-viewer"; M="$D/applications/nbo-viewer.desktop"; I="$D/icons/hicolor/256x256/apps/nbo-viewer.png"; B="$HOME/.local/bin/nbo-viewer"
if [ "$1" = remove ]; then rm -f "$M" "$I" "$B" "$A/nbo-viewer"; rmdir "$A" 2>/dev/null || true; echo "NBO Viewer was removed. Your settings are kept."; exit 0; fi
cd "$(dirname "$0")"; mkdir -p "$A" "$(dirname "$M")" "$(dirname "$I")" "$HOME/.local/bin"
cp nbo-viewer "$A/nbo-viewer.new"; chmod 755 "$A/nbo-viewer.new"; mv -f "$A/nbo-viewer.new" "$A/nbo-viewer"; cp icon.png "$I"; ln -sf "$A/nbo-viewer" "$B"
cat > "$M" <<EOF
[Desktop Entry]
Type=Application
Name=NBO Viewer
Comment=Natural bond orbitals, donor-acceptor interactions and maps
Exec="$A/nbo-viewer" %f
Icon=nbo-viewer
Terminal=false
Categories=Science;Chemistry;Education;
EOF
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$(dirname "$M")" >/dev/null 2>&1 || true
echo "NBO Viewer is in the menu of applications. Its settings are in ${XDG_CONFIG_HOME:-$HOME/.config}."
