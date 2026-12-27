import { runLink } from "./tunnel.ts";
let endLink: (() => void) | undefined;
import express from "express";
import { readFileSync } from "node:fs";
import { panel } from "./panel.ts";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { LibraryStore } from "./store.ts";
import { vault } from "./vault.ts";
import { restoreWorkspace } from "./restore.ts";
import { gateway } from "./gateway.ts";
import { CiderBridge } from "./cider.ts";
import { artwork } from "./artwork.ts";
import { assistant } from "./assistant.ts";
import { rules, queues } from "./engine.ts";
import { reopen, validate } from "../src/core.ts";
const root = resolve(process.env.DATA_DIR || "data");
const real = new LibraryStore(
    root,
    resolve(process.env.IMPORT_DIR || "upload"),
  ),
  test = new LibraryStore(root + "/test", undefined, true);
const files = vault(real);
let active = test,
  remote: ReturnType<typeof gateway> | undefined,
  url = "",
  status = "Disconnected",
  processTunnel: ReturnType<typeof spawn> | undefined;
const port = Number(process.env.PORT || 8080);
real.db.exec(
  "CREATE TABLE IF NOT EXISTS mcp_mode(origin TEXT PRIMARY KEY, personal INTEGER)",
);
function saveMode(personal: boolean) {
  if (process.env.PUBLIC_ORIGIN)
    real.db
      .prepare("INSERT OR REPLACE INTO mcp_mode VALUES (?,?)")
      .run(process.env.PUBLIC_ORIGIN, Number(personal));
}
const bridge = express();
const local = express();
const cider = new CiderBridge(real.db, process.env.PUBLIC_ORIGIN || "");
bridge.use("/cider-agent", cider.router);
bridge.disable("x-powered-by");
// Public, data-free installer artifacts. Other panel resources require sign-in.
bridge.get(["/install.sh", "/cider-agent.ps1", "/cider-agent.mjs", "/install-cider-linux.sh"], (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(resolve("dist", req.path.slice(1)));
});
// Installation metadata and icons contain no account or library data.
bridge.get(["/manifest.webmanifest", "/sw.js", "/offline.html",
  "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"], (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(resolve("dist", "." + req.path));
});
if (process.env.PANEL_HASH_FILE) {
  if (!process.env.PUBLIC_ORIGIN) throw Error("Panel requires PUBLIC_ORIGIN");
  bridge.use(
    panel(
      process.env.PUBLIC_ORIGIN,
      readFileSync(process.env.PANEL_HASH_FILE, "utf8").trim(),
      local,
    resolve(root, "panel-credentials.json"),
    ),
  );
}
bridge.use((req, res, next) =>
  remote ? remote.api(req, res, next) : res.sendStatus(503),
);
bridge.listen(
  Number(process.env.MCP_PORT || 8091),
  process.env.MCP_BIND || "127.0.0.1",
);
// HTTPS Compose publishes the panel on 8080. The same bridge serves the panel,
// MCP and agent endpoints there when the panel is enabled in a container.
if (process.env.PANEL_HASH_FILE && process.env.DOCKER && port !== Number(process.env.MCP_PORT || 8091))
  bridge.listen(port, "0.0.0.0");
