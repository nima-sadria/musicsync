import express from "express";
import { createHash, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const token = () => randomBytes(32).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const id = z.string().min(1).max(200).regex(/^[a-zA-Z0-9._:-]+$/);
const ref = z.object({ id, type: z.enum(["library-songs","library-music-videos","songs","music-videos"]) }).strict();
const refs = z.array(ref).max(500);
const expected = z.array(id).max(100000);
const page = { offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(100) };
export const ciderAction = z.discriminatedUnion("kind", [
  z.object({kind:z.literal("info")}).strict(),
  z.object({kind:z.literal("sync")}).strict(),
  z.object({kind:z.literal("playlists"), ...page}).strict(),
  z.object({kind:z.literal("songs"), ...page}).strict(),
  z.object({kind:z.literal("tracks"), playlist:id, ...page}).strict(),
  z.object({kind:z.literal("history"), playlist:id}).strict(),
  z.object({kind:z.literal("create"), name:z.string().min(1).max(200), description:z.string().max(1000).optional(), parentId:id.optional(), tracks:refs.max(100).optional(), allowLibraryImport:z.boolean().default(false)}).strict(),
  z.object({kind:z.literal("update"), playlist:id, name:z.string().min(1).max(200).optional(), description:z.string().max(1000).optional(), isPublic:z.boolean().optional()}).strict(),
  z.object({kind:z.literal("add"), playlist:id, tracks:refs.min(1).max(100), allowLibraryImport:z.boolean().default(false)}).strict(),
  z.object({kind:z.literal("remove"), playlist:id, ids:z.array(id).max(500).optional(), indices:z.array(z.number().int().min(0)).max(500).optional(), expectedIds:expected}).strict(),
  z.object({kind:z.literal("move"), playlist:id, from:z.number().int().min(0), to:z.number().int().min(0), expectedIds:expected}).strict(),
  z.object({kind:z.literal("replace"), playlist:id, tracks:refs, expectedIds:expected, allowLibraryImport:z.boolean().default(false)}).strict(),
  z.object({kind:z.literal("restore"), playlist:id, timestamp:z.string().datetime(), expectedIds:expected}).strict(),
]);
export const isCiderWrite = (kind:string) => !["info","sync","playlists","songs","tracks","history"].includes(kind);

export class CiderBridge {
  router = express.Router();
  constructor(private db: DatabaseSync, private origin = "") {
    db.exec(`CREATE TABLE IF NOT EXISTS cider_pair (digest TEXT PRIMARY KEY, expiry INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS cider_agents (id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS cider_jobs (id TEXT PRIMARY KEY, agent TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL, lease INTEGER, result TEXT);
      CREATE TABLE IF NOT EXISTS cider_preimages (job TEXT PRIMARY KEY, data TEXT NOT NULL);`);
    // The Cider renderer has a different origin. These routes use bearer tokens only.
    this.router.use((req,res,next)=>{
      res.set({"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Methods":"POST",
        "Access-Control-Allow-Headers":"Authorization,Content-Type","Cache-Control":"no-store"});
      if(req.method==="OPTIONS") return void res.sendStatus(204);
      next();
    });
    let attempts = 0, windowEnd = 0;
    this.router.post("/pair", express.json({limit:"4kb"}), (req,res) => {
      const now = Date.now();
      if (now > windowEnd) { attempts = 0; windowEnd = now + 60000; }
      if (++attempts > 30) return void res.sendStatus(429);
      const parsed = z.object({code:z.string().max(100), label:z.string().min(1).max(100)}).strict().safeParse(req.body);
      if (!parsed.success) return void res.sendStatus(400);
      const digest = hash(parsed.data.code);
      const row = db.prepare("DELETE FROM cider_pair WHERE digest=? AND expiry>? RETURNING digest").get(digest,now);
      if (!row) return void res.sendStatus(401);
      const secret = token(), agent = token();
      db.prepare("INSERT INTO cider_agents(id,digest,label,created) VALUES(?,?,?,?)").run(agent,hash(secret),parsed.data.label,now);
      res.json({agent,token:secret});
    });
    this.router.use((req,res,next) => {
      const auth = req.headers.authorization;
      const row = auth?.startsWith("Bearer ") && db.prepare("SELECT id FROM cider_agents WHERE digest=? AND revoked=0").get(hash(auth.slice(7)));
      if (!row) return void res.sendStatus(401);
      res.locals.agent = row.id;
      db.prepare("UPDATE cider_agents SET seen=? WHERE id=?").run(Date.now(),String(row.id));
      next();
    });
    this.router.use(express.json({limit:"32mb"}));
    this.router.post("/next", (_req,res) => {
      const agent = String(res.locals.agent), now = Date.now();
      // A lost write response has an unknown outcome. Never automatically retry it.
      const stale = db.prepare("SELECT id,action FROM cider_jobs WHERE agent=? AND status='running' AND lease<?").all(agent,now);
      for (const job of stale) {
        const action = JSON.parse(String(job.action));
        db.prepare("UPDATE cider_jobs SET status=?,result=? WHERE id=?").run(isCiderWrite(action.kind) ? "unknown" : "failed",JSON.stringify({error:"Agent lease expired; inspect Cider before retrying writes."}),String(job.id));
      }
      const job = db.prepare("UPDATE cider_jobs SET status='running',lease=? WHERE id=(SELECT id FROM cider_jobs WHERE agent=? AND status='queued' ORDER BY created LIMIT 1) RETURNING id,action").get(now+30*60000,agent);
      res.json(job ? {id:job.id, action:JSON.parse(String(job.action))} : null);
    });
    this.router.post("/jobs/:id/result", (req,res) => {
      const body = z.object({status:z.enum(["done","failed","unknown"]), result:z.unknown()}).strict().safeParse(req.body);
      if (!body.success) return void res.sendStatus(400);
      const changed = db.prepare("UPDATE cider_jobs SET status=?,result=? WHERE id=? AND agent=? AND status='running'").run(body.data.status,JSON.stringify(body.data.result ?? null),String(req.params.id),String(res.locals.agent));
      res.sendStatus(changed.changes ? 200 : 409);
    });
    this.router.post("/jobs/:id/preimage", (req,res) => {
      const job = db.prepare("SELECT action FROM cider_jobs WHERE id=? AND agent=? AND status='running'").get(String(req.params.id),String(res.locals.agent));
      if (!job || !isCiderWrite(JSON.parse(String(job.action)).kind) || !req.body || typeof req.body !== "object")
        return void res.sendStatus(400);
      db.prepare("INSERT OR IGNORE INTO cider_preimages VALUES (?,?)").run(String(req.params.id),JSON.stringify(req.body));
      res.json({ok:true});
    });
  }
  pairCode() {
    const code = token();
    this.db.prepare("DELETE FROM cider_pair WHERE expiry<=?").run(Date.now());
    this.db.prepare("INSERT INTO cider_pair VALUES (?,?)").run(hash(code),Date.now()+600000);
    return {code, expiresIn:600, origin:this.origin};
  }
  agents() {
    return this.db.prepare("SELECT id,label,created,seen,revoked FROM cider_agents ORDER BY created DESC").all();
  }
  revoke(agent:string) {
    this.db.prepare("UPDATE cider_agents SET revoked=1 WHERE id=?").run(agent);
    this.db.prepare("UPDATE cider_jobs SET status='unknown' WHERE agent=? AND status='running'").run(agent);
    this.db.prepare("UPDATE cider_jobs SET status='failed' WHERE agent=? AND status='queued'").run(agent);
  }
  enqueue(raw:unknown, confirmed:boolean, agent?:string) {
    const action = ciderAction.parse(raw);
    if (isCiderWrite(action.kind) && !confirmed) throw Error("Explicit confirmation is required for Cider writes.");
    if (!agent && Number(this.db.prepare("SELECT count(*) AS n FROM cider_agents WHERE revoked=0 AND seen IS NOT NULL").get()?.n) > 1)
      throw Error("Select a specific Cider agent.");
    const row = agent
      ? this.db.prepare("SELECT id FROM cider_agents WHERE id=? AND revoked=0").get(agent)
      : this.db.prepare("SELECT id FROM cider_agents WHERE revoked=0 AND seen IS NOT NULL ORDER BY seen DESC LIMIT 1").get();
    if (!row) throw Error("Pair a Cider agent in MusicSync first.");
    if(action.kind==="sync"){
      const prior=this.db.prepare("SELECT id,status FROM cider_jobs WHERE agent=? AND json_extract(action,'$.kind')='sync' AND (status='queued' OR (status='running' AND lease>?)) ORDER BY created DESC LIMIT 1").get(String(row.id),Date.now())
      if(prior)return {job:String(prior.id),status:String(prior.status)}
    }
    const job = token();
    this.db.prepare("INSERT INTO cider_jobs(id,agent,action,status,created) VALUES(?,?,?,'queued',?)").run(job,String(row.id),JSON.stringify(action),Date.now());
    return {job, status:"queued"};
  }
  job(job:string) {
    const row = this.db.prepare("SELECT id,action,status,created,result FROM cider_jobs WHERE id=?").get(job);
    if (!row) throw Error("Job not found");
    const action = JSON.parse(String(row.action));
    let result = row.result ? JSON.parse(String(row.result)) : null;
    if (action.kind === "sync" && row.status === "done" && result?.playlists)
      result = {capturedAt:result.capturedAt, songs:result.songs?.length, playlists:result.playlists.length};
    const preimage = this.db.prepare("SELECT data FROM cider_preimages WHERE job=?").get(job);
    return {id:row.id, status:row.status, created:row.created, action, result, hasPreimage:!!preimage};
  }
  preimage(job:string, offset = 0) {
    const row = this.db.prepare("SELECT data FROM cider_preimages WHERE job=?").get(job);
    if (!row) return null;
    const data = JSON.parse(String(row.data));
    if (!Array.isArray(data.tracks)) return data;
    return {...data, tracks:data.tracks.slice(offset,offset+100), total:data.tracks.length};
  }
  preview(job?:string, playlist?:string, offset = 0) {
    const row = job
      ? this.db.prepare("SELECT id,result FROM cider_jobs WHERE id=? AND status='done'").get(job)
      : this.db.prepare("SELECT id,result FROM cider_jobs WHERE status='done' AND json_extract(action,'$.kind')='sync' ORDER BY created DESC LIMIT 1").get();
    if (!row) return null;
    const data = JSON.parse(String(row.result));
    if (!Array.isArray(data?.playlists)) throw Error("Not a sync snapshot");
    if (playlist) {
      const p = data.playlists.find((v:any) => v.id === playlist);
      if (!p) throw Error("Playlist not found");
      return {job:row.id, playlist:{...p, tracks:p.tracks.slice(offset,offset+100)}, total:p.tracks.length};
    }
    return {job:row.id,capturedAt:data.capturedAt,songs:data.songs?.length,
      playlists:data.playlists.map(({tracks,...p}:any) => ({...p,trackCount:tracks.length}))};
  }
}
