import { RecordStack, Spotlight } from "./RecordStack";
import {Artwork} from "./Artwork";
import { api, workspace, Curator } from "./Curator";
import { createRoot } from "react-dom/client";
import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useDeferredValue,
} from "react";
import { get, setMany, delMany, keys as dbKeys } from "idb-keyval";
import {
  AudioLines,
  Plus,
  Upload,
  Download,
  Sun,
  Moon,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Search,
  Disc3,
  FolderPlus,
  ListMusic,
  ChevronDown,
  Folder,
  FolderOpen,
  Ellipsis,
  PanelLeft,
  Settings2,
  Music2,
  Users,
  Library as Books,
  Tags,
  Video,
  Clock,
  Copy,
  FileQuestion,
  GitCompareArrows,
  History,
  Trash2,
  LayoutGrid,
  ListFilter,
  X,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  Check,
  GripVertical,
  Pencil,
  HardDrive,
  CloudOff,
  Files,
  CircleUserRound,
  LogOut,
} from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  start,
  entry,
  commit,
  live,
  transfer,
  reorder,
  minus,
  compare,
  library,
  duplicateGroups,
  pngImage,
  validate,
  type List,
  type State,
  type Project,
  type Source,
  type Track,
  type Obj,
} from "./core";
import { job, save, uid, date, duration, csv, m3u } from "./io";
import { applyCoverPack, coverName, exportCoverPack, readCoverPack, type CoverItem } from "./cover-pack";
import { InstallApp, InstallBanner } from "./pwa";
import { FileManager, storeExport } from "./FileManager";
import { useExportReady } from "./ExportReady";
import { AccountManager } from "./AccountManager";
import { playlistXML, encodeText } from "./playlist-export";
import "./style.css";

