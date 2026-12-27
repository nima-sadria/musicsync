import { test } from "node:test";
import sharp from "sharp";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { LibraryStore } from "../server/store.ts";
import { gateway } from "../server/gateway.ts";
import { setCover, square } from "../server/cover.ts";
import { applyBatch, reverse, queues } from "../server/engine.ts";
import {
  compare,
  minus,
  bundle,
  reopen,
  experimental,
  load,
} from "../src/core.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
function setup(t: any, real = false) {
  const root = mkdtempSync(join(tmpdir(), "music-test-"));
  const store = new LibraryStore(root, real ? "upload" : undefined, !real);
  t.after(() => {
    store.db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return store;
}
for (const [app, redirect_uri] of [
  ["Codex", "http://127.0.0.1:53192/callback/hGf-e5GcdEMD"],
  ["ChatGPT", "https://chatgpt.com/connector/oauth/test"],
])
  test(
    app + " OAuth PKCE owner consent, sandbox, MCP batch and undo",
    async (t) => {
      const db = setup(t);
      const origin = "https://studio.example.org";
      let g = gateway(origin, () => db, db.db);
      const { createServer } = await import("node:http");
      const srv = createServer((req, res) => g.api(req, res)).listen(
        0,
        "127.0.0.1",
      );
      await new Promise((r) => srv.once("listening", r));
      t.after(() => {
        srv.closeAllConnections();
        srv.close();
      });
      const addr = srv.address() as { port: number };
      const base = "http://127.0.0.1:" + addr.port;

      const resource = origin + "/mcp";
      const post = (path: string, data: any) =>
        fetch(base + path, {
          method: "POST",
          body: new URLSearchParams(data),
          redirect: "manual",
        });
      assert.equal((await post("/mcp", {})).status, 401);
      assert.equal((await fetch(base + "/api/workspace")).status, 404);
      const reg = await fetch(base + "/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          redirect_uris: [redirect_uri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code"],
          response_types: ["code"],
        }),
      });
      const { client_id } = (await reg.json()) as any;
      assert.ok(client_id);
      const code_verifier = randomBytes(36).toString("base64url"),
        code_challenge = createHash("sha256")
          .update(code_verifier)
          .digest("base64url");
      const page = await fetch(
        base +
          "/authorize?" +
          new URLSearchParams({
            client_id,
            redirect_uri,
            resource,
            response_type: "code",
            code_challenge,
            code_challenge_method: "S256",
            state: "test",
          }),
      );
      const html = await page.text(),
        nonce = html.match(/value="(.*?)"/)?.[1];
      assert.ok(nonce, html);
      assert.ok(html.includes("Authorize " + app));
      assert.ok(
        page.headers
          .get("content-security-policy")
          ?.includes(new URL(redirect_uri).origin),
      );
      for (const invalid of [
        "http://192.168.1.10:3333/callback",
        "http://localhost:2222/other",
        "http://127.0.0.1:1234/callback?next=bad",
      ]) {
        const denied = await fetch(base + "/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ redirect_uris: [invalid] }),
        });
        assert.equal(denied.status, 400);
      }
      const pin = g.issue();
      assert.equal((await post("/link", { nonce, pin: "bad" })).status, 403);
      const response = await post("/link", { nonce, pin });
      assert.equal(response.status, 303);
      const code = new URL(response.headers.get("location")!).searchParams.get(
        "code",
      );
      const body = {
        code_verifier,
        code,
        client_id,
        grant_type: "authorization_code",
        redirect_uri,
        resource,
      };
      assert.equal(
        (await post("/token", { ...body, code_verifier: "wrong" })).status,
        400,
      );
      const result = await post("/token", body),
        grant = (await result.json()) as any,
        token = grant.access_token;
      g = gateway(origin, () => db, db.db);
      const refresh = {
        client_id,
        resource,
        grant_type: "refresh_token",
        refresh_token: grant.refresh_token,
      };
      const rotated = await post("/token", refresh);
      assert.equal(rotated.status, 200);
      const renewed = (await rotated.json()) as any;
      assert.ok(
        renewed.refresh_token && renewed.refresh_token !== grant.refresh_token,
      );
      assert.ok(token);
      assert.equal((await post("/token", body)).status, 400);
      const c = new Client({ name: "test", version: "1" });
      await c.connect(
        new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
          requestInit: { headers: { Authorization: "Bearer " + token } },
        }),
      );
      const call = async (name: string, args: any) => {
        const r: any = await c.callTool({ name, arguments: args });
        assert.ok(!r.isError, r.content[0].text);
        return JSON.parse(r.content[0].text);
      };
      const channel = app === "Codex" ? "codex" : "chatgpt";
      assert.deepEqual(g.connections().last, {});
      assert.equal((await call("read_music", { view: "overview" })).demo, true);
      assert.equal(g.connections().last[channel]?.tool, "read_music");
      assert.equal(g.connections().last[channel]?.demo, true);
      assert.equal(Object.keys(g.connections().last).length, 1);
      assert.equal(
        g.connections()[app === "Codex" ? "codex" : "chatgpt"],
        true,
      );
      const { results } = await call("read_music", { view: "tracks" });
      const request = {
        revision: 1,
        batchId: "a",
        session: "one",
        items: [{ key: results[0].key, action: "defer", reason: "Sandbox" }],
      };
      assert.equal((await call("record_music", request)).revision, 2);
      assert.equal((await call("record_music", request)).duplicate, true);
      assert.equal(
        (await call("undo_music", { field: "session", id: "one", revision: 2 }))
          .revision,
        3,
      );
      const resultCover = await call("set_playlist_cover", {
        revision: 3,
        session: "cover",
        batchId: "design",
        preset: "eclipse",
        target: "personal",
      });
      assert.equal(resultCover.revision, 4);
      assert.ok(db.snapshot().playlists[0].customCover);
      await call("undo_music", {
        revision: 4,
        field: "id",
        id: resultCover.event.id,
      });
      assert.equal(db.snapshot().playlists[0].customCover, false);
      await assert.rejects(
        setCover(db, {
          revision: 5,
          batchId: "external",
          session: "test",
          preset: "ember",
          target: "external",
        }),
      );
      await assert.rejects(
        setCover(db, {
          revision: 5,
          batchId: "bad",
          session: "test",
          file: { file_id: "x", download_url: "https://example.org/file" },
          target: "personal",
        }),
      );
      assert.equal(g.connections().last[channel]?.tool, "undo_music");
      await c.close();
      assert.equal((await post("/token", refresh)).status, 400);
      assert.equal(
        (
          await post("/token", {
            ...refresh,
            refresh_token: renewed.refresh_token,
          })
        ).status,
        400,
      );
    },
  );
