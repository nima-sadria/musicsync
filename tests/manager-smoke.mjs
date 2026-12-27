import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { sample } from "../server/store.ts";
import { load, start, bundle } from "../src/core.ts";
const port = () => new Promise(resolve => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = s.address().port; s.close(() => resolve(p));
  });
});
const dir = mkdtempSync(join(tmpdir(), "musicsync-ui-"));
const p = await port(), m = await port();
const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
  env: { ...process.env, DATA_DIR: dir, IMPORT_DIR: join(dir, "empty"), PORT: String(p), MCP_PORT: String(m),
    PANEL_HASH_FILE: "", AUTO_CONNECT: "0" }, stdio: "pipe",
});
let browser, page;
try {
  const origin = "http://127.0.0.1:" + p;
  for (let i=0; i<100; i++) {
    try { if ((await fetch(origin)).ok) break; } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  const r = await fetch(origin + "/api/file?name=demo.hezel", { method: "POST",
    headers: { "X-Studio":"1", "content-type":"application/octet-stream" }, body: sample() });
  assert.equal(r.status, 200);
  const s = load(sample(), "demo.hezel", "browser-id");
  const studio = await fetch(origin + "/api/vault?direction=inbox&format=studio&name=restore.studio", {
    method: "POST", headers: { "X-Studio":"1", "content-type":"application/octet-stream" },
    body: bundle(start(s), [s]),
  });
  assert.equal(studio.status, 201);
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  page.setDefaultTimeout(12000);
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto(origin);
  await page.getByRole("button", { name: "File manager", exact: true }).click();
  await page.getByRole("button", { name: /demo.hezel/ }).click();
  await page.getByText("SHA-256").waitFor();
  await page.getByRole("button", { name: "Outbox", exact: true }).click();
  await page.getByText("No exports yet.").waitFor();
  await page.getByRole("button", { name: "Playlists", exact: true }).first().click();
  await page.locator(".tiles button").first().click();
  await page.getByTitle("Playlist actions").click();
  await page.getByRole("button", { name: "Export playlist XML" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download", exact: true }).click();
  assert.match((await download).suggestedFilename(), /\.xml$/);
  await page.getByRole("button", { name: "Close export" }).click();
  await page.getByTitle("Close", { exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: /Editable workspace/ }).click();
  await page.getByText("Copy saved to Outbox.").waitFor();
  const workspaceDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download", exact: true }).click();
  assert.match((await workspaceDownload).suggestedFilename(), /\.studio$/);
  await page.getByRole("button", { name: "Close export" }).click();
  await page.getByTitle("Close", { exact: true }).click();
  await page.route("**/api/vault?**", route => route.abort());
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: /Editable workspace/ }).click();
  await page.getByText(/Outbox unavailable/).waitFor();
  const fallback = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download", exact: true }).click();
  assert.match((await fallback).suggestedFilename(), /\.studio$/);
  await page.getByRole("button", { name: "Close export" }).click();
  await page.getByTitle("Close", { exact: true }).click();
  await page.unroute("**/api/vault?**");
  const changes = ["yes","no","uncertain"].map((verdict,i)=>({
    key:String(i), title:["River Glass","Smoke","Deep Water"][i], artist:"Studio",
    genre:"Rock", confidence:"medium", sources:[], ballad:{verdict}, blocked:"Analysis only"
  }));
  await page.route("**/api/cider/reviews*", route => route.fulfill({json:{
    enabled:false, history:[], review:{id:"test",quick:false,results:changes,tasks:changes,changes,messages:[],counts:[]}
  }}));
  await page.goto(origin+"/?review=test#curator");
  await page.getByLabel("Ballad fit",{exact:true}).selectOption("yes");
  const matches=page.locator(".review-results details");
  await matches.first().waitFor();
  assert.equal(await matches.count(),1);
  assert.match(await matches.first().innerText(),/River Glass/);
  await page.getByLabel("Ballad fit",{exact:true}).selectOption("uncertain");
  await matches.filter({hasText:"Deep Water"}).waitFor();
  assert.equal(await matches.count(),1);
  await page.getByLabel("Search results",{exact:true}).fill("Smoke");
  await page.getByText(/Clear the search/).waitFor();
  await page.getByLabel("Ballad fit",{exact:true}).selectOption("");
  await matches.filter({hasText:"Smoke"}).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "File manager", exact: true }).click();
  await page.getByRole("button", { name: "Outbox", exact: true }).click();
  await page.getByRole("button", { name: /\.xml/ }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole("button", { name: "Inbox", exact: true }).click();
  await page.getByRole("button", { name: /restore.studio/ }).click();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Open workspace" }).click();
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
    isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" });
  const phone = await mobile.newPage();
  await phone.goto(origin);
  await phone.getByRole("button", { name: "How to install" }).click();
  await phone.getByRole("dialog", { name: "Install MusicSync" }).waitFor();
  await phone.getByRole("button", { name: "Close" }).click();
  await phone.getByRole("button", { name: "Dismiss installation tip" }).click();
  await phone.reload();
  assert.equal(await phone.getByRole("button", { name: "How to install" }).count(), 0);
  await mobile.close();
  const installed = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await installed.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  const app = await installed.newPage();
  await app.goto(origin);
  await app.locator("html.pwa-installed").waitFor();
  assert.equal(await app.locator(".install-tip").count(), 0);
  await installed.close();
  assert.deepEqual(errors, []);
  console.log("Desktop/mobile file manager and playlist export passed.");
} catch (e) {
  if (page) console.error((await page.locator("body").innerText()).slice(0, 3000));
  throw e;
} finally {
  await browser?.close();
  server.kill();
  await new Promise(r => server.once("exit", r));
  rmSync(dir, { recursive: true, force: true });
}
