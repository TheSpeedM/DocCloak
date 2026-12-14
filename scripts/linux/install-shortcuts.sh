#!/usr/bin/env bash
# Create app menu entries for DocCloak (open+start, stop) in ~/.local/share/applications
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON="$ROOT/public/apple-touch-icon.png"

mkdir -p "$APPS"
chmod +x "$HERE/start-doccloak.sh" "$HERE/stop-doccloak.sh"

cat >"$APPS/doccloak.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=DocCloak
Comment=Anonymize text locally before sending it to AI
Exec="$HERE/start-doccloak.sh" --tool-only
Icon=$ICON
Terminal=false
Categories=Utility;
EOF

cat >"$APPS/doccloak-stop.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Stop DocCloak
Comment=Stop the local DocCloak server
Exec="$HERE/stop-doccloak.sh"
Icon=$ICON
Terminal=false
Categories=Utility;
EOF

if command -v update-desktop-database >/dev/null; then
    update-desktop-database "$APPS" >/dev/null 2>&1 || true
fi

ls "$APPS"/doccloak*.desktop
