// musicLibrary.js
// Find the Imposter's fixed music folder. The folder is rescanned on every
// call (so songs added or removed while the server runs show up at once),
// and songs already played are listed in <dir>/played.txt, one relative
// path per line, so they are skipped by random draws across restarts.

const fs = require("fs");
const path = require("path");

const AUDIO_EXT = /\.(mp3|mp4)$/i;
const ID_PREFIX = "music:";
const NOT_ENOUGH = "Not enough unplayed songs in the music folder (need at least 2).";

function normalizeRel(line) {
  return line.trim().replace(/\\/g, "/");
}

function createMusicLibrary({ dir }) {
  const playedPath = path.join(dir, "played.txt");

  function walk(absDir, relDir, out) {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return out; // missing or unreadable folder = no songs
    }
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(absDir, entry.name), rel, out);
      else if (entry.isFile() && AUDIO_EXT.test(entry.name)) out.push(rel);
    }
    return out;
  }

  function readPlayed() {
    let text;
    try {
      text = fs.readFileSync(playedPath, "utf8");
    } catch {
      return [];
    }
    const seen = new Set();
    const list = [];
    for (const raw of text.split(/\r?\n/)) {
      const rel = normalizeRel(raw);
      if (rel && !seen.has(rel)) {
        seen.add(rel);
        list.push(rel);
      }
    }
    return list;
  }

  function writePlayed(list) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(playedPath, list.length ? list.join("\n") + "\n" : "", "utf8");
  }

  function toUrl(relPath) {
    return "/music/" + relPath.split("/").map(encodeURIComponent).join("/");
  }

  function scan() {
    const played = new Set(readPlayed());
    return walk(dir, "", [])
      .sort()
      .map((relPath) => ({
        id: ID_PREFIX + relPath,
        relPath,
        originalName: path.posix.basename(relPath),
        url: toUrl(relPath),
        played: played.has(relPath),
      }));
  }

  function markPlayed(relPaths) {
    const list = readPlayed();
    const have = new Set(list);
    let changed = false;
    for (const rel of relPaths) {
      if (!have.has(rel)) {
        have.add(rel);
        list.push(rel);
        changed = true;
      }
    }
    if (changed) writePlayed(list);
  }

  function setPlayed(songId, played) {
    const song = scan().find((s) => s.id === songId);
    if (!song) return { error: "Unknown song." };
    if (played) markPlayed([song.relPath]);
    else writePlayed(readPlayed().filter((rel) => rel !== song.relPath));
    return {};
  }

  function resetPlayed() {
    writePlayed([]);
  }

  function pickRandomPair() {
    const unplayed = scan().filter((s) => !s.played);
    if (unplayed.length < 2) return { error: NOT_ENOUGH };
    const i = Math.floor(Math.random() * unplayed.length);
    let j = Math.floor(Math.random() * (unplayed.length - 1));
    if (j >= i) j += 1;
    const normal = unplayed[i];
    const imposter = unplayed[j];
    return {
      normal: { sourceType: "upload", audioUrl: normal.url, startSeconds: 0 },
      imposter: { sourceType: "upload", audioUrl: imposter.url, startSeconds: 0 },
      relPaths: [normal.relPath, imposter.relPath],
    };
  }

  return { dir, scan, setPlayed, markPlayed, resetPlayed, pickRandomPair };
}

module.exports = { createMusicLibrary, NOT_ENOUGH };
