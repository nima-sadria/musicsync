// Local, synthetic data only. This test never opens a personal workspace.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { preview } from "vite";
import sharp from "sharp";
import { strToU8, zipSync } from "fflate";

const albums = [
  ["Tidal Echoes", "The Meridian", "#132d51", "#9ce7fd"],
  ["Desert Gold", "Pale Skies", "#eea865", "#923c28"],
  ["After Midnight", "Slow Lines", "#151121", "#ad95fe"],
  ["Paper Moons", "Halogen", "#d4ece2", "#235c60"],
  ["Electric Bloom", "Static City", "#842446", "#ffb688"],
  ["Northbound", "Elio Vale", "#415175", "#ffc685"],
  ["Glass Mountains", "Iris Vale", "#253936", "#77c2b0"],
  ["Silver Sand", "Fleet Street", "#e8d7c5", "#724046"],
];
const art = [
  '<path d="M0 170Q70 40 135 150T300 140V300H0Z"/>',
  '<path d="M0 240 93 110 137 170 216 47 300 193V300H0Z"/>',
  '<ellipse cx="150" cy="150" rx="55" ry="123" transform="rotate(35 150 150)"/>',
  '<path d="M25 250V153a125 125 0 0 1 250 0v97H25Z"/>',
  '<path d="M150 6 178 115 289 150 178 181 150 293 116 184 6 150 116 114Z"/>',
  '<circle cx="180" cy="145" r="100"/>',
  '<path d="M0 208 116 70 300 230V300H0Z"/>',
  '<path d="M27 55H270L125 243Z"/>',
];
const files = {};
const songs = Array.from({ length: 180 }, (_, i) => {
  const [albumName, artistName] = albums[i % 8];
  return {
    id: "t" + i,
    type: "library-songs",
    attributes: {
      name: [
        "River Glass",
        "Shelter",
        "Neon Hours",
        "Gravity",
        "First Light",
        "Invisible",
        "The Crossing",
        "Summer Rain",
        "Long Way Home",
        "Horizon",
        "Letters",
      ][i % 11],
      artistName,
      albumName,
      durationInMillis: 183000 + i * 1300,
      genreNames: ["Rock"],
    },
  };
});
const playlists = [
  "Blue Hour",
  "Canyon Rock",
  "Night Drive",
  "Soft Focus",
  "Electric Guitars",
  "Sunset Sessions",
  "Acoustic Trails",
  "Slow Sunday",
].map((name, i) => ({
  id: "p" + i,
  playlistType: { personal: {} },
  attributes: { name },
  relationships: {
    tracks: { data: songs.slice(i * 17, i * 17 + 21 + ((i * 7) % 20)) },
  },
}));
for (const [i, list] of playlists.entries()) {
  const [, , bg, fg] = albums[i];
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="' +
    bg +
    '"/><g fill="' +
    fg +
    '">' +
    art[i] +
    '</g><g fill="none" stroke="' +
    bg +
    '" stroke-width="2">' +
    Array.from(
      { length: 18 },
      (_, j) =>
        '<g transform="translate(0 ' + (j + 1) * 6 + ')">' + art[i] + "</g>",
    ).join("") +
    '</g><circle cx="65" cy="64" r="20" fill="#fff6dc"/></svg>';
  files["artworks/" + list.id + ".jpg"] = await sharp(Buffer.from(svg))
    .jpeg()
    .toBuffer();
}
const json = (x) => strToU8(JSON.stringify(x));
const buffer = Buffer.from(
  zipSync({
    ...files,
    "backup.json": json({ songs, playlists, musicVideos: [] }),
    "manifest.json": json({ formatVersion: 1 }),
    "preview.json": json({ playlistOrder: playlists.map((l) => l.id) }),
  }),
);
const server = await preview({ preview: { host: "127.0.0.1", port: 4187 } });
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const page = await browser.newPage({
    viewport: { width: 1360, height: 880 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  await page.goto(origin, { waitUntil: "networkidle" });
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.screenshot({
      path: "docs/screenshots/" + name + ".png",
      animations: "disabled",
    });
  };
  await page.getByText("Import backup", { exact: true }).first().waitFor();
  await snap("welcome");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "Demo.hezel", mimeType: "application/zip", buffer });
  await page.locator(".tiles button").first().waitFor();
  assert.equal(await page.locator(".tiles button").count(), 8);
  await snap("overview");
  await page.getByTitle("Switch theme").click();
  await page.locator(".tiles button").first().click();
  await page.locator(".track").first().waitFor();
  await snap("tracks");
  await page.getByTitle("Switch theme").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".mobile-nav").getByText("Home", { exact: true }).click();
  await page.locator(".banner").waitFor();
  await snap("mobile");
  await page
    .getByRole("button", { name: "Export", exact: true })
    .first()
    .click();
  await page.locator(".box").waitFor();
  assert(
    await page
      .locator(".box")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
