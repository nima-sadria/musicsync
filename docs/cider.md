# MusicSync and Cider

## Use the Windows plugin

1. Run `npm run build:cider` and extract the folder inside `dist-cider/MusicSync-Cider-preview.zip` into Cider's plugins folder.
2. In Cider 3.1, go to Settings → Extensions → Plugins → MusicSync → Enable. Sign in to Apple Music in Cider.
3. Open MusicSync → Curator → Cider connection as an administrator. Select **Generate pairing code**. Enter your server HTTPS origin and the one-time code in the MusicSync plugin's Connect panel within ten minutes.
4. Select **Sync library** in MusicSync. Keep Cider running for live reads. The last completed snapshot stays available when Cider closes. Pairing persists in Cider's local storage when available. To remove access, revoke the device in MusicSync and use Disconnect in the plugin.

5. Select a source song and an editable destination in the Cider plugin. **Preview copy** reads the playlist without changing it. For a track with catalog and album details, the next button explicitly authorizes a real add and Undo in an empty MusicSync QA playlist, followed by one copy to the selected destination. The plugin leaves the empty QA playlist for reuse. A changed destination or failed test stops the copy. The source stays intact.
6. Select a verified receipt in the plugin and choose **Undo copy** to remove that one addition. The plugin checks the entire ordered destination first. Undo requires the same device storage and unchanged playlist. It only reverses playlist membership. Apple Music may also add songs to the library according to your settings. If verification times out, check the actual playlist before another attempt.

The standard build accepts remote sync requests only. Remote writes require a device build bound to a specific server, expiring plan, recording and destination. A review in MusicSync never applies automatically.

## Find a playlist and design a cover

Always use live web research on the exact recording. Never infer genre or ballad fit from Apple Music, iTunes, the artist alone, old decisions, screenshots or playlist membership. Apple metadata is for identification or Hi-Res release checks only. Require at least three independent non-Apple track-specific sources, checking for shared data, mirrors and different releases. Supply direct links and a distinct observation for each source, in order. Treat ballad fit separately from genre. The listener values a romantic, slightly melancholy feel and an expressive melodic solo. Research tempo, key and chords as supporting evidence, never a single deciding test. In the ballad object supply verdict yes/no/uncertain and sourced romance, melancholy, solo, tempo, key, chords or null for unavailable facts. For a positive fit prefer an existing matching personal Ballads subgenre. When uncertain do not assign a destination. With insufficient independent sources, return Unverified with low confidence and no destination, or defer in record_music. Preserve source memberships.

Use **Curator → One song** with a title and artist or a screenshot. **Genre queue** opens batch research. MusicSync keeps evidence and suggestions in review history. Look up the same review through the MCP tools `start_review`, `read_review` and `save_review`. Only the current review version can be saved. Suggestions are previews.

Research and image generation use the assistant's ChatGPT sign-in on the server. See [assistant setup](setup.md#assistant-login) for sign-in and sign-out instructions.

Eligible new playlist drafts with at least 15 distinct tracks enter the ImageGen queue automatically. The service sends the playlist name, up to ten track examples and previous visual ideas to the generator. Use **Playlist covers → Cover studio** to generate an alternative for a saved personal playlist, retry an interrupted job, or download JPG or ZIP files. Original covers remain unchanged.

## Alternative agents for Cider API v2

Use an agent only with a compatible Cider build that exposes the Library API. See [authentication](https://taproom.cider.sh/docs/api/auth), [library](https://taproom.cider.sh/docs/api/library) and [playlists](https://taproom.cider.sh/docs/api/playlists).

* Back up SQLite before upgrading. Serve MusicSync over HTTPS and preserve Authorization headers. The agent polls MusicSync over HTTPS and talks to Cider on local port 10767. Keep this port off the public internet.
* Enable external applications in Cider → Settings → Connectivity. In Curator, generate a pairing code, run the command for your operating system, approve Library access in Cider and enter the code.
* Windows stores credentials with DPAPI and runs the agent at user sign-in. Run the installed script with `-Uninstall` to remove the task. Local settings remain.
* Linux requires Node.js 18+, curl and a user systemd session. Run the installer as the user running Cider. Inspect it with `systemctl --user status musicsync-cider`. Stop it with `systemctl --user disable --now musicsync-cider`. Revoke the agent and remove the private credentials file (0600) when decommissioning. The agent does not install Cider or sign in to Apple. Cider may need a graphical session. A containerized instance must expose its API to the agent on loopback.

## Safety

MCP provides `cider_agents`, `cider_request` (sync only), `cider_job`, `cider_preview` and `cider_preimage`. Refresh the connector after tool changes. The optional v2 agent's guarded write code is separate from the Windows plugin. An unknown job outcome requires a fresh read before any retry. A stored preimage alone cannot guarantee automatic rollback. Keep unverified edit operations disabled.
