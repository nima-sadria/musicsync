import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import {
  start,
  commit,
  load,
  reopen,
  experimental,
  hezelCopy,
  bundle,
  compare,
  library,
  transfer,
  duplicateGroups,
  reorder,
  unpack,
  validate,
} from "../src/core";

test("Hezel copy preserves personal names and IDs, leaves external lists intact, and appends new local playlists", async () => {
  const t = { id: "song", type: "library-songs", attributes: { name: "Song" } };
  const playlist = { id: "p.original", type: "library-playlists", playlistType: { personal: {} },
    attributes: { name: "Original", playParams: { id: "p.original", kind: "playlist" } },
    relationships: { tracks: { data: [t, t] } } };
  const external = { id: "p.external", type: "library-playlists", playlistType: { external: {} },
    attributes: { name: "Curated", description: "unchanged" }, relationships: { tracks: { data: [t] } } };
  const bytes = zipSync({
    "backup.json": strToU8(JSON.stringify({ songs: [t], musicVideos: [], playlists: [playlist, external],
      snapshotID: "old", shallowHash: "old" })),
    "manifest.json": strToU8('{"formatVersion":1,"snapshotID":"old"}'),
    "preview.json": strToU8('{"playlistOrder":["p.original","p.external"]}'),
    "artworks/p.original.jpg": new Uint8Array([1, 2, 3])
  });
  const source = load(bytes, "source.hezel", "source");
  const before = JSON.stringify(source.data);
  const output = await hezelCopy(start(source), [source]);
  const copy = load(output, "copy.hezel", "copy");
  const list = copy.data.playlists.find((x: any) => x.id === playlist.id)!;
  assert.equal(list.id, playlist.id);
  assert.equal(list.attributes.name, "Original");
  assert.deepEqual(list.relationships.tracks.data, [t, t]);
  assert.deepEqual(copy.data.playlists.find((x: any) => x.id === external.id), external);
  assert.notEqual(copy.data.snapshotID, "old");
  const files = unpack(output);
  assert.equal(JSON.parse(new TextDecoder().decode(files["manifest.json"])).snapshotID, copy.data.snapshotID);
  assert.deepEqual(files["artworks/" + list.id + ".jpg"], new Uint8Array([1, 2, 3]));
  assert.equal(JSON.stringify(source.data), before);
  assert.notEqual(load(await hezelCopy(start(source), [source]), "again", "again").data.snapshotID, copy.data.snapshotID);
  const testCopy = load(await hezelCopy(start(source), [source], playlist.id), "test", "test");
  assert.equal(testCopy.data.playlists.length, 1);
  assert.equal(testCopy.data.playlists[0].attributes.name, "Original");
  const withNew = commit(start(source), "new playlist", {
    folders: [], lists: [...source.initial.lists, { id: "local:1", name: "New Mix", desc: "",
      source: source.uid, keys: [source.songs[0]] }]
  });
  const appended = load(await hezelCopy(withNew, [source]), "new", "new");
  const added = appended.data.playlists.find((x: any) => x.attributes.name === "New Mix")!;
  assert(added.id !== "local:1");
  assert.equal(added.attributes.name, "New Mix");
  assert.deepEqual(appended.data.playlists.find((x: any) => x.id === external.id), external);
  await assert.rejects(() => hezelCopy(start(source), [source], "missing"));
});
function fixture() {
  const t = {
    id: "song",
    attributes: { name: "ترانه", catalogID: "00098" },
    type: "library-songs",
  };
  const list = (id: string, tracks: unknown[]) => ({
    id,
    attributes: { name: id },
    relationships: { tracks: { data: tracks } },
  });
  const data = {
    songs: [t],
    playlists: [list("a", [t, t, { ...t, id: "other" }]), list("b", [])],
    musicVideos: [],
    unknown: 5,
  };
  return zipSync({
    "backup.json": strToU8(JSON.stringify(data)),
    "manifest.json": strToU8('{"formatVersion":1}'),
    "preview.json": strToU8('{"playlistOrder":["a","b"]}'),
  });
}
test("repeated occurrences, order, references, invalid move", async () => {
  const s = load(fixture(), "demo", "d"),
    [a, b] = s.initial.lists;
  assert.deepEqual(duplicateGroups(a.keys, s.rows, "ID"), [[0, 1]]);
  const next = transfer(s.initial, "a", [1], [a.keys[1]], ["b"], true);
  assert.deepEqual(next.lists[0].keys, [a.keys[0], a.keys[2]]);
  assert.equal(compare([a, b], next.lists, s.rows)[0].removed.length, 1);
  assert.equal(a.keys.length, 3);
  assert.throws(() => transfer(s.initial, "a", [1], [a.keys[1]], ["no"], true));
  assert.deepEqual(reorder([1, 2, 3], [0], 3), [2, 3, 1]);
  assert.deepEqual(
    compare([a], [{ ...a, keys: a.keys.slice().reverse() }], s.rows)[0].changes,
    ["Reordered"],
  );
  const p = commit(start(s), "move", next);
  const bad = structuredClone(p);
  bad.history[1].state.lists[0].keys.push("unknown");
  assert.throws(() => validate(bad, [s]));
  assert.equal(p.history[0].state.lists[0].keys.length, 3);
  assert.equal(load(await experimental(p, [s]), "file", "d").data.unknown, 5);
});
test("malformed input rejected", () => {
  assert.throws(() => load(new Uint8Array(20), "x", "x"));
  assert.throws(() =>
    load(
      zipSync({
        ...unpack(fixture()),
        "manifest.json": strToU8('{"formatVersion":2}'),
      }),
      "x",
      "x",
    ),
  );
  assert.throws(() =>
    load(
      zipSync({ ...unpack(fixture()), "backup.json": strToU8("{") }),
      "x",
      "x",
    ),
  );
});
test("workspace from multiple sources and local playlist", async () => {
  const s = load(fixture(), "a", "a"),
    t = load(fixture(), "b", "b");
  const p = commit(start(s), "create", {
    folders: ["راک"],
    lists: [
      ...s.initial.lists,
      { ...t.initial.lists[0], folder: "راک", id: "local:1" },
    ],
  });
  const back = reopen(bundle(p, [s, t]));
  assert.deepEqual(back.p, p);
  await assert.rejects(experimental(p, [s, t]));
});
test("100000 songs and 1000 playlists", () => {
  const songs = Array.from({ length: 100000 }, (_, i) => ({
    id: String(i),
    type: "library-songs",
    attributes: { name: "Track " + i },
  }));
  const playlists = Array.from({ length: 1000 }, (_, i) => ({
    id: "p" + i,
    attributes: { name: "List " + i },
    relationships: { tracks: { data: songs.slice(i * 100, i * 100 + 100) } },
  }));
  const buf = zipSync(
    {
      ...unpack(fixture()),
      "backup.json": strToU8(
        JSON.stringify({ songs, playlists, musicVideos: [] }),
      ),
    },
    { level: 0 },
  );
  const s = load(buf, "scale", "k");
  assert.equal(library(s, s.initial, s.rows).members.size, 100000);
  assert.equal(compare(s.initial.lists, s.initial.lists, s.rows).length, 0);
});
test(
  "private backup counts, full round trip, unchanged bytes and nested metadata",
  { skip: !process.env.HEZEL_FILE },
  async () => {
    const bytes = new Uint8Array(readFileSync(process.env.HEZEL_FILE!));
    const s = load(bytes, "test.hezel", "s"),
      lists = s.initial.lists;
    const raw = JSON.parse(new TextDecoder().decode(unpack(bytes)["backup.json"]));
    const allIds = new Set([...raw.songs, ...raw.musicVideos].map(t => t.id));
    const memberships = raw.playlists.flatMap((p: { relationships: { tracks: { data: {id:string}[] } } }) => p.relationships.tracks.data);
    const extraIds = new Set(memberships.map((t: {id:string}) => t.id).filter((id:string) => !allIds.has(id)));
    assert.deepEqual(
      [
        s.songs.length,
        s.videos.length,
        lists.length,
        lists.flatMap((l) => l.keys).length,
        library(s, s.initial, s.rows).extra.length,
      ],
      [raw.songs.length, raw.musicVideos.length, raw.playlists.length, memberships.length, extraIds.size],
    );
    const [a, b] = lists;
    const next = transfer(s.initial, a.id, [0], [a.keys[0]], [b.id], true);
    const p = commit(start(s), "move", next),
      back = reopen(bundle(p, [s]));
    assert.deepEqual(back.p, p);
    assert.deepEqual(back.sources[0].bytes, bytes);
    const out = await experimental(p, [s]),
      edited = load(out, "out", "s");
    assert.deepEqual(edited.data.songs, s.data.songs);
    assert.deepEqual(edited.data.playlists.slice(2), s.data.playlists.slice(2));
    assert.deepEqual(
      edited.data.playlists[1].relationships.tracks.data.at(-1),
      s.rows[a.keys[0]],
    );
    assert.deepEqual(edited.images, s.images);
    const preview = (buf: Uint8Array) =>
      JSON.parse(new TextDecoder().decode(unpack(buf)["preview.json"]));
    assert.deepEqual(preview(out), preview(bytes));
    assert.deepEqual(
      load(await experimental(start(s), [s]), "same", "s").data,
      s.data,
    );
    assert.deepEqual(
      bytes,
      new Uint8Array(readFileSync(process.env.HEZEL_FILE!)),
    );
  },
);
