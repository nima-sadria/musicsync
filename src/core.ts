import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
export type Obj = Record<string, any>;
export type Track = { id: string; attributes: Obj; type: string };
export type List = {
  id: string;
  name: string;
  desc: string;
  source: string;
  keys: string[];
  folder?: string;
  coverId?: string;
  deleted?: boolean;
};
export type State = { lists: List[]; folders: string[] };
export type Source = {
  uid: string;
  name: string;
  bytes: Uint8Array;
  data: Obj;
  rows: Record<string, Track>;
  raw: Record<string, Obj>;
  songs: string[];
  videos: string[];
  initial: State;
  images: Record<string, Uint8Array>;
  version: string;
};
export type Entry = { label: string; date: string; state: State };
export type Project = {
  base: string;
  ref: string;
  history: Entry[];
  cursor: number;
  marks: Entry[];
  log: string[];
  curator?: Obj[];
  covers?: Record<string, string>;
};
export const entry = (label: string, state: State): Entry => ({
  label,
  state,
  date: new Date().toISOString(),
});
export const start = (s: Source): Project => ({
  base: s.uid,
  ref: s.uid,
  history: [entry("Imported " + s.name, s.initial)],
  cursor: 0,
  marks: [],
  log: [],
});
export function commit(p: Project, label: string, state: State) {
  const e = entry(label, state);
  return {
    ...p,
    history: [...p.history.slice(0, p.cursor + 1), e],
    cursor: p.cursor + 1,
    log: [...p.log, e.date + " " + label],
  };
}
export function unpack(bytes: Uint8Array) {
  let size = 0,
    n = 0;
  if (bytes.length > 256 * 1024 * 1024) throw Error("Archive exceeds 256 MiB");
  const seen = new Set<string>();
  return unzipSync(bytes, {
    filter: (f) => {
      if (
        ++n > 30000 ||
        (size += f.originalSize) > 512 * 1024 * 1024 ||
        f.originalSize > 256 * 1024 * 1024
      )
        throw Error("Archive expands beyond safety limits");
      if (
        /(^\/|\\|(^|\/)\.\.(\/|$)|:|^(__proto__|constructor|prototype)$)/.test(
          f.name,
        ) ||
        seen.has(f.name)
      )
        throw Error("Unsafe or duplicate path");
      seen.add(f.name);
      return true;
    },
  });
}
export function load(bytes: Uint8Array, name: string, uid: string): Source {
  return loadFiles(unpack(bytes), bytes, name, uid);
}
function loadFiles(files: Record<string, Uint8Array>, bytes: Uint8Array, name: string, uid: string): Source {
  const read = (n: string) => {
    if (!files[n]) throw Error("Missing " + n);
    return JSON.parse(strFromU8(files[n]));
  };
  const data = read("backup.json"),
    m = read("manifest.json"),
    preview = read("preview.json");
  if (m.formatVersion !== 1)
    throw Error("Unsupported Hezel format " + m.formatVersion);
  if (!Array.isArray(preview.playlistOrder) ||
      !preview.playlistOrder.every((v: unknown) => typeof v === "string") ||
      !Array.isArray(data.playlists))
    throw Error("Invalid playlist structure");
  const rows: Source["rows"] = {},
    raw: Source["raw"] = Object.create(null),
    images: Source["images"] = Object.create(null);
  let i = 0;
  function index(items: Track[]) {
    if (!Array.isArray(items)) throw Error("Missing track array");
    return items.map((t) => {
      if (typeof t?.id !== "string" || typeof t.attributes?.name !== "string")
        throw Error("Invalid track");
      const k = uid + ":" + i++;
      rows[k] = t;
      return k;
    });
  }
  const songs = index(data.songs),
    videos = index(data.musicVideos);
  const lists: List[] = data.playlists.map((p: Obj) => {
    if (
      typeof p.id !== "string" ||
      !p.id ||
      Object.hasOwn(raw, p.id) ||
      typeof p.attributes?.name !== "string" ||
      p.id === "__proto__"
    )
      throw Error("Invalid or duplicate playlist ID");
    raw[p.id] = p;
    return {
      id: p.id,
      name: p.attributes.name,
      desc: p.attributes.description ?? "",
      source: uid,
      keys: index(p.relationships?.tracks?.data),
    };
  });
  for (const [n, v] of Object.entries(files))
    if (/^artworks\/.*\.jpe?g$/i.test(n))
      images[
        n
          .slice(9)
          .replace(/(#[0-9a-f]{6}){0,2}\.jpe?g$/i, "")
          .normalize()
      ] = v;
  return {
    uid,
    name,
    bytes,
    data,
    raw,
    rows,
    songs,
    videos,
    initial: { lists, folders: [] },
    images,
    version: m.appVersion,
  };
}
export const live = (s: State) => s.lists.filter((l) => !l.deleted);
export function transfer(
  s: State,
  from: string,
  indices: number[],
  keys: string[],
  targets: string[],
  move: boolean,
): State {
  const dest = new Set(targets),
    idx = new Set(indices),
    src = live(s).find((l) => l.id === from);
  if (
    !keys.length ||
    !dest.size ||
    live(s).filter((l) => dest.has(l.id)).length !== dest.size
  )
    throw Error("Select a valid destination");
  if (
    move &&
    (!src ||
      dest.has(from) ||
      idx.size !== keys.length ||
      indices.some((i, n) => src.keys[i] !== keys[n]))
  )
    throw Error("Invalid move");
  const lists = s.lists.map((l) =>
    dest.has(l.id) ? { ...l, keys: l.keys.concat(keys) } : l,
  );
  if (
    lists.some(
      (l) =>
        dest.has(l.id) &&
        l.keys.slice(-keys.length).some((k, i) => k !== keys[i]),
    )
  )
    throw Error("Copy failed");
  return {
    ...s,
    lists: move
      ? lists.map((l) =>
          l.id === from
            ? { ...l, keys: l.keys.filter((_, i) => !idx.has(i)) }
            : l,
        )
      : lists,
  };
}
export function reorder<T>(arr: T[], indices: number[], before: number) {
  const set = new Set(indices),
    out = arr.filter((_, i) => !set.has(i));
  const pos = before - indices.filter((i) => i < before).length;
  return [
    ...out.slice(0, pos),
    ...arr.filter((_, i) => set.has(i)),
    ...out.slice(pos),
  ];
}
export function matchKeys(a: string[], b: string[], rows: Source["rows"]) {
  const map = new Map<string, string>();
  const seen = new Set(a.map((k) => rows[k].id)),
    shared = new Set(b.map((k) => rows[k].id).filter((id) => seen.has(id)));
  for (const k of [...a, ...b]) {
    const r = rows[k],
      c = r.attributes.catalogID || r.attributes.playParams?.catalogId;
    if (c && !shared.has(r.id)) map.set(r.id, "catalog:" + c);
  }
  return (k: string) => map.get(rows[k].id) ?? "library:" + rows[k].id;
}
export function minus(a: string[], b: string[], rows: Source["rows"]) {
  const counts = new Map<string, number>(),
    identity = matchKeys(a, b, rows);
  for (const k of b) {
    const id = identity(k);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  return a.filter((k) => {
    const id = identity(k),
      n = counts.get(id) || 0;
    if (!n) return true;
    counts.set(id, n - 1);
    return false;
  });
}
export function compare(a: List[], b: List[], rows: Source["rows"]) {
  const old = new Map(a.map((l) => [l.id, l])),
    now = new Map(b.map((l) => [l.id, l]));
  return [...new Set([...old.keys(), ...now.keys()])]
    .map((id) => {
      const left = old.get(id),
        right = now.get(id),
        x = left?.keys ?? [],
        y = right?.keys ?? [];
      const removed = minus(x, y, rows),
        added = minus(y, x, rows);
      const identity = matchKeys(x, y, rows);
      const common = (u: string[], v: string[]) =>
        minus(u, v, rows).map(identity);
      const changes: string[] = [];
      if (!left) changes.push("New");
      else if (!right) changes.push("Missing");
      else {
        if (left.name !== right.name) changes.push("Renamed");
        if (left.desc !== right.desc) changes.push("Description");
        if (left.coverId !== right.coverId) changes.push("Cover");
        if (
          JSON.stringify(common(x, removed)) !==
          JSON.stringify(common(y, added))
        )
          changes.push("Reordered");
        if (removed.length || added.length) changes.push("Tracks");
      }
      return { id, left, right, removed, added, changes };
    })
    .filter((x) => x.changes.length);
}
export function library(s: Source, state: State, rows: Source["rows"]) {
  const members = new Map<string, string[]>(),
    seen = new Set([...s.songs, ...s.videos].map((k) => rows[k].id)),
    extra: string[] = [];
  for (const l of live(state))
    for (const k of l.keys) {
      const id = rows[k].id;
      if (!seen.has(id)) {
        extra.push(k);
        seen.add(id);
      }
      const names = members.get(id) ?? [];
      if (names.at(-1) !== l.name) names.push(l.name);
      members.set(id, names);
    }
  return { members, extra, all: s.songs.concat(extra) };
}
export function duplicateGroups(
  keys: string[],
  rows: Source["rows"],
  mode: string,
) {
  const groups = new Map<string, number[]>();
  const norm = (x: string) =>
    x
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}]/gu, "");
  keys.forEach((k, i) => {
    const { id, attributes: a } = rows[k];
    const title =
      mode === "Versions"
        ? a.name.replace(/\s*[(\[].*?[)\]]|\s+[-–].*$/g, "")
        : a.name;
    const tag =
      mode === "Catalog"
        ? a.catalogID
        : mode === "ID"
          ? id
          : norm(a.artistName || "") + "|" + norm(title);
    if (!tag) return;
    if (!groups.has(tag)) groups.set(tag, []);
    groups.get(tag)!.push(i);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}
export function validate(p: Project, sources: Source[]) {
  for (const [id, jpeg] of Object.entries(p.covers ?? {})) {
    if (
      !/^[a-f0-9-]{36}$/.test(id) ||
      typeof jpeg !== "string" ||
      jpeg.length > 1400000 ||
      !jpeg.startsWith("/9j/") ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg) ||
      jpeg.length % 4
    )
      throw Error("Invalid JPEG cover");
  }
  const rows = Object.assign({}, ...sources.map((s) => s.rows));
  if (
    new Set(sources.map((s) => s.uid)).size !== sources.length ||
    sources.some(
      (s) => typeof s.uid !== "string" || !s.uid || s.uid.includes(":"),
    )
  )
    throw Error("Invalid backup identifiers");
  if (
    ![p.base, p.ref].every((id) => sources.some((s) => s.uid === id)) ||
    !p.history[p.cursor] ||
    !Array.isArray(p.log)
  )
    throw Error("Invalid workspace");
  for (const { state } of [...p.history, ...p.marks]) {
    if (
      !Array.isArray(state.folders) ||
      new Set(state.lists.map((l) => l.id)).size !== state.lists.length
    )
      throw Error("Invalid playlist list");
    for (const l of state.lists)
      if (
        typeof l.name !== "string" ||
        typeof l.desc !== "string" ||
        (l.coverId !== undefined &&
          !Object.hasOwn(p.covers ?? {}, l.coverId)) ||
        !sources.some(
          (s) =>
            s.uid === l.source &&
            (l.id.startsWith("local:") || Object.hasOwn(s.raw, l.id)),
        ) ||
        l.keys.some((k) => !Object.hasOwn(rows, k))
      )
        throw Error("Unresolved playlist references");
  }
}
export function bundle(p: Project, sources: Source[]) {
  validate(p, sources);
  const meta = {
    format: 1,
    p,
    sources: sources.map(({ uid, name }) => ({ uid, name })),
  };
  const zip: Record<string, Uint8Array> = {
    "workspace.json": strToU8(JSON.stringify(meta)),
  };
  sources.forEach((s, i) => (zip[i + ".hezel"] = s.bytes));
  const result = zipSync(zip, { level: 3 });
  const back = unpack(result);
  for (const [name, bytes] of Object.entries(zip))
    if (
      back[name]?.length !== bytes.length ||
      bytes.some((b, i) => b !== back[name][i])
    )
      throw Error("Invalid workspace export");
  return result;
}
export function reopen(bytes: Uint8Array) {
  const files = unpack(bytes),
    meta = JSON.parse(strFromU8(files["workspace.json"]));
  if (meta.format !== 1 || !Array.isArray(meta.sources))
    throw Error("Unsupported workspace");
  const sources: Source[] = meta.sources.map(
    ({ uid, name }: Source, i: number) => load(files[i + ".hezel"], name, uid),
  );
  const p: Project = meta.p;
  validate(p, sources);
  return { sources, p };
}
// Hezel 1.10.4 stores PNG thumbnails even in entries ending in .jpg.
export function pngImage(bytes: Uint8Array) {
  return bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
}
async function thumbnail(bytes: Uint8Array, model: Uint8Array) {
  const header = new DataView(model.buffer, model.byteOffset, model.byteLength);
  const width = header.getUint32(16), height = header.getUint32(20);
  if (!width || !height || width > 4096 || height > 4096)
    throw Error("Unsupported preview dimensions");
  if (typeof process !== "undefined" && process.versions?.node) {
    const moduleName = "sharp";
    const { default: sharp } = await import(/* @vite-ignore */ moduleName);
    return new Uint8Array(await sharp(bytes).resize(width,height,{fit:"fill"}).png().toBuffer());
  }
  const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], {type:"image/jpeg"}));
  try {
    const canvas = new OffscreenCanvas(width,height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Cannot create a playlist thumbnail in this browser");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image,0,0,width,height);
    const blob = await canvas.convertToBlob({type:"image/png"});
    return new Uint8Array(await blob.arrayBuffer());
  } finally { image.close(); }
}

