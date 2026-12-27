import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LibraryStore, sample } from "../server/store.ts";
import { load, start, bundle, commit, validate } from "../src/core.ts";
import { restoreWorkspace } from "../server/restore.ts";

test("Workspace restore remaps browser IDs and retains previous server revision", () => {
  const dir = mkdtempSync(join(tmpdir(), "music-restore-"));
  const store = new LibraryStore(dir);
  try {
    const bytes = sample(), id = store.add(bytes, "original.hezel");
    const original = start(store.sources[0]);
    store.save(original, 0, "Import");
    const browserSource = load(bytes, "original.hezel", "browser-id");
    const p = start(browserSource);
    const edited = commit(p, "Add track", { ...p.history[0].state,
      lists: p.history[0].state.lists.map(l => l.id === "personal" ? { ...l, name: "browser-id", desc: "browser-id:0", keys: [browserSource.songs[0]] } : l) });
    const archive = bundle(edited, [browserSource]);
    assert.throws(() => restoreWorkspace(store, archive, 0), /Revision conflict/);
    assert.equal(restoreWorkspace(store, archive, 1), 2);
    const restored = store.project();
    assert.equal(restored.base, id);
    assert.equal(restored.history[1].state.lists[0].keys[0], id + ":0");
    assert.equal(restored.history[1].state.lists[0].name, "browser-id");
    assert.equal(restored.history[1].state.lists[0].desc, "browser-id:0");
    validate(restored, store.sources);
    assert.deepEqual(store.project(1), original);
  } finally { store.db.close(); rmSync(dir, { recursive: true, force: true }); }
});
