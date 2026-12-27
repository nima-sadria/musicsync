import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { strFromU8, strToU8, zipSync } from "fflate";
import { commit, experimental, hezelCopy, load, start, unpack } from "../src/core";

const dir = process.env.HEZEL_DIR ?? "data";
const names = existsSync(dir) ? readdirSync(dir).filter(n => n.endsWith(".hezel")) : [];
const read = (bytes: Uint8Array) => JSON.parse(strFromU8(bytes));
for (const name of names) {
  test("Hezel v1 metadata and working covers · " + name.slice(0, 8), async () => {
    const bytes = new Uint8Array(readFileSync(join(dir, name)));
    const s = load(bytes, name, "s");
    const input = unpack(bytes);
    const before = read(input["preview.json"]);
    const original = read(input["manifest.json"]);
    const plain = await hezelCopy(start(s), [s]);
    const files = unpack(plain);
    const data = read(files["backup.json"]);
    assert.notEqual(data.snapshotID, s.data.snapshotID);
    assert.deepEqual(data, { ...s.data, backupDate: data.backupDate,
      snapshotID: data.snapshotID, shallowHash: data.shallowHash });
    assert.deepEqual(read(files["manifest.json"]), { ...original, snapshotID: data.snapshotID,
      backupDate: data.backupDate, exportDate: data.backupDate });
    assert.deepEqual(read(files["preview.json"]), { ...before, backupDate: data.backupDate });
    assert.deepEqual(Object.keys(files).sort(), Object.keys(input).sort());
    for (const path of Object.keys(input))
      if (!["manifest.json","preview.json","backup.json"].includes(path)) assert.deepEqual(files[path], input[path]);

    const first = s.initial.lists.find(l => s.images[l.id] && s.raw[l.id].playlistType?.personal);
    if (!first) return;
    const coverId = "11111111-1111-4111-8111-111111111111";
    const jpeg = await sharp(s.images[first.id]).resize(900,900).jpeg().toBuffer();
    const expected = new Uint8Array(await sharp(jpeg).resize(306,306,{fit:"fill"}).png().toBuffer());
    const p = commit(start(s), "custom artwork", { folders: [], lists: s.initial.lists.map(l =>
      s.raw[l.id].playlistType?.personal ? { ...l, coverId } : l) });
    p.covers = { [coverId]: Buffer.from(jpeg).toString("base64") };
    for (const writer of [hezelCopy, experimental]) {
      const result = await writer(p,[s]);
      const z = unpack(result), preview = read(z["preview.json"]);
      assert.deepEqual(preview.playlistOrder, before.playlistOrder);
      const paths = new Set(Object.keys(z).map(path=>path.normalize()));
      for (const ref of [...preview.playlistOrder, ...preview.songOrder, ...preview.videoOrder])
        assert.ok(paths.has(("artworks/" + ref + ".jpg").normalize()), "Preview must resolve to an embedded file");
      const back = load(result, "copy", "copy");
      for (const l of p.history[p.cursor].state.lists)
        if (l.coverId) assert.ok(Buffer.from(back.images[l.id]).equals(expected), "Wrong thumbnail for " + l.id);
      assert.deepEqual(back.data.playlists, s.data.playlists);
    }
    const one = unpack(await hezelCopy(p,[s], first.id));
    assert.deepEqual(read(one["backup.json"]).playlists, [s.raw[first.id]]);
    assert.equal(read(one["preview.json"]).playlistCount, 1);
    assert.deepEqual(bytes, new Uint8Array(readFileSync(join(dir, name))));
  });
}

test("Preserve selected source and non-playlist files, even for an external-only base", async () => {
  const source = (uid: string, ids: string[]) => load(zipSync({
    "backup.json": strToU8(JSON.stringify({ songs: [], musicVideos: [], playlists: ids.map(id => ({
      id, type: "library-playlists", playlistType: { external: {} }, attributes: { name: uid + id },
      relationships: { tracks: { data: [] } }, custom: uid,
    })) })),
    "manifest.json": strToU8('{"formatVersion":1}'),
    "preview.json": strToU8('{"playlistOrder":[]}'),
    "extras/note": strToU8("opaque"),
  }), uid, uid);
  const a = source("a", ["first"]), b = source("b", ["first","extra"]);
  const p = commit(start(a),"other source",b.initial);
  const out = unpack(await hezelCopy(p,[a,b]));
  assert.deepEqual(read(out["backup.json"]).playlists,b.data.playlists);
  assert.equal(strFromU8(out["extras/note"]),"opaque");
  const single = unpack(await hezelCopy(p,[a,b],"extra"));
  assert.deepEqual(read(single["backup.json"]).playlists,[b.raw.extra]);
  p.history[p.cursor].state.lists[0].name = "Unsupported change";
  await assert.rejects(hezelCopy(p,[a,b]), /External playlist/);
});
