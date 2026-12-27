import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";

const base = "http://127.0.0.1:10767/api/v2";
const configDir = join(homedir(), ".config", "musicsync");
const configFile = join(configDir, "cider-agent.json");
const writes = new Set(["create","update","add","remove","move","replace","restore"]);
const sleep = ms => new Promise(r => setTimeout(r,ms));
const validId = id => {
  if (typeof id !== "string" || !/^[a-zA-Z0-9._:-]{1,200}$/.test(id)) throw Error("Invalid playlist ID");
  return encodeURIComponent(id);
};
export async function readAll(path, request) {
  const items = [];
  let total;
  do {
    const r = await request(path + "?offset=" + items.length + "&limit=100");
    if (!Array.isArray(r?.data?.items) || !Number.isInteger(r?.meta?.total) ||
        r.meta.offset !== items.length || r.meta.total < 0 || r.meta.total > 200000)
      throw Error("Invalid Cider pagination");
    total ??= r.meta.total;
    if (total !== r.meta.total || (!r.data.items.length && items.length < total))
      throw Error("Cider library changed or page incomplete");
    items.push(...r.data.items);
    if (items.length > total) throw Error("Invalid Cider count");
  } while (items.length < total);
  return items;
}
export async function executeAction(a, request) {
  const path = a.playlist ? "/playlists/" + validId(a.playlist) : "";
  const tracksPath = a.playlist ? "/library" + path + "/songs" : "";
  const page = () => {
    if (!Number.isInteger(a.offset) || a.offset < 0 || !Number.isInteger(a.limit) || a.limit < 1 || a.limit > 100)
      throw Error("Invalid page");
    return "?offset=" + a.offset + "&limit=" + a.limit;
  };
  const check = async () => {
    const tracks = await readAll(tracksPath,request);
    if (!Array.isArray(a.expectedIds) || tracks.length !== a.expectedIds.length ||
        tracks.some((t,i) => t.id !== a.expectedIds[i])) throw Error("Playlist order changed");
    return tracks;
  };
  switch (a.kind) {
    case "info": return request("/client/info");
    case "playlists": return request("/library/playlists" + page());
    case "songs": return request("/library/songs" + page());
    case "tracks": return request(tracksPath + page());
    case "history": return request(path + "/history");
    case "sync": {
      const songs = await readAll("/library/songs",request);
      const lists = await readAll("/library/playlists",request);
      const playlists = [];
      for (const p of lists) {
        const tracks = await readAll("/library/playlists/" + validId(p.id) + "/songs",request);
        if (p.trackCount != null && p.trackCount !== tracks.length) throw Error("Playlist changed");
        playlists.push({id:p.id,name:p.name,description:p.description,canEdit:p.canEdit,artwork:p.artwork,tracks});
      }
      return {capturedAt:new Date().toISOString(),songs,playlists};
    }
    case "create": {
      const {name,description,parentId,tracks,allowLibraryImport} = a;
      return request("/playlists","POST",{name,description,parentId,tracks,allowLibraryImport});
    }
    case "update": {
      const {name,description,isPublic} = a;
      return request(path,"PATCH",{name,description,isPublic});
    }
    case "add": return request(path+"/tracks","POST",{tracks:a.tracks,allowLibraryImport:a.allowLibraryImport});
    case "remove":
      await check();
      return request(path+"/tracks","DELETE",{ids:a.ids,indices:a.indices});
    case "move":
      await check();
      return request(path+"/tracks/move","POST",{from:a.from,to:a.to});
    case "replace": {
      const before = await check();
      return request(path+"/tracks","PUT",{tracks:a.tracks,expectedTrackCount:before.length,allowLibraryImport:a.allowLibraryImport});
    }
    case "restore":
      await check();
      return request(path+"/history/restore","POST",{timestamp:a.timestamp});
    default: throw Error("Unsupported Cider operation");
  }
}
export async function preimage(a, request) {
  const data = {kind:a.kind,capturedAt:new Date().toISOString()};
  if (a.playlist) {
    const lists = await readAll("/library/playlists",request);
    const matches = lists.filter(p => p.id === a.playlist);
    if (matches.length !== 1) throw Error("Playlist not found or ambiguous");
    data.playlist = matches[0];
    data.tracks = await readAll("/library/playlists/" + validId(a.playlist) + "/songs",request);
    if (data.playlist.trackCount != null && data.playlist.trackCount !== data.tracks.length)
      throw Error("Incomplete playlist pre-image");
  }
  return data;
}
async function json(url, method = "GET", headers = {}, body, timeout = 120000) {
  const r = await fetch(url,{
    method, headers:{...headers,...(body === undefined ? {} : {"content-type":"application/json"})},
    body:body === undefined ? undefined : JSON.stringify(body),
    redirect:"error", signal:AbortSignal.timeout(timeout)
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  const type = r.headers.get("content-type") || "";
  return type.includes("json") ? r.json() : null;
}
function originOf(value) {
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password || u.pathname !== "/" || u.search || u.hash)
    throw Error("Use an HTTPS origin");
  return u.origin;
}
async function setup(origin) {
  const server = originOf(origin);
  const exists = await access(configFile).then(() => true, () => false);
  if (exists) throw Error("Agent configuration already exists; revoke the old agent before pairing again");
  await json(base + "/client/info");
  console.log("Approve MusicSync's Library permission in Cider.");
  const auth = await json(base + "/auth/request","POST",{}, {app_name:"MusicSync",scopes:["library"]},150000);
  if (!auth?.data?.token || !auth.data.scopes?.includes("library")) throw Error("Library permission denied");
  const rl = createInterface({input:process.stdin,output:process.stdout});
  let code;
  try { code = (await rl.question("MusicSync pairing code: ")).trim(); } finally { rl.close(); }
  const pair = await json(server+"/cider-agent/pair","POST",{}, {code,label:hostname().slice(0,100)});
  await mkdir(configDir,{recursive:true,mode:0o700});
  await writeFile(configFile,JSON.stringify({server,cider:auth.data.token,music:pair.token}),{mode:0o600,flag:"wx"});
  console.log("Paired. Credentials saved in " + configFile);
}
async function run() {
  const cfg = JSON.parse(await readFile(configFile,"utf8"));
  const server = originOf(cfg.server);
  const headers = {authorization:"Bearer " + cfg.music};
  const request = (path,method="GET",body) => json(base+path,method,{apptoken:cfg.cider},body);
  while (true) {
    try {
      const job = await json(server+"/cider-agent/next","POST",headers,{});
      if (job?.id) {
        let report;
        const write = writes.has(job.action.kind);
        try {
          if (write) {
            const before = await preimage(job.action,request);
            await json(server+"/cider-agent/jobs/"+job.id+"/preimage","POST",headers,before,180000);
          }
          report = {status:"done",result:await executeAction(job.action,request)};
        } catch {
          report = {status:write ? "unknown" : "failed",result:{error:"Cider operation failed. Inspect Cider before retrying writes."}};
        }
        await json(server+"/cider-agent/jobs/"+job.id+"/result","POST",headers,report,180000);
      }
    } catch { await sleep(10000); }
    await sleep(5000);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === "--setup") await setup(process.argv[3]);
    else if (process.argv[2] === "--run") await run();
    else throw Error("Use --setup https://music.example or --run");
  } catch (e) {
    console.error("MusicSync Cider agent: " + (e.message || "operation failed"));
    process.exitCode = 1;
  }
}
