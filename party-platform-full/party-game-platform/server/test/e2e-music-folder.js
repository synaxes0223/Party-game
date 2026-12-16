// test/e2e-music-folder.js
// Live integration check for Find the Imposter's fixed music folder: runs
// the real server in-process against a temp MUSIC_DIR and drives the random
// draw, the played list and the reset through socket.io-client (no mocks).
// Run with: node test/e2e-music-folder.js

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { io } = require("socket.io-client");

const PORT = 3097;
const URL = `http://localhost:${PORT}`;
const SONGS = ["歌 1.mp3", "song #2.mp3", "sub dir/three.mp3", "four.mp3"];

function once(emitter, event) {
  return new Promise((resolve) => emitter.once(event, resolve));
}

function connect() {
  return new Promise((resolve) => {
    const s = io(URL);
    s.on("connect", () => resolve(s));
  });
}

let tokenCounter = 0;
const nextToken = () => `e2e-music-folder-token-${tokenCounter++}`;

// node:http with no keep-alive agent: fetch() leaves a pooled keep-alive
// socket open, and process.exit with that socket open trips a libuv
// assertion on Windows (exit 127) even though every check passed.
function httpStatus(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, { agent: false }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      })
      .on("error", reject);
  });
}

function assertTrue(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function makeMusicDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-music-"));
  const sample = path.join(__dirname, "..", "audio", "normal-song1.mp3");
  for (const rel of SONGS) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.copyFileSync(sample, full);
  }
  return dir;
}

async function main() {
  const dir = makeMusicDir();
  process.env.PORT = String(PORT);
  process.env.MUSIC_DIR = dir;
  require(path.join(__dirname, "..", "index.js"));
  await new Promise((r) => setTimeout(r, 300));

  try {
    const host = await connect();
    const created = await new Promise((resolve) => {
      host.once("host:room-created", resolve);
      host.emit("host:create-room", { token: nextToken() });
    });
    const roomCode = created.room.code;

    const players = [];
    for (const name of ["Alice", "Bob", "Carol"]) {
      const socket = await connect();
      await new Promise((resolve, reject) => {
        socket.once("player:joined", resolve);
        socket.once("player:join-error", (d) => reject(new Error(d.error)));
        socket.emit("player:join-room", { code: roomCode, nickname: name, token: nextToken() });
      });
      players.push(socket);
    }

    const pairs = once(host, "game:track-pairs");
    host.emit("host:select-game", { code: roomCode, gameId: "find-the-imposter" });
    await pairs;

    console.log("\n[Scenario 1] random draw from the music folder");
    const hostEvents = [];
    host.onAny((event, payload) => hostEvents.push({ event, payload }));
    const loads = players.map((p) => once(p, "game:load-audio"));
    host.emit("host:select-random-music", { code: roomCode });
    const loaded = await Promise.all(loads);
    await new Promise((r) => setTimeout(r, 200));

    const urls = [...new Set(loaded.map((l) => l.audioUrl))];
    assertTrue(loaded.every((l) => l.audioUrl.startsWith("/music/")), "every player gets a /music/ URL");
    assertTrue(urls.length === 2, `expected 2 distinct URLs, got ${urls.length}`);
    for (const u of urls) {
      const status = await httpStatus(URL + u);
      assertTrue(status === 200, `GET ${u} returned ${status}`);
    }

    const eventsAtDraw = hostEvents.length;

    // The host is also a player: mid-game, neither the host's file list nor
    // the played list may reveal which songs were just drawn.
    const midList = once(host, "game:uploaded-files");
    host.emit("host:list-uploaded-files", { code: roomCode });
    const { files: midFiles } = await midList;
    assertTrue(
      midFiles.filter((f) => f.source === "folder").every((f) => !f.played),
      "host list must not mark drawn songs played mid-game"
    );
    const playedStatus = await httpStatus(`${URL}/music/played.txt`);
    assertTrue(playedStatus === 404, `/music/played.txt must not be served, got ${playedStatus}`);

    const hostDump = JSON.stringify(hostEvents.slice(0, eventsAtDraw));
    for (const u of urls) {
      assertTrue(!hostDump.includes(u), "host must not receive the drawn URL");
      const base = decodeURIComponent(u.split("/").pop());
      assertTrue(!hostDump.includes(base), `host must not receive the song name ${base}`);
    }
    console.log("  PASS — players got 2 different playable songs, host saw neither");

    console.log("\n[Scenario 2] reset clears the played list");
    const listPromise = once(host, "game:uploaded-files");
    host.emit("host:reset-music-played", { code: roomCode });
    const { files } = await listPromise;
    const folder = files.filter((f) => f.source === "folder");
    assertTrue(folder.length === SONGS.length, `expected ${SONGS.length} folder songs, got ${folder.length}`);
    assertTrue(folder.every((f) => f.played === false), "every folder song unplayed after reset");
    console.log("  PASS — reset cleared every played mark");

    host.close();
    players.forEach((p) => p.close());

    console.log("\nALL MUSIC-FOLDER E2E SCENARIOS PASSED");
    process.exit(0);
  } catch (err) {
    console.error("\nE2E TEST FAILED:", err.stack || err.message);
    process.exit(1);
  }
}

main();
