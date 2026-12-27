import { z } from "zod";
import { getDomain } from "tldts";

export const policy = [
  "Always search the live web for the exact track and edition. Never infer genre, ballad fit, tempo, key or chords from Apple Music, iTunes, playlist membership, artist tags, past decisions or screenshots. Apple metadata is only for identification and release quality.",
  "Require at least three independent non-Apple publishers with specific evidence on this recording before classifying it. Open the pages, verify the credits and distinguish studio edits, covers and live takes. Exclude mirrors, syndicated or copied analyses, search results, link shorteners and pages with the same upstream data. Cite direct HTTPS pages and one distinct observation per URL in order. Cite the source numbers for musical claims. Do not invent evidence.",
  "Assess this listener's ballad preference separately from genre. Look for romantic tenderness or longing, a melancholy or bittersweet mood and an expressive melodic solo, especially guitar. Weigh them together, including instrumental emotion. Check tempo in BPM (watch half/double time), key, chord progression and arrangement via scores/tabs, musical analysis, tempo databases and track-specific criticism. Slow tempo, minor key, a solo or the word ballad alone never decides. Use null for missing or conflicting data. Explain the balance and disagreement.",
  "The default genre queue comes from Electric Ballad and Heavy Metal Ballads. Preserve membership. A positive fit should go to the closest personal Ballads subgenre, never a generic genre list. Without a documented tempo, key or chord observation and an emotional or solo observation, mark fit uncertain. For an uncertain fit, keep it in review without a destination. For a well-supported negative fit consider an appropriate non-ballad playlist. Never force a match. If fewer than three independent sources, use Unverified, low confidence, uncertain ballad, no destination and explain the gap. For record_music use defer instead.",
].join("\n");

const fact = z.string().trim().min(1).max(360).nullable();
export const profile = z
  .object({
    verdict: z.enum(["yes", "no", "uncertain"]),
    romance: fact,
    melancholy: fact,
    solo: fact,
    tempo: fact,
    key: fact,
    chords: fact,
  })
  .strict();
export type Profile = z.infer<typeof profile>;
export const unverified: Profile = {
  verdict: "uncertain",
  romance: null,
  melancholy: null,
  solo: null,
  tempo: null,
  key: null,
  chords: null,
};

export function publisher(raw: string) {
  if (!URL.canParse(raw) || /[\s{}]|https?:.*https?:\/\//i.test(raw)) return "";
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) return "";
  const host = url.hostname.replace(/\.+$/, "");
  const domain = getDomain(host, { allowPrivateDomains: false });
  if (
    !domain ||
    host.endsWith(".apple") ||
    /^(apple|itunes|applemusic|apple-music|musicapple|appleco|mzstatic|shazam|beats1)\./i.test(
      domain,
    ) ||
    /^(apple\.co|youtu\.be|bit\.ly|tinyurl\.com|t\.co|lnk\.to|song\.link|google\..+|bing\.com|duckduckgo\.com)$/.test(
      domain,
    )
  )
    return "";
  return domain;
}
export function citationsInRange(count: number, fields: (string | null)[]) {
  for (const field of fields) {
    for (const match of (field ?? "").matchAll(/\[([0-9,\s–—-]+)\]/g)) {
      const refs = match[1].match(/\d+/g) ?? [];
      if (refs.some(n => Number(n) < 1 || Number(n) > count)) return false;
    }
  }
  return true;
}
export function enoughSources(urls: string[], notes: string[]) {
  const domains = urls.map(publisher);
  return (
    !domains.includes("") &&
    new Set(domains).size >= 3 &&
    notes.length === urls.length &&
    notes.every((n) => n.trim()) &&
    new Set(notes.map((n) => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")))
      .size >= 3
  );
}
export function checkFit(fit: Profile | undefined, destination?: string) {
  if (!fit) throw Error("Include the ballad assessment");
  if (
    fit.verdict !== "uncertain" &&
    ![fit.tempo, fit.key, fit.chords].some(Boolean)
  )
    throw Error("Ballad fit requires evidence about tempo, key or chords");
  if (
    fit.verdict !== "uncertain" &&
    ![fit.romance, fit.melancholy, fit.solo].some(Boolean)
  )
    throw Error(
      "Explain the emotional or solo evidence for the ballad assessment",
    );
  if (
    destination &&
    (fit.verdict === "uncertain" ||
      (fit.verdict === "yes") !== /\bballads?\b/i.test(destination))
  )
    throw Error("Destination conflicts with the listener's ballad preference");
}
