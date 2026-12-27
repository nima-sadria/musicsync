import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { resolve } from "node:path";

// Never sweep entire working directories into a public download.
const files = readFileSync("scripts/release-files.txt", "utf8").trim().split(/\r?\n/);
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
if (!readFileSync("public/install.sh", "utf8").includes("/download/v" + version + "/musicsync-release.tgz")) {
  throw Error("Update the installer download URL to match package.json");
}
if (new Set(files).size !== files.length) throw Error("Duplicate release path");
for (const path of files) {
  if (!/^[a-zA-Z0-9.][a-zA-Z0-9._/-]*$/.test(path) || path.includes("..") ||
      !lstatSync(path).isFile() || realpathSync(path) !== resolve(path)) {
    throw Error("Unsafe release path: " + path);
  }
}
execFileSync("tar",["-czf","public/musicsync-release.tgz",...files],{stdio:"inherit"});
const checksum = createHash("sha256").update(readFileSync("public/musicsync-release.tgz")).digest("hex");
writeFileSync("public/musicsync-release.tgz.sha256", checksum + "  musicsync-release.tgz\n");
console.log("Public release packaged.",checksum);
