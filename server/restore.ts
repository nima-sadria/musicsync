import { createHash } from "node:crypto";
import { reopen, validate, type Project } from "../src/core.ts";
import type { LibraryStore } from "./store.ts";

// Import a workspace as a new revision. Source files are only added, never replaced.
export function restoreWorkspace(store: LibraryStore, bytes: Uint8Array, revision: number) {
  if (revision !== store.rev()) throw Error("Revision conflict. Refresh before importing.");
  const { p, sources } = reopen(bytes);
  const ids = new Map(sources.map(s => [s.uid, createHash("sha256").update(s.bytes).digest("hex")]));
  const remap = (value: string) => {
    if (ids.has(value)) return ids.get(value)!;
    const colon = value.indexOf(":");
    if (colon > 0 && /^\d+$/.test(value.slice(colon + 1)) && ids.has(value.slice(0, colon)))
      return ids.get(value.slice(0, colon))! + value.slice(colon);
    return value;
  };
  // Only references belong to the server namespace. A title, description or
  // folder can legitimately be the same string as an imported ID.
  const project: Project = p;
  project.base = remap(project.base);
  project.ref = remap(project.ref);
  for (const entry of [...project.history, ...project.marks]) {
    for (const list of entry.state.lists) {
      list.source = remap(list.source);
      list.keys = list.keys.map(remap);
    }
  }
  for (const event of project.curator ?? []) {
    for (const field of ["key", "partner", "previous", "next"])
      if (typeof event[field] === "string") event[field] = remap(event[field]);
  }
  for (const s of sources) store.add(s.bytes, s.name);
  validate(project, store.sources);
  return store.save(project, revision, "Imported workspace");
}
