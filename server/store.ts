import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  load,
  start,
  validate,
  live,
  bundle,
  type Project,
  type Source,
} from "../src/core.ts";
import {
  applyBatch,
  batch,
  reverse,
  queues,
  brief,
  identity,
  origin,
} from "./engine.ts";
import { zipSync, strToU8 } from "fflate";
export function sample() {
  const data = {
    songs: [1, 2, 3].map((i) => ({
      id: "mock" + i,
      attributes: {
        name: "Example " + i,
        artistName: "Sandbox",
        catalogID: String(i),
      },
      type: "library-songs",
    })),
    musicVideos: [],
    playlists: [
      {
        id: "personal",
        playlistType: { personal: {} },
        attributes: { name: "Rock" },
        relationships: { tracks: { data: [] } },
      },
      {
        id: "external",
        playlistType: { external: {} },
        attributes: { name: "External" },
        relationships: { tracks: { data: [] } },
      },
    ],
  };
  return zipSync({
    "backup.json": strToU8(JSON.stringify(data)),
    "manifest.json": strToU8('{"formatVersion":1}'),
    "preview.json": strToU8('{"playlistOrder":[]}'),
  });
}
export class LibraryStore {
  db: DatabaseSync;
  sources: Source[] = [];
  constructor(
    public root: string,
    folder?: string,
    public demo = false,
  ) {
    mkdirSync(root, { recursive: true });
    this.db = new DatabaseSync(join(root, "library.sqlite"));
    this.db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,name TEXT);CREATE TABLE IF NOT EXISTS revisions(rev INTEGER PRIMARY KEY,project TEXT,kind TEXT);CREATE TABLE IF NOT EXISTS archives(id TEXT PRIMARY KEY,bytes BLOB);",
    );
    for (const f of this.db.prepare("SELECT * FROM files").all())
      this.sources.push(
        load(
          new Uint8Array(readFileSync(join(root, f.id + ".hezel"))),
          String(f.name),
          String(f.id),
        ),
      );
    if (demo && !this.sources.length) this.add(sample(), "Demo.hezel");
    else if (folder && existsSync(folder))
      for (const name of readdirSync(folder).filter((n) => /\.hezel$/i.test(n)))
        this.add(new Uint8Array(readFileSync(join(folder, name))), name);
    this.sources.sort((a, b) => a.data.backupDate - b.data.backupDate);
    if (this.sources.length && !this.rev())
      this.save(
        { ...start(this.sources.at(-1)!), ref: this.sources[0].uid },
        0,
        "Import",
      );
  }
  add(bytes: Uint8Array, name: string) {
    const id = createHash("sha256").update(bytes).digest("hex");
    if (this.sources.some((x) => x.uid === id)) return id;
    const s = load(bytes, name, id);
    if (!existsSync(join(this.root, id + ".hezel")))
      writeFileSync(join(this.root, id + ".hezel"), bytes, { flag: "wx" });
    this.db.prepare("INSERT INTO files VALUES (?,?)").run(id, name);
    this.sources.push(s);
    return id;
  }
  rev() {
    return Number(
      this.db.prepare("SELECT MAX(rev) AS n FROM revisions").get()?.n || 0,
    );
  }
  project(rev = this.rev()): Project {
    const r = this.db
      .prepare("SELECT project FROM revisions WHERE rev=?")
      .get(rev);
    if (!r) throw Error("No workspace");
    return JSON.parse(String(r.project));
  }
  base(p: Project) {
    return this.sources.find((s) => s.uid === p.base)!;
  }
  save(p: Project, rev: number, kind: string) {
    if (rev !== this.rev())
      throw Error("Revision conflict. Reload the server workspace.");
    validate(p, this.sources);
    this.db
      .prepare("INSERT INTO revisions VALUES(?,?,?)")
      .run(rev + 1, JSON.stringify(p), kind);
    return rev + 1;
  }
  archive(bytes: Uint8Array) {
    const id = createHash("sha256").update(bytes).digest("hex");
    this.db
      .prepare("INSERT OR IGNORE INTO archives VALUES(?,?)")
      .run(id, bytes);
    return id;
  }
  snapshot() {
    const revision = this.rev(),
      p = this.project(),
      s = this.base(p),
      tasks = queues(s, p);
    const lists = live(p.history[p.cursor].state);
    return {
      revision,
      demo: this.demo,
      base: s.name,
      playlists: lists.map((l) => ({
        id: l.id,
        name: l.name,
        count: l.keys.length,
        customCover: !!l.coverId,
        coverEditable:
          l.source === s.uid &&
          !!(l.id.startsWith("local:") || s.raw[l.id]?.playlistType?.personal),
        editable:
          !!(
            s.raw[l.id]?.playlistType?.personal || l.id.startsWith("local:")
          ) && !origin(l),
      })),
      counts: {
        songs: s.songs.length,
        versions: tasks.filter((t) => t.kind === "versions").length,
        genre: tasks.filter((t) => t.kind === "genre").length,
        pending: tasks.filter((t) => t.status === "pending").length,
      },
      archives: this.db
        .prepare("SELECT id FROM archives")
        .all()
        .map((r) => r.id),
    };
  }
  read(v: {
    view: string;
    playlist?: string;
    query?: string;
    offset: number;
    limit: number;
    status?: string;
    source?: string;
  }) {
    const p = this.project(),
      s = this.base(p),
      revision = this.rev();
    if (v.view === "overview")
      return {
        ...this.snapshot(),
        archives: undefined,
        backups: this.sources.map((a) => ({
          id: a.uid,
          name: a.name,
          playlistCount: a.initial.lists.length,
          ...(v.source === a.uid
            ? {
                playlists: a.initial.lists.map((l) => ({
                  id: l.id,
                  name: l.name,
                })),
              }
            : {}),
        })),
      };
    let data: any[];
    if (v.view === "history") data = [...(p.curator || [])].reverse();
    else if (v.view === "versions" || v.view === "genre")
      data = queues(s, p).filter(
        (x) => x.kind === v.view && (!v.status || v.status === x.status),
      );
    else {
      const file = v.source ? this.sources.find((a) => a.uid === v.source)! : s;
      if (!file) throw Error("Unknown backup");
      const st = v.source ? file.initial : p.history[p.cursor].state;
      const keys = v.playlist
        ? live(st).find((x) => x.id === v.playlist)?.keys
        : [...file.songs, ...file.videos];
      if (!keys) throw Error("Unknown list");
      const rows = Object.assign({}, ...this.sources.map((a) => a.rows));
      data = keys.map((k) => brief(rows[k], k));
    }
    if (v.query)
      data = data.filter((x) =>
        JSON.stringify(x).toLowerCase().includes(v.query!.toLowerCase()),
      );
    return {
      revision,
      total: data.length,
      results: data.slice(v.offset, v.offset + v.limit),
    };
  }
  submit(input: unknown) {
    const b = batch.parse(input),
      p = this.project();
    if (p.curator?.some((e) => e.batchId === b.batchId))
      return { revision: this.rev(), duplicate: true };
    if (b.revision !== this.rev()) throw Error("Reload current revision");
    const next = applyBatch(p, this.base(p), b);
    return {
      revision: this.save(next, b.revision, b.batchId),
      events: next.curator!.slice(-b.items.length),
    };
  }
  undo(field: "session" | "id" | "batchId", id: string, revision: number) {
    if (revision !== this.rev()) throw Error("Reload current revision");
    const p = this.project();
    try {
      return { revision: this.save(reverse(p, field, id), revision, "Revert") };
    } catch (e) {
      if (!String(e).includes("Conflict")) throw e;
      const prior = this.db
        .prepare(
          "SELECT rev FROM revisions WHERE kind=? ORDER BY rev ASC LIMIT 1",
        )
        .get(p.curator?.find((x) => x[field] === id)?.batchId || "");
      if (!prior) throw e;
      const copy = this.project(Number(prior.rev));
      return {
        conflict: true,
        archive: this.archive(bundle(reverse(copy, field, id), this.sources)),
        note: "Separate workspace before later edits, active workspace unchanged.",
      };
    }
  }
}
