// test/e2e-switch-game.js
// Regression: switching game in a room that still held another game's
// gameState crashed the whole server when a player then left (Avalon's
// onPlayerLeft read the Imposter state's missing playerOrder).
// Run with: node test/e2e-switch-game.js

const path = require("node:path");
const { io } = require("socket.io-client");

const PORT = 3096;
const URL = `http://localhost:${PORT}`;
let n = 0;
const token = () => `e2e-switch-game-${n++}`;
const connect = () => new Promise((r) => { const s = io(URL); s.on("connect", () => r(s)); });
const once = (e, ev) => new Promise((r) => e.once(ev, r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  process.env.PORT = String(PORT);
  require(path.join(__dirname, "..", "index.js"));
  await sleep(300);
  try {
    const host = await connect();
    const created = await new Promise((r) => { host.once("host:room-created", r); host.emit("host:create-room", { token: token() }); });
    const code = created.room.code;
    const players = [];
    for (const name of ["A", "B", "C", "D", "E"]) {
      const s = await connect();
      const t = token();
      await new Promise((r) => { s.once("player:joined", r); s.emit("player:join-room", { code, nickname: name, token: t }); });
      players.push({ s, t });
    }

    // In the lobby, a prompt-pipeline game builds its gameState on select.
    const sources = once(host, "game:prompt-sources");
    host.emit("host:select-game", { code, gameId: "who-wrote-that" });
    await sources;

    // Host browses on to Avalon, still in the lobby.
    host.emit("host:select-game", { code, gameId: "avalon" });
    await sleep(200);

    // A player closes their tab: in the lobby that removes the seat.
    players[4].s.close();
    await sleep(500);

    // Server must still answer.
    const alive = await connect();
    alive.close();
    host.close();
    players.slice(0, 4).forEach((p) => p.s.close());
    console.log("ALL SWITCH-GAME E2E SCENARIOS PASSED");
    process.exit(0);
  } catch (err) {
    console.error("E2E TEST FAILED:", err.stack || err.message);
    process.exit(1);
  }
}

main();
