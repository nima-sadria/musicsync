import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { preview } from "vite";
import { readFileSync } from "node:fs";
const server = await preview({ preview: { host: "127.0.0.1", port: 4187 } });
const origin =
  process.env.STUDIO_URL ||
  "http://127.0.0.1:" + server.httpServer.address().port;
let b;
try {
  b = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await b.newPage({ viewport: { width: 1380, height: 880 } });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(String(e));
    console.log(e.message);
  });
  page.on("request", (r) => {
    if (
      (!r.url().startsWith(origin) && !r.url().startsWith("blob:")) ||
      r.method() !== "GET"
    )
      errors.push("Unexpected network request");
  });
  page.setDefaultTimeout(12000);
  await page.goto(origin);
  const snap = async (name) => {
    if (process.env.STUDIO_SHOTS)
      await page.screenshot({ path: name + ".png" });
  };
  await snap("landing");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.context().setOffline(true);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  await page.locator("input[type=file]").setInputFiles(process.env.HEZEL_FILE);
  await page.locator(".tiles button").first().waitFor();
  await snap("overview");
  await page.locator(".tiles button").first().click();
  await page.waitForSelector(".track");
  const count = () => page.locator(".heading small").innerText();
  const before = await count();
  await snap("tracks");
  await page.locator(".track").first().click();
  page.on("dialog", (d) =>
    d.accept(d.type() === "prompt" ? "QA playlist" : undefined),
  );
  await button("Remove").click();
  assert.notEqual(await count(), before);
  await button("Undo").click();
  assert.equal(await count(), before);
  await button("Redo").click();
  await page.getByText("Saved locally", { exact: true }).first().waitFor();
  await button("Export").click();
  const download = async (locator) => {
    await locator.click();
    const link = page.getByRole("link", { name: "Download", exact: true });
    await link.waitFor();
    const wait = page.waitForEvent("download");
    await link.click();
    const bytes = readFileSync(await (await wait).path());
    await button("Close export").click();
    return bytes;
  };
  await page.getByText("Original backups · unchanged").click();
  assert.deepEqual(
    await download(
      page.locator(".box button").filter({ hasText: "Original 1" }),
    ),
    readFileSync(process.env.HEZEL_FILE),
  );
  const buf = await download(
    page.locator(".box button").filter({ hasText: "Editable workspace" }),
  );
  page.on("requestfailed", (r) => console.log(r.url(), r.failure()));
  page.on("console", (msg) => console.log(msg.text().slice(0, 160)));
  await page.reload();
  await page.getByRole("heading", {name:"MusicSync is offline"}).waitFor();
  await page.context().setOffline(false);
  await page.reload();
  await page.waitForSelector(".overlay", { state: "hidden" });

  await page.locator(".tiles button").first().click();
  assert.notEqual(await count(), before);
  await button("Undo").click();
  await page.locator('input[accept*=".studio"]').setInputFiles({
    name: "test.studio",
    mimeType: "application/octet-stream",
    buffer: buf,
  });
  await page.getByText("1 changed playlists").waitFor();
  await page
    .locator(".tree button")
    .filter({ hasText: "Compare Backups" })
    .click();
  await button("Review").click();
  await button("Restore entire playlist").click();
  await page.getByText("0 changed playlists").waitFor();
  await page
    .locator(".tree button")
    .filter({ hasText: "Songs" })
    .first()
    .click();
  await page.waitForSelector(".track");
  assert.ok((await page.locator(".track").count()) < 100);
  await page.getByPlaceholder("Search library").fill(process.env.TEST_ARTIST || "Demo");
  await page.waitForFunction(() =>
    document
      .querySelector(".track")
      ?.textContent.toLowerCase()
      .includes("opeth"),
  );
  await page.locator(".tree button").filter({ hasText: "Overview" }).click();
  await page.locator(".tiles button").first().click();
  await page.locator(".track").first().click();
  await button("Move to playlist").click();
  await page.locator(".box input[type=checkbox]").first().check();
  await button("Move to playlist (1)").click();
  await page.getByText("2 changed playlists").waitFor();
  await button("Undo").click();
  assert.equal(await count(), before);
  await page.locator(".track").first().click();
  await button("New from selection").click();
  await page.getByText("Workspace playlist").waitFor();
  await button("Playlist actions").click();
  await button("Move to trash").click();
  await button("Trash").click();
  await button("Recover").click();
  await page.getByText("Trash is empty.").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".tree").waitFor({state:"hidden"});
  await button("Sidebar").click();
  await button("Close navigation").click({position:{x:375,y:300}});
  await button("Export").click();
  assert.ok(await page.locator(".box").isVisible());
  assert.deepEqual(errors, []);
  console.log(
    "PASS offline import, selection, undo/redo, export, autosave, workspace, comparison, restore, virtualization, search, network",
  );
} finally {
  await b?.close();
  server.httpServer.close();
}
