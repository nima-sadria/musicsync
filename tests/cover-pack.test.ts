import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { zipSync, strToU8 } from "fflate";
import { load, start, bundle, reopen, experimental } from "../src/core";
import { readCoverPack, applyCoverPack, exportCoverPack } from "../src/cover-pack";
test("cover packs preserve originals, support undo history and round trip", async () => {
  const data = {songs:[],musicVideos:[],playlists:[{id:"p1",playlistType:{personal:{}},attributes:{name:"Rock"},relationships:{tracks:{data:[]}}}]};
  const bytes = zipSync({"backup.json":strToU8(JSON.stringify(data)),
    "manifest.json":strToU8('{"formatVersion":1}'),"preview.json":strToU8('{"playlistOrder":["p1"]}')});
  const s = load(bytes,"original.hezel","source"), p = start(s);
  const jpeg = await sharp({create:{width:900,height:900,channels:3,background:"#aabbcc"}}).jpeg().toBuffer();
  const pack = zipSync({"manifest.json":strToU8(JSON.stringify({format:"musicsync-covers-1",items:[{id:"p1",name:"Rock",file:"covers/0.jpg"}]})),"covers/0.jpg":jpeg});
  const items = readCoverPack(pack), next = applyCoverPack(p,[s],items,randomUUID);
  assert.equal(p.history[0].state.lists[0].coverId,undefined);
  assert.equal(next.history.length,2);
  assert.deepEqual(readCoverPack(exportCoverPack(next)),items);
  assert.equal(applyCoverPack(next,[s],items,randomUUID),next);
  assert.throws(() => applyCoverPack(p,[s],[{...items[0],name:"Other"}],randomUUID));
  assert.deepEqual(reopen(bundle(next,[s])).p,next);
  assert.deepEqual(load(await experimental(next,[s]),"out","source").data.songs,data.songs);
  assert.deepEqual(s.bytes,bytes);
});
