import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LibraryStore, sample } from "../server/store.ts";
import { vault } from "../server/vault.ts";
import { playlistXML } from "../src/playlist-export.ts";
import { load } from "../src/core.ts";

test("Vault preserves original bytes and persists independent inbox/outbox", () => {
  const dir = mkdtempSync(join(tmpdir(), "music-vault-"));
  try {
    const store = new LibraryStore(dir), bytes = sample();
    const source = store.add(bytes, "original.hezel"), v = vault(store);
    const inbox = v.list()[0];
    assert.equal(inbox.direction, "inbox");
    assert.equal(inbox.detail.songs, 3);
    assert.deepEqual(v.get(String(inbox.id)).bytes, Buffer.from(bytes));
    const out = v.put(new TextEncoder().encode("<playlist/>"), "Rock.xml", "outbox", "xml");
    assert.equal(v.list().length, 2);
    assert.equal(v.put(new TextEncoder().encode("<playlist/>"), "copy.xml", "outbox", "xml"), out);
    const exported = v.put(bytes, "MusicSync-copy.hezel", "outbox", "hezel");
    const related = v.list().find(f => f.id === inbox.id)!.related;
    assert.deepEqual(related, [{ id: exported, name: "MusicSync-copy.hezel", direction: "outbox", match: "identical" }]);
    assert.deepEqual(readFileSync(join(dir, source + ".hezel")), Buffer.from(bytes));
    store.db.close();
    const reopened = new LibraryStore(dir), restored = vault(reopened);
    assert.equal(restored.list().length, 3);
    assert.equal(restored.get(out).bytes.toString(), "<playlist/>");
    reopened.db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("Playlist XML preserves order, repetitions and escapes names", () => {
  const s = load(sample(), "demo.hezel", "demo");
  const list = { ...s.initial.lists[0], name: "Rock & Metal", keys: [s.songs[1], s.songs[0], s.songs[1]] };
  const xml = playlistXML(list, s.rows);
  assert.match(xml, /Rock &amp; Metal/);
  assert.match(xml, /Playlist Items/);
  assert.equal((xml.match(/<key>Track ID<\/key>/g) || []).length, 5);
});
