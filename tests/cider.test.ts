import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CiderBridge } from "../server/cider.ts";
import { tools } from "../server/gateway.ts";
import type { LibraryStore } from "../server/store.ts";

test("Cider pairing, read/write guards, preimages and MCP schemas", async () => {
  const db = new DatabaseSync(":memory:");
  const bridge = new CiderBridge(db, "https://example.test");
  const app = express().use("/cider-agent",bridge.router);
  const listener = app.listen(0,"127.0.0.1");
  await new Promise<void>(resolve => listener.once("listening",resolve));
  const address = listener.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/cider-agent";
  const post = (path:string, body:unknown, token = "") => fetch(base+path,{
    method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify(body)
  });
  const server = tools(() => ({demo:false} as LibraryStore),undefined,bridge);
  const [clientTransport,serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({name:"test",version:"1"});
  try {
    assert.equal((await post("/next",{})).status,401);
    const code = bridge.pairCode().code;
    const paired = await (await post("/pair",{code,label:"test"})).json() as any;
    assert.equal((await post("/pair",{code,label:"test"})).status,401);
    await post("/next",{},paired.token);
    assert.throws(() => bridge.enqueue({kind:"create",name:"test"},false));
    assert.throws(() => bridge.enqueue({kind:"replace",playlist:"p.1",tracks:[]},true));
    const job = bridge.enqueue({kind:"move",playlist:"p.1",from:0,to:1,expectedIds:["i.1","i.2"]},true);
    const claimed = await (await post("/next",{},paired.token)).json() as any;
    assert.equal(claimed.id,job.job);
    assert.equal((await post("/jobs/"+job.job+"/preimage",{tracks:[{id:"i.1"}]},paired.token)).status,200);
    assert.equal(bridge.preimage(job.job)?.total,1);
    assert.equal((await post("/jobs/"+job.job+"/result",{status:"done",result:{ok:true}},paired.token)).status,200);
    assert.equal(bridge.job(job.job).status,"done");
    const sync = bridge.enqueue({kind:"sync"},false);
    assert.deepEqual(bridge.enqueue({kind:"sync"},false), sync);
    await post("/next",{},paired.token);
    assert.deepEqual(bridge.enqueue({kind:"sync"},false), {job:sync.job,status:"running"});
    await post("/jobs/"+sync.job+"/result",{status:"done",result:{capturedAt:"2026-01-01",songs:[],playlists:[{id:"p.1",tracks:[]}]}},paired.token);
    assert.equal(bridge.preview()?.playlists.length,1);
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const list = await client.listTools();
    assert.ok(list.tools.some(t => t.name === "cider_request" && t.inputSchema));
    assert.ok(list.tools.some(t=>t.name==="start_review"))
    const blocked=await client.callTool({name:"cider_request",arguments:{action:{kind:"create",name:"x"},confirm:true}})
    assert.equal(blocked.isError,true)
    assert.equal(await (await post("/next",{},paired.token)).json(),null)
    bridge.revoke(paired.agent);
    assert.equal((await post("/next",{},paired.token)).status,401);
  } finally {
    await client.close(); await server.close();
    await new Promise<void>(resolve => listener.close(() => resolve()));
    db.close();
  }
});
