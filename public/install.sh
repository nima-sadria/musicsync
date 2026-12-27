#!/usr/bin/env bash
set -euo pipefail
umask 077
command -v docker >/dev/null || { echo "Docker is required." >&2; exit 1; }
docker compose version >/dev/null || { echo "Docker Compose is required." >&2; exit 1; }
command -v openssl >/dev/null || { echo "OpenSSL is required." >&2; exit 1; }
command -v curl >/dev/null || { echo "curl is required." >&2; exit 1; }
target="${MUSICSYNC_DIR:-$HOME/musicsync-install}"
url="${MUSICSYNC_RELEASE_URL:-https://github.com/nima-sadria/musicsync/releases/download/v1.0.0/musicsync-release.tgz}"
if [ -n "${MUSICSYNC_ORIGIN:-}" ] && ! [[ "$MUSICSYNC_ORIGIN" =~ ^https://[a-z0-9.-]+(:[0-9]{1,5})?$ ]]; then
  echo "Use an HTTPS origin without a path or trailing slash." >&2
  exit 1
fi
if ! [[ "${MUSICSYNC_PORT:-8080}" =~ ^[1-9][0-9]{0,4}$ ]] || (( ${MUSICSYNC_PORT:-8080} > 65535 )); then
  echo "Invalid port." >&2
  exit 1
fi
if [ -e "$target" ]; then echo "Destination already exists: $target" >&2; exit 1; fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl --proto '=https' --tlsv1.2 -fsSL "$url" -o "$tmp/release.tgz"
digest="${MUSICSYNC_SHA256:-}"
if [ -z "$digest" ]; then
  digest="$(curl --proto '=https' --tlsv1.2 -fsSL "$url.sha256" | awk 'NR==1{print $1}')"
fi
[[ "$digest" =~ ^[[:xdigit:]]{64}$ ]] || { echo "Invalid release checksum" >&2; exit 1; }
actual="$(openssl dgst -sha256 "$tmp/release.tgz" | awk '{print $NF}')"
[ "$actual" = "$digest" ] || { echo "Release checksum mismatch" >&2; exit 1; }
mkdir -p "$(dirname "$target")"
mkdir "$target"
tar -xzf "$tmp/release.tgz" -C "$target"

cd "$target"
export MSYS_NO_PATHCONV=1
printf 'MUSICSYNC_PORT=%s\n' "${MUSICSYNC_PORT:-8080}" > .env
docker compose -f compose.install.yml build
if [ -n "${MUSICSYNC_ORIGIN:-}" ]; then
  password="$(openssl rand -hex 24)"
  printf '%s\n' "$password" > panel-password.txt
  printf 'MUSICSYNC_ORIGIN=%s\n' "$MUSICSYNC_ORIGIN" >> .env
  docker compose -f compose.install.yml -f compose.https.yml run --rm --no-deps \
    -e MUSICSYNC_INITIAL_PASSWORD="$password" musicsync node --input-type=module -e \
    'import {createHash} from "node:crypto";import {writeFileSync} from "node:fs";writeFileSync("/data/panel.sha256",createHash("sha256").update(process.env.MUSICSYNC_INITIAL_PASSWORD).digest("hex"),{mode:0o600,flag:"wx"})'
  docker compose -f compose.install.yml -f compose.https.yml up -d --wait --wait-timeout 120
  echo "MusicSync: $MUSICSYNC_ORIGIN (admin; initial password in $target/panel-password.txt)"
  echo "Configure your HTTPS reverse proxy to forward to 127.0.0.1:${MUSICSYNC_PORT:-8080}."
else
  docker compose -f compose.install.yml up -d --wait --wait-timeout 120
  echo "MusicSync: http://localhost:${MUSICSYNC_PORT:-8080}"
  echo "For mobile access, configure HTTPS and install with MUSICSYNC_ORIGIN set."
fi
