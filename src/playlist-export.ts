import type { List, Source } from "./core";
const xml = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]!)).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const str = (s: unknown) => "<string>" + xml(s) + "</string>";
const key = (s: string) => "<key>" + xml(s) + "</key>";
const integer = (n: number) => "<integer>" + Math.round(n) + "</integer>";
export function playlistXML(list: List, rows: Source["rows"]) {
  const ids = new Map<string, number>();
  for (const k of list.keys) if (rows[k] && !ids.has(k)) ids.set(k, ids.size + 1);
  const tracks = [...ids].map(([k, id]) => {
    const t = rows[k], a = t.attributes;
    const fields = key("Track ID") + integer(id) + key("Name") + str(a.name) +
      (a.artistName ? key("Artist") + str(a.artistName) : "") +
      (a.albumName ? key("Album") + str(a.albumName) : "") +
      (a.genreNames?.[0] ? key("Genre") + str(a.genreNames[0]) : "") +
      (Number.isFinite(a.durationInMillis) ? key("Total Time") + integer(a.durationInMillis) : "") +
      (/^[0-9a-f]{16}$/i.test(t.id) ? key("Persistent ID") + str(t.id.toUpperCase()) : "");
    return key(String(id)) + "<dict>" + fields + "</dict>";
  }).join("");
  const items = list.keys.filter(k => ids.has(k)).map(k =>
    "<dict>" + key("Track ID") + integer(ids.get(k)!) + "</dict>").join("");
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0"><dict>' + key("Major Version") + integer(1) +
    key("Minor Version") + integer(1) + key("Application Version") + str("MusicSync") +
    key("Tracks") + "<dict>" + tracks + "</dict>" + key("Playlists") +
    "<array><dict>" + key("Name") + str(list.name) + key("Playlist Items") +
    "<array>" + items + "</array></dict></array></dict></plist>";
}
export const encodeText = (s: string) => new TextEncoder().encode(s);
