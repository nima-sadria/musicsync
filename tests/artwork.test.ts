import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { artwork, queueDrafts } from "../server/artwork.ts";
import type { LibraryStore } from "../server/store.ts";
import express from "express";
import { once } from "node:events";
import { unzipSync } from "fflate";

test("ImageGen drafts start at 15, survive repeated requests and isolate originals", async () => {
  const db = new DatabaseSync(":memory:");
  const store = { db } as unknown as LibraryStore;
  let calls = 0;
  const queue = artwork(store, async (name, examples, avoid) => {
    calls++;
    assert.ok(examples.length > 0);
    if (name === "Doom") assert.deepEqual(avoid, ["silver bell"]);
    return { jpeg: Buffer.from(name), motif: "silver bell" };
  });
  const group = {
    name: "Heavy",
    ready: true,
    tracks: Array.from({ length: 15 }, (_, i) => ({
      title: "Song " + i,
      artist: "Artist",
    })),
  };
  queueDrafts(store, [{ ...group, tracks: group.tracks.slice(1) }]);
  assert.equal(calls, 0);
  queueDrafts(store, [group, group, { ...group, name: "Doom" }]);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls, 2);
  const app = express();
  app.use(queue.router);
  const s = app.listen(0, "127.0.0.1");
  try {
    await once(s, "listening");
    const origin =
      "http://127.0.0.1:" + (s.address() as { port: number }).port + "/";
    const output = await (await fetch(origin)).json();
    assert.equal(output.items.length, 2);
    assert.ok(output.items.every((i: any) => i.status === "ready" && !i.jpeg));
    assert.equal(
      await (await fetch(origin + output.items[0].id)).text(),
      output.items[0].name,
    );
    assert.equal(
      Object.keys(
        unzipSync(
          new Uint8Array(await (await fetch(origin + "zip")).arrayBuffer()),
        ),
      ).length,
      2,
    );
  } finally {
    s.close();
    db.close();
  }
});
