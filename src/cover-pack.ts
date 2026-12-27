import { zipSync, strToU8, strFromU8 } from "fflate";
import { commit, live, unpack, type Project, type Source } from "./core";

export type CoverItem = { id: string; name: string; jpeg: string };
const encode = (bytes: Uint8Array) => {
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192)
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
};
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export function readCoverPack(bytes: Uint8Array): CoverItem[] {
  const files = unpack(bytes);
  if (!files["manifest.json"]) throw Error("Missing cover pack manifest");
  const m = JSON.parse(strFromU8(files["manifest.json"]));
  if (m.format !== "musicsync-covers-1" || !Array.isArray(m.items) ||
      !m.items.length || m.items.length > 1000) throw Error("Invalid cover pack");
  const ids = new Set<string>(), paths = new Set<string>();
  return m.items.map((item: { id: string; name: string; file: string }) => {
    if (!item || typeof item.id !== "string" || !item.id || item.id.length > 300 ||
        typeof item.name !== "string" || typeof item.file !== "string" ||
        !/^covers\/[\p{L}\p{M}\p{N} _-]{1,160}\.jpg$/u.test(item.file) ||
        ids.has(item.id) || paths.has(item.file)) throw Error("Invalid or duplicate cover entry");
    ids.add(item.id); paths.add(item.file);
    const image = files[item.file];
    if (!image || image.length < 4 || image.length > 1000000 ||
        image[0] !== 255 || image[1] !== 216 || image[2] !== 255 ||
        image.at(-2) !== 255 || image.at(-1) !== 217) throw Error("Invalid JPEG: " + item.file);
    return { id: item.id, name: item.name, jpeg: encode(image) };
  });
}
export function applyCoverPack(p: Project, sources: Source[], items: CoverItem[], newId: () => string) {
  const state = p.history[p.cursor].state, base = sources.find(s => s.uid === p.base)!;
  const targets = new Map(live(state).map(l => [l.id, l]));
  const covers = { ...p.covers }, replacements = new Map<string, string>();
  const seen = new Set<string>();
  for (const item of items) {
    const l = targets.get(item.id);
    if (!l || l.source !== base.uid || !(l.id.startsWith("local:") || base.raw[l.id]?.playlistType?.personal) ||
        l.name !== item.name || seen.has(l.id)) throw Error("Cover target does not match: " + item.name);
    seen.add(l.id);
    if (l.coverId && covers[l.coverId] === item.jpeg) continue;
    const id = newId();
    covers[id] = item.jpeg;
    replacements.set(l.id, id);
  }
  if (!replacements.size) return p;
  return { ...commit(p, "Playlist cover pack · " + replacements.size, {
    ...state, lists: state.lists.map(l => replacements.has(l.id) ? { ...l, coverId: replacements.get(l.id)! } : l),
  }), covers };
}
export function coverName(name:string){
  const stem=Array.from(name.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} _-]+/gu," ").trim()).slice(0,70).join("").trim()||"Playlist"
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)?"_"+stem:stem
}
export function exportCoverPack(p: Project,selection?:Set<string>): Uint8Array {
  const files: Record<string, Uint8Array> = {}, items: { id: string; name: string; file: string }[] = [];
  for (const l of live(p.history[p.cursor].state)) {
    if (!l.coverId || (selection&&!selection.has(l.id))) continue;
    const file = "covers/" + coverName(l.name)+"_"+(items.length+1)+".jpg";
    files[file] = decode(p.covers![l.coverId]);
    items.push({ id: l.id, name: l.name, file });
  }
  files["manifest.json"] = strToU8(JSON.stringify({ format: "musicsync-covers-1", items }));
  return zipSync(files, { level: 3 });
}