type Library = { sources: Source[]; p: Project };
const fmt = (n: number) => n.toLocaleString("en-US");
const nav = [
  ["Overview", LayoutGrid],
  ["Playlists", ListMusic],
  ["Playlist covers", Disc3],
  ["Curator", AudioLines],
  ["Songs", Music2],
  ["Artists", Users],
  ["Albums", Disc3],
  ["Genres", Tags],
  ["Music Videos", Video],
  ["Recently Added", Clock],
  ["Duplicates", Copy],
  ["Without Playlists", ListMusic],
  ["Playlist Only", FileQuestion],
  ["Missing Tracks", Files],
  ["Compare Backups", GitCompareArrows],
  ["File manager", Files],
  ["Account manager", Users],
  ["Change History", History],
  ["Trash", Trash2],
] as const;
const json = (v: unknown) => JSON.stringify(v, null, 2);
const columns: Record<string, number> = {
  "#": 52,
  Artwork: 54,
  Title: 302,
  Artist: 214,
  Album: 235,
  Genre: 150,
  Duration: 100,
  Added: 140,
  Track: 75,
  Catalog: 140,
  "Library ID": 195,
  Playlists: 265,
};
async function cropCover(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error("Choose a JPEG, PNG or WebP up to 12 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 900;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#141416";
    ctx.fillRect(0, 0, 900, 900);
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      900,
      900,
    );
    const data = canvas.toDataURL("image/jpeg", 0.87).split(",")[1];
    if (!data || data.length > 1400000)
      throw Error("Image too large after compression");
    return data;
  } finally {
    bitmap.close();
  }
}
const Cover = React.memo(function Cover({
  custom,
  name,
  image,
  size = 48,
}: {
  name: string;
  image?: Uint8Array;
  custom?: string;
  size?: number;
}) {
  const url = useMemo(
    () =>
      image
        ? URL.createObjectURL(
            new Blob([new Uint8Array(image)], { type: pngImage(image) ? "image/png" : "image/jpeg" }),
          )
        : "",
    [image],
  );
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const hue = Array.from(name).reduce(
    (a, c) => (a * 31 + c.charCodeAt(0)) % 360,
    270,
  );
  return (
    <span
      className="cover"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.32,
        backgroundColor: "hsl(" + hue + " 44% 40%)",
      }}
    >
      {custom ? (
        <img src={"data:image/jpeg;base64," + custom} alt={name + " cover"} />
      ) : url ? (
        <img
          src={url}
          alt=""
          onError={(e) => (e.currentTarget.style.display = "none")}
        />
      ) : (
        name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0])
          .join("")
          .toUpperCase()
      )}
    </span>
  );
});
function BackupPreview({sources,state,rows}:{sources:Source[];state:Source["initial"];rows:Source["rows"]}) {
  const [uid,U]=useState(""),[list,L]=useState(""),[query,Q]=useState(""),[limit,N]=useState(100);
  const source=sources.find(s=>s.uid===uid)??sources[0];
    const working=uid==="working-copy";
    const lists=working?live(state):(source?.initial.lists??[]);
  const matches=lists.filter(l=>l.name.toLowerCase().includes(query.toLowerCase()));
    const selected=matches.find(l=>l.id===list)??matches[0];
  if(!source)return null;
  return <details className="note" style={{display:"block",padding:16,textAlign:"start"}}>
    <summary>Live backup preview · Read only</summary>
      <p>Browse any imported backup or the current working copy. This preview is read only.</p>
      <select aria-label="Preview backup" value={working?"working-copy":source.uid} onChange={e=>{U(e.target.value);L("");Q("");N(100)}}>
        <option value="working-copy">Current working copy</option>
      {sources.map(s=><option key={s.uid} value={s.uid}>{s.name}</option>)}
    </select>
    <input aria-label="Search preview playlists" placeholder="Search playlists" value={query} onChange={e=>Q(e.target.value)}/>
    <div style={{display:"flex",gap:16,marginTop:12}}>
      <select size={Math.min(12,Math.max(2,matches.length))} aria-label="Preview playlist" value={selected?.id??""} onChange={e=>{L(e.target.value);N(100)}}>
        {matches.map(l=><option key={l.id} value={l.id}>{l.name} · {l.keys.length}</option>)}
      </select>
      <div style={{flex:1,minWidth:0,maxHeight:380,overflow:"auto"}}>
        <b>{selected?.name}</b>
          {selected?.keys.slice(0,limit).map((k,i)=><div key={i}>{i+1}. {(working?rows:source.rows)[k]?.attributes.name} · {(working?rows:source.rows)[k]?.attributes.artistName}</div>)}
        {selected && selected.keys.length>limit && <button onClick={()=>N(limit+100)}>Show more</button>}
      </div>
    </div>
  </details>;
}
function Logo() {
  return (
    <div className="logo">
      <i>
        <AudioLines size={23} />
      </i>
      MusicSync
    </div>
  );
}
function Landing({ open }: { open: () => void }) {
  return (
    <div className="landing">
      <InstallBanner />
      <div className="mast">
        <Logo />
        <span>
          <CloudOff /> Local workspace
        </span>
      </div>
      <section>
        <div className="intro">
          <div className="eyebrow">Library Studio</div>
          <h1>
            Your music,
            <br />
            <span>in order.</span>
          </h1>
          <p>
            Explore your Hezel backups, compare playlists and organize your
            collection. Your files stay on your machine.
          </p>
          <button className="primary" onClick={open}>
            <Upload />
            Import backup
          </button>
          <small>Or drop a .hezel, .zip or .studio file here</small>
        </div>
        <RecordStack />
      </section>
      <footer>
        <ShieldCheck /> No Apple Music connection <span>·</span> Original files
        stay untouched
      </footer>
    </div>
  );
}
function App() {
  const [db, D] = useState<Library>(),
    [busy, B] = useState("Opening workspace…"),
    [error, E] = useState(""),
    [status, S] = useState(""),
    [dark, T] = useState(() => localStorage.theme === "dark");
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b1f33" : "#eaf6fa");
  }, [dark]);
  const [server, mode] = useState(false),
    version = useRef(0),
    skip = useRef(false);
  async function loadServer(remote?: { revision: number; files: Obj[] }) {
    await serial.current;
    const info = remote || await api("status?brief=1");
    if (!info.revision) throw Error("Import a backup first");
    B("Loading library…");
    const data = await workspace((done, total) => B("Loading library… " + done + " / " + total));
    version.current = data.revision;
    skip.current = true;
    mode(true);
    D({ sources: data.sources, p: data.p });
    S("Server · " + data.revision);
  }
  useEffect(() => {
    if (!server || !status.startsWith("Server")) return;
    const id = setInterval(async () => {
      try {
        const info = await api("status?brief=1");
        if (info.revision > version.current) S("New results · refresh");
      } catch {}
    }, 6000);
    return () => clearInterval(id);
  }, [server, status]);
  const input = useRef<HTMLInputElement>(null),
    last = useRef<Source[]>([]),
    serial = useRef(Promise.resolve());
  useEffect(() => {
    (async () => {
      try {
        const remote = await api("status?brief=1").catch(() => null);
        if (remote?.revision && location.hash !== "#browser" && localStorage.archivedSession === "yes") {
          await loadServer(remote);
          return;
        }
        const a = await get("session");
        if (a) {
          const sources: Source[] = await Promise.all(
            a.ids.map(async (id: string) => {
              const f = await get("file:" + id);
              if (!f) throw Error("Missing saved backup");
              const r = await job("open", { ...f, uid: id });
              return r.sources[0];
            }),
          );
          validate(a.p, sources);
          if (remote && localStorage.archivedSession !== "yes") {
            try {
              await api("archive", await job("bundle", { sources, p: a.p }));
              localStorage.archivedSession = "yes";
            } catch {
              E(
                "Browser snapshot not archived. Your browser copy is unchanged.",
              );
            }
          }
          if (
            remote?.revision &&
            location.hash !== "#browser" &&
            localStorage.archivedSession === "yes"
          )
            await loadServer();
          else D({ sources, p: a.p });
        } else if (remote?.revision && location.hash !== "#browser")
          await loadServer(remote);
      } catch (e) {
        E(String(e));
      } finally {
        B("");
      }
    })();
  }, []);
  useEffect(() => {
    if (!db) return;
    if (server) {
      if (skip.current) {
        skip.current = false;
        return;
      }
      let current = true;
      S("Saving…");
      serial.current = serial.current
        .then(async () => {
          const r = await api("project", {
            revision: version.current,
            p: db.p,
          });
          version.current = r.revision;
          if (current) S("Server · " + r.revision);
        })
        .catch((e) => {
          S("Unsaved");
          E(String(e) + " Export .studio to keep unsaved edits.");
        });
      return () => {
        current = false;
      };
    }
    let active = true;
    S("Saving…");
    serial.current = serial.current
      .then(async () => {
        const updates: [string, unknown][] = [
          ["session", { ids: db.sources.map((s) => s.uid), p: db.p }],
        ];
        for (const s of db.sources)
          if (!last.current.includes(s))
            updates.push(["file:" + s.uid, { name: s.name, bytes: s.bytes }]);
        await setMany(updates);
        last.current = db.sources;
        if (active) S("Saved locally");
      })
      .catch((e) => {
        S("Unsaved");
        E("Local save failed. Export a workspace now. " + e);
      });
    return () => {
      active = false;
    };
  }, [db]);
  async function run(label: string, fn: () => Promise<void>) {
    B(label);
    try {
      await fn();
    } catch (e) {
      E(String(e));
    } finally {
      B("");
    }
  }
  function ingest(files: File[]) {
    if (!files.length || busy) return;
    return run("Reading and validating…", async () => {
      let next = db;
      const connected = await api("status").catch(() => null);
      for (const f of files) {
        if (f.size > 256 * 1024 * 1024) throw Error("File exceeds 256 MiB");
        const { sources, p } = await job("open", {
          bytes: new Uint8Array(await f.arrayBuffer()),
          name: f.name,
          uid: uid(),
        });
        if (p && connected && server) {
          if (!confirm("Open this workspace on the server? The current revision will be retained.")) return;
          const info = await api("status?brief=1");
          await api("workspace/restore?revision=" + info.revision, new Uint8Array(await f.arrayBuffer()));
          await loadServer();
          next = undefined;
          continue;
        }
        if (!p && connected && location.hash !== "#browser") {
          const { uid: id } = await api(
            "file?name=" + encodeURIComponent(f.name),
            new Uint8Array(await f.arrayBuffer()),
          );
          if (server || (!next && location.hash !== "#browser")) {
            await loadServer();
            next = undefined;
            continue;
          }
        }
        if (p) {
          if (
            next &&
            !confirm(
              "Replace this workspace? Export your current workspace first to keep its edits.",
            )
          )
            return;
          next = { sources, p };
        } else {
          const s = sources[0];
          next = next
            ? { sources: [...next.sources, s], p: { ...next.p, ref: s.uid } }
            : { sources, p: start(s) };
        }
      }
      if (next) D(next);
    });
  }
  const open = () => input.current?.click();
  async function clear() {
    if (server) {
      location.hash = "browser";
      location.reload();
      return;
    }
    if (
      !confirm(
        "Clear all local backups and edits from this browser? Download your workspace first.",
      )
    )
      return;
    await run("Clearing…", async () => {
      await serial.current;
      await delMany(
        (await dbKeys()).filter(
          (k) => k === "session" || String(k).startsWith("file:"),
        ),
      );
      last.current = [];
      D(undefined);
    });
  }
  return (
    <div
      className={dark ? "app dark" : "app"}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length)
          ingest(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        hidden
        ref={input}
        multiple
        type="file"
        accept=".zip,.hezel,.studio"
        onChange={(e) => {
          ingest(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      {db ? (
        <Studio
          key={db.p.base + server}
          server={server}
          reload={() => run("Refreshing…", loadServer)}
          {...db}
          update={(p) => D({ ...db, p })}
          ingest={ingest}
          {...{ status, open, run, clear }}
          theme={() => {
            localStorage.theme = dark ? "light" : "dark";
            T(!dark);
          }}
          dark={dark}
        />
      ) : busy.startsWith("Opening workspace") || busy.startsWith("Loading library") ? (
        <div className="opening" role="status" aria-live="polite">
          <Logo />
          <div className="opening-body">
            <AudioLines />
            <h1>Opening your library</h1>
            <p>{busy}</p>
            <progress />
          </div>
        </div>
      ) : (
        <Landing open={open} />
      )}
      {busy && db && (
        <div className="overlay">
          <div className="box">
            <progress />
            {busy}
          </div>
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => E("")}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
type Props = Library & {
  server: boolean;
  reload: () => void;
  update: (p: Project) => void;
  open: () => void;
  status: string;
  dark: boolean;
  theme: () => void;
  run: (s: string, f: () => Promise<void>) => void;
  clear: () => void;
  ingest: (files: File[]) => Promise<void> | undefined;
};

function Studio({
  server,
  reload,
  sources,
  p,
  update,
  status,
  open,
  run,
  clear,
  ingest,
  dark,
  theme,
}: Props) {
  const exports = useExportReady();
  const base = sources.find((s) => s.uid === p.base)!,
    ref = sources.find((s) => s.uid === p.ref)!,
    state = p.history[p.cursor].state;
  const rows: Source["rows"] = useMemo(
    () => Object.assign({}, ...sources.map((s) => s.rows)),
    [sources],
  );
  const lists = useMemo(() => live(state), [state]),
    lib = useMemo(() => library(base, state, rows), [base, state, rows]);
  const [path, P] = useState([
      location.hash === "#covers" ? "Playlist covers" : location.hash === "#curator" ? "Curator" : location.hash === "#accounts" ? "Account manager" : location.hash === "#files" ? "File manager" : "Overview",
    ]),
    [pos, N] = useState(0),
    pl = lists.find((l) => l.id === path[pos]),
    view =
      pl || nav.some(([v]) => v === path[pos]) || path[pos] === "Search"
        ? path[pos]
        : "Overview";
  const [side, H] = useState(innerWidth > 760),
    [width, W] = useState(256),
    [filter, F] = useState(""),
    [closed, C] = useState<string[]>([]);
  useEffect(() => {
    const mobile = matchMedia("(max-width: 760px)");
    const onChange = () => H(!mobile.matches);
    mobile.addEventListener("change", onChange);
    return () => mobile.removeEventListener("change", onChange);
  }, []);
  const [modal, M] = useState(""),
    [probeId, setProbeId] = useState(""),
    [selection, A] = useState<number[]>([]),
    [targets, Y] = useState<string[]>([]),
    [focus, I] = useState(""),
    [query, Q] = useState(""),
    [filters, K] = useState<Record<string, string>>({}),
    [group, G] = useState(""),
    [dup, U] = useState("ID");
  const [sort, O] = useState(""),
    [desc, R] = useState(false),
    [cols, V] = useState(["#", "Artwork", "Title", "Artist", "Album", "Added"]),
    [sizes, Z] = useState(columns);
  const [menu, J] = useState<number[]>([]),
    [chosen, L] = useState<string[]>([]),
    [pair, B] = useState(""),
    [searchDest, SD] = useState("");
  const drag = useRef<number[]>([]),
    dragList = useRef(""),
    anchor = useRef(0),
    scroll = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null);
  const q = useDeferredValue(query.toLowerCase().trim());
  const diffs = useMemo(
    () => compare(ref.initial.lists, lists, rows),
    [ref, lists, rows],
  );
  const missing = useMemo(
    () => minus(ref.songs, base.songs, rows),
    [ref, base, rows],
  );
  const added = useMemo(
    () => minus(base.songs, ref.songs, rows),
    [ref, base, rows],
  );
  const groupBy: Record<string, string> = {
    Albums: "Album",
    Artists: "Artist",
    Genres: "Genre",
  };
  function val(k: string, c: string, i = 0): string | number {
    const { id, attributes: a } = rows[k];
    switch (c) {
      case "#":
        return i + 1;
      case "Title":
        return a.name;
      case "Artist":
        return a.artistName || "";
      case "Album":
        return a.albumName || "";
      case "Genre":
        return a.genreNames?.join(", ") || a.genre || "";
      case "Duration":
        return a.durationInMillis || 0;
      case "Added":
        return a.libraryAddedDate ?? 0;
      case "Track":
        return a.trackNumber || "";
      case "Catalog":
        return a.catalogID || "";
      case "Library ID":
        return id;
      case "Playlists":
        return lib.members.get(id)?.join(", ") || "";
      default:
        return "";
    }
  }
  const groups = useMemo(() => {
    const m = new Map<string, number>();
    if (groupBy[view])
      for (const k of base.songs) {
        const name = String(val(k, groupBy[view]) || "Unknown");
        m.set(name, (m.get(name) || 0) + 1);
      }
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [base, view]);
  const source = useMemo(() => {
    if (pl) return pl.keys;
    switch (view) {
      case "Music Videos":
        return base.videos;
      case "Playlist Only":
        return lib.extra;
      case "Without Playlists":
        return base.songs.filter((k) => !lib.members.has(rows[k].id));
      case "Recently Added":
        return base.songs
          .filter((k) => val(k, "Added"))
          .sort((a, b) => Number(val(b, "Added")) - Number(val(a, "Added")));
      case "Missing Tracks":
        return missing;
      case "Duplicates":
        return duplicateGroups(lib.all, rows, dup)
          .flat()
          .map((i) => lib.all[i]);
      case "Search":
        return [...lib.all, ...base.videos];
      default:
        return group
          ? base.songs.filter(
              (k) => (val(k, groupBy[view]) || "Unknown") === group,
            )
          : base.songs;
    }
  }, [pl, view, group, base, lib, dup, missing]);
  const indices = useMemo(() => {
    let a = source.map((_, i) => i);
    const rules = Object.entries(filters).filter(([, s]) => s);
    if (q || rules.length)
      a = a.filter(
        (i) =>
          (!q ||
            ["Title", "Artist", "Album", "Catalog", "Library ID", "Genre"].some(
              (c) => String(val(source[i], c)).toLowerCase().includes(q),
            )) &&
          rules.every(([c, s]) =>
            String(val(source[i], c)).toLowerCase().includes(s.toLowerCase()),
          ),
      );
    if (sort)
      a.sort((i, j) => {
        const x = val(source[i], sort, i),
          y = val(source[j], sort, j);
        return (
          (desc ? -1 : 1) *
          (typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y)))
        );
      });
    return a;
  }, [source, q, filters, sort, desc]);
  const table =
    ![
      "Overview",
      "Playlists",
      "Playlist covers",
      "Curator",
      "Compare Backups",
      "Trash",
      "Change History",
      "File manager",
      "Account manager",
    ].includes(view) &&
    (!groupBy[view] || !!group);
  const virtual = useVirtualizer({
    count: indices.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 54,
    overscan: 9,
    enabled: table,
  });
  const selected = useMemo(() => new Set(selection), [selection]);
  const selectedKeys = selection.map((i) => source[i]).filter(Boolean);
  const title = pl?.name || group || view;
  const total = useMemo(
    () => source.reduce((a, k) => a + Number(val(k, "Duration")), 0),
    [source],
  );
  const changes = useMemo(
    () => compare(base.initial.lists, lists, rows),
    [base, lists, rows],
  );
  const repeat = useMemo(
    () =>
      pl ? duplicateGroups(pl.keys, rows, "ID").flatMap((g) => g.slice(1)) : [],
    [pl],
  );
  function reset() {
    A([]);
    Q("");
    K({});
    O("");
    G("");
    J([]);
    M("");
    L([]);
    anchor.current = 0;
    scroll.current?.scrollTo(0, 0);
  }
  function go(v: string) {
    reset();
    P([...path.slice(0, pos + 1), v]);
    N(pos + 1);
    if (innerWidth <= 760) H(false);
  }
  function change(label: string, next: State) {
    if (
      server &&
      state.lists.some(
        (l) =>
          base.raw[l.id]?.playlistType?.external &&
          JSON.stringify(l) !==
            JSON.stringify(next.lists.find((n) => n.id === l.id)),
      )
    ) {
      alert("External playlists are read-only");
      return;
    }
    update(commit(p, label, next));
    A([]);
    M("");
    J([]);
  }
  function replace(l: List, label: string) {
    change(label + " · " + l.name, {
      ...state,
      lists: state.lists.map((x) => (x.id === l.id ? l : x)),
    });
  }
  function edit(l: List) {
    const name = prompt("Playlist name", l.name)?.trim();
    if (!name) return;
    const desc = prompt("Description", l.desc);
    if (desc != null) replace({ ...l, name, desc }, "Edited");
  }
  function create(
    keys: string[] = [],
    name = "New playlist",
    split = false,
    description = "",
  ) {
    const n = prompt("Playlist name", name)?.trim();
    if (!n) return;
    const l = {
      name: n,
      id: "local:" + uid(),
      desc: description,
      source: p.base,
      keys,
    };
    const prev = state.lists.map((x) =>
      split && pl === x
        ? { ...x, keys: x.keys.filter((_, i) => !selected.has(i)) }
        : x,
    );
    change(
      (split ? "Split " + pl?.name + " into " : "Created ") +
        n +
        " · " +
        keys.length +
        " tracks",
      { ...state, lists: [...prev, l] },
    );
    go(l.id);
  }
  function remove(which: number[]) {
    if (
      pl &&
      confirm(
        "Remove " +
          which.length +
          " occurrences from " +
          pl.name +
          "? Library tracks will stay.",
      )
    ) {
      const set = new Set(which);
      replace(
        { ...pl, keys: pl.keys.filter((_, i) => !set.has(i)) },
        "Removed " + which.length,
      );
    }
  }
  function send(dest: string[], move = false, idx = selection) {
    try {
      const next = transfer(
        state,
        view,
        idx,
        idx.map((i) => source[i]),
        dest,
        move,
      );
      change(
        (move ? "Moved " : "Copied ") +
          idx.length +
          " from " +
          title +
          " to " +
          lists
            .filter((l) => dest.includes(l.id))
            .map((l) => l.name)
            .join(", "),
        next,
      );
    } catch (e) {
      alert(String(e));
    }
  }
  function undo(by: number) {
    const cursor = p.cursor + by;
    if (p.history[cursor]) {
      update({
        ...p,
        cursor,
        log: [
          ...p.log,
          new Date().toISOString() +
            (by < 0 ? " Undo " : " Redo ") +
            p.history[by < 0 ? p.cursor : cursor].label,
        ],
      });
      reset();
      if (pl && !live(p.history[cursor].state).some((l) => l.id === view))
        go("Overview");
    }
  }
  function dialog(v: string) {
    M(v);
    J([]);
    Y([]);
    SD("");
    L([]);
  }
  function toggle(a: string[], v: string) {
    return a.includes(v) ? a.filter((x) => x !== v) : [...a, v];
  }
  function resize(e: React.PointerEvent, n: number, cb: (v: number) => void) {
    e.preventDefault();
    const start = e.clientX;
    const move = (a: PointerEvent) => cb(n + a.clientX - start);
    window.addEventListener("pointermove", move);
    window.addEventListener(
      "pointerup",
      () => window.removeEventListener("pointermove", move),
      { once: true },
    );
  }
  function select(n: number, multi: boolean, range: boolean) {
    const i = indices[n];
    if (range)
      A(
        indices.slice(
          Math.min(anchor.current, n),
          Math.max(anchor.current, n) + 1,
        ),
      );
    else {
      anchor.current = n;
      A(
        multi
          ? selected.has(i)
            ? selection.filter((x) => x !== i)
            : [...selection, i]
          : [i],
      );
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        M("");
        J([]);
        A([]);
        return;
      }
      if (
        modal ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName)
      )
        return;
      if (e.ctrlKey || e.metaKey) {
        switch (e.key.toLowerCase()) {
          case "z":
            e.preventDefault();
            undo(e.shiftKey ? 1 : -1);
            break;
          case "a":
            if (table) {
              e.preventDefault();
              A(indices);
            }
            break;
          case "f":
            e.preventDefault();
            search.current?.focus();
            break;
        }
      } else if (table && indices.length) {
        if (["ArrowDown", "ArrowUp"].includes(e.key)) {
          e.preventDefault();
          const n = Math.min(
            indices.length - 1,
            Math.max(
              0,
              indices.indexOf(selection.at(-1) ?? -1) +
                (e.key === "ArrowDown" ? 1 : -1),
            ),
          );
          select(n, false, e.shiftKey);
          virtual.scrollToIndex(n);
        }
        if (e.key === "Delete" && selection.length) remove(selection);
        if (e.key === "Enter" && selectedKeys.length) {
          I(selectedKeys[0]);
          dialog("Track details");
        }
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    A([]);
    anchor.current = 0;
  }, [q, filters, sort, desc, group, dup]);
  const actions = (
    <>
      <button onClick={() => dialog("Copy to playlists")}>
        Copy to playlists
      </button>
      {pl && (
        <button onClick={() => dialog("Move to playlist")}>
          Move to playlist
        </button>
      )}
      <button onClick={() => create(selectedKeys)}>New from selection</button>
      {pl && (
        <button onClick={() => create(selectedKeys, "Split playlist", true)}>
          Split out
        </button>
      )}
      <button
        onClick={() => {
          I(selectedKeys[0]);
          dialog("Track details");
        }}
      >
        Inspect
      </button>
      <button
        onClick={() =>
          !navigator.clipboard
            ? alert("Clipboard requires HTTPS")
            : navigator.clipboard
                .writeText(
                  selectedKeys
                    .map((k) => val(k, "Title") + " — " + val(k, "Artist"))
                    .join("\n"),
                )
                .catch(() => alert("Clipboard requires HTTPS"))
        }
      >
        Copy text
      </button>
      {pl && (
        <button className="red" onClick={() => remove(selection)}>
          Remove
        </button>
      )}
    </>
  );
  function dropList(id: string, folder?: string) {
    if (dragList.current) {
      const i = state.lists.findIndex((l) => l.id === dragList.current),
        to = state.lists.findIndex((l) => l.id === id);
      if (i < 0) return;
      const arr = state.lists.map((l, j) => (j === i ? { ...l, folder } : l));
      change("Organized " + arr[i].name, {
        ...state,
        lists: to < 0 ? arr : reorder(arr, [i], to),
      });
    } else if (drag.current.length && id) send([id], false, drag.current);
  }
  function playlistLink(l: List) {
    return (
      <button
        key={l.id}
        title={l.name}
        className={pl === l ? "active" : ""}
        onClick={() => go(l.id)}
        draggable
        onDragStart={() => (dragList.current = l.id)}
        onDragEnd={() => (dragList.current = "")}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          dropList(l.id, l.folder);
        }}
      >
        <ListMusic />
        <span dir="auto">{l.name}</span>
        <small>{l.keys.length}</small>
      </button>
    );
  }
  const filtered = lists.filter((l) =>
    l.name.toLowerCase().includes(filter.toLowerCase()),
  );
  const grid = cols.map((c) => sizes[c] + "px").join(" ");
  const image = (name: string) =>
    Object.hasOwn(base.images, name.normalize())
      ? base.images[name.normalize()]
      : undefined;
  const cover = (l: List, size: number) => (
    <Cover
      name={l.name}
      size={size}
      custom={l.coverId ? p.covers?.[l.coverId] : undefined}
      image={image(l.id) ?? image(l.name)}
    />
  );
  const coverInput = useRef<HTMLInputElement>(null);
  const packInput = useRef<HTMLInputElement>(null);
  const [pack, setPack] = useState<CoverItem[]>([]);
  const [coverQuery, setCoverQuery] = useState("");
  const [selectedCovers,selectCovers]=useState(new Set<string>());
  async function previewPack(file: File) {
    try {
      if (file.size > 64 * 1024 * 1024) throw Error("Cover pack exceeds 64 MiB");
      const items = readCoverPack(new Uint8Array(await file.arrayBuffer()));
      setPack(items);
      M("Preview cover pack");
    } catch (e) { alert(String(e)); }
  }
  const editableCover =
    pl &&
    (pl.id.startsWith("local:") || !!base.raw[pl.id]?.playlistType?.personal);
  const latestProject = useRef(p);
  latestProject.current = p;
  async function chooseCover(file: File) {
    if (!pl || !editableCover) return;
    try {
      const data = await cropCover(file);
      if (latestProject.current !== p)
        throw Error("Workspace changed. Please select the cover again.");
      const coverId = crypto.randomUUID();
      const next = commit(p, "Cover · " + pl.name, {
        ...state,
        lists: state.lists.map((l) => (l.id === pl.id ? { ...l, coverId } : l)),
      });
      update({ ...next, covers: { ...p.covers, [coverId]: data } });
      M("");
    } catch (e) {
      alert(String(e));
    }
  }
  const reference = (
    <select
      title="Original backup"
      value={p.ref}
      onChange={(e) => {
        update({ ...p, ref: e.target.value });
        A([]);
        B("");
      }}
    >
      {sources.map((s, i) => (
        <option value={s.uid} key={s.uid}>
          {i + 1} · {date(s.data.backupDate)} · {s.name}
        </option>
      ))}
    </select>
  );

  function restore(old: List[], mode: string) {
    const ids = new Set(old.map((l) => l.id));
    const next = state.lists.filter((l) => !ids.has(l.id));
    for (const l of old) {
      const existing = lists.find((x) => x.id === l.id),
        i = state.lists.findIndex((x) => x.id === l.id);
      let result: List = { ...l, folder: existing?.folder };
      if (existing && mode === "Merge")
        result = {
          ...existing,
          keys: existing.keys.concat(minus(l.keys, existing.keys, rows)),
        };
      if (existing && mode === "Order") {
        const queues = new Map<string, string[]>();
        existing.keys.forEach((k) => {
          const id = rows[k].id;
          if (!queues.has(id)) queues.set(id, []);
          queues.get(id)!.push(k);
        });
        const matched = l.keys
          .map((k) => queues.get(rows[k].id)?.shift())
          .filter(Boolean) as string[];
        const extra = minus(existing.keys, l.keys, rows);
        result = { ...existing, keys: matched.concat(extra) };
      }
      if (i < 0) next.push(result);
      else next.splice(i, 0, result);
    }
    if (
      confirm(
        mode +
          " in working copy?\\n".replace("\\n", "\n") +
          old
            .map(
              (l) =>
                l.name +
                " · " +
                (lists.find((x) => x.id === l.id)?.keys.length || 0) +
                " → " +
                next.find((x) => x.id === l.id)!.keys.length,
            )
            .join("\n"),
      )
    ) {
      change(mode + " · " + old.map((l) => l.name).join(", "), {
        ...state,
        lists: next,
      });
      L([]);
      B("");
    }
  }
  const diff = diffs.find((d) => d.id === pair);
  const report = (d: typeof diffs) =>
    d.map((x) => ({
      id: x.id,
      before: x.left?.name,
      after: x.right?.name,
      changes: x.changes,
      removed: x.removed.map((k) => rows[k]),
      added: x.added.map((k) => rows[k]),
      oldOrder: x.left?.keys.map((k) => rows[k].id),
      newOrder: x.right?.keys.map((k) => rows[k].id),
    }));
  const listData = (l: List) => ({
    id: l.id,
    name: l.name,
    description: l.desc,
    folder: l.folder,
    tracks: l.keys.map((k) => rows[k]),
  });
  const trackLine = (k: string, i: number) => (
    <div className="line" key={i}>
      <small>{i + 1}</small>
      <span dir="auto">
        {val(k, "Title")} · {val(k, "Artist")}
      </span>
    </div>
  );
  const options = (
    <div className="playlist-controls">
      <button onClick={() => create()}>
        <Plus />
        New playlist
      </button>
      <button onClick={() => dialog("Merge playlists")}>Merge playlists</button>
    </div>
  );
  async function exportArtifact(name: string, format: string, bytes: Uint8Array, share = false) {
    const url = exports.present(name, bytes, share, undefined, server);
    if (server) void storeExport(name, format, bytes)
      .then(({ id }) => exports.stored(url, "/download/" + id))
      .catch(() => exports.stored(url, undefined, "Outbox unavailable. You can still download this file."));
  }
  return (
    <div className="studio flex h-full" onClick={() => menu.length && J([])}>
      {side && <button className="nav-scrim" aria-label="Close navigation" onClick={() => H(false)} />}
      {side && (
        <aside style={{ width }}>
          <Logo />
          <button className="close-nav" onClick={() => H(false)}><X /> Close menu</button>
          <div className="tree">
            {nav.map(([name, Icon], i) => (
              <div key={name}>
                {(i === 0 || name === "Songs" || name === "Duplicates") && <h4>{i === 0 ? "Navigate" : name === "Songs" ? "Library" : "Manage"}</h4>}
                <button
                  className={view === name ? "active" : ""}
                  onClick={() => go(name)}
                >
                  <Icon />
                  {name}
                  {name === "Songs" && <small>{fmt(base.songs.length)}</small>}
                </button>
              </div>
            ))}
            <h4
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dropList("")}
            >
              Playlists{" "}
              <button
                title="New folder"
                onClick={() => {
                  const folder = prompt("Folder name")?.trim();
                  if (folder && !state.folders.includes(folder))
                    change("New folder · " + folder, {
                      ...state,
                      folders: [...state.folders, folder],
                    });
                }}
              >
                <FolderPlus />
              </button>
              <button title="New playlist" onClick={() => create()}>
                <Plus />
              </button>
            </h4>
            <input
              placeholder="Find a playlist"
              value={filter}
              onChange={(e) => F(e.target.value)}
            />
            {state.folders.map((f) => (
              <div key={f}>
                <div className="flex">
                  <button
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => dropList("", f)}
                    onClick={() => C(toggle(closed, f))}
                  >
                    {closed.includes(f) ? <Folder /> : <FolderOpen />}
                    <span>{f}</span>
                  </button>
                  <button
                    title="Edit folder"
                    onClick={() => {
                      const name = prompt(
                        "Rename folder or leave blank to ungroup playlists",
                        f,
                      )?.trim();
                      if (
                        name === undefined ||
                        name === f ||
                        state.folders.includes(name)
                      )
                        return;
                      if (
                        !name &&
                        !confirm("Remove folder and keep its playlists?")
                      )
                        return;
                      change("Changed folder " + f, {
                        folders: state.folders
                          .map((x) => (x === f ? name : x))
                          .filter(Boolean),
                        lists: state.lists.map((l) =>
                          l.folder === f
                            ? { ...l, folder: name || undefined }
                            : l,
                        ),
                      });
                    }}
                  >
                    <Pencil />
                  </button>
                </div>
                {(!closed.includes(f) || filter) && (
                  <div className="indent">
                    {filtered.filter((l) => l.folder === f).map(playlistLink)}
                  </div>
                )}
              </div>
            ))}
            {filtered.filter((l) => !l.folder).map(playlistLink)}
            <div
              className="drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dropList("")}
            >
              Drop outside folders
            </div>
          </div>
          <div className="local">
            <InstallApp />
            {location.protocol === "https:" && <button onClick={() => go("Account manager")}><ShieldCheck /> Account</button>}
            <button onClick={() => dialog("Workspace settings")}>
              <HardDrive />
              <span>
                {date(base.data.backupDate)}
                <small>{status}</small>
              </span>
              <Settings2 />
            </button>
            <button onClick={open}>
              <Plus />
              Import backup
            </button>
          </div>
          <b
            className="resize"
            onPointerDown={(e) =>
              resize(e, width, (n) => W(Math.min(460, Math.max(190, n))))
            }
          />
        </aside>
      )}
      <main>
        <header>
          <button title="Sidebar" onClick={() => H(!side)}>
            <PanelLeft />
          </button>
          <button
            disabled={!pos}
            title="Back"
            onClick={() => {
              reset();
              N(pos - 1);
            }}
          >
            <ChevronLeft />
          </button>
          <button
            disabled={pos === path.length - 1}
            title="Forward"
            onClick={() => {
              reset();
              N(pos + 1);
            }}
          >
            <ChevronRight />
          </button>
          <label className="search">
            <Search />
            <input
              ref={search}
              aria-label="Search library" placeholder="Search library"
              value={view === "Search" ? query : ""}
              onChange={(e) => {
                if (view !== "Search") go("Search");
                Q(e.target.value);
              }}
            />
          </label>
          <button title="Undo" disabled={!p.cursor} onClick={() => undo(-1)}>
            <Undo2 />
          </button>
          <button
            title="Redo"
            disabled={p.cursor === p.history.length - 1}
            onClick={() => undo(1)}
          >
            <Redo2 />
          </button>
          {location.protocol === "https:" && (
            <button className="header-action" title="Account" onClick={() => go("Account manager")}><CircleUserRound /><span>Account</span></button>
          )}
          {location.protocol === "https:" && (
            <button className="header-action" title="Sign out"
              onClick={async () => {
                if (
                  !confirm(
                    "Sign out of MusicSync? Save any pending edits first.",
                  )
                )
                  return;
                await delMany((await dbKeys()).filter(k => String(k).startsWith("server-source-v1:")));
                const response = await fetch("/logout", { method: "POST" });
                if (response.ok || response.status === 401)
                  location.replace("/");
                else alert("Sign out failed. Please try again.");
              }}
            >
              <LogOut /><span>Sign out</span>
            </button>
          )}
          <button title="Switch theme" onClick={theme}>
            {dark ? <Sun /> : <Moon />}
          </button>
          <button className="primary" onClick={() => dialog("Export")}>
            <Download />
            Export
          </button>
        </header>
        <InstallBanner />
        <div className="heading">
          {pl &&
            (editableCover ? (
              <>
                <input
                  hidden
                  ref={coverInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void chooseCover(file);
                  }}
                />
                <button
                  title="Change cover"
                  aria-label="Change cover"
                  style={{
                    position: "relative",
                    padding: 0,
                    height: 110,
                    overflow: "hidden",
                    flexShrink: 0,
                  }}
                  onClick={() => coverInput.current?.click()}
                >
                  {cover(pl, 110)}
                  <span
                    style={{
                      position: "absolute",
                      bottom: 0,
                      left: 0,
                      right: 0,
                      fontSize: 12,
                      background: "#000a",
                      color: "white",
                      padding: 5,
                    }}
                  >
                    Change cover
                  </span>
                </button>
              </>
            ) : (
              cover(pl, 110)
            ))}
          <div className="grow min-w-0">
            <div className="eyebrow">
              {pl
                ? pl.id.startsWith("local:")
                  ? "Workspace playlist"
                  : "Playlist"
                : group
                  ? view
                  : "MusicSync"}
            </div>
            <h1 dir="auto">{title}</h1>
            {pl?.desc && (
              <p dir="auto" title={pl.desc}>
                {pl.desc}
              </p>
            )}
            {table && (
              <small>
                {fmt(indices.length)}{" "}
                {view === "Music Videos" ? "videos" : "tracks"}
                {total ? " · " + duration(total) + " min" : ""}
                {pl && base.raw[pl.id]?.attributes.lastModifiedDate
                  ? " · Backup modified " +
                    date(base.raw[pl.id].attributes.lastModifiedDate)
                  : ""}
              </small>
            )}
            {view === "Overview" && (
              <small>
                {fmt(base.songs.length)} songs · {lists.length} playlists ·{" "}
                {base.videos.length} videos
              </small>
            )}
          </div>
          {pl ? (
            <>
              <button title="Edit playlist" onClick={() => edit(pl)}>
                <Pencil />
              </button>
              <button
                title="Playlist actions"
                onClick={() => dialog("Playlist actions")}
              >
                <Ellipsis />
              </button>
            </>
          ) : view === "Overview" ? (
            options
          ) : group ? (
            <button
              onClick={() => {
                G("");
                Q("");
              }}
            >
              All {view}
            </button>
          ) : null}
        </div>
        {table ? (
          <>
            <div className="tools">
              {selection.length ? (
                <>
                  <button onClick={() => A([])}>
                    <X />
                    {fmt(selection.length)}
                  </button>
                  {actions}
                </>
              ) : (
                <>
                  {view !== "Search" && (
                    <input
                      placeholder="Find in this view"
                      value={query}
                      onChange={(e) => Q(e.target.value)}
                    />
                  )}
                  {view === "Duplicates" && (
                    <button
                      onClick={() => {
                        if (!cols.includes("Playlists"))
                          V([...cols, "Playlists"]);
                        scroll.current?.scrollTo({ left: 9999 });
                      }}
                    >
                      Show memberships
                    </button>
                  )}
                  {view === "Duplicates" && (
                    <select value={dup} onChange={(e) => U(e.target.value)}>
                      {["ID", "Catalog", "Artist + title", "Versions"].map(
                        (x) => (
                          <option key={x}>{x}</option>
                        ),
                      )}
                    </select>
                  )}
                  {view === "Missing Tracks" && reference}
                  <button
                    title="Columns and filters"
                    onClick={() => dialog("Columns & filters")}
                  >
                    <ListFilter />
                    {Object.values(filters).filter(Boolean).length || "View"}
                  </button>
                  <button onClick={() => A(indices)} disabled={!indices.length}>
                    Select all
                  </button>
                  <button
                    onClick={() => create(indices.map((i) => source[i]))}
                    disabled={!indices.length}
                  >
                    <Plus />
                    From results
                  </button>
                  {sort && (
                    <button onClick={() => O("")}>
                      <X />
                      Clear sort
                    </button>
                  )}
                  {pl && sort && indices.length === source.length && (
                    <button
                      onClick={() => {
                        if (
                          confirm("Save this order to the working playlist?")
                        ) {
                          replace(
                            { ...pl, keys: indices.map((i) => source[i]) },
                            "Sorted",
                          );
                          O("");
                        }
                      }}
                    >
                      Apply order
                    </button>
                  )}
                  {pl && !!repeat.length && (
                    <button
                      onClick={() => {
                        A(repeat);
                        dialog("Review repeats");
                      }}
                    >
                      Review {repeat.length} repeats
                    </button>
                  )}
                </>
              )}
            </div>
            <div className="tracks" ref={scroll}>
              <div style={{ width: "max-content", minWidth: "100%" }}>
                <div
                  className="row labels"
                  style={{ gridTemplateColumns: grid }}
                >
                  {cols.map((c) => (
                    <div key={c}>
                      <button
                        disabled={c === "Artwork"}
                        onClick={() => {
                          O(c);
                          R(c === sort && !desc);
                        }}
                      >
                        {c === "Artwork" ? "" : c}
                        {sort === c && (desc ? <ArrowDown /> : <ArrowUp />)}
                      </button>
                      <b
                        className="resize"
                        onPointerDown={(e) =>
                          resize(e, sizes[c], (n) =>
                            Z({ ...sizes, [c]: Math.max(n, 48) }),
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
                <div
                  style={{
                    height: virtual.getTotalSize(),
                    position: "relative",
                  }}
                >
                  {virtual.getVirtualItems().map((v) => {
                    const i = indices[v.index],
                      k = source[i],
                      album = String(val(k, "Album") || val(k, "Title"));
                    return (
                      <div
                        key={v.index}
                        className={
                          "row track " + (selected.has(i) ? "selected" : "")
                        }
                        style={{
                          gridTemplateColumns: grid,
                          transform: "translateY(" + v.start + "px)",
                        }}
                        draggable
                        onDragStart={(e) => {
                          drag.current = selected.has(i) ? selection : [i];
                          e.dataTransfer.setData(
                            "text/plain",
                            "MusicSync selection",
                          );
                        }}
                        onDragEnd={() => (drag.current = [])}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (pl && drag.current.length) {
                            if (sort || indices.length !== source.length)
                              return alert(
                                "Clear sorting and filters before reordering.",
                              );
                            replace(
                              {
                                ...pl,
                                keys: reorder(
                                  source,
                                  drag.current,
                                  i +
                                    (e.clientY >
                                    e.currentTarget.getBoundingClientRect()
                                      .top +
                                      27
                                      ? 1
                                      : 0),
                                ),
                              },
                              "Reordered",
                            );
                          }
                        }}
                        onClick={(e) =>
                          select(v.index, e.ctrlKey || e.metaKey, e.shiftKey)
                        }
                        onDoubleClick={() => {
                          I(k);
                          dialog("Track details");
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          if (!selected.has(i)) A([i]);
                          J([
                            Math.max(0, Math.min(innerWidth - 220, e.clientX)),
                            Math.max(0, Math.min(innerHeight - 320, e.clientY)),
                          ]);
                        }}
                      >
                        {cols.map((c) => {
                          const value = val(k, c, i);
                          return (
                            <div key={c} title={String(value)} dir="auto">
                              {c === "Artwork" ? (
                                <Cover
                                  name={album}
                                  image={image(album)}
                                  size={36}
                                />
                              ) : c === "Added" ? (
                                value ? (
                                  date(Number(value))
                                ) : (
                                  ""
                                )
                              ) : c === "Duration" ? (
                                duration(Number(value))
                              ) : c === "#" && selected.has(i) ? (
                                <Check />
                              ) : (
                                value
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              {!indices.length && (
                <p className="empty">
                  {view === "Missing Tracks"
                    ? "No missing library IDs against the selected reference. See Compare Backups for playlist changes."
                    : "No tracks in this view."}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="content" key={view}>
            {view === "File manager" && <FileManager open={async files => { await ingest(files); go("Overview"); }} />}
            {view === "Account manager" && <AccountManager />}
            {view === "Curator" && <Curator server={server} reload={reload} />}
            {view === "Playlist covers" && (
              <>
                {server && <Artwork playlists={lists.filter(l=>l.source===base.uid&&(l.id.startsWith('local:')||base.raw[l.id]?.playlistType?.personal))}/>}
                <h2>Workspace covers</h2><p>Live preview of the working copy. Imported originals remain unchanged.</p>
                <input hidden type="file" accept=".zip,application/zip" ref={packInput}
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void previewPack(f); }} />
                <div className="line">
                  <button onClick={() => packInput.current?.click()}><Upload /> Import cover pack</button>
                  <button disabled={!lists.some(l => l.coverId)}
                    onClick={() => save("MusicSync-covers.zip", exportCoverPack(p))}><Download /> Export cover pack</button>
                </div>
                {lists.some(l=>l.coverId&&selectedCovers.has(l.id))&&<button onClick={()=>save("MusicSync-selection.zip",exportCoverPack(p,selectedCovers))}>Download selected covers</button>}
                <input aria-label="Find a playlist" placeholder="Find a playlist" value={coverQuery} onChange={e => setCoverQuery(e.target.value)} />
                <div className="tiles">
                  {lists.filter(l => l.name.toLowerCase().includes(coverQuery.toLowerCase())).map(l => (
                    <div key={l.id}><button onClick={() => go(l.id)}>
                      {cover(l, 148)}<strong dir="auto">{l.name}</strong>
                      <small>{l.coverId ? "Custom cover" : "Original cover"}</small>
                    </button>
                    {l.coverId&&<div><label><input type="checkbox" checked={selectedCovers.has(l.id)} onChange={e=>{const next=new Set(selectedCovers);if(e.target.checked)next.add(l.id);else next.delete(l.id);selectCovers(next)}}/> Select </label>
                    <button onClick={()=>save(coverName(l.name)+".jpg",Uint8Array.from(atob(p.covers![l.coverId!]),c=>c.charCodeAt(0)))}>Download JPG</button></div>}</div>
                  ))}
                </div>
              </>
            )}
            {(view === "Overview" || view === "Playlists") && (
              <>
                {view === "Overview" && (
                <Spotlight mode={server ? "research" : "compare"} onOpen={() => go(server ? "Curator" : "Compare Backups")} />
                )}
                <h2>All playlists</h2>
                <div className="tiles">
                  {lists.map((l) => (
                    <button key={l.id} onClick={() => go(l.id)}>
                      {cover(l, 148)}
                      <strong dir="auto">{l.name}</strong>
                      <small>
                        {l.keys.length} tracks{l.folder ? " · " + l.folder : ""}
                      </small>
                    </button>
                  ))}
                </div>
              </>
            )}
            {groupBy[view] && (
              <>
                <input
                  placeholder={"Find " + view}
                  value={query}
                  onChange={(e) => Q(e.target.value)}
                />
                <div className="tiles">
                  {groups
                    .filter(([n]) => n.toLowerCase().includes(q))
                    .map(([n, count]) => (
                      <button
                        key={n}
                        onClick={() => {
                          G(n);
                          Q("");
                        }}
                      >
                        <Cover name={n} size={100} image={image(n)} />
                        <strong dir="auto">{n}</strong>
                        <small>{count} songs</small>
                      </button>
                    ))}
                </div>
              </>
            )}
            {view === "Trash" && (
              <>
                {state.lists
                  .filter((l) => l.deleted)
                  .map((l) => (
                    <div className="line" key={l.id}>
                      <span>
                        {l.name} · {l.keys.length}
                      </span>
                      <button
                        onClick={() =>
                          replace({ ...l, deleted: false }, "Recovered")
                        }
                      >
                        Recover
                      </button>
                    </div>
                  ))}
                {!state.lists.some((l) => l.deleted) && "Trash is empty."}
              </>
            )}
            {view === "Change History" && (
              <>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      const label = prompt("Snapshot name");
                      if (label)
                        update({
                          ...p,
                          marks: [...p.marks, entry(label, state)],
                        });
                    }}
                  >
                    Save snapshot
                  </button>
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          "Reset the working copy to the imported backup?",
                        )
                      )
                        change("Reset", base.initial);
                    }}
                  >
                    Reset to original
                  </button>
                </div>
                {p.marks.map((x, i) => (
                  <div className="line" key={i}>
                    <span>{x.label}</span>
                    <button
                      onClick={() => {
                        if (confirm("Restore snapshot?"))
                          change("Restored " + x.label, x.state);
                      }}
                    >
                      Restore
                    </button>
                  </div>
                ))}
                <h2>Timeline</h2>
                {p.history
                  .map((x, i) => (
                    <div key={i} className="line">
                      <small>{new Date(x.date).toLocaleString()}</small>
                      <span>{x.label}</span>
                      {i === p.cursor ? (
                        <Check />
                      ) : (
                        <button
                          onClick={() => {
                            if (confirm("Jump to this revision?"))
                              undo(i - p.cursor);
                          }}
                        >
                          View revision
                        </button>
                      )}
                    </div>
                  ))
                  .reverse()}
              </>
            )}

            {view === "Compare Backups" && (
              <>
                  <BackupPreview sources={sources} state={state} rows={rows} />
                <div className="compare">
                  <div>Original reference{reference}</div>
                  <div>
                    Working copy
                    <select
                      value={p.base}
                      onChange={(e) => {
                        const s = sources.find(
                          (x) => x.uid === e.target.value,
                        )!;
                        if (
                          confirm(
                            "Start a new working copy from this file? Export the current edits first. This resets history and snapshots.",
                          )
                        )
                          update({ ...start(s), ref: p.ref });
                      }}
                    >
                      {sources.map((s, i) => (
                        <option value={s.uid} key={s.uid}>
                          {i + 1} · {date(s.data.backupDate)} · {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="line">
                  <button onClick={open}>
                    <Plus />
                    Import backup
                  </button>
                  <span>
                    {missing.length} missing · {added.length} added library
                    songs · {diffs.length} playlist changes
                  </span>
                  <button
                    disabled={!chosen.length}
                    onClick={() =>
                      restore(
                        ref.initial.lists.filter((l) => chosen.includes(l.id)),
                        "Restore",
                      )
                    }
                  >
                    Restore selected
                  </button>
                </div>
                {ref === base && (
                  <p>
                    Comparing the untouched import to your edits. Import another
                    backup to compare dates.
                  </p>
                )}
                {diffs.map((d) => (
                  <div className="line" key={d.id}>
                    {d.left && (
                      <input
                        type="checkbox"
                        checked={chosen.includes(d.id)}
                        onChange={() => L(toggle(chosen, d.id))}
                      />
                    )}
                    <span>
                      {d.left?.name}
                      {d.right &&
                        d.right.name !== d.left?.name &&
                        " → " +
                          d.right?.name?.toString()?.replace(/^$/, "Untitled")}
                    </span>
                    <small>
                      {d.changes.join(", ")} · −{d.removed.length} +
                      {d.added.length}
                    </small>
                    <button
                      onClick={() => {
                        B(d.id);
                        dialog("Review changes");
                      }}
                    >
                      Review
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
        <footer>
          <ShieldCheck />
          {status.startsWith("New results") ? (
            <button onClick={reload}>Load updates</button>
          ) : server ? (
            "MusicSync server"
          ) : (
            "Browser"
          )}{" "}
          <span>·</span>
          {status}
          <span className="ml-auto" />
          {changes.length} changed playlists
        </footer>
      </main>
      <nav className="mobile-nav" aria-label="Main navigation">
        <button className={view === "Overview" ? "active" : ""} onClick={() => go("Overview")}><LayoutGrid />Home</button>
        <button className={view === "Playlists" || !!pl ? "active" : ""} onClick={() => go("Playlists")}><ListMusic />Playlists</button>
        {server&&<button className={view === "Curator"?"active":""} onClick={()=>go("Curator")}><AudioLines/>Curator</button>}
        <button className={view === "Playlist covers" ? "active" : ""} onClick={() => go("Playlist covers")}><Disc3 />Covers</button>
        <button onClick={() => H(true)}><PanelLeft />Menu</button>
      </nav>
      {menu.length > 0 && (
        <div className="menu" style={{ left: menu[0], top: menu[1] }}>
          {actions}
        </div>
      )}
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) M("");
          }}
        >
          <div
            className={"box " + (["Review changes", "Preview cover pack"].includes(modal) ? "wide" : "")}
            role="dialog" aria-modal="true" aria-label={modal}
            onKeyDown={e=>{
              if(e.key==="Escape"){e.stopPropagation();M("");return}
              if(e.key!=="Tab")return
              const els=Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select,textarea,summary,a[href]")).filter(el=>el.getClientRects().length)
              const first=els[0],last=els.at(-1)
              if(first&&last&&e.target===(e.shiftKey?first:last)){e.preventDefault();(e.shiftKey?last:first).focus()}
            }}
          >
            <div className="line">
              <h2>{modal}</h2>
              <button autoFocus aria-label="Close" title="Close" onClick={() => M("")}>
                <X />
              </button>
            </div>
            {modal === "Preview cover pack" && (
              <>
                <p>{pack.length} covers. Applying creates one undoable change. Playlist tracks and original backups stay unchanged.</p>
                <div className="tiles">
                  {pack.map(item => (
                    <div key={item.id}>
                      <img style={{ width: 120, aspectRatio: "1" }} src={"data:image/jpeg;base64," + item.jpeg} alt={item.name} />
                      <strong>{item.name}</strong>
                    </div>
                  ))}
                </div>
                <button className="primary" onClick={() => {
                  try {
                    const next = applyCoverPack(p, sources, pack, () => crypto.randomUUID());
                    if (next !== p) update(next);
                    setPack([]); M("");
                  } catch (e) { alert(String(e)); }
                }}>Apply covers to working copy</button>
              </>
            )}
            {modal === "Workspace settings" && (
              <>
                <p>
                  {base.name} · Hezel {base.version}
                </p>
                <p>
                  Drag playlists to folders or above another playlist. Drop
                  tracks on a playlist to copy. Use Ctrl or Shift to select
                  multiple rows.
                </p>
                <button onClick={theme}>Change theme</button>
                <button onClick={clear}>
                  {server ? "Open browser workspace" : "Clear local data"}
                </button>
              </>
            )}
            {modal === "Playlist actions" && pl && (
              <>
                <p>XML exports contain track metadata and order. Music on Mac or iTunes can import matching tracks already in the library. Windows Apple Music support is unverified.</p>
                <button onClick={() => run("Exporting playlist…", () =>
                  exportArtifact(pl.name + ".xml", "xml", encodeText(playlistXML(pl, rows))))}>
                  <Download /> Export playlist XML
                </button>
                <button onClick={() => run("Preparing playlist…", () =>
                  exportArtifact(pl.name + ".xml", "xml", encodeText(playlistXML(pl, rows)), true))}>
                  Share playlist XML
                </button>
                {editableCover && (
                  <button onClick={() => coverInput.current?.click()}>
                    Change cover
                  </button>
                )}
                {editableCover && pl.coverId && (
                  <button
                    onClick={() => {
                      const original = { ...pl };
                      delete original.coverId;
                      replace(original, "Restored original cover");
                    }}
                  >
                    Restore original cover
                  </button>
                )}
                <button
                  onClick={() => {
                    change("Moved playlist to end · " + pl.name, {
                      ...state,
                      lists: [...state.lists.filter((l) => l !== pl), pl],
                    });
                  }}
                >
                  Move to end
                </button>
                <button
                  onClick={() =>
                    create(pl.keys, pl.name + " copy", false, pl.desc)
                  }
                >
                  Duplicate
                </button>
                {options}
                <button onClick={() => save(pl.name + ".json", listData(pl))}>
                  Download playlist JSON
                </button>
                <button
                  className="red"
                  onClick={() => {
                    if (confirm("Move playlist to trash?")) {
                      replace({ ...pl, deleted: true }, "Trashed");
                      go("Overview");
                    }
                  }}
                >
                  Move to trash
                </button>
              </>
            )}
            {modal === "Review repeats" && (
              <>
                <p>Repeated library IDs only. First occurrences stay.</p>
                {selectedKeys.map(trackLine)}
                <button onClick={() => remove(selection)}>
                  Remove these occurrences
                </button>
              </>
            )}
            {modal === "Track details" && rows[focus] && (
              <>
                <h3>{val(focus, "Title")}</h3>
                <p>
                  {val(focus, "Artist")} · {val(focus, "Album")}
                </p>
                <p>Playlists · {val(focus, "Playlists") || "None"}</p>
                <pre>{json(rows[focus])}</pre>
              </>
            )}
            {modal === "Columns & filters" && (
              <>
                {Object.keys(columns).map((c) => (
                  <div className="line" key={c}>
                    <input
                      type="checkbox"
                      checked={cols.includes(c)}
                      disabled={c === "Title"}
                      onChange={() =>
                        V(
                          Object.keys(columns).filter((n) =>
                            toggle(cols, c).includes(n),
                          ),
                        )
                      }
                    />
                    <span>{c}</span>
                    {!["Artwork", "#"].includes(c) && (
                      <input
                        placeholder="Contains…"
                        value={filters[c] || ""}
                        onChange={(e) => K({ ...filters, [c]: e.target.value })}
                      />
                    )}
                  </div>
                ))}
                <button onClick={() => K({})}>Clear filters</button>
                <button className="primary" onClick={() => M("")}>
                  Done
                </button>
              </>
            )}
            {[
              "Move to playlist",
              "Copy to playlists",
              "Merge playlists",
            ].includes(modal) && (
              <>
                <input
                  placeholder="Find destination"
                  value={searchDest}
                  onChange={(e) => SD(e.target.value)}
                />
                <button
                  disabled={
                    targets.length < (modal.startsWith("Merge") ? 2 : 1)
                  }
                  className="primary"
                  onClick={() =>
                    modal.startsWith("Merge")
                      ? create(
                          targets.flatMap(
                            (id) => lists.find((l) => l.id === id)!.keys,
                          ),
                          "Merged playlist",
                        )
                      : send(targets, modal.startsWith("Move"))
                  }
                >
                  {modal} ({targets.length})
                </button>
                {lists
                  .filter(
                    (l) =>
                      (!modal.startsWith("Move") || l !== pl) &&
                      l.name.toLowerCase().includes(searchDest.toLowerCase()),
                  )
                  .map((l) => (
                    <label className="line" key={l.id}>
                      <input
                        type="checkbox"
                        checked={targets.includes(l.id)}
                        onChange={() => Y(toggle(targets, l.id))}
                      />
                      <span>{l.name}</span>
                      <small>{l.keys.length}</small>
                    </label>
                  ))}
              </>
            )}
            {modal === "Review changes" && diff && (
              <>
                <div className="compare">
                  {[diff.left, diff.right].map((l, i) => (
                    <div key={i}>
                      <h3>
                        {i ? "Working copy" : "Reference"} ·{" "}
                        {l?.name || "Missing"}
                      </h3>
                      <p>{l?.desc}</p>
                      <div className="snapshot">{l?.keys.map(trackLine)}</div>
                    </div>
                  ))}
                </div>
                {diff.left && (
                  <>
                    {!diff.right &&
                      lists.some((l) => l.name === diff.left!.name) && (
                        <p>
                          Same name with a different ID. Review before restoring
                          a separate playlist.
                        </p>
                      )}
                    <button onClick={() => restore([diff.left!], "Restore")}>
                      Restore entire playlist
                    </button>
                    {diff.right && (
                      <>
                        <button onClick={() => restore([diff.left!], "Merge")}>
                          Append missing occurrences
                        </button>
                        <button onClick={() => restore([diff.left!], "Order")}>
                          Restore order · extras last
                        </button>
                        <h3>Missing occurrences</h3>
                        {diff.removed.map((k, i) => (
                          <label className="line" key={i}>
                            <input
                              type="checkbox"
                              checked={chosen.includes(String(i))}
                              onChange={() => L(toggle(chosen, String(i)))}
                            />
                            {val(k, "Title")} · {val(k, "Artist")}
                          </label>
                        ))}
                        <button
                          disabled={!chosen.length}
                          onClick={() => {
                            if (confirm("Append selected missing tracks?"))
                              replace(
                                {
                                  ...diff.right!,
                                  keys: diff.right!.keys.concat(
                                    diff.removed.filter((_, i) =>
                                      chosen.includes(String(i)),
                                    ),
                                  ),
                                },
                                "Restored selected tracks",
                              );
                          }}
                        >
                          Append selected
                        </button>
                      </>
                    )}
                  </>
                )}
                <h3>Added occurrences</h3>
                {diff.added.map(trackLine)}
              </>
            )}
            {modal === "Export" && (
              <>
                <p>
                  {fmt(base.songs.length)} → {fmt(base.songs.length)} library
                  songs · {base.initial.lists.length} → {lists.length} playlists
                </p>
                <p>
                  +{changes.filter((d) => !d.left).length} new · −
                  {changes.filter((d) => !d.right).length} removed ·{" "}
                  {
                    changes.filter((d) => d.changes.includes("Reordered"))
                      .length
                  }{" "}
                  reordered
                </p>
                <p>
                  Memberships +{changes.reduce((a, d) => a + d.added.length, 0)}{" "}
                  / −{changes.reduce((a, d) => a + d.removed.length, 0)} ·{" "}
                  {lib.extra.length} distinct playlist-only IDs retained ·{" "}
                  {lists.flatMap((l) => l.keys).filter((k) => !rows[k]).length}{" "}
                  unresolved
                </p>
                <details>
                  <summary>Inspect playlist changes</summary>
                  {changes.map((d) => (
                    <p key={d.id}>
                      {d.left?.name || d.right?.name} · {d.changes.join(", ")} −
                      {d.removed.length} +{d.added.length}
                    </p>
                  ))}
                </details>
                <button
                  className="primary"
                  onClick={() =>
                    run("Verifying workspace…", async () =>
                      exportArtifact("MusicSync.studio", "studio", await job("bundle", { p, sources })))
                  }
                >
                  <Download />
                  Editable workspace · .studio
                </button>
                <button onClick={() => run("Preparing workspace…", async () =>
                  exportArtifact("MusicSync.studio", "studio", await job("bundle", { p, sources }), true))}>
                  Share workspace · .studio
                </button>
                <section className="ms-export-section">
                  <h3>Hezel copy</h3>
                  <p>Keeps existing personal playlist names and IDs so Hezel can match their tracks. External playlists stay unchanged. New playlists receive their own ID. Hezel restore behavior still needs a small check.</p>
                  <button className="primary" onClick={() => run("Preparing Hezel copy…", async () =>
                    exportArtifact("MusicSync-Hezel-Copy-" + new Date().toISOString().slice(0, 10) + "-" +
                      crypto.randomUUID().slice(0, 8) + ".hezel", "hezel", await job("hezel-copy", { p, sources })))}>
                    <Download /> Export Hezel copy · experimental
                  </button>
                  <details className="ms-export-section">
                    <summary>Test with one playlist first</summary>
                    <p>Exports one selected playlist for checking in Hezel. Existing playlist names and IDs stay intact. The library songs remain in the archive. Restore only the selected playlist when testing.</p>
                    <label className="ms-probe-label">Test playlist
                      <select value={lists.some(l => l.id === probeId) ? probeId : (lists[0]?.id ?? "")}
                        onChange={e => setProbeId(e.target.value)}>
                        {lists.map(l => <option key={l.id} value={l.id}>{l.name} · {l.keys.length} tracks</option>)}
                      </select>
                    </label>
                    <button disabled={!lists.length} onClick={() => {
                      const onlyId = lists.find(l => l.id === probeId)?.id ?? lists[0]?.id;
                      if (onlyId) run("Preparing test copy…", async () =>
                        exportArtifact("MusicSync-Hezel-Test-" + crypto.randomUUID().slice(0, 8) + ".hezel",
                          "hezel", await job("hezel-copy", { p, sources, onlyId })));
                    }}><Download /> Export one-playlist test</button>
                  </details>
                </section>
                <details className="ms-export-section">
                <summary>Original backups · unchanged</summary>
                {sources.map((s, i) => (
                  <div className="ms-export-original" key={s.uid}>
                    <button onClick={() => run("Exporting original…", () => exportArtifact(s.name, "hezel", s.bytes))}>
                      Original {i + 1} · {s.name}
                    </button>
                    <button title="Share original backup" onClick={() => run("Preparing backup…", () =>
                      exportArtifact(s.name, "hezel", s.bytes, true))}>Share</button>
                  </div>
                ))}
                </details>
                <details className="ms-export-section">
                <summary>Reports and files</summary>
                <h3>Reports</h3>
                {Object.keys(p.covers ?? {}).length > 0 && (
                  <button onClick={() => save("MusicSync-covers.zip", exportCoverPack(p))}>Playlist cover pack · .zip</button>
                )}
                <button
                  onClick={() =>
                    save(
                      "songs.csv",
                      csv([
                        [
                          "Title",
                          "Artist",
                          "Album",
                          "Library ID",
                          "Catalog",
                          "Added",
                        ],
                        ...base.songs.map((k) =>
                          [
                            "Title",
                            "Artist",
                            "Album",
                            "Library ID",
                            "Catalog",
                            "Added",
                          ].map((c) => val(k, c)),
                        ),
                      ]),
                    )
                  }
                >
                  All songs CSV
                </button>
                <button
                  onClick={() =>
                    save("library.json", {
                      songs: base.data.songs,
                      musicVideos: base.data.musicVideos,
                      playlists: lists.map(listData),
                    })
                  }
                >
                  Library JSON
                </button>
                <button
                  onClick={() =>
                    save(
                      "memberships.csv",
                      csv([
                        [
                          "Playlist",
                          "Position",
                          "Title",
                          "Artist",
                          "Album",
                          "ID",
                          "Catalog",
                        ],
                        ...lists.flatMap((l) =>
                          l.keys.map((k, i) => [
                            l.name,
                            i + 1,
                            ...[
                              "Title",
                              "Artist",
                              "Album",
                              "Library ID",
                              "Catalog",
                            ].map((c) => val(k, c)),
                          ]),
                        ),
                      ]),
                    )
                  }
                >
                  Playlist memberships CSV
                </button>
                <button
                  onClick={() =>
                    save("comparison.json", {
                      reference: ref.name,
                      current: base.name,
                      missing: missing.map((k) => rows[k]),
                      added: added.map((k) => rows[k]),
                      playlists: report(diffs),
                    })
                  }
                >
                  Comparison JSON
                </button>
                <button
                  onClick={() =>
                    save("changes.json", {
                      history: p.log,
                      changes: report(changes),
                    })
                  }
                >
                  Change report
                </button>
                {table && (
                  <button
                    onClick={() =>
                      save(
                        title + ".csv",
                        csv([
                          Object.keys(columns),
                          ...indices.map((i) =>
                            Object.keys(columns).map((c) =>
                              val(source[i], c, i),
                            ),
                          ),
                        ]),
                      )
                    }
                  >
                    Current view CSV
                  </button>
                )}
                {pl && (
                  <>
                    <button
                      onClick={() => save(pl.name + ".json", listData(pl))}
                    >
                      Playlist JSON
                    </button>
                    <button
                      disabled={
                        !pl.keys.length || !pl.keys.every((k) => m3u(rows[k]))
                      }
                      onClick={() =>
                        save(
                          pl.name + ".m3u8",
                          "#EXTM3U\n" +
                            pl.keys.map((k) => m3u(rows[k])).join("\n"),
                        )
                      }
                    >
                      M3U8 · requires media paths for every track
                    </button>
                  </>
                )}
                </details>
                <details className="ms-export-section">
                <summary>Legacy Hezel export</summary>
                <h3>Experimental · unverified Hezel archive</h3>
                <p>
                  Hezel acceptance is unknown. Original hash and snapshot fields
                  are unchanged. Folders and history are workspace-only. New and
                  external playlists require .studio. Do not rely on this
                  archive for recovery.
                </p>
                <button
                  disabled={lists.some(
                    (l) =>
                      l.id.startsWith("local:") ||
                      !Object.hasOwn(base.raw, l.id),
                  )}
                  onClick={() => {
                    if (
                      confirm(
                        "Experimental only. This file may fail in Hezel. Continue?",
                      )
                    )
                      run("Reopening archive…", async () =>
                        exportArtifact("UNVERIFIED.hezel", "hezel", await job("experimental", { p, sources })),
                      );
                  }}
                >
                  Download experimental .hezel
                </button>
                <button disabled={lists.some(l => l.id.startsWith("local:") || !Object.hasOwn(base.raw, l.id))}
                  onClick={() => {
                    if (confirm("This Hezel archive is unverified. Share it anyway?"))
                      run("Preparing archive…", async () =>
                        exportArtifact("UNVERIFIED.hezel", "hezel", await job("experimental", { p, sources }), true));
                  }}>
                  Share experimental .hezel
                </button>
                </details>
              </>
            )}
          </div>
        </div>
      )}
      {exports.dialog}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1"))
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js").catch(() => {}); });
