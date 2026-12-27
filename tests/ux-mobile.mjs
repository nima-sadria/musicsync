import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
const dir = mkdtempSync(join(tmpdir(),"music-ux-"));
const proc = spawn(process.execPath,["--experimental-transform-types","server/index.ts"],{
  env:{...process.env,DATA_DIR:dir,IMPORT_DIR:dir,PORT:"18944",MCP_PORT:"0",AUTO_CONNECT:"0",PANEL_HASH_FILE:"",DOCKER:""}
});
const browser = await chromium.launch({channel:"msedge",headless:true});
try {
  const origin="http://127.0.0.1:18944";
  for (let i=0;i<80;i++) {
    try { await fetch(origin); break; } catch { await new Promise(r=>setTimeout(r,250)); }
  }
  const bytes=zipSync({
    "backup.json":strToU8(JSON.stringify({songs:[],musicVideos:[],playlists:[{id:"p1",playlistType:{personal:{}},attributes:{name:"Rock"},relationships:{tracks:{data:[]}}}]})),
    "manifest.json":strToU8('{"formatVersion":1}'),"preview.json":strToU8('{"playlistOrder":["p1"]}')
  });
  const upload=await fetch(origin+"/api/file?name=demo.hezel",{method:"POST",headers:{"X-Studio":"1","Content-Type":"application/octet-stream"},body:bytes});
  assert.equal(upload.status,200);
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:2,hasTouch:true});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin);
  await page.getByRole("navigation",{name:"Main navigation"}).waitFor();
  await page.getByRole("button",{name:"Playlists",exact:true}).last().click();
  await page.getByRole("button",{name:/Rock/}).first().click();
  await page.getByRole("heading",{name:"Rock"}).waitFor();
  await page.getByRole("button",{name:"Menu",exact:true}).click();
  await page.getByRole("button",{name:"Close menu"}).click();
  await page.getByRole("button",{name:"Covers",exact:true}).click();
  await page.getByText("Live preview of the working copy.",{exact:false}).waitFor();
  const manifest=await (await page.request.get(origin+"/manifest.webmanifest")).json();
  assert.equal(manifest.display,"standalone");
  assert.equal(manifest.icons.length,2);
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.reload();
  await page.getByRole("button",{name:"Covers",exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("Mobile navigation, PWA, reload and cached workspace passed.");
} finally {
  await browser.close();
  if(proc.exitCode===null){const done=once(proc,"exit");proc.kill();await done;}
  rmSync(dir,{recursive:true,force:true});
}
