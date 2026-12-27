import {
  policy,
  profile,
  publisher,
  enoughSources,
  checkFit,
  citationsInRange,
  unverified,
} from "./evidence.ts";
import { z } from "zod";
import type { LibraryStore } from "./store.ts";
import { randomUUID } from "node:crypto";
import { rules, brief, song, origin } from "./engine.ts";
import { live } from "../src/core.ts";
const text = z.string().trim().min(1).max(1200);
export const decision = z
  .object({
    key: text,
    genre: text,
    ballad: profile,
    observations: z.array(z.string().trim().min(1).max(600)).max(6),
    confidence: z.enum(["high", "medium", "low"]),
    reason: text,
    target: text.nullable(),
    artist: text.nullable().optional(),
    title: text.nullable().optional(),
    album: text.nullable().optional(),
    newPlaylist: z.string().trim().min(1).max(80).nullable().optional(),
    sources: z.array(z.string().url().startsWith("https://").max(1400)).max(6),
  })
  .strict();
export const answer = z
  .object({ summary: text, items: z.array(decision).max(12) })
  .strict();
export const modelAnswer = answer.extend({
  items: z.array(decision.required()).min(1).max(5),
});
function citationsValid(d: z.infer<typeof decision>) {
  return citationsInRange(d.sources.length, [
    d.reason, ...d.observations, ...Object.values(d.ballad),
  ]);
}
// Keep insufficient evidence visible while preventing a weak classification
// from pausing unrelated tracks or seeding an automatic cover.
export function screenResult(
  d: z.infer<typeof decision>,
  targets: { id: string; name: string }[],
) {
  const valid = d.sources
    .map((url, i) => ({ url, note: d.observations[i] }))
    .filter((x) => publisher(x.url) && x.note);
  const sources = valid.map((x) => x.url),
    observations = valid.map((x) => x.note);
  if (
    sources.length !== d.sources.length ||
    !citationsValid(d) ||
    !enoughSources(sources, observations)
  )
    return {
      ...d,
      sources,
      observations: observations.map(note => note.replace(/\[[0-9,\s–—-]+\]/g, "").trim() || "Unverified"),
      target: null,
      newPlaylist: null,
      genre: "Unverified",
      confidence: "low" as const,
      ballad: unverified,
      reason:
        "Insufficient independent evidence for this recording. No placement.",
    };
  const target = targets.find((t) => t.id === d.target);
  try {
    checkFit(d.ballad);
  } catch {
    return {
      ...d,
      sources,
      observations,
      target: null,
      newPlaylist: null,
      ballad: unverified,
    };
  }
  try {
    checkFit(d.ballad, target?.name ?? d.newPlaylist ?? undefined);
    if (d.target && !target) throw Error("Unknown playlist");
  } catch {
    return { ...d, sources, observations, target: null, newPlaylist: null };
  }
  return { ...d, sources, observations };
}
const clean = (s: string = "") =>
  s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
