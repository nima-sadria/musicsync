import test from "node:test";
import assert from "node:assert/strict";
import { readAll, executeAction, preimage } from "../public/cider-agent.mjs";

test("Linux agent sync, guarded writes and preimages",async () => {
  const calls = [];
  const tracks = [{id:"i.1",name:"One"},{id:"i.2",name:"Two"}];
  const request = async (path,method="GET",body) => {
    calls.push({path,method,body});
    if (method !== "GET") return {data:{snapshotAt:"test"}};
    const items = path.startsWith("/library/playlists/p.1/songs") || path.startsWith("/library/songs")
      ? tracks : [{id:"p.1",name:"Test",trackCount:2}];
    return {data:{items},meta:{offset:0,total:items.length}};
  };
  const snapshot = await executeAction({kind:"sync"},request);
  assert.equal(snapshot.playlists[0].tracks.length,2);
  const before = await preimage({kind:"replace",playlist:"p.1"},request);
  assert.equal(before.tracks[0].id,"i.1");
  await assert.rejects(executeAction({kind:"replace",playlist:"p.1",expectedIds:["i.2","i.1"],tracks:[]},request));
  assert.equal(calls.filter(c=>c.method!=="GET").length,0);
  await executeAction({kind:"replace",playlist:"p.1",expectedIds:["i.1","i.2"],tracks:[{id:"i.2",type:"library-songs"}]},request);
  assert.equal(calls.at(-1).method,"PUT");
  assert.equal(calls.at(-1).body.expectedTrackCount,2);
  await assert.rejects(readAll("/library/songs",async()=>({data:{items:[]},meta:{offset:0,total:2}})));
});
