// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audioResponse } from "../src/audio-response";
test("seeking returns exactly the requested bytes with matching HTTP range metadata", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "nothing-audio-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "Stereo [Extended].flac");
  const bytes = Buffer.from("0123456789");
  await writeFile(path, bytes);
  const file = { path, hash: "a".repeat(64), size: bytes.length };
  const get = (range: string, method = "GET") =>
    audioResponse(
      new Request("https://player/audio/test", {
        method,
        headers: { Range: range },
      }),
      file,
    );
  for (const [range, expected, content] of [
    ["bytes=2-5", "bytes 2-5/10", "2345"],
    ["bytes=-3", "bytes 7-9/10", "789"],
    ["bytes=3-", "bytes 3-9/10", "3456789"],
  ]) {
    const r = get(range);
    assert.equal(r.status, 206);
    assert.equal(r.headers.get("Content-Range"), expected);
    assert.equal(await r.text(), content);
  }
  assert.equal(get("bytes=99-").status, 416);
  assert.equal(await get("bytes=1-3", "HEAD").text(), "");
  assert.equal(
    await audioResponse(new Request("https://player/audio/test"), file).text(),
    bytes.toString(),
  );
});
async function playerFixture() {
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    AudioWorkletNode: class {},
    Audio: class {
      preload = "";
      volume = 1;
      paused = true;
      duration = 45;
      currentTime = 0;
      readyState = 0;
      ended = false;
      load() { this.ended = false; }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    },
    window: { addEventListener() {} },
    location: { origin: "https://music.test", search: "" },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  });
  const { Player } = await import("../src/player");
  const p = new Player();
  const track = (id: string) =>
    ({
      id,
      hash: id.repeat(64),
      available: true,
      trash: false,
      hidden: false,
      title: id,
      artist: "Artist",
      favourite: false,
      priority: null,
    }) as any;
  const [a, b, c] = ["a", "b", "c"].map(track);
  p.update({ tracks: [a, b, c], artists: [], scanning: false } as any);
  return { p, a, b, c };
}

test("the sleeve remains active through manual and automatic advances, then settles at pause or queue end", async () => {
  const { p, a, b, c } = await playerFixture();
  const event = new Event("test");
  p.start([a, b, c], a.id);
  assert.equal(p.themePlaying, false);
  p.audio.onplay?.call(p.audio, event);
  assert.equal(p.themePlaying, true);
  p.next(1);
  p.audio.onpause?.call(p.audio, event);
  assert.equal(p.themePlaying, true);
  p.audio.onplay?.call(p.audio, event);
  Object.assign(p.audio, { ended: true });
  p.audio.onpause?.call(p.audio, event);
  assert.equal(p.themePlaying, true);
  p.audio.onended?.call(p.audio, event);
  assert.equal(p.track?.id, c.id);
  assert.equal(p.themePlaying, true);
  p.pause();
  assert.equal(p.themePlaying, false);
  void p.play();
  p.audio.onplay?.call(p.audio, event);
  Object.assign(p.audio, { ended: true });
  p.audio.onpause?.call(p.audio, event);
  assert.equal(p.themePlaying, false);
  p.audio.onended?.call(p.audio, event);
  assert.equal(p.themePlaying, false);
});

test("play next preserves insertion order, handles duplicate entries and survives reordering", async () => {
  const { p, a, b, c } = await playerFixture();
  p.start([a, b, c], a.id);
  p.enqueue([a], true);
  p.enqueue([c], true);
  assert.deepEqual(
    p.queue.entries.map((e) => e.id),
    ["a", "a", "c", "b", "c"],
  );
  const first = p.queue.current;
  p.next(1);
  assert.equal(p.track?.id, "a");
  assert.notEqual(p.queue.current, first);
  p.move(1, 0);
  assert.equal(p.index, 0);
  p.remove(1);
  assert.equal(p.track?.id, "a");
  p.shuffle();
  assert.equal(p.track?.id, "a");
  p.shuffle();
  assert.equal(p.track?.id, "a");
  p.update({
    tracks: [{ ...a, trash: true }, b, c],
    artists: [],
    scanning: false,
  } as any);
  assert.ok(p.queue.entries.every((e) => e.id !== "a"));
});

test("upgrading an old streaming queue preserves local order, play-next and resume position", async () => {
  const { a, b } = await playerFixture();
  const { Player } = await import("../src/player");
  const old = {
    entries: [{ key: "first", id: a.id }, { key: "stream", id: "yt-abcdefghijk" }, { key: "last", id: b.id }],
    order: ["last", "stream", "first"], nextKeys: ["stream", "last"],
    current: "stream", from: "YouTube Music", position: 23, repeat: "all", shuffle: true,
  };
  localStorage.setItem("queue", JSON.stringify(old));
  const queue = new Player().queue;
  assert.deepEqual(queue, {
    ...old, entries: [old.entries[0], old.entries[2]], order: ["last", "first"],
    nextKeys: ["last"], current: "last", from: "Library", position: 0,
  });
  assert.deepEqual(JSON.parse(localStorage.getItem("queue")!), queue);

  localStorage.setItem("queue", JSON.stringify({ ...old, current: "first", from: "Favourites" }));
  const resumed = new Player().queue;
  assert.equal(resumed.current, "first");
  assert.equal(resumed.position, 23);
  assert.equal(resumed.from, "Favourites");

  localStorage.setItem("queue", JSON.stringify({ ...old, entries: [old.entries[1]], order: ["stream"], nextKeys: [] }));
  const empty = new Player().queue;
  assert.deepEqual(empty.entries, []);
  assert.deepEqual(empty.order, []);
  assert.equal(empty.current, "");
  assert.equal(empty.position, 0);
});

test("Android v2 backup matches unique filenames and preserves ambiguous and unreferenced music", async () => {
  const { readBackup } = await import("../src/backup");
  const local = ["Disco [Mix].opus", "Common.flac", "Common.flac"].map(
    (filename, i) =>
      ({
        filename,
        path: "/music/" + i + "/" + filename,
        hash: "hash" + i,
      }) as any,
  );
  const uri = "file:///storage/emulated/0/Download/Disco%20%5BMix%5D.opus";
  const result = readBackup(
    {
      version: 2,
      backup: {
        trackMetadata: [
          { uri, name: "Disco", artists: ["Night Ferry"], genres: ["House"] },
        ],
        playlists: [
          { name: "favorites", tracks: [{ uri }] },
          {
            name: "Dance",
            tracks: [{ uri }, { uri: "/unmatched/Common.flac" }],
          },
        ],
        favorites: { albums: [], playlists: ["Dance"] },
      },
    },
    local,
  );
  assert.equal(result.unmatched, 1);
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].hash, "hash0");
  assert.equal(result.tracks[0].favourite, true);
  assert.equal("hidden" in result.tracks[0], false);
  assert.deepEqual(result.playlists[0].tracks, [uri]);
  assert.deepEqual(result.playlistFavourites, ["Dance"]);
});