export const request = z.object({
  prompt: text,
  quick: z.boolean().default(true),
});
type Job = {
  id: string;
  revision: number;
  snapshot: string | null;
  prompt: string;
  quick: boolean;
  version: number;
  tasks: any[];
  targets: any[];
  results: z.infer<typeof decision>[];
  messages: string[];
  created: number;
};
export function research(store: LibraryStore) {
  const db = store.db;
  db.exec(
    "CREATE TABLE IF NOT EXISTS curator_reviews(id TEXT PRIMARY KEY, version INTEGER, data TEXT)",
  );
  function read(id?: string): Job {
    const row = id
      ? db.prepare("SELECT data FROM curator_reviews WHERE id=?").get(id)
      : db
          .prepare(
            "SELECT data FROM curator_reviews ORDER BY rowid DESC LIMIT 1",
          )
          .get();
    if (!row) throw Error("Review not found");
    return JSON.parse(String(row.data));
  }
  function history() {
    return db
      .prepare(
        "SELECT id, json_extract(data,'$.quick') AS quick, json_extract(data,'$.prompt') AS prompt FROM curator_reviews ORDER BY rowid DESC LIMIT 50",
      )
      .all();
  }
  function start(raw: unknown) {
    const { prompt, quick } = request.parse(raw);
    const current = store.snapshot();
    const snap = db
      .prepare(
        "SELECT id FROM cider_jobs WHERE status='done' AND json_extract(action,'$.kind')='sync' ORDER BY created DESC LIMIT 1",
      )
      .get();
    const j: Job = {
      id: randomUUID(),
      revision: current.revision,
      snapshot: snap ? String(snap.id) : null,
      prompt,
      quick,
      version: 1,
      tasks: quick
        ? [{ key: "quick", title: prompt }]
        : (
            store.read({
              view: "genre",
              offset: 0,
              limit: 57,
            }) as any
          ).results,
      targets: current.playlists.filter(
        (p) =>
          p.editable &&
          p.coverEditable &&
          !/^sort$/i.test(p.name) &&
          !origin(p),
      ),
      results: [],
      messages: [],
      created: Date.now(),
    };
    const project = store.project(),
      base = store.base(project);
    const lists = live(project.history[project.cursor].state);
    for (const target of j.targets) {
      const keys = lists.find((l) => l.id === target.id)?.keys ?? [];
      target.examples = Array.from(
        { length: Math.min(4, keys.length) },
        (_, i) => {
          const a =
            base.rows[
              keys[Math.floor((i * keys.length) / Math.min(4, keys.length))]
            ]?.attributes;
          return a ? [a.artistName, a.name].join(" — ") : null;
        },
      ).filter(Boolean);
    }
    if (!quick) {
      const past = [...(project.curator || [])].reverse();
      for (const t of j.tasks) {
        const event = past.find((e) => !e.undone && e.key === t.key);
        if (event)
          t.previous = {
            genre: event.subgenre || event.genre,
            reason: event.reason,
            destination: event.destination,
            sources: (event.evidence || [])
              .map((e: any) => e.url)
              .filter(
                (s: unknown) =>
                  typeof s === "string" &&
                  s.startsWith("https://") &&
                  URL.canParse(s),
              ),
          };
      }
    }
    db.prepare("INSERT INTO curator_reviews VALUES(?,?,?)").run(
      j.id,
      j.version,
      JSON.stringify(j),
    );
    return j;
  }
  function save(id: string, version: number, raw: unknown) {
    const a = answer.parse(raw),
      j = read(id);
    if (version !== j.version || j.revision !== store.rev())
      throw Error("Review changed. Refresh.");
    const keys = new Set(j.results.map((d) => d.key));
    for (const d of a.items) {
      const deferred =
        d.genre === "Unverified" &&
        d.confidence === "low" &&
        d.ballad.verdict === "uncertain" &&
        !d.target &&
        !d.newPlaylist;
      if (!citationsValid(d)) throw Error("Source reference outside the supplied list");
      if (
        d.sources.some((url) => !publisher(url)) ||
        d.sources.length !== d.observations.length ||
        (!deferred && !enoughSources(d.sources, d.observations))
      )
        throw Error(
          "Three independent non-Apple track sources with observations required. Otherwise defer as Unverified.",
        );
      if (deferred) d.ballad = { ...unverified };
      const destination =
        j.targets.find((p) => p.id === d.target)?.name ?? d.newPlaylist;
      checkFit(d.ballad, destination ?? undefined);
      if (keys.has(d.key) || !j.tasks.some((t) => t.key === d.key))
        throw Error("Duplicate or unknown track");
      if (
        d.target &&
        (!j.targets.some((p) => p.id === d.target) || !d.sources.length)
      )
        throw Error("Unsupported destination or missing evidence");
      if (
        d.newPlaylist &&
        (d.target ||
          !d.sources.length ||
          j.targets.some((p) => clean(p.name) === clean(d.newPlaylist!)))
      )
        throw Error("Use one distinct destination");
      if (j.quick) {
        if ((d.target || d.newPlaylist) && (!d.artist || !d.title))
          throw Error("Identify artist and title first");
        const base = store.base(store.project());
        const matches = base.songs.filter((k) => {
          const a = base.rows[k].attributes;
          return (
            d.artist &&
            d.title &&
            clean(a.name) === clean(d.title) &&
            clean(a.artistName) === clean(d.artist) &&
            (!d.album || clean(a.albumName) === clean(d.album))
          );
        });
        const task = j.tasks[0];
        Object.assign(task, {
          artist: d.artist,
          title: d.title || j.prompt,
          album: d.album,
        });
        if (matches.length === 1)
          Object.assign(task, brief(base.rows[matches[0]], matches[0]), {
            key: "quick",
            libraryKey: matches[0],
          });
      }
      keys.add(d.key);
    }
    j.results.push(...a.items);
    j.messages.push(a.summary);
    j.version++;
    if (
      !db
        .prepare(
          "UPDATE curator_reviews SET version=?,data=? WHERE id=? AND version=?",
        )
        .run(j.version, JSON.stringify(j), id, version).changes
    )
      throw Error("Concurrent update");
    return j;
  }
  function batch(j: Job) {
    return {
      id: j.id,
      version: j.version,
      question: j.prompt,
      researchPolicy: policy,
      targets: j.targets.map(({ id, name, examples }) => ({
        id,
        name,
        examples,
      })),
      tracks: j.tasks
        .filter((t) => !j.results.some((r) => r.key === t.key))
        .slice(0, 3)
        .map(({ key, artist, title, album }) => ({
          key,
          artist,
          title,
          album,
        })),
      previous: j.messages.at(-1),
    };
  }
  function candidates(j: Job) {
    const names = new Set(
      j.results.flatMap((d) => (d.newPlaylist ? [clean(d.newPlaylist)] : [])),
    );
    if (!names.size || store.rev() !== j.revision) return [];
    const project = store.project(),
      base = store.base(project);
    const existing = new Set(
      live(project.history[project.cursor].state).map((p) => clean(p.name)),
    );
    const seen = new Set<string>(),
      groups = new Map<string, { name: string; keys: string[] }>();
    for (const row of db
      .prepare(
        "SELECT data FROM curator_reviews WHERE json_extract(data,'$.revision')=? ORDER BY rowid DESC",
      )
      .iterate(j.revision)) {
      const other: Job = JSON.parse(String(row.data));
      for (const d of other.results) {
        const task = other.tasks.find((t) => t.key === d.key),
          key = task?.libraryKey ?? task?.key;
        const track = base.rows[key];
        if (!track || !d.ballad || seen.has(song(track))) continue;
        seen.add(song(track));
        if (
          !d.newPlaylist ||
          d.confidence === "low" ||
          !enoughSources(d.sources, d.observations ?? [])
        )
          continue;
        const n = clean(d.newPlaylist);
        if (!names.has(n) || existing.has(n)) continue;
        const g = groups.get(n) ?? {
          name: d.newPlaylist,
          keys: [] as string[],
        };
        g.keys.push(key);
        groups.set(n, g);
      }
    }
    const used = new Set<string>();
    return [...groups.values()].map((g) => {
      const tracks = g.keys.map((k) => brief(base.rows[k], k));
      const ready = tracks.length >= 15;
      const art = ready
        ? tracks.find(
            (t) =>
              t.album &&
              Object.hasOwn(base.images, t.album) &&
              !used.has(t.album),
          )
        : null;
      if (art) used.add(art.album);
      let remote: string | undefined;
      if (ready && !art) {
        for (const track of tracks) {
          const url = base.rows[track.key].attributes.artwork?.url;
          if (!url || !URL.canParse(url)) continue;
          const path = new URL(url).searchParams.get("aat");
          if (
            !path ||
            !/^Music\d*\/v\d+\/[a-zA-Z0-9_./-]+\.(jpg|jpeg|png)$/i.test(path) ||
            path.includes("..") ||
            used.has(path)
          )
            continue;
          used.add(path);
          remote =
            "https://is1-ssl.mzstatic.com/image/thumb/" +
            path +
            "/600x600bb.jpg";
          break;
        }
      }
      return {
        name: g.name,
        ready,
        tracks,
        coverAlbum: art?.album,
        cover: art
          ? "data:image/jpeg;base64," +
            Buffer.from(base.images[art.album]).toString("base64")
          : remote,
      };
    });
  }
  function preview(j: Job, compareLatest = false) {
    const row = db
      .prepare(
        "SELECT id,result FROM cider_jobs WHERE status='done' AND json_extract(action,'$.kind')='sync' ORDER BY created DESC LIMIT 1",
      )
      .get();
    const lists =
      row && (row.id === j.snapshot || compareLatest)
        ? JSON.parse(String(row.result))?.playlists
        : undefined;
    // Index once per preview; never use a name as a write identifier.
    const recordingIds = new Map<string, Set<string>>();
    for (const p of lists || [])
      if (p.canEdit === true)
        for (const t of p.tracks) {
          const key = String(t.catalog ?? t.catalogId ?? "");
          if (!key || !t.id) continue;
          const bucket = recordingIds.get(key) ?? new Set<string>();
          bucket.add(t.id);
          recordingIds.set(key, bucket);
        }
    const counts = new Map<string, Set<string>>();
    const changes = j.results.map((d) => {
      const t = j.tasks.find((t) => t.key === d.key),
        target = j.targets.find((p) => p.id === d.target);
      const dest = lists?.find(
        (p: any) => p.id === d.target && p.canEdit === true,
      );
      const matches = (song: any) =>
        !!t.catalog &&
        String(song.catalog ?? song.catalogId) === String(t.catalog);
      const ids = recordingIds.get(String(t.catalog)) ?? new Set<string>();
      let reason = !target
        ? "Analysis only"
        : store.rev() !== j.revision
          ? "Workspace changed"
          : !lists
            ? "Sync required · start a fresh review"
            : !dest
              ? "Destination ID not verified"
              : ids.size !== 1
                ? "Recording ID not verified"
                : dest.tracks.some(matches)
                  ? "Already present"
                  : "Undo not verified";
      if (!d.ballad) reason = "Previous criteria · recheck required";
      if (reason === "Undo not verified") {
        const set = counts.get(dest.id) ?? new Set<string>();
        if (set.has(String(t.catalog))) reason = "Duplicate proposal";
        set.add(String(t.catalog));
        counts.set(dest.id, set);
      }
      return {
        ...d,
        title: t.title,
        artist: t.artist,
        destination: target?.name ?? d.newPlaylist,
        blocked: reason,
      };
    });
    return {
      ...j,
      comparedSnapshot: lists ? row?.id : null,
      proposals: candidates(j),
      changes,
      counts: [...counts].map(([id, s]) => {
        const p = lists.find((p: any) => p.id === id);
        return {
          name: p.name,
          before: p.tracks.length,
          after: p.tracks.length + s.size,
        };
      }),
      link: (process.env.PUBLIC_ORIGIN || "") + "/?review=" + j.id + "#curator",
    };
  }
  return { history, start, read, save, batch, preview };
}
export const instructions = [
  ...rules,
  "Return ballad fields romance, melancholy, solo, tempo, key, chords as sourced short strings or null. Verdict yes/no/uncertain. Without at least one documented technical detail (tempo, key or chords) AND one emotional or solo observation use uncertain. Use observations in the exact same order as sources. Do not infer facts from missing data. If insufficient, set genre=Unverified and both destinations null. For verified genres with uncertain ballad status set both destinations null.",
  "Default intent for any track, link or screenshot is playlist placement. Extract the exact artist, title, album if known (null if unknown). Compare the actual recording with supplied playlist names and example tracks. Include quick tracks. Prioritize an existing matching target ID. Explain the musical fit in English. For a sourced rock/metal/guitar track with no suitable destination suggest one broad stable English newPlaylist name with target=null. Never propose both. Otherwise newPlaylist=null. Use Unverified for insufficient evidence. Use exact input keys and direct HTTPS sources actually consulted. Research only.",
].join("\n");