// The archive identity is independent of the Apple Music playlist identities.
// Both exports use this writer so they retain the same metadata and cover paths.
function prepareHezel(p: Project, sources: Source[], fresh: boolean, onlyId?: string) {
  validate(p, sources);
  const byUid = new Map(sources.map(s => [s.uid, s]));
  const base = byUid.get(p.base)!;
  const lists = live(p.history[p.cursor].state).filter(l => onlyId === undefined || l.id === onlyId);
  if (onlyId !== undefined && lists.length !== 1) throw Error("Test playlist not found");

  const files: Record<string, Uint8Array> = unpack(base.bytes);
  const preview = JSON.parse(strFromU8(files["preview.json"]));
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  const track = (key: string) => byUid.get(key.slice(0, key.indexOf(":")))!.rows[key];
  const originalOrder: string[] = preview.playlistOrder;
  const refs = new Map(originalOrder.map(v => [v.split("#")[0], v]));
  const nonPlaylistArt = new Set<string>([...(preview.songOrder ?? []), ...(preview.videoOrder ?? [])]);
  const artPaths = new Map<string, string[]>();
  for (const path of Object.keys(files)) {
    if (!/^artworks\/[^/]+\.jpe?g$/i.test(path)) continue;
    const stem = path.slice(9).replace(/\.jpe?g$/i, "");
    if (nonPlaylistArt.has(stem)) continue;
    const id = stem.replace(/(#[a-f0-9]{6}){0,2}$/i, "");
    if (Object.hasOwn(base.raw, id)) artPaths.set(id, [...(artPaths.get(id) ?? []), path]);
  }

  const taken = new Set(sources.flatMap(s => Object.keys(s.raw)));
  const template = (base.data.playlists as Obj[]).find(x => x.playlistType?.personal);
  const persistent = new Set((base.data.playlists as Obj[]).map(x => x.attributes.playParams?.musicKit_persistentID));
  function newPersonal(l: List): Obj {
    if (!template) throw Error("No personal playlist template. Save new playlists in a .studio workspace.");
    let id: string;
    do {
      const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
      id = "p." + Array.from(crypto.getRandomValues(new Uint8Array(14)), b => alphabet[b % alphabet.length]).join("");
    } while (taken.has(id));
    taken.add(id);
    // Do not inherit another playlist's artwork URL, play history or collaboration data.
    const attributes: Obj = { name: l.name };
    const params = template.attributes.playParams;
    if (params) {
      const play = { ...params, id, musicKit_libraryID: id };
      if (params.musicKit_persistentID != null) {
        let value: string;
        do {
          value = String(10000000 + crypto.getRandomValues(new Uint32Array(1))[0] % 90000000);
        } while (persistent.has(value));
        persistent.add(value);
        play.musicKit_persistentID = value;
      }
      attributes.playParams = play;
    }
    if ("isChart" in template.attributes) attributes.isChart = false;
    if ("hasCollaboration" in template.attributes) attributes.hasCollaboration = false;
    const now = Date.now() / 1000 - 978307200;
    for (const key of ["libraryAddedDate", "lastModifiedDate"])
      if (typeof template.attributes[key] === "number") attributes[key] = now;
    return { id, type: template.type, attributes, playlistType: { personal: {} },
      relationships: { tracks: { data: [] } } };
  }

  const stems = new Map<string, string>();
  const changedImages = new Set<string>();
  // Capture the original bytes before the first custom cover replaces that path.
  const defaultImage = files[artPaths.values().next().value?.[0] ?? ""];
  const thumbnails: {path: string; model: Uint8Array; coverId: string}[] = [];
  const playlists = lists.map((l): Obj => {
    const source = byUid.get(l.source)!;
    const local = l.id.startsWith("local:");
    if (!fresh && (local || !Object.hasOwn(base.raw, l.id)))
      throw Error("New or imported playlists require a .studio workspace or Hezel copy");
    const original = local ? newPersonal(l) : source.raw[l.id];
    const id: string = original.id;
    const attributes = { ...original.attributes, name: l.name };
    if (l.desc !== (original.attributes.description ?? "")) attributes.description = l.desc;
    const tracks = l.keys.map(track);
    const result = { ...original, attributes, relationships: {
      ...original.relationships, tracks: { ...original.relationships.tracks, data: tracks },
    }};
    if (original.playlistType?.external &&
        (l.coverId || (fresh && JSON.stringify(result) !== JSON.stringify(original))))
      throw Error("External playlist edits cannot be restored. Save the workspace as .studio.");

    const paths = artPaths.get(id) ?? [];
    const orderStem = refs.get(id);
    const matched = paths.find(path => path.slice(9).replace(/\.jpe?g$/i, "") === orderStem) ?? paths[0];
    const art = attributes.artwork;
    const colors = [art?.textColor1, art?.bgColor];
    const suffix = colors.every(c => typeof c === "string" && /^[a-f\d]{6}$/i.test(c))
      ? "#" + colors.join("#") : "";
    const stem = matched?.slice(9).replace(/\.jpe?g$/i, "") ?? orderStem ?? id + suffix;
    const image = l.coverId
      ? Uint8Array.from(atob(p.covers![l.coverId]), c => c.charCodeAt(0))
      : (!matched && source !== base ? source.images[id] : undefined);
    if (image) {
      if (!/^[\w.-]+(#[a-f\d]{6}){0,2}$/i.test(stem) || nonPlaylistArt.has(stem))
        throw Error("Unsafe or conflicting playlist artwork name");
      const path = matched ?? "artworks/" + stem + ".jpg";
      const model = matched ? files[matched] : defaultImage;
      if (l.coverId && model && pngImage(model)) thumbnails.push({path, model, coverId:l.coverId});
      files[path] = image;
      changedImages.add(id);
    }
    if (matched || image) stems.set(id, stem);
    return result;
  });
  const ids = new Set(playlists.map(x => x.id));
  if (ids.size !== lists.length) throw Error("Duplicate playlist in export");
  for (const [id, paths] of artPaths)
    if (!ids.has(id)) for (const path of paths) delete files[path];

  // Only fill a vacant preview slot with an embedded artwork file.
  const order: string[] = [];
  const append = (id: string) => {
    const stem = stems.get(id);
    if (stem && !order.includes(stem) && order.length < (originalOrder.length || 12)) order.push(stem);
  };
  for (const ref of originalOrder) append(ref.split("#")[0]);
  for (const item of playlists) append(item.id);
  preview.playlistOrder = order;
  preview.playlistCount = playlists.length;
  if ("songCount" in preview) preview.songCount = base.songs.length;
  if ("musicVideoCount" in preview) preview.musicVideoCount = base.videos.length;
  const data: Obj = { ...base.data, playlists };

  async function finish() {
    const rendered = new Map<string, Uint8Array>();
    for (const { path, model, coverId } of thumbnails) {
      const key = coverId + ":" + model.subarray(16,24).join(".");
      const png = rendered.get(key) ?? await thumbnail(files[path], model);
      if (!pngImage(png) || !png.subarray(16,24).every((v,i) => v === model[16+i]))
        throw Error("Artwork format does not match the source backup");
      rendered.set(key, png);
      files[path] = png;
    }
    files["backup.json"] = strToU8(JSON.stringify(data));
    files["preview.json"] = strToU8(JSON.stringify(preview));
    if (fresh) files["manifest.json"] = strToU8(JSON.stringify(manifest));
    const out = zipSync(files, { level: 0 });
    // Check the actual archive before offering a download, including opaque files.
    const reopened = unpack(out);
    if (Object.keys(reopened).length !== Object.keys(files).length)
      throw Error("Missing archive entries after export");
    for (const [path, bytes] of Object.entries(files)) {
      const actual = reopened[path];
      if (actual?.length !== bytes.length) throw Error("Archive entry size mismatch");
      for (let i = 0; i < bytes.length; i++)
        if (bytes[i] !== actual[i]) throw Error("Archive entry content mismatch");
    }
    const checked = loadFiles(reopened, out, base.name, base.uid);
    if (checked.initial.lists.length !== lists.length ||
        (fresh && (manifest.snapshotID !== checked.data.snapshotID ||
          preview.backupDate !== checked.data.backupDate || manifest.backupDate !== checked.data.backupDate)))
      throw Error("Inconsistent Hezel snapshot");
    lists.forEach((l, i) => {
      const got = checked.initial.lists[i];
      if ((!l.id.startsWith("local:") && got.id !== l.id) ||
          got.name !== l.name || got.desc !== l.desc || got.keys.length !== l.keys.length ||
          l.keys.some((k,j) => checked.rows[got.keys[j]].id !== track(k).id) ||
          (changedImages.has(got.id) && !checked.images[got.id.normalize()]))
        throw Error("Playlist verification failed for " + l.name);
    });
    return out;
  }
  return { data, manifest, preview, finish };
}

export async function experimental(p: Project, sources: Source[]) {
  return prepareHezel(p, sources, false).finish();
}

export async function hezelCopy(p: Project, sources: Source[], onlyId?: string) {
  const { data, manifest, preview, finish } = prepareHezel(p, sources, true, onlyId);
  // These are MusicSync-generated snapshot values. Hezel's algorithm is undocumented.
  const digest = async (value: unknown) => Array.from(new Uint8Array(await crypto.subtle.digest(
    "SHA-256", strToU8(JSON.stringify(value)))), b => b.toString(16).padStart(2, "0")).join("");
  const shallowHash = await digest(data.playlists.map((x: Obj) =>
    [x.id, x.relationships.tracks.data.map((t: Track) => t.id)]));
  const snapshotID = await digest([crypto.randomUUID(), shallowHash]);
  const backupDate = Date.now() / 1000 - 978307200;
  Object.assign(data, { backupDate, snapshotID, shallowHash });
  Object.assign(manifest, { backupDate, snapshotID, exportDate: backupDate });
  preview.backupDate = backupDate;
  return finish();
}
