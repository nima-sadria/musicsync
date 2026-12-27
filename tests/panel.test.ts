import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { panel } from "../server/panel.ts";
import sharp from "sharp";
test("Private panel session, origin, OAuth separation and sign out", async (t) => {
  const a = express(),
    local = express(),
    password = randomBytes(32).toString("hex");
  local.get("/api/status", (_, r) => r.json({ ok: true }));
  local.get("/download/test", (_, r) => r.send("download"));
  const srv = a.listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  t.after(() => {
    srv.closeAllConnections();
    srv.close();
  });
  const base = "http://127.0.0.1:" + (srv.address() as { port: number }).port;
  const origin = base.replace("http:", "https:");
  a.use(
    panel(origin, createHash("sha256").update(password).digest("hex"), local),
  );
  a.get("/authorize", (_, r) => r.send("oauth"));
  const post = (path: string, pass: string, from = origin, cookie = "") =>
    fetch(base + path, {
      method: "POST",
      headers: { origin: from, cookie },
      redirect: "manual",
      body: new URLSearchParams({ username: "admin", password: pass }),
    });
  const loginPage = await (await fetch(base)).text();
  assert.match(loginPage, /Sign in/);
  const review="00000000-0000-4000-8000-000000000001"
  assert.ok((await (await fetch(base+"/?review="+review)).text()).includes('name="review" value="'+review+'"'))
  for(const target of [review,"//example.org"]){
    const result=await fetch(base+"/login",{method:"POST",headers:{origin},redirect:"manual",body:new URLSearchParams({username:"admin",password,review:target})})
    assert.equal(result.headers.get('location'), target===review?"/?review="+review+"#curator":"/")
  }
  assert.match(loginPage, /rel="manifest"/);
  for (const tab of ["#curator", "#covers", "//example.org"]) {
    const response = await fetch(base+"/login", {method:"POST", headers:{origin}, redirect:"manual", body:new URLSearchParams({username:"admin",password,tab})});
    assert.equal(response.headers.get("location"), tab.startsWith("#") ? "/" + tab : "/");
  }
  assert.match(loginPage, /apple-mobile-web-app-capable/);
  assert.equal((await fetch(base + "/authorize")).status, 200);
  assert.equal((await fetch(base + "/api/file/a")).status, 401);
  assert.equal((await post("/api/pair", "")).status, 401);
  assert.equal((await post("/login", "wrong")).status, 401);
  assert.equal(
    (await post("/login", password, "https://other.example")).status,
    403,
  );
  const r = await post("/login", password);
  assert.equal(r.status, 303);
  const value = r.headers.get("set-cookie")!;
  for (const flag of ["Secure", "HttpOnly", "SameSite=Strict"])
    assert.ok(value.includes(flag));
  const cookie = value.split(";")[0];
  assert.equal((await fetch(base + "/download/test")).status, 401);
  assert.equal(await (await fetch(base + "/download/test", { headers: { cookie } })).text(), "download");
  const status = () => fetch(base + "/api/status", { headers: { cookie } });
  assert.equal((await status()).status, 200);
  assert.equal(
    (await post("/api/pair", "", "https://other.example", cookie)).status,
    403,
  );
  assert.equal((await post("/logout", "", origin, cookie)).status, 204);
  assert.equal((await status()).status, 401);
});
test("Account manager persists users, validates roles and revokes old sessions", async (t) => {
  const dir = mkdtempSync(join(tmpdir(),"music-account-")), path = join(dir,"credentials.json");
  const password = "original-password-123", next = "replacement-password-456";
  const hash = createHash("sha256").update(password).digest("hex");
  const app = express(), local = express();
  const srv = app.listen(0,"127.0.0.1");
  await new Promise(r=>srv.once("listening",r));
  const base = "http://127.0.0.1:"+(srv.address() as {port:number}).port, origin = base.replace("http:","https:");
  app.use(panel(origin,hash,local,path));
  t.after(()=>{srv.closeAllConnections();srv.close();rmSync(dir,{recursive:true,force:true});});
  const login = async (username:string, password:string) => {
    const r=await fetch(base+"/login",{method:"POST",headers:{origin},body:new URLSearchParams({username,password}),redirect:"manual"});
    return {status:r.status,cookie:r.headers.get("set-cookie")?.split(";")[0] || ""};
  };
  const post = (route:string, body:object, cookie:string) => fetch(base+route,{
    method:"POST",headers:{origin,cookie,"content-type":"application/json"},body:JSON.stringify(body)
  });
  const first=await login("admin",password), second=await login("admin",password);
  assert.equal(first.status,303);
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer();
  const profile={username:"owner",first:"Nima",last:"Test",avatar:"data:image/png;base64,"+png.toString("base64"),current:password,password:next};
  assert.equal((await post("/api/account/profile",{...profile,current:"wrong"},first.cookie)).status,400);
  assert.equal((await post("/api/account/profile",{...profile,avatar:"data:image/svg+xml;base64,AAAA"},first.cookie)).status,400);
  assert.equal((await post("/api/account/profile",profile,first.cookie)).status,200);
  const me = await (await fetch(base+"/api/account",{headers:{cookie:first.cookie}})).json() as {me: {avatar:string; digest?:string}};
  assert.match(me.me.avatar,/^data:image\/jpeg;base64,/);
  assert.equal(me.me.digest,undefined);
  assert.equal((await fetch(base+"/api/account",{headers:{cookie:second.cookie}})).status,401);
  assert.equal((await post("/api/account/users",{username:"member",password:"member-password"},first.cookie)).status,201);
  const member=await login("member","member-password");
  assert.equal(member.status,303);
  assert.equal((await post("/api/account/users",{username:"other",password:next},member.cookie)).status,403);
  assert.equal((await login("admin",password)).status,401);
  assert.equal((await login("owner",next)).status,303);
  const stored=readFileSync(join(dir,"users.json"),"utf8");
  assert.ok(!stored.includes(next)); assert.match(stored,/salt/);
  assert.ok(panel(origin,hash,local,path));
});
