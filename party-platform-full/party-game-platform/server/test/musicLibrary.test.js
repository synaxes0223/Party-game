const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createMusicLibrary } = require("../games/musicLibrary");

const NOT_ENOUGH = "Not enough unplayed songs in the music folder (need at least 2).";

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "music-"));
}

function touch(dir, rel) {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, "x");
}

function playedFile(dir) {
  return path.join(dir, "played.txt");
}

test("scan returns [] when folder missing", () => {
  const lib = createMusicLibrary({ dir: path.join(tmpDir(), "nope") });
  assert.deepEqual(lib.scan(), []);
  assert.equal(lib.pickRandomPair().error, NOT_ENOUGH);
});

test("scan finds mp3/mp4 recursively and ignores others", () => {
  const dir = tmpDir();
  ["a.mp3", "B.MP4", "sub/c.mp3", "notes.txt"].forEach((f) => touch(dir, f));
  fs.writeFileSync(playedFile(dir), "");
  const songs = createMusicLibrary({ dir }).scan();
  assert.deepEqual(songs.map((s) => s.relPath), ["B.MP4", "a.mp3", "sub/c.mp3"]);
  const c = songs.find((s) => s.relPath === "sub/c.mp3");
  assert.equal(c.id, "music:sub/c.mp3");
  assert.equal(c.originalName, "c.mp3");
  assert.equal(c.played, false);
});

test("url encodes each path segment", () => {
  const dir = tmpDir();
  touch(dir, "sub dir/歌 #1.mp3");
  const [song] = createMusicLibrary({ dir }).scan();
  assert.equal(song.url, "/music/sub%20dir/" + encodeURIComponent("歌 #1.mp3"));
});

test("pickRandomPair returns two different unplayed songs", () => {
  const dir = tmpDir();
  ["a.mp3", "b.mp3", "c.mp3"].forEach((f) => touch(dir, f));
  const lib = createMusicLibrary({ dir });
  lib.markPlayed(["a.mp3", "b.mp3"]);
  assert.equal(lib.pickRandomPair().error, NOT_ENOUGH);

  touch(dir, "d.mp3");
  for (let i = 0; i < 50; i++) {
    const r = lib.pickRandomPair();
    assert.equal(r.error, undefined);
    assert.deepEqual([...r.relPaths].sort(), ["c.mp3", "d.mp3"]);
    assert.notEqual(r.normal.audioUrl, r.imposter.audioUrl);
    assert.equal(r.normal.sourceType, "upload");
    assert.equal(r.normal.startSeconds, 0);
  }
});

test("markPlayed persists across instances", () => {
  const dir = tmpDir();
  ["a.mp3", "b.mp3"].forEach((f) => touch(dir, f));
  createMusicLibrary({ dir }).markPlayed(["a.mp3"]);
  createMusicLibrary({ dir }).markPlayed(["a.mp3"]);
  const songs = createMusicLibrary({ dir }).scan();
  assert.equal(songs.find((s) => s.relPath === "a.mp3").played, true);
  assert.equal(songs.find((s) => s.relPath === "b.mp3").played, false);
  const lines = fs.readFileSync(playedFile(dir), "utf8").split("\n").filter((l) => l === "a.mp3");
  assert.equal(lines.length, 1);
});

test("setPlayed toggles and rejects unknown ids", () => {
  const dir = tmpDir();
  ["a.mp3", "b.mp3"].forEach((f) => touch(dir, f));
  const lib = createMusicLibrary({ dir });
  assert.deepEqual(lib.setPlayed("music:a.mp3", true), {});
  assert.equal(lib.scan().find((s) => s.relPath === "a.mp3").played, true);
  assert.deepEqual(lib.setPlayed("music:a.mp3", false), {});
  assert.equal(lib.scan().find((s) => s.relPath === "a.mp3").played, false);

  const before = fs.existsSync(playedFile(dir)) ? fs.readFileSync(playedFile(dir), "utf8") : null;
  assert.deepEqual(lib.setPlayed("music:../../index.js", true), { error: "Unknown song." });
  const after = fs.existsSync(playedFile(dir)) ? fs.readFileSync(playedFile(dir), "utf8") : null;
  assert.equal(after, before);
});

test("resetPlayed clears all", () => {
  const dir = tmpDir();
  ["a.mp3", "b.mp3"].forEach((f) => touch(dir, f));
  const lib = createMusicLibrary({ dir });
  lib.markPlayed(["a.mp3", "b.mp3"]);
  lib.resetPlayed();
  assert.ok(lib.scan().every((s) => s.played === false));
});

test("reads CRLF and backslash played.txt", () => {
  const dir = tmpDir();
  ["a.mp3", "b.mp3", "sub/c.mp3"].forEach((f) => touch(dir, f));
  fs.writeFileSync(playedFile(dir), "sub\\c.mp3 \r\n\r\na.mp3\r\n");
  const songs = createMusicLibrary({ dir }).scan();
  assert.equal(songs.find((s) => s.relPath === "sub/c.mp3").played, true);
  assert.equal(songs.find((s) => s.relPath === "a.mp3").played, true);
  assert.equal(songs.find((s) => s.relPath === "b.mp3").played, false);
});

test("keeps entries for songs not on disk", () => {
  const dir = tmpDir();
  touch(dir, "a.mp3");
  fs.writeFileSync(playedFile(dir), "gone.mp3\n");
  createMusicLibrary({ dir }).markPlayed(["a.mp3"]);
  const content = fs.readFileSync(playedFile(dir), "utf8");
  assert.match(content, /gone\.mp3/);
  assert.match(content, /a\.mp3/);
});

test("the first sub-folder is a song's category; the name drops the extension", () => {
  const dir = tmpDir();
  ["Loose.mp3", "快歌/Jingle Bell Rock.mp3", "快歌/2000s/Last Christmas.MP3", "Slow/Silent Night.mp4"].forEach((f) => touch(dir, f));
  const byRel = Object.fromEntries(createMusicLibrary({ dir }).scan().map((s) => [s.relPath, [s.category, s.name]]));
  assert.deepEqual(byRel, {
    "Loose.mp3": ["", "Loose"],
    "快歌/Jingle Bell Rock.mp3": ["快歌", "Jingle Bell Rock"],
    "快歌/2000s/Last Christmas.MP3": ["快歌", "Last Christmas"],
    "Slow/Silent Night.mp4": ["Slow", "Silent Night"],
  });
});
