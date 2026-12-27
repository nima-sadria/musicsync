# Setup and recovery

## Local installation

Use the [one-line installer](../README.md#install) under your normal user account. You need permission to run Docker. The script downloads the matching source archive and checksum from GitHub Releases and builds the application locally. Account authorization is a separate step. No Apple credentials are required for backup editing.

Run subsequent commands from `~/musicsync-install`. To choose a different port, pass `MUSICSYNC_PORT=8888` to Bash on the right side of the pipe. Set `MUSICSYNC_DIR` to a new directory to change the destination. Use a unique directory basename for each instance because Compose derives the volume name from the project name.

```bash
docker compose -f compose.install.yml ps
docker compose -f compose.install.yml logs --tail 50
docker compose -f compose.install.yml stop
docker compose -f compose.install.yml start
```

The local panel trusts requests to localhost. Avoid shared or untrusted hosts. Never expose this mode through a reverse proxy.

## Prebuilt image

On Linux x86-64 or Docker Desktop in Linux container mode, download both `musicsync-linux-amd64.tar.gz` and its `.sha256` file from the same release. From that directory, verify and load the tested image. The following commands start a fresh local instance on loopback. Use a different port if the installer is already running.

```bash
sha256sum -c musicsync-linux-amd64.tar.gz.sha256
docker load -i musicsync-linux-amd64.tar.gz
docker run -d --name musicsync-local --restart unless-stopped --security-opt no-new-privileges:true -p 127.0.0.1:8080:8080 -v musicsync-local-data:/data musicsync:v1.0.1
```

## HTTPS and mobile

For a fresh private deployment, replace the example host with your own HTTPS origin. Use a dedicated host without a path or trailing slash.

```bash
curl -fsSL https://github.com/nima-sadria/musicsync/releases/download/v1.0.1/install.sh | MUSICSYNC_ORIGIN=https://music.example.org bash
```

1. Terminate TLS at a reverse proxy on the same host. Forward the entire domain to `127.0.0.1:8080`. Preserve the original Host, Origin and Authorization headers. Allow archive uploads and streaming MCP responses.
2. Sign in as **admin** using the generated `panel-password.txt` in the install directory. Change the username and password in **Account**. Store credentials in a password manager.
3. For service management, always include both Compose files, for example `docker compose -f compose.install.yml -f compose.https.yml ps`. Starting with only the local file would disable the authenticated panel.
4. On iPhone or iPad, open the HTTPS site in Safari, tap Share, choose Add to Home Screen and enable Open as Web App if offered. Launch from the icon.

## Assistant login

The embedded assistant uses a separate ChatGPT login inside the container. Use an interactive terminal and finish device authorization yourself. Enable device login in your account if needed.

```bash
docker compose -f compose.install.yml exec -e CODEX_HOME=/data/assistant-login musicsync codex login --device-auth
docker compose -f compose.install.yml exec -e CODEX_HOME=/data/assistant-login musicsync codex login status
```

For HTTPS add `-f compose.https.yml` before `exec`. Sign out by replacing `login status` with `logout`. Restart the service after changing authentication. Usage limits and web access depend on the signed-in account.

## Optional MCP integration

Use your HTTPS origin followed by `/mcp` in an OAuth-capable MCP client. Leave the bearer token field empty. Generate an owner code in **Curator** and enter it only on your own MusicSync authorization page. Authorize each client separately.

Run **Copy sandbox test** in a connected chat. After a sandbox edit and undo, import a backup and select **Enable personal library**. This grants connected clients access to the shared working copy. Use **Return to sandbox** to switch back.

To package the optional plugin for your own domain, run the following from a source checkout after `npm ci`.

```bash
MUSICSYNC_ORIGIN=https://music.example.org npm run build:plugin
```

The output is `plugins/music-sync.zip`. A client must support the plugin format or accept the MCP endpoint directly. See the [Cider guide](cider.md) for pairing and the limits of the desktop bridge.

## Research scope

Batch mode targets up to 57 genre candidates from personal source playlists named Electric Ballad or beginning with Heavy Metal Ballads. It compares source membership with existing Ballads collections and separates alternative recording candidates. An empty queue can be normal. Use **One song** for titles outside these lists. Multiple sources must refer to the same recording. A draft collection needs 15 distinct eligible recordings.

## Data and recovery

- Backups, SQLite history, saved credentials, pairing data and exports persist under `/data`. Stop the service before copying its volume. Protect the copy as a secret. Keep original Hezel files locally as well.
- An online review sends the requested prompt, relevant track metadata, target playlist context and any selected screenshot to the assistant. Cover generation uses playlist context. Connected MCP clients can read authorized library data. The Cider plugin sends editable playlist metadata to your paired origin.
- Export a .studio before upgrading. Preserve the volume, installation directory and Compose project name. Avoid `down -v`, which removes volumes. For rollback, restore the saved volume with the matching older image and configuration. A .studio is a workspace export, not a server credential backup.
- For local archive checks, run `HEZEL_FILE=/private/example.hezel npm test` with a disposable v1 backup containing two nonempty editable playlists. Use `HEZEL_DIR` to check additional files. Keep these files outside Git. The tests read the backup and perform edits in memory.
