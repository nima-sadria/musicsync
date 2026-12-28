# MusicSync

A self-hosted workspace for Hezel backups, playlist organization and evidence-based music research. Compare snapshots, edit a working copy and preview where a recording belongs before changing your library.

[Releases](https://github.com/nima-sadria/musicsync/releases) · [Setup](docs/setup.md) · [Cider and ChatGPT](docs/cider.md) · [Export formats](docs/export-formats.md)

![MusicSync library overview with eight sample playlists](docs/screenshots/overview.png)

## Install

On Linux or macOS with Bash, curl, OpenSSL, tar and a running Docker engine with Compose v2.20 or later, run

```bash
curl -fsSL https://github.com/nima-sadria/musicsync/releases/download/v1.0.1/install.sh | bash
```

Open [localhost:8080](http://localhost:8080). On Windows with Docker Desktop in Linux container mode, run the command in Git Bash. The installer verifies the release archive, builds the app and waits for container health. It uses `~/musicsync-install` and a persistent Docker volume. It refuses to replace an existing directory.

For a source checkout, run `docker compose up -d --build --wait`. Keep the local port on loopback. Use the [HTTPS setup](docs/setup.md#https-and-mobile) for a shared installation.

## First session

1. Import a copy of a Hezel v1 archive. Keep the original in a separate location.
2. Open **Compare Backups** to inspect differences between imports. Use **Playlists** to organize tracks. The workspace keeps edit history.
3. In **Curator**, look up one recording or review the ballad queue. Each review separates genre from ballad fit. Filter by verdict or search by song, artist, genre or playlist.
4. Export a **.studio** file for editing and recovery in MusicSync. Edited Hezel archives are experimental. Restoring one may leave existing additions in Apple Music.

## What connects where

| Feature | Setup | Scope |
| --- | --- | --- |
| Workspace | Docker | A private working copy, original archives and exports |
| Research and cover generation | Optional ChatGPT sign-in using the included Codex CLI | Online analysis, source links and downloadable artwork |
| Chat integration | Optional HTTPS MCP endpoint and OAuth | Sandbox first, then authorized workspace access |
| Cider | Optional desktop plugin paired with the server | Preview, test, copy and undo individual tracks in Cider |

The [Cider plugin](docs/cider.md) can change Apple Music when you confirm a copy or undo in Cider. Workspace undo applies to MusicSync edits. Keep credentials, backups and review data private. See [what leaves the server](docs/setup.md#data-and-recovery).

## Gallery

<table><tr><td width="74%"><img src="docs/screenshots/tracks.png" alt="Dark mode track browser"></td><td><img src="docs/screenshots/mobile.png" alt="Phone overview with bottom navigation"></td></tr></table>

All screenshots use a synthetic library. The interface uses self-hosted Urbanist and Geist Mono with their SIL licenses under [src/fonts](src/fonts).

## Development

Use Node.js 24. React 19 and Tailwind CSS 4 run through Vite. Express serves the panel and MCP routes. SQLite stores workspace revisions and research history.

```bash
npm ci
npm run build
npm test
npm run test:cider-linux
npm run build:cider
node --experimental-transform-types server/index.ts
```

For UI tests, install a Chromium runtime with `npx playwright-core install chromium` and run `BROWSER_CHANNEL=chromium npm run test:ui`. The tests use temporary profiles and regenerate the gallery. On Windows with Edge, omit the channel variable. See [setup](docs/setup.md) for optional real-file checks.

Released under the [MIT License](LICENSE).
