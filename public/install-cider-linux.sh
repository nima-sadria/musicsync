#!/usr/bin/env bash
set -euo pipefail
umask 077
origin="${1:-}"
case "$origin" in
  https://*) ;;
  *) echo "Usage: bash install-cider-linux.sh https://music.example" >&2; exit 1 ;;
esac
for tool in node curl systemctl; do
  command -v "$tool" >/dev/null || { echo "Required: $tool" >&2; exit 1; }
done
node -e 'if (+process.versions.node.split(".")[0] < 18) process.exit(1)' ||
  { echo "Node.js 18 or later is required." >&2; exit 1; }
systemctl --user show-environment >/dev/null ||
  { echo "A systemd user session is required. Run as the Cider user." >&2; exit 1; }
nodeBin="$(command -v node)"
case "$nodeBin" in
  *'"'*|*'%'*|*'
'*) echo "Unsupported Node executable path." >&2; exit 1 ;;
esac
dest="$HOME/.local/share/musicsync-cider"
unit="$HOME/.config/systemd/user/musicsync-cider.service"
if [ -e "$HOME/.config/musicsync/cider-agent.json" ] || [ -e "$unit" ]; then
  echo "A MusicSync Cider agent already exists. Revoke and remove the old setup before reinstalling." >&2
  exit 1
fi
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
curl --proto '=https' --tlsv1.2 -fsSL "$origin/cider-agent.mjs" -o "$tmp"
mkdir -p "$dest" "$(dirname "$unit")"
install -m 700 "$tmp" "$dest/cider-agent.mjs"
echo "Keep Cider open and signed in as this Linux user."
node "$dest/cider-agent.mjs" --setup "$origin" < /dev/tty
cat > "$unit" <<EOF
[Unit]
Description=MusicSync Cider agent
After=network-online.target

[Service]
ExecStart="$nodeBin" "%h/.local/share/musicsync-cider/cider-agent.mjs" --run
Restart=on-failure
RestartSec=10
NoNewPrivileges=true

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now musicsync-cider.service
echo "MusicSync Cider agent started. Check: systemctl --user status musicsync-cider"
