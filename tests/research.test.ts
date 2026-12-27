import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { CiderBridge } from "../server/cider";
import { research, screenResult } from "../server/research";
import { publisher, checkFit, citationsInRange } from "../server/evidence";
test("Reject missing references and malformed source URLs", () => {
  assert.ok(citationsInRange(3, ["[1, 2–3]", null]));
  for (const ref of ["[0]", "[3,4]", "[1–7]", "[6]"])
    assert.equal(citationsInRange(3, [ref]), false);
  for (const url of ["https://example.org/a [6]", "https://example.org/x}", "https://example.org/xhttps://another.test"])
    assert.equal(publisher(url), "");
});
const evidence = {
  sources: [
    "https://example.org/review",
    "https://tabs.test/track",
    "https://score.test/bpm",
  ],
  observations: ["Riff-led rock", "Guitar tab", "Moderate tempo"],
  ballad: {
    verdict: "no" as const,
    romance: null,
    melancholy: null,
    solo: "Riff-led",
    tempo: "120 bpm",
    key: null,
    chords: null,
  },
};
test("Reject Apple genres, mirrors, and incompatible ballad destinations", () => {
  for (const address of [
    "https://music.apple.com/us/a",
    "https://itunes.apple.com./a",
    "https://apple.co/123",
    "https://www.shazam.com/song/2",
    "https://apple.com:443/a",
    "https://user@other.org/a",
  ])
    assert.equal(publisher(address), "");
  assert.equal(
    publisher("https://tab.one.co.uk/song"),
    publisher("https://www.one.co.uk/song2"),
  );
  assert.throws(() => checkFit(evidence.ballad, "Rock Ballads"));
  assert.throws(
    () => checkFit({ ...evidence.ballad, tempo: null }, "Rock"),
    /tempo/,
  );
  assert.throws(() => checkFit({ ...evidence.ballad, verdict: "yes" }, "Rock"));
  assert.throws(() =>
    checkFit({ ...evidence.ballad, verdict: "uncertain" }, "Pop"),
  );
  checkFit({ ...evidence.ballad, verdict: "yes" }, "Prog Ballads");
});
import type { LibraryStore } from "../server/store";
test("Review history is shared, versioned, evidence gated and preview only", () => {
  const db = new DatabaseSync(":memory:");
  new CiderBridge(db);
  const lists = [
    { id: "source", canEdit: true, tracks: [{ id: "song", catalog: "3" }] },
    { id: "target", name: "Rock", canEdit: true, tracks: [] },
  ];
  function snapshot(id: string, time: number) {
    db.prepare(
      "INSERT INTO cider_jobs(id,agent,action,status,created,result) VALUES(?,?,?,?,?,?)",
    ).run(
      id,
      "win",
      '{"kind":"sync"}',
      "done",
      time,
      JSON.stringify({ playlists: lists }),
    );
  }
  snapshot("one", 1);
  const store = {
    db,
    rev: () => 1,
    project: () => ({
      cursor: 0,
      history: [{ state: { lists: [] } }],
      curator: [{ key: "k", genre: "prior" }],
    }),
    base: () => ({ songs: [], rows: {} }),
    snapshot: () => ({
      revision: 1,
      playlists: [
        { id: "target", name: "Rock", editable: true, coverEditable: true },
      ],
    }),
    read: (q: any) => ({
      results: q.status
        ? []
        : [{ key: "k", title: "Title", catalog: "3", status: "classify" }],
    }),
  } as unknown as LibraryStore;
  const r = research(store),
    j = r.start({ prompt: "Rock", quick: false });
  const d = {
    key: "k",
    genre: "rock",
    confidence: "high",
    reason: "guitar",
    target: "target",
    ...evidence,
  };
  const save = (item: any) =>
    r.save(j.id, 1, { summary: "test", items: [item] });
  assert.throws(() => save({ ...d, sources: [] }));
  for (const third of [
    "https://music.apple.com/us/song",
    "https://mirror.example.org/other",
  ]) {
    const invalid = {
      ...d,
      confidence: "high" as const,
      sources: [...d.sources.slice(0, 2), third],
    };
    assert.throws(() => save(invalid), /independent/);
    const screened = screenResult(invalid, j.targets);
    assert.equal(screened.genre, "Unverified");
    assert.equal(screened.target, null);
  }
  assert.throws(() => save({ ...d, observations: ["same", "same", "same"] }));
  assert.throws(
    () => save({ ...d, ballad: { ...d.ballad, verdict: "yes" } }),
    /conflicts/,
  );
  assert.equal("previous" in r.batch(j).tracks[0], false);
  assert.throws(() => save({ ...d, target: "other" }));
  save(d);
  assert.throws(() => save(d));
  const saved = research(store).read(j.id);
  assert.equal(r.batch(saved).tracks.length, 0);
  assert.equal(r.preview(saved).changes[0].blocked, "Undo not verified");
  assert.equal(r.preview(saved).counts[0].after, 1);
  lists[1].tracks = lists[0].tracks.slice();
  snapshot("two", 2);
  assert.equal(r.preview(saved, true).comparedSnapshot, "two");
  assert.equal(r.read(saved.id).snapshot, "one");
  assert.match(r.preview(saved).changes[0].blocked, /Sync required/);
  const j2 = r.start({ prompt: "again", quick: false });
  assert.equal(
    r.preview(r.save(j2.id, 1, { summary: "test", items: [d] })).changes[0]
      .blocked,
    "Already present",
  );
  assert.equal(r.history().length, 2);
  db.close();
});
test("A single title finds a personal target or forms a separate draft at 15 distinct songs", () => {
  const db = new DatabaseSync(":memory:");
  new CiderBridge(db);
  const songs = Array.from({ length: 15 }, (_, i) => String(i));
  const base = {
    songs,
    images: { Album: Buffer.from("test") },
    rows: Object.fromEntries(
      songs.map((k) => [
        k,
        {
          attributes: {
            name: "Track " + k,
            artistName: "Band",
            albumName: "Album",
            catalogID: k,
          },
        },
      ]),
    ),
  };
  const store = {
    db,
    rev: () => 1,
    project: () => ({
      cursor: 0,
      history: [
        { state: { lists: [{ id: "rock", name: "Rock", keys: songs }] } },
      ],
    }),
    base: () => base,
    snapshot: () => ({
      revision: 1,
      playlists: [
        { id: "rock", name: "Rock", editable: true, coverEditable: true },
      ],
    }),
  } as unknown as LibraryStore;
  const r = research(store);
  function propose(k: string, existing = false) {
    const j = r.start({ prompt: "Track " + k });
    assert.equal(r.batch(j).targets[0].examples.length, 4);
    return r.preview(
      r.save(j.id, 1, {
        summary: "ok",
        items: [
          {
            key: "quick",
            title: "Track " + k,
            artist: "Band",
            genre: "Doom",
            confidence: "high",
            reason: "Slow riffs",
            target: existing ? "rock" : null,
            newPlaylist: existing ? null : "Doom",
            ...evidence,
          },
        ],
      }),
    );
  }
  assert.equal(propose("0", true).changes[0].destination, "Rock");
  for (const k of songs.slice(0, 14))
    assert.equal(propose(k).proposals[0].ready, false);
  assert.equal(propose("0").proposals[0].tracks.length, 14);
  assert.equal(propose("14").proposals[0].coverAlbum, "Album");
  db.close();
});
