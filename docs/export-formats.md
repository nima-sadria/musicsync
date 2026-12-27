# Export formats and storage

MusicSync keeps source backups immutable. The server stores vault copies under
`DATA_DIR/vault/inbox` and `DATA_DIR/vault/outbox`. On the supplied Docker
deployment, `DATA_DIR` is the persistent `/data` named Docker volume. There is no automatic deletion. Maintain a separate
off-server backup of that volume and the SQLite database for disk failure recovery.

* **Original .hezel** is byte-for-byte unchanged.
* **.studio** contains the workspace, history and original source archives.
  Opening it creates a new server revision; previous revisions remain in SQLite.
* **Playlist XML** contains ordered track metadata in Apple plist format.
  Apple documents playlist XML import for Music on Mac and iTunes on PC. Only
  tracks already in the receiving library can be included. Matching Apple Music
  cloud tracks is not guaranteed. The newer Apple Music for Windows app has no
  verified XML import path here. No audio files are included.
* **Edited .hezel** is experimental. Its archive structure is checked locally,
  but acceptance by Hezel is unverified. New playlists cannot be exported this way.

MusicSync never writes to the native Apple Music database.

References

* [Apple Music playlist XML on Mac](https://support.apple.com/en-uz/guide/music/-mus27cd5060f/mac)
* [iTunes playlist XML on PC](https://support.apple.com/en-mo/guide/itunes/itns2998/windows)
* [Community notes on Library.musicdb](https://github.com/TwinvisPR/amlx/blob/master/docs/FORMAT.md)
