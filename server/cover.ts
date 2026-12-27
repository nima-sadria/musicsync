import sharp from "sharp";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { commit, live } from "../src/core.ts";
import type { LibraryStore } from "./store.ts";

export const coverSchema = {
  target: z.string().min(1).max(300),
  revision: z.number().int().nonnegative(),
  batchId: z.string().min(1).max(160),
  session: z.string().min(1).max(160),
  file: z
    .object({
      file_id: z.string(),
      download_url: z.string().max(8192),
      mime_type: z.string().optional(),
      file_name: z.string().optional(),
    })
    .optional(),
  preset: z.enum(["eclipse", "aurora", "ember", "original"]).optional(),
  copyFrom: z.string().optional(),
};
const schema = z.object(coverSchema);
const limit = 12 * 1024 * 1024;
async function download(link: string) {
  const u = new URL(link);
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !(
      /(^|\.)oaiusercontent\.com$/.test(u.hostname) ||
      ["files.openai.com", "chatgpt.com", "api.openai.com"].includes(u.hostname)
    )
  )
    throw Error(
      "Use a ChatGPT file attachment or upload directly in MusicSync.",
    );
  const res = await fetch(u, {
    redirect: "error",
    signal: AbortSignal.timeout(16000),
  });
  if (!res.ok || !res.body || Number(res.headers.get("content-length")) > limit)
    throw Error("Attachment unavailable or over 12 MB");
  let size = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw Error("File exceeds 12 MB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export async function square(bytes: Uint8Array) {
  const img = sharp(bytes, { limitInputPixels: 32000000, failOn: "error" });
  const meta = await img.metadata();
  if (!["jpeg", "png", "webp"].includes(meta.format))
    throw Error("Unsupported cover format");
  return img
    .rotate()
    .resize(900, 900, { fit: "cover" })
    .flatten({ background: "#141416" })
    .jpeg({ quality: 87 })
    .toBuffer();
}
async function design(name: string) {
  const [sky, sun, edge] =
    name === "ember"
      ? ["#2e091c", "#ffb35f", "#c92532"]
      : name === "aurora"
        ? ["#082341", "#bfffe8", "#09899f"]
        : ["#170d39", "#ffd6d1", "#bc488d"];
  const hills = Array.from({ length: 8 }, (_, i) => {
    const points = Array.from(
      { length: 121 },
      (_, j) =>
        j * 8 +
        "," +
        (488 +
          43 * i +
          67 * Math.sin(j * 0.068 + i * 0.78) +
          20 * Math.sin(j * 0.21 + i) +
          8 * Math.sin(j * 0.8 + i * 3)),
    ).join(" ");
    return (
      '<polygon points="0,900 ' +
      points +
      ' 900,900" fill="#060615" fill-opacity=".62" stroke="' +
      sun +
      '" stroke-opacity=".34" stroke-width="2"/>'
    );
  }).join("");
  return sharp(
    Buffer.from(
      `<svg width="900" height="900" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="g"><stop stop-color="${edge}"/><stop offset="1" stop-color="${sky}"/></radialGradient></defs><rect width="900" height="900" fill="url(#g)"/><circle cx="450" cy="385" r="216" fill="${sun}"/><circle cx="450" cy="385" r="257" fill="none" stroke="${sun}" opacity=".6"/>${name === "eclipse" ? '<circle cx="426" cy="350" r="195" fill="#120d24"/>' : ""}${hills}</svg>`,
    ),
  )
    .jpeg({ quality: 90 })
    .toBuffer();
}
export async function setCover(db: LibraryStore, v: z.infer<typeof schema>) {
  const p = db.project(),
    s = db.base(p),
    state = structuredClone(p.history[p.cursor].state);
  if (p.curator?.some((e) => e.batchId === v.batchId))
    return { duplicate: true, revision: db.rev() };
  if (db.rev() !== v.revision) throw Error("Reload current revision");
  const l = live(state).find((l) => l.id === v.target);
  if (
    !l ||
    l.source !== s.uid ||
    !(l.id.startsWith("local:") || s.raw[l.id]?.playlistType?.personal)
  )
    throw Error("Select a personal playlist");
  if ([v.preset, v.file, v.copyFrom].filter(Boolean).length !== 1)
    throw Error("Choose exactly one cover source");
  const previousCover = l.coverId ?? null;
  if (v.preset === "original") delete l.coverId;
  else {
    let bytes: Buffer;
    if (v.copyFrom) {
      const other = live(state).find((x) => x.id === v.copyFrom);
      if (!other) throw Error("Unknown source");
      const data = other.coverId
        ? Buffer.from(p.covers![other.coverId], "base64")
        : s.images[other.id];
      if (!data) throw Error("No embedded source cover");
      bytes = await square(data);
    } else
      bytes = v.file
        ? await square(await download(v.file.download_url))
        : await design(v.preset!);
    l.coverId = randomUUID();
    p.covers = { ...p.covers, [l.coverId]: bytes.toString("base64") };
  }
  const event = {
    id: randomUUID(),
    batchId: v.batchId,
    session: v.session,
    target: l.id,
    destination: l.name,
    action: "cover",
    reason: "Cover · " + l.name,
    previousCover,
    coverId: l.coverId ?? null,
    at: new Date().toISOString(),
  };
  const next = commit(p, event.reason, state);
  next.curator = [...(p.curator || []), event];
  return { revision: db.save(next, v.revision, v.batchId), event };
}
