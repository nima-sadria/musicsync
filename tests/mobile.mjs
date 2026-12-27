// Use a disposable local library and browser profile. Never connects to Cider.
import { chromium } from "playwright-core";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const dir = await mkdtemp(join(tmpdir(), "ms-pwa-"));
const origin = "http://127.0.0.1:18126/";
const child = spawn(
  process.execPath,
  ["--experimental-transform-types", "server/index.ts"],
  {
    env: {
      ...process.env,
      DATA_DIR: dir,
      PORT: "18126",
      IMPORT_DIR: "upload",
      MCP_PORT: "0",
      MCP_BIND: "127.0.0.1",
      PUBLIC_ORIGIN: "",
      PANEL_HASH_FILE: "",
      MUSICSYNC_CODEX_HOME: "",
      DOCKER: "",
      AUTO_CONNECT: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
    windowsHide: true,
  },
);
let browser;
const errors = [];
try {
  await new Promise((res, rej) => {
    child.once("exit", () => rej(Error("Test server stopped")));
    child.stdout.on("data", (b) => {
      if (b.toString().includes("MusicSync ready")) res();
    });
  });
  await mkdir("dist-cider/qa", { recursive: true });
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(origin);
  await page.locator(".mobile-nav").waitFor();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const nav = (name) =>
    page.locator(".mobile-nav").getByRole("button", { name, exact: true });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await button("How to install").click();
  await page.getByText("Install MusicSync", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await button("Dismiss installation tip").click();
  const inspect = async (name) => {
    const limits = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "header,.heading,.content,.mobile-nav,.box,.curator,.artwork,.tiles",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 3)
        .map((el) => [el.className, el.scrollWidth - el.clientWidth]),
    );
    if (limits.length) errors.push([name, limits]);
    if (page.viewportSize().width === 390)
      await page.screenshot({ path: "dist-cider/qa/" + name + ".png" });
  };
  for (const width of [390, 320, 440, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await inspect("home");
    await button("Export").click();
    await page.getByRole("dialog", { name: "Export" }).waitFor();
    await inspect("export");
    await page.keyboard.press("Escape");
    if (await page.locator(".mobile-nav").isVisible()) {
      for (const tab of ["Playlists", "Covers", "Curator", "Home"]) {
        await nav(tab).click();
        if (tab === "Covers")
          await page.getByText("Cover studio", { exact: true }).waitFor();
        if (tab === "Curator") {
          await button("Genre queue").click();
          await button("One song").click();
          await page.getByLabel("Music request").fill("Accept — The Curse");
        }
        await inspect(tab);
      }
    }
  }
  console.log("layout", JSON.stringify(errors));
  assert.deepEqual(errors, []);
  const profile = join(dir, "profile");
  const standalone = await chromium.launchPersistentContext(profile, {
    channel: "chrome",
    headless: true,
    args: ["--app=" + origin, "--no-first-run"],
    viewport: { width: 390, height: 844 },
  });
  try {
    const tab =
      standalone.pages().find((t) => t.url().startsWith(origin)) ||
      standalone.pages()[0];
    console.log("launch", tab.url());
    if (!tab.url().startsWith(origin)) await tab.goto(origin);
    await tab.locator(".mobile-nav").waitFor({ timeout: 10000 });
    console.log(
      "display",
      await tab.evaluate(() =>
        ["fullscreen", "standalone", "browser"].filter(
          (m) => matchMedia("(display-mode: " + m + ")").matches,
        ),
      ),
    );
    await tab.screenshot({ path: "dist-cider/qa/standalone.png" });
    assert.ok(
      await tab.evaluate(() =>
        document.documentElement.classList.contains("pwa-installed"),
      ),
    );
  } finally {
    await standalone.close();
  }
} finally {
  await browser?.close();
  if (child.exitCode === null) {
    child.kill();
    await new Promise((r) => child.once("exit", r));
  }
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
