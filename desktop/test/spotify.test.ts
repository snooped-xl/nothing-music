// SPDX-License-Identifier: AGPL-3.0-only
import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  addSpotifyPin, parseSpotifyLink, readSpotifyPins,
} from "../../mobile/src/modules/spotify/core";

const id = "11dFghVXANMlKmJXsNCbNl";
const clean = "https://open.spotify.com/track/" + id;
test("shared links keep the exact recording and strip locale and tracking", () => {
  const tagged = "https://open.spotify.com/intl-de/track/" + id + "?si=abc#here";
  for (const uri of ["spotify:track:" + id, tagged, clean]) {
    assert.deepEqual(parseSpotifyLink(uri), { url: clean, kind: "track", id });
  }
});

test("foreign links and malformed identifiers do not create pins", () => {
  for (const input of [
    "https://open.spotify.com.evil.example/track/" + id,
    "https://open.spotify.com@other.example/track/" + id,
    "https://open.spotify.com:81/track/" + id,
    "file:///track/" + id, "spotify:track:short",
  ]) assert.equal(parseSpotifyLink(input), null, input);
});

test("pins survive reload, renames and foreign records without duplicate entries", () => {
  let pins = addSpotifyPin([], clean, " On repeat ");
  pins = addSpotifyPin(pins, "spotify:track:" + id, "Evening set");
  const repaired = readSpotifyPins([{}, null, { url: "not a link", title: "old" }, ...pins, ...pins]);
  assert.equal(repaired.length, 1);
  assert.equal(repaired[0].title, "Evening set");
  assert.equal(repaired[0].url, clean);
  assert.throws(() => addSpotifyPin([], clean, ""));
});

test("local lyrics select one recording by full artist, title and duration", async () => {
  const { readLocalLyrics } = await import("../../mobile/src/modules/spotify/local-lyrics");
  const track = { title: "Sérénade", artist: "Night Ferry", durationMs: 180400 };
  const matching = { title: " SÉRÉNADE ", artist: "Night   Ferry", duration: 181, id: 1 };
  const wrongEdit = { ...matching, duration: 185, id: 2 };
  const wrongCredit = { ...matching, artist: "Other Artist", id: 3 };
  const noRead = () => { throw Error("Unexpected file read"); };
  assert.equal(await readLocalLyrics(track, [wrongCredit, wrongEdit], noRead), "No matching recording in your local library.");
  assert.equal(await readLocalLyrics(track, [matching, { ...matching, id: 4 }], noRead), "Multiple local recordings match this song.");
  assert.equal(await readLocalLyrics({ ...track, artist: "" }, [matching], noRead), "No matching recording in your local library.");
  assert.equal(await readLocalLyrics(track, [wrongEdit, matching, wrongCredit], async (row) => {
    assert.equal(row.id, 1);
    return "[ar:Night Ferry]\n[00:01.20]A line\n[00:04.00]<00:04.5>Another <00:04.9>line\n";
  }), "A line\nAnother line");
  assert.equal(await readLocalLyrics(track, [matching], async () => "First\n\nNext"), "First\n\nNext");
  assert.equal(await readLocalLyrics(track, [matching], async () => ""), "Your local recording has no saved lyrics.");
});