function connect(origin: string) {
  const u = new URL(origin);
  if (u.protocol !== "https:" || u.origin !== origin)
    throw Error("HTTPS origin required");
  remote?.reset();
  active =
    process.env.PUBLIC_ORIGIN &&
    real.rev() &&
    real.db.prepare("SELECT personal FROM mcp_mode WHERE origin=?").get(origin)
      ?.personal === 1 &&
    test.project().curator?.some((e) => e.undone)
      ? real
      : test;
  url = "";
  remote = gateway(
    origin,
    () => active,
    process.env.PUBLIC_ORIGIN ? real.db : undefined,
    cider,
  );
  if (process.env.PUBLIC_ORIGIN) url = origin + "/mcp";
  status = "Verifying HTTPS…";
  const gatewayInstance = remote;
  async function check() {
    for (let attempt = 0; attempt < 6; attempt++) {
      if (remote !== gatewayInstance) return;
      try {
        const response = await fetch(
          origin + "/.well-known/oauth-protected-resource/mcp",
          { redirect: "error", signal: AbortSignal.timeout(5000) },
        );
        const meta = (await response.json()) as any;
        if (remote === gatewayInstance && meta.resource === origin + "/mcp") {
          url = origin + "/mcp";
          status = "Ready";
          return;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (remote === gatewayInstance) {
      if (process.env.PUBLIC_ORIGIN) {
        status = "LAN ready · HTTPS pending";
        setTimeout(() => {
          if (remote === gatewayInstance) void check();
        }, 45000).unref();
        return;
      }
      status = "HTTPS check failed";
      remote = undefined;
      url = "";
      active = test;
      endLink?.();
      processTunnel?.kill();
    }
  }
  void check();
}
function tunnel() {
  if (remote) return;
  if (process.env.PUBLIC_ORIGIN) {
    connect(process.env.PUBLIC_ORIGIN);
    return;
  }
  if (processTunnel || endLink || remote) return;
  if (process.env.TUNNEL !== "cloudflare") {
    status = "Connecting…";
    endLink = runLink(Number(process.env.MCP_PORT || 8091), connect, (why) => {
      url = "";
      remote = undefined;
      active = test;
      endLink = undefined;
      status = why;
    });
    return;
  }
  status = "Connecting…";
  const child = spawn(
    "cloudflared",
    [
      "tunnel",
      "--no-autoupdate",
      "--protocol",
      "http2",
      "--url",
      "http://127.0.0.1:" + (process.env.MCP_PORT || 8091),
    ],
    { windowsHide: true },
  );
  processTunnel = child;
  child.stderr?.on("data", (b) => {
    const link = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/);
    if (link && !remote) connect(link[0]);
  });
  const stop = () => {
    if (processTunnel === child) {
      status = "Tunnel unavailable";
      url = "";
      remote = undefined;
      active = test;
      processTunnel = undefined;
    }
  };
  child.once("error", stop);
  child.once("exit", stop);
}
local.disable("x-powered-by");
local.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.headers["x-studio"] !== "1" ||
    (!res.locals.panel &&
      (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "") ||
        (req.headers.origin &&
          req.headers.origin !== "http://" + req.headers.host)))
  ) {
    res.sendStatus(403);
    return;
  }
  next();
});
local.use("/api/cider/artwork",artwork(real).router);
local.use("/api/cider/reviews",assistant(real));
local.get("/api/cider/agents", (_, res) => res.json(cider.agents()));
local.get("/api/cider/preview", (req, res) => {
  try {
    const job = typeof req.query.job === "string" ? req.query.job : undefined;
    const playlist = typeof req.query.playlist === "string" ? req.query.playlist : undefined;
    const offset = Math.max(0, Number(req.query.offset) || 0);
    res.json(cider.preview(job,playlist,offset));
  } catch { res.sendStatus(400); }
});
local.get("/api/cider/job/:id", (req, res) => {
  try { res.json(cider.job(req.params.id)); } catch { res.sendStatus(404); }
});
local.post("/api/cider/sync", express.json({limit:"4kb"}), (req, res) => {
  try { res.json(cider.enqueue({kind:"sync"},false,typeof req.body?.agent === "string" ? req.body.agent : undefined)); }
  catch (e) { res.status(400).json({error:String(e)}); }
});
local.post("/api/cider/pair", (_, res) => res.json(cider.pairCode()));
local.post("/api/cider/revoke", express.json({limit:"4kb"}), (req, res) => {
  if (typeof req.body?.id !== "string") return void res.sendStatus(400);
  cider.revoke(req.body.id);
  res.json({ok:true});
});
local.get("/api/status", (req, res) => {
  if (req.query.brief === "1") {
    res.json({ revision: real.rev(), files: real.sources.map(s => ({ name: s.name, uid: s.uid })) });
    return;
  }
  res.json({
    clients: remote?.connections(),
    status,
    url,
    fixed: !!process.env.PUBLIC_ORIGIN,
    demo: active.demo,
    revision: real.rev(),
    rules,
    files: real.sources.map((s) => ({ name: s.name, uid: s.uid })),
    test: test.snapshot(),
    testHistory: test.project().curator || [],
  });
});
local.post("/api/connect", (_, res) => {
  tunnel();
  res.json({ status });
});
local.post("/api/disconnect", (_, res) => {
  saveMode(false);
  remote?.reset();
  remote = undefined;
  active = test;
  url = "";
  status = "Disconnected";
  endLink?.();
  processTunnel?.kill();
  processTunnel = undefined;
  res.json({ status });
});
local.post("/api/pair", (_, res) => {
  if (!remote) throw Error("Connect the tunnel first");
  res.json({ pin: remote.issue() });
});
local.post("/api/switch", express.json(), (r, res) => {
  if (
    r.body.real &&
    (!test.project().curator?.some((e) => e.undone) || !real.rev())
  )
    throw Error("Complete a test change and undo first.");
  if (typeof r.body.real !== "boolean") throw Error("Choose library mode");
  saveMode(r.body.real);
  active = r.body.real ? real : test;
  res.json({ demo: active.demo });
});
local.get("/api/workspace", (_, res) => {
  const p = real.project();
  res.json({ p, ...real.snapshot(), tasks: queues(real.base(p), p) });
});
const compress = promisify(gzip);
let sessionCache: { key: string; json: string; compressed?: Promise<Buffer> } | undefined;
local.get("/api/session", async (req, res) => {
  const revision = real.rev(), files = real.sources.map(s => ({ name: s.name, uid: s.uid }));
  const key = revision + ":" + files.map(f => f.uid).join(",");
  if (!sessionCache || sessionCache.key !== key)
    sessionCache = { key, json: JSON.stringify({ p: real.project(), revision, files }) };
  const cached = sessionCache;
  res.vary("Accept-Encoding");
  if (req.acceptsEncodings("gzip", "identity") === "gzip") {
    cached.compressed ??= compress(cached.json);
    const bytes = await cached.compressed;
    res.type("application/json").set("Content-Encoding", "gzip").send(bytes);
  } else res.type("application/json").send(cached.json);
});
local.get("/api/file/:uid", (r, res) => {
  const s = real.sources.find((s) => s.uid === r.params.uid);
  if (!s) throw Error("Missing file");
  res.type("application/octet-stream").send(Buffer.from(s.bytes));
});
local.get("/api/archive/:id", (r, res) => {
  const row = real.db
    .prepare("SELECT bytes FROM archives WHERE id=?")
    .get(r.params.id);
  if (!row) throw Error("Unknown archive");
  res
    .type("application/octet-stream")
    .send(Buffer.from(row.bytes as Uint8Array));
});
const binary = express.raw({
  type: "application/octet-stream",
  limit: "256mb",
});
local.get("/api/vault", (_, res) => res.json({ files: files.list(), storage: resolve(root, "vault"), retention: "No automatic deletion" }));
local.get("/api/vault/:id", (req, res) => {
  const f = files.get(req.params.id);
  res.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(String(f.name)));
  res.type("application/octet-stream").send(f.bytes);
});
// A normal link lets iOS Safari handle the download with a fresh user gesture.
local.get("/download/:id", (req, res) => {
  const f = files.get(req.params.id);
  const filename = encodeURIComponent(f.name).replace(/['()]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  res.set({ "Content-Disposition": "attachment; filename*=UTF-8''" + filename, "Cache-Control": "private, no-store" });
  res.type("application/octet-stream").send(f.bytes);
});
local.post("/api/vault", binary, (req, res) => {
  const direction = String(req.query.direction);
  const format = String(req.query.format).toLowerCase();
  if (direction !== "inbox" && direction !== "outbox") { res.sendStatus(400); return; }
  if (!Buffer.isBuffer(req.body)) { res.sendStatus(400); return; }
  const id = files.put(req.body, String(req.query.name || "file." + format), direction, format);
  res.status(201).json({ id });
});
local.post("/api/archive", binary, (r, res) => {
  reopen(r.body);
  res.json({ id: real.archive(r.body) });
});
local.post("/api/workspace/restore", binary, (req, res) => {
  const revision = Number(req.query.revision);
  if (!Number.isSafeInteger(revision) || !Buffer.isBuffer(req.body)) { res.sendStatus(400); return; }
  const next = restoreWorkspace(real, req.body, revision);
  for (const s of real.sources) files.put(s.bytes, s.name, "inbox", "hezel", undefined, s);
  res.json({ revision: next });
});
local.post("/api/file", binary, (r, res) => {
  const uid = real.add(
    new Uint8Array(r.body),
    String(r.query.name || "backup.hezel").slice(0, 256),
  );
  files.put(new Uint8Array(r.body), String(r.query.name || "backup.hezel").slice(0, 256), "inbox", "hezel", undefined,
    real.sources.find(s => s.uid === uid));
  if (!real.rev()) {
    const s = real.sources[0];
    real.save(
      {
        base: s.uid,
        ref: s.uid,
        history: [
          { state: s.initial, label: "Import", date: new Date().toISOString() },
        ],
        cursor: 0,
        log: [],
        marks: [],
      },
      0,
      "Import",
    );
  }
  res.json({ uid });
});
local.post("/api/project", express.json({ limit: "128mb" }), (r, res) => {
  const { p, revision } = r.body;
  validate(p, real.sources);
  res.json({ revision: real.save(p, revision, "Editor") });
});
local.post("/api/batch", express.json({ limit: "512kb" }), (r, res) => {
  res.json(real.submit(r.body));
});
local.post("/api/undo", express.json(), (r, res) => {
  const { field, id, revision } = r.body;
  if (!["id", "batchId", "session"].includes(field))
    throw Error("Bad selector");
  res.json(real.undo(field, id, revision));
});
local.use(
  express.static(resolve("dist"), {
    setHeaders: (r) => {
      r.setHeader("Cache-Control", "private, no-store");
      r.setHeader("X-Frame-Options", "DENY");
      r.setHeader("Referrer-Policy", "same-origin");
    },
  }),
);
local.use(((err, req, res, next) => {
  res.status(400).json({ error: err.message });
}) as express.ErrorRequestHandler);
if (!process.env.PANEL_HASH_FILE)
  local.listen(port, process.env.DOCKER ? "0.0.0.0" : "127.0.0.1", () =>
    console.log("MusicSync ready", port),
  );
if (process.env.AUTO_CONNECT === "1") tunnel();
