import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { LibraryStore } from "./store.ts";
import { load, reopen, type Source } from "../src/core.ts";
import { strFromU8, unzipSync } from "fflate";

export function vault(store: LibraryStore) {
  const root = join(store.root, "vault");
  for (const d of ["inbox", "outbox"]) mkdirSync(join(root, d), { recursive: true, mode: 0o700 });
  store.db.exec(`CREATE TABLE IF NOT EXISTS vault_files(
    id TEXT PRIMARY KEY, direction TEXT NOT NULL, name TEXT NOT NULL, format TEXT NOT NULL,
    bytes INTEGER NOT NULL, sha TEXT NOT NULL, imported TEXT NOT NULL, detail TEXT NOT NULL
  )`);
  const digest = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  function describe(b: Uint8Array, format: string, known?: Source) {
    if (format === "hezel") {
      const s = known ?? load(b, "backup.hezel", "vault");
      const archive = unzipSync(b, { filter: f => ["manifest.json", "preview.json"].includes(f.name) && f.originalSize < 32 * 1024 * 1024 });
      const manifest = JSON.parse(strFromU8(archive["manifest.json"]));
      const preview = JSON.parse(strFromU8(archive["preview.json"]));
      // Playlist order can be large. Keep its length here and preserve the full original in the file.
      const { playlistOrder, ...previewInfo } = preview;
      return {
        songs: s.songs.length, videos: s.videos.length, playlists: s.initial.lists.length,
        backupDate: s.data.backupDate ?? null, appVersion: s.version ?? null,
        fields: Object.keys(s.data), artworks: Object.keys(s.images).length,
        manifest, preview: { ...previewInfo, orderedPlaylists: playlistOrder?.length ?? 0 },
      };
    }
    if (format === "studio") {
      const { p, sources } = reopen(b);
      const state = p.history[p.cursor].state;
      return { playlists: state.lists.filter(l => !l.deleted).length, folders: state.folders.length,
        sources: sources.length, songs: sources.find(s => s.uid === p.base)?.songs.length ?? 0 };
    }
    return {};
  }
  function put(b: Uint8Array, name: string, direction: "inbox" | "outbox", format: string, imported?: string, known?: Source) {
    if (!["hezel","studio","json","xml","m3u8","csv","zip"].includes(format)) throw Error("Unsupported file type");
    if (!b.length || b.length > 256 * 1024 * 1024) throw Error("Invalid file size");
    const sha = digest(b);
    const old = store.db.prepare("SELECT id FROM vault_files WHERE sha=? AND direction=?").get(sha, direction);
    if (old) return String(old.id);
    const detail = describe(b, format, known);
    const id = randomUUID();
    const safeName = name.replace(/[\\/\x00-\x1f:*?"<>|]/g, "_").slice(0, 240) || "file." + format;
    writeFileSync(join(root, direction, id + "." + format), b, { flag: "wx", mode: 0o600 });
    store.db.prepare("INSERT INTO vault_files VALUES (?,?,?,?,?,?,?,?)")
      .run(id, direction, safeName, format, b.length, sha, imported || new Date().toISOString(), JSON.stringify(detail));
    return id;
  }
  for (const s of store.sources) {
    const date = statSync(join(store.root, s.uid + ".hezel")).mtime.toISOString();
    put(s.bytes, s.name, "inbox", "hezel", date, s);
  }
  function list() {
    const records = store.db.prepare("SELECT * FROM vault_files ORDER BY imported DESC").all().map(r => ({
      id: String(r.id), direction: String(r.direction), name: String(r.name), format: String(r.format),
      bytes: Number(r.bytes), sha: String(r.sha), imported: String(r.imported), detail: JSON.parse(String(r.detail)),
    }));
    return records.map(r => ({
      ...r,
      related: records.filter(other => other.id !== r.id && other.direction !== r.direction &&
        (other.sha === r.sha || (r.format === "hezel" && other.format === "hezel" &&
          typeof r.detail.manifest?.snapshotID === "string" && r.detail.manifest.snapshotID.length > 0 &&
          r.detail.manifest.snapshotID === other.detail.manifest?.snapshotID)))
        .map(other => ({ id: other.id, name: other.name, direction: other.direction,
          match: other.sha === r.sha ? "identical" : "snapshot" })),
    }));
  }
  function get(id: string) {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Invalid file ID");
    const r = store.db.prepare("SELECT * FROM vault_files WHERE id=?").get(id);
    if (!r) throw Error("File not found");
    const bytes = readFileSync(join(root, String(r.direction), id + "." + r.format));
    if (digest(bytes) !== r.sha) throw Error("File integrity check failed");
    return { ...r, name: String(r.name), bytes };
  }
  return { put, list, get };
}