const proof = {
  kind: "review" as const,
  url: "https://example.org/test",
  date: "2026-12-21",
  note: "Test fixture",
};
const classify = (key: string) => ({
  key,
  action: "classify" as const,
  genre: "Rock",
  features: "riff",
  reason: "test",
  evidence: [proof,{...proof,url:"https://band.test/song",note:"Solo"},{...proof,url:"https://tabs.test/song",note:"Chords"}],
  ballad: { verdict:"no" as const,romance:"Not romantic",melancholy:null,solo:"riff",key:null,chords:null,tempo:"140 bpm" },
});
test("no external edits, rollback, revision conflicts and restart", (t) => {
  const db = setup(t),
    s = db.sources[0];
  const request = {
    revision: 1,
    batchId: "1",
    session: "one",
    items: [{ ...classify(s.songs[0]), target: "external" }],
  };
  assert.throws(() => db.submit(request), /protected/);
  request.items[0].target = "personal";
  db.submit(request);
  assert.throws(() => db.submit({ ...request, batchId: "2" }), /revision/);
  db.submit({
    ...request,
    batchId: "2",
    revision: 2,
    session: "two",
    items: [{ ...classify(s.songs[1]), target: "personal" }],
  });
  db.undo("id", db.project().curator![0].id, 3);
  const second = new LibraryStore(db.root, undefined, true);
  assert.deepEqual(second.project().history.at(-1)!.state.lists[0].keys, [
    s.songs[1],
  ]);
  second.db.close();
});
test(
  "custom playlist art survives workspace and Hezel export",
  { skip: !existsSync("upload") },
  async (t) => {
    const db = setup(t, true),
      s = db.base(db.project()),
      target = s.initial.lists[0].id;
    const original = Buffer.from(s.images[target]);
    const a = await setCover(db, {
      target,
      revision: 1,
      session: "user",
      batchId: "art",
      preset: "aurora",
    });
    const { p, sources } = reopen(bundle(db.project(), db.sources));
    const bytes = load(await experimental(p, sources), "test.hezel", "test");
    assert.deepEqual(bytes.data.playlists, s.data.playlists);
    assert.notDeepEqual(Buffer.from(bytes.images[target]), original);
    assert.deepEqual(
      Buffer.from(bytes.images[target]),
      await sharp(Buffer.from(p.covers![a.event!.coverId!], "base64")).resize(306,306,{fit:"fill"}).png().toBuffer(),
    );
    assert.ok((await square(bytes.images[target])).length > 100);
    assert.deepEqual(Buffer.from(s.images[target]), original);
    const b = await setCover(db, {
      target,
      revision: 2,
      session: "user",
      batchId: "art2",
      preset: "original",
    });
    assert.ok(db.undo("id", a.event!.id, 3).conflict);
    db.undo("id", b.event!.id, 3);
    db.undo("id", a.event!.id, 4);
    assert.equal(db.snapshot().playlists[0].customCover, false);
  },
);
test(
  "two private backups, revision counts and thresholds",
  { skip: !existsSync("upload") },
  async (t) => {
    const db = setup(t, true),
      p = db.project(),
      [old, s] = db.sources;
    const tasks = queues(s, p);
    const counts = db.snapshot().counts;
    assert.equal(counts.songs, s.songs.length);
    assert.equal(counts.versions, tasks.filter(x => x.kind === "versions").length);
    assert.equal(counts.genre, tasks.filter(x => x.kind === "genre").length);
    assert.equal(counts.pending, tasks.filter(x => x.status === "pending").length);
    const rows = { ...old.rows, ...s.rows };
    assert.equal(minus(old.songs, s.songs, rows).length, 0);
    assert.ok(minus(s.songs, old.songs, rows).length > 0);
    assert.ok(compare(old.initial.lists, s.initial.lists, rows).length > 0);
    const match = tasks.find(x => x.candidates[0]?.catalog)!,
      partner = match.candidates[0];
    const pair = {
      revision: 1,
      batchId: "pair",
      session: "test",
      items: [
        {
          key: match.key, reason:"Matching studio version",
          action: "pair" as const,
          partner: partner.key,
          target: partner.playlist,
          sameStudio: true as const,
          hiresCatalog: partner.catalog,
          evidence: [{ ...proof, kind: "release" as const }],
        },
      ],
    };
    assert.throws(() => applyBatch(p, s, pair));
    const simulated = {
      ...pair,
      items: [
        {
          ...pair.items[0],
          evidence: [
            ...pair.items[0].evidence,
            {
              ...proof,
              kind: "hires" as const,
              note: "SIMULATED Hi-Res Lossless " + partner.catalog,
            },
          ],
        },
      ],
    };
    const paired = applyBatch(p, s, simulated);
    const keys = paired.history
      .at(-1)!
      .state.lists.find((l) => l.id === partner.playlist)!.keys;
    assert.equal(keys[keys.indexOf(partner.key) - 1], match.key);
    assert.deepEqual(
      reverse(paired, "batchId", "pair").history.at(-1)!.state,
      p.history[0].state,
    );
    const items = queues(s, p)
      .filter((x) => x.kind === "genre")
      .slice(0, 15)
      .map((x) => ({ ...classify(x.key), newPlaylist: "Test group" }));
    const b = { revision: 1, batchId: "x", session: "s", items };
    assert.throws(
      () => applyBatch(p, s, { ...b, items: items.slice(1) }),
      /15/,
    );
    const next = applyBatch(p, s, b);
    assert.equal(next.history.at(-1)!.state.lists.length, p.history[0].state.lists.length + 1);
    assert.deepEqual(
      reverse(next, "session", "s").history.at(-1)!.state,
      p.history[0].state,
    );
    await assert.rejects(experimental(next, db.sources), /workspace/);
    const copy = reopen(bundle(next, db.sources));
    assert.deepEqual(copy.p, next);
    const edit = structuredClone(p);
    edit.history[0].state.lists[0].keys.reverse();
    const reopened = load(await experimental(edit, db.sources), "temp", "check");
    assert.deepEqual(
      reopened.data.playlists[0].relationships.tracks.data,
      s.data.playlists[0].relationships.tracks.data.slice().reverse(),
    );
  },
);
