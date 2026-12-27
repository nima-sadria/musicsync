import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
// Only application source and public assets. Never include workspace data or credentials.
const server = readdirSync("server").filter(n => /\.ts$/.test(n) || n === "known_hosts").map(n => "server/" + n);
const files = ["LICENSE","README.md","package.json","package-lock.json","Dockerfile",".dockerignore","index.html",
  "vite.config.ts","tsconfig.json","compose.install.yml","compose.https.yml",
  "src",...server,"docs/cider.md","docs/setup.md","docs/screenshots","docs/export-formats.md","public/install.sh","public/cider-agent.ps1","public/cider-agent.mjs","public/install-cider-linux.sh","public/manifest.webmanifest","public/offline.html","public/icons"];
execFileSync("tar",["-czf","public/musicsync-release.tgz",...files],{stdio:"inherit"});
const checksum = createHash("sha256").update(readFileSync("public/musicsync-release.tgz")).digest("hex");
writeFileSync("public/musicsync-release.tgz.sha256", checksum + "  musicsync-release.tgz\n");
console.log("Public release packaged.",checksum);
