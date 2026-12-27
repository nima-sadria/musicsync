import {queueDrafts} from "./artwork.ts";
import express from "express";
import { coverSchema, setCover } from "./cover.ts";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import {
  InvalidGrantError,
  InvalidTokenError,
  InvalidRequestError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { LibraryStore } from "./store.ts";
import { rules, batch } from "./engine.ts";
import { CiderBridge } from "./cider.ts";
import { research, request, answer } from "./research.ts";
const secret = () => randomBytes(24).toString("base64url");
const info = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};
type ClientKind = "codex" | "chatgpt";
type LastUse = { tool: string; at: string; demo: boolean };
export function tools(
  get: () => LibraryStore,
  onSuccess?: (tool: string, demo: boolean) => void,
  cider?: CiderBridge,
) {
  const server = new McpServer(
    { name: "MusicSync", version: "2.0.0" },
    { instructions: rules.join("\n") },
  );
  const result = (tool: string, db: LibraryStore, v: unknown) => {
    const text = JSON.stringify(v);
    onSuccess?.(tool, db.demo);
    return { content: [{ type: "text" as const, text }] };
  };
  if (cider) {
    function owner(){
      const db=get()
      if(db.demo) throw Error("Enable the personal workspace first")
      return db
    }
    server.registerTool("start_review",{
      description:"Default for any song, URL or screenshot: extract metadata and start a playlist match with quick=true. Require live web research from at least three independent non-Apple sources on the recording. Assess romantic mood, melancholy, solo, tempo, key and chords separately from genre and call save_review. Set quick=false only for the genre queue (up to 57 tracks). Never changes playlists.",
      inputSchema:request.shape
    },async v=>{const db=owner(),r=research(db);return result("start_review",db,r.batch(r.start(v)))})
    server.registerTool("read_review",{
      description:"Resume latest or specified MusicSync review. Returns next tracks and link to the same preview.",
      inputSchema:{id:z.string().uuid().optional()},annotations:info
    },async v=>{const db=owner(),r=research(db),j=r.read(v.id);const preview=r.preview(j,true);return result("read_review",db,{...r.batch(j),changes:preview.changes,comparedSnapshot:preview.comparedSnapshot,proposals:preview.proposals.map(p=>({name:p.name,count:p.tracks.length,ready:p.ready})),link:preview.link})})
    server.registerTool("save_review",{
      description:"Save to shared draft. Include ballad and one observation per source in order. Three independent non-Apple publishers required or use Unverified with low confidence and no destination. Include artist, title, album and exact existing target ID. If no suitable playlist exists use target=null and suggest a broad newPlaylist name for sourced in-scope tracks. Continue until no tracks remain. Return preview link.",
      inputSchema:{id:z.string().uuid(),version:z.number().int(),...answer.shape},
      annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
    },async ({id,version,...v})=>{const db=owner(),r=research(db),j=r.save(id,version,v);if(j.results.length===j.tasks.length)queueDrafts(db,r.preview(j).proposals);return result("save_review",db,{...r.batch(j),link:r.preview(j).link})})
    server.registerTool("cider_request", {
      description: "Request a fresh Cider snapshot. Wait for cider_job to finish before starting a review.",
      annotations:{readOnlyHint:false, destructiveHint:false, openWorldHint:true},
      inputSchema:{action:z.object({kind:z.literal("sync")}).strict(), agent:z.string().optional()},
    }, async v => {
      return result("cider_request",owner(),cider.enqueue(v.action,false,v.agent));
    });
    server.registerTool("cider_job", {
      description:"Read the result of a Cider request by job ID. A write with unknown status must be checked in Cider before retrying.",
      annotations:info, inputSchema:{job:z.string().min(1).max(100)},
    }, async v => result("cider_job",owner(),cider.job(v.job)));
    server.registerTool("cider_agents", {
      description:"List paired Cider agents and their last contact time.",
      annotations:info, inputSchema:{},
    }, async () => result("cider_agents",owner(),cider.agents()));
    server.registerTool("cider_preview", {
      description:"Preview the latest Cider sync snapshot or a specific sync job. Optionally page through a playlist by exact ID.",
      annotations:info, inputSchema:{job:z.string().optional(), playlist:z.string().optional(), offset:z.number().int().min(0).default(0)},
    }, async v => result("cider_preview",owner(),cider.preview(v.job,v.playlist,v.offset)));
    server.registerTool("cider_preimage", {
      description:"Read the saved pre-write playlist state for a Cider job. Page tracks using offset. This is a recovery record, not an automatic rollback.",
      annotations:info, inputSchema:{job:z.string(), offset:z.number().int().min(0).default(0)},
    }, async v => result("cider_preimage",owner(),cider.preimage(v.job,v.offset)));
  }
  server.registerTool(
    "read_music",
    {
      description:
        "Read workspace, playlists, versions or genre tasks, evidence and progress. Start with overview. Track keys belong to a specific backup. Always distinguish sandbox from owner library.",
      annotations: info,
      inputSchema: {
        view: z.enum(["overview", "tracks", "versions", "genre", "history"]),
        source: z.string().optional(),
        playlist: z.string().optional(),
        query: z.string().optional(),
        status: z.string().optional(),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(50).default(12),
      },
    },
    async (v) => {
      const db = get();
      return result("read_music", db, db.read(v));
    },
  );
  server.registerTool(
    "record_music",
    {
      description:
        "Store sourced decisions in working copy only. classify adds to target playlist ID or newPlaylist (15 distinct songs). pair inserts key before partner in target, document Hi-Res Lossless and catalog ID in hires note. quick logs a screenshot or text identification only. defer uncertain; skip unrelated tracks. Require three independent non-Apple web sources with distinct notes and a ballad assessment for genre. Sandbox uses synthetic data only.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: batch.shape,
    },
    async (v) => {
      const db = get();
      return result("record_music", db, db.submit(v));
    },
  );
  server.registerTool(
    "set_playlist_cover",
    {
      description:
        "Change a personal playlist cover in MusicSync. Use overview target ID and revision, unique batchId and session. Choose one ChatGPT file attachment (JPEG, WebP or PNG), copyFrom playlist ID, or preset (original resets it). Square crop. Never edits Apple Music. Undo via undo_music.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: coverSchema,
      _meta: { "openai/fileParams": ["file"] },
    },
    async (v) => {
      const db = get();
      return result("set_playlist_cover", db, await setCover(db, v));
    },
  );
  server.registerTool(
    "undo_music",
    {
      description:
        "Reverse one action, a batch, or a session in the working copy. Get identifiers from history.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        field: z.enum(["session", "id", "batchId"]),
        id: z.string(),
        revision: z.number().int(),
      },
    },
    async (v) => {
      const db = get();
      return result("undo_music", db, db.undo(v.field, v.id, v.revision));
    },
  );
  return server;
}
export function gateway(
  origin: string,
  get: () => LibraryStore,
  persistent?: DatabaseSync,
  cider?: CiderBridge,
) {
  const api = express(),
    issuer = new URL(origin),
    resource = new URL("/mcp", issuer);
  const clients = new Map<string, any>(),
    pending = new Map<string, any>(),
    codes = new Map<string, any>();
  const db = persistent ?? new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE IF NOT EXISTS oauth_clients(origin TEXT,id TEXT,info TEXT,PRIMARY KEY(origin,id));CREATE TABLE IF NOT EXISTS oauth_sessions(origin TEXT,digest TEXT PRIMARY KEY,client TEXT,family TEXT,kind TEXT,expiry INTEGER);CREATE INDEX IF NOT EXISTS oauth_family ON oauth_sessions(family)",
  );
  const now = () => Math.floor(Date.now() / 1000);
  const digest = (v: string) => createHash("sha256").update(v).digest("hex");
  const lookup = (v: string) =>
    db
      .prepare("SELECT * FROM oauth_sessions WHERE origin=? AND digest=?")
      .get(origin, digest(v));
  function grant(clientId: string, family = secret()) {
    const access = secret(),
      refresh = secret(),
      seconds = 8 * 3600;
    db.prepare("DELETE FROM oauth_sessions WHERE expiry<=?").run(now());
    const add = db.prepare("INSERT INTO oauth_sessions VALUES(?,?,?,?,?,?)");
    add.run(
      origin,
      digest(access),
      clientId,
      family,
      "access",
      now() + seconds,
    );
    add.run(
      origin,
      digest(refresh),
      clientId,
      family,
      "refresh",
      now() + 90 * 86400,
    );
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: "Bearer",
      expires_in: seconds,
      scope: "music",
    };
  }
  function atomic<T>(f: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const out = f();
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  let pin = "",
    timeout = 0;
  function issue() {
    pin = secret();
    timeout = Date.now() + 300000;
    return pin;
  }
  const activity = new Map<string, LastUse>();
  function reset() {
    activity.clear();
    pin = "";
    clients.clear();
    pending.clear();
    codes.clear();
    db.prepare("DELETE FROM oauth_sessions WHERE origin=?").run(origin);
    db.prepare("DELETE FROM oauth_clients WHERE origin=?").run(origin);
  }
  function check(client: string, code: string) {
    const v = codes.get(code);
    if (!v || v.client !== client || v.exp < Date.now())
      throw new InvalidGrantError("Expired code");
    return v;
  }
  const provider: OAuthServerProvider = {
    clientsStore: {
      getClient: (id) =>
        clients.get(id) ??
        JSON.parse(
          String(
            db
              .prepare("SELECT info FROM oauth_clients WHERE origin=? AND id=?")
              .get(origin, id)?.info ?? "null",
          ),
        ) ??
        undefined,
      registerClient: (c) => {
        if (
          !c.redirect_uris.length ||
          !c.redirect_uris.every((x) => {
            if (
              /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(
                x,
              )
            )
              return true;
            const port =
              /^http:\/\/(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})\/callback(?:\/[A-Za-z0-9_-]{12})?$/.exec(
                x,
              )?.[1];
            return !!port && Number(port) <= 65535;
          }) ||
          new Set(c.redirect_uris.map((x) => new URL(x).protocol)).size !== 1
        )
          throw new InvalidRequestError("Expected ChatGPT or Codex callback");
        if (clients.size >= 1000) throw new InvalidRequestError("Client limit");
        const client = {
          ...c,
          client_id: secret(),
          client_id_issued_at: Math.floor(Date.now() / 1000),
        };
        clients.set(client.client_id, client);
        return client;
      },
    },
    async authorize(client, params, res) {
      if (
        !params.codeChallenge ||
        !client.redirect_uris.includes(params.redirectUri) ||
        (params.resource && params.resource.href !== resource.href)
      )
        throw new InvalidRequestError("Invalid authorization");
      const nonce = secret();
      const callback = new URL(params.redirectUri);
      const app = callback.protocol === "http:" ? "Codex" : "ChatGPT";
      pending.set(nonce, {
        ...params,
        client: client.client_id,
        exp: Date.now() + 300000,
      });
      res
        .set(
          "Content-Security-Policy",
          `default-src 'none'; form-action 'self' ${callback.origin}; frame-ancestors 'none'`,
        )
        .send(
          `<!doctype html><meta charset=utf-8><title>MusicSync</title><h1>Connect MusicSync to ${app}</h1><p>Allows reading metadata and updating the working copy. No Apple access. In MusicSync Curator, generate a one-time owner code. Enter only the code here, never the panel password.</p><form method=post action="/link"><input type=hidden name=nonce value="` +
            nonce +
            `"><input name=pin type=password required autocomplete=off><button>Authorize ${app}</button></form>`,
        );
    },
    async challengeForAuthorizationCode(client, code) {
      return check(client.client_id, code).codeChallenge;
    },
    async exchangeAuthorizationCode(client, code, _, redirect, target) {
      const v = check(client.client_id, code);
      if (
        redirect !== v.redirectUri ||
        (target && target.href !== resource.href)
      )
        throw new InvalidGrantError("Wrong target");
      codes.delete(code);
      return atomic(() => {
        db.prepare("INSERT OR REPLACE INTO oauth_clients VALUES (?,?,?)").run(
          origin,
          client.client_id,
          JSON.stringify(client),
        );
        return grant(client.client_id);
      });
    },
    async exchangeRefreshToken(client, token, scopes, target) {
      const row = lookup(token);
      if (
        !row ||
        row.client !== client.client_id ||
        Number(row.expiry) <= now() ||
        (target && target.href !== resource.href) ||
        scopes?.some((s) => s !== "music")
      )
        throw new InvalidGrantError("Invalid refresh grant");
      if (row.kind === "spent") {
        db.prepare(
          "DELETE FROM oauth_sessions WHERE origin=? AND family=?",
        ).run(origin, row.family);
        throw new InvalidGrantError("Reused refresh grant");
      }
      if (row.kind !== "refresh")
        throw new InvalidGrantError("Refresh required");
      return atomic(() => {
        db.prepare("UPDATE oauth_sessions SET kind='spent' WHERE digest=?").run(
          digest(token),
        );
        return grant(client.client_id, String(row.family));
      });
    },
    async verifyAccessToken(token) {
      const row = lookup(token);
      if (!row || row.kind !== "access" || Number(row.expiry) <= now())
        throw new InvalidTokenError("Sign in required");
      return {
        token,
        clientId: String(row.client),
        resource,
        expiresAt: Number(row.expiry),
        scopes: ["music"],
      };
    },
    async revokeToken(client, req) {
      const row = lookup(req.token);
      if (row?.client === client.client_id)
        db.prepare(
          "DELETE FROM oauth_sessions WHERE origin=? AND family=?",
        ).run(origin, row.family);
    },
  };
  api.disable("x-powered-by");
  api.use((r, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      r.headers.origin &&
      r.headers.origin !== issuer.origin &&
      r.headers.origin !== "https://chatgpt.com"
    ) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  api.post(
    "/link",
    express.urlencoded({ extended: false, limit: "4kb" }),
    (r, res) => {
      const v = pending.get(r.body.nonce);
      if (
        !v ||
        v.exp < Date.now() ||
        !pin ||
        Date.now() > timeout ||
        pin !== r.body.pin
      ) {
        res
          .status(403)
          .send(
            "Invalid or expired pairing. Generate a new code in MusicSync.",
          );
        return;
      }
      pending.delete(r.body.nonce);
      pin = "";
      const code = secret(),
        location = new URL(v.redirectUri);
      codes.set(code, { ...v, exp: Date.now() + 60000 });
      location.searchParams.set("code", code);
      if (v.state) location.searchParams.set("state", v.state);
      res.redirect(303, location.href);
    },
  );
  api.use(
    mcpAuthRouter({
      issuerUrl: issuer,
      provider,
      resourceServerUrl: resource,
      scopesSupported: ["music"],
      resourceName: "MusicSync",
    }),
  );
  api.post(
    "/mcp",
    requireBearerAuth({
      verifier: provider,
      expectedResource: resource,
      resourceMetadataUrl: origin + "/.well-known/oauth-protected-resource/mcp",
    }),
    express.json({ limit: "512kb" }),
    async (req, res) => {
      const clientId = req.auth?.clientId;
      const server = tools(get, (tool, demo) => {
        if (clientId)
          activity.set(clientId, { tool, demo, at: new Date().toISOString() });
      }, cider);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );
  api.all("/mcp", (_, res) => {
    res.sendStatus(405);
  });
  function connections() {
    const rows = db
      .prepare(
        "SELECT DISTINCT info FROM oauth_clients JOIN oauth_sessions ON oauth_clients.id=oauth_sessions.client AND oauth_clients.origin=oauth_sessions.origin WHERE oauth_clients.origin=? AND kind IN ('refresh','access') AND expiry>?",
      )
      .all(origin, now());
    const last: Partial<Record<ClientKind, LastUse>> = {};
    const linked = { codex: false, chatgpt: false, last };
    for (const row of rows) {
      const client = JSON.parse(String(row.info));
      const kind: ClientKind =
        new URL(client.redirect_uris[0]).hostname === "chatgpt.com"
          ? "chatgpt"
          : "codex";
      linked[kind] = true;
      const use = activity.get(client.client_id);
      if (use && use.at > (last[kind]?.at ?? "")) last[kind] = use;
    }
    return linked;
  }
  return { api, issue, reset, connections };
}
