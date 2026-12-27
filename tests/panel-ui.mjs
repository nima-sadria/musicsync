// Private loopback HTTPS fixture. No installed profiles, real sessions or live agents.
import { chromium } from "playwright-core";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:https";
import { request } from "node:http";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { unzipSync } from "fflate";
const temp = mkdtempSync(join(tmpdir(), "ms-https-"));
const password = randomBytes(28).toString("hex"),
  file = join(temp, "login");
let server, proxy, browser;
try {
  writeFileSync(file, createHash("sha256").update(password).digest("hex"));
  execFileSync(
    process.env.OPENSSL ||
      (process.platform === "win32"
        ? "C:/Program Files/Git/usr/bin/openssl.exe"
        : "openssl"),
    [
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-x509",
      "-days",
      "1",
      "-keyout",
      "key",
      "-out",
      "cert",
      "-subj",
      "/CN=127.0.0.1",
    ],
    { cwd: temp, windowsHide: true, stdio: "ignore" },
  );
  proxy = createServer(
    {
      key: readFileSync(join(temp, "key")),
      cert: readFileSync(join(temp, "cert")),
    },
    (req, res) => {
      const r = request(
        {
          host: "127.0.0.1",
          port: 18258,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (resp) => {
          res.writeHead(resp.statusCode, resp.headers);
          resp.pipe(res);
        },
      );
      r.on("error", () => {
        res.writeHead(503);
        res.end();
      });
      req.pipe(r);
    },
  );
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const origin = "https://127.0.0.1:" + proxy.address().port;
  server = spawn(
    process.execPath,
    ["--experimental-transform-types", "server/index.ts"],
    {
      env: {
        ...process.env,
        DATA_DIR: temp,
        IMPORT_DIR: "upload",
        MCP_PORT: "18258",
        MCP_BIND: "127.0.0.1",
        PUBLIC_ORIGIN: origin,
        PANEL_HASH_FILE: file,
        MUSICSYNC_CODEX_HOME: "",
        AUTO_CONNECT: "",
        DOCKER: "",
      },
      windowsHide: true,
      stdio: "inherit",
    },
  );
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 1366, height: 840 },
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && r.status() !== 503)
      errors.push([r.status(), new URL(r.url()).pathname]);
  });
  for (let i = 0; i < 50; i++) {
    assert.equal(server.exitCode, null);
    if ((await page.request.get(origin)).status() === 200) break;
    await page.waitForTimeout(250);
  }
  const jpg = await sharp({create:{width:60,height:60,channels:3,background:"#eedacb"}}).jpeg().toBuffer();
  const db = new DatabaseSync(join(temp,"library.sqlite"));
  db.prepare("INSERT INTO artworks(id,fingerprint,name,samples,status,motif,jpeg,created) VALUES (?,?,?,?,'ready',?,?,?)").run("demo","demo","Demo","[]","Test cover",jpg,Date.now());
  db.close();
  await page.goto(origin + "/#covers");
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill(password);
  await button("Sign in").click();
  await page.waitForURL(origin + "/#covers");
  await page
    .getByText("Cover studio", { exact: true })
    .waitFor({ timeout: 15000 });
  assert.equal(new URL(page.url()).hash, "#covers");
  const download = async (link) => {
    const event = page.waitForEvent("download");
    await link.click();
    const file = await event;
    return readFileSync(await file.path());
  };
  await page.locator(".art-grid img").waitFor();
  assert.ok(jpg.equals(await download(page.getByRole("link",{name:"Download JPG"}))));
  const pack = unzipSync(await download(page.getByRole("button",{name:/Latest covers/})));
  assert.ok(jpg.equals(Object.values(pack)[0]));
  const links = page.locator("aside .tree > div > button");
  const n = await links.count();
  assert.ok(n >= 19);
  for (let i = 0; i < 19; i++) {
    const el = links.nth(i);
    await el.click();
    await page.waitForTimeout(180);
    assert.ok(
      await el.evaluate((b) => b.classList.contains("active")),
      await el.innerText(),
    );
  }
  await button("Overview").click();
  await button("Find a playlist").click();
  await page.getByLabel("Music request").fill("Accept — The Curse");
  await button("Prepare for ChatGPT").click();
  await page.getByLabel("Review history").waitFor();
  await button("Generate pairing code").click();
  await button("Hide code").click();
  assert.deepEqual(errors, []);
  console.log(
    "Passed HTTPS login, redirect, 19 views, banner, local review and local pairing code.",
  );
} finally {
  await browser?.close();
  proxy?.closeAllConnections();
  proxy?.close();
  if (server?.exitCode === null) {
    const done = once(server, "exit");
    server.kill();
    await done;
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
