import { readFileSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";
const raw = process.env.MUSICSYNC_ORIGIN;
if (!raw || new URL(raw).protocol !== "https:" || new URL(raw).origin !== raw) {
  throw Error("Set MUSICSYNC_ORIGIN to the HTTPS origin of your MusicSync server");
}
const root = "plugins/music-sync/";
const files = ["plugin.json","mcp.json","assets/icon.png","skills/music-curator/SKILL.md"];
writeFileSync("plugins/music-sync.zip", zipSync(Object.fromEntries(
  files.map(name => [name, name === "mcp.json" ? Buffer.from(readFileSync(root + name,"utf8").replace("https://music.example.org",raw)) : new Uint8Array(readFileSync(root + name))])
), {level:6}));
console.log("MusicSync plugin archive updated.");
