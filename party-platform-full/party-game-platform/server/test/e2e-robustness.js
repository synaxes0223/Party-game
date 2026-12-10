// e2e-robustness.js
// One server hosts every room, so no single bad event may crash it. Covers:
//   - an Avalon game abandoned from its setup screen ("Back to Lobby" after
//     Start) and then Blood on the Clocktower picked: the old game must be
//     ended (players sent back to waiting) and the BotC state request must
//     not read the Avalon state (this used to crash the whole server);
//   - events sent with no payload at all, on the main and /christmas
//     namespaces;
//   - other rooms keep working afterwards.
// Run with:
//   node test/e2e-robustness.js

const path = require("path");
const { io: ioClient } = require("socket.io-client");

const PORT = 3101;
const URL = `http://localhost:${PORT}`;

function once(emitter, event, ms = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), ms);
    emitter.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function connect(nsp = "") {
  const socket = ioClient(URL + nsp, { transports: ["websocket"] });
  return new Promise((resolve) => socket.once("connect", () => resolve(socket)));
}

function assertTrue(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tokenCounter = 0;
const nextToken = () => `e2e-robust-token-${tokenCounter++}`;

async function createRoom() {
  const host = await connect();
  host.emit("host:create-room", { token: nextToken() });
  const { room } = await once(host, "host:room-created");
  return { host, roomCode: room.code };
}

async function joinPlayer(roomCode, name) {
  const socket = await connect();
  socket.emit("player:join-room", { code: roomCode, nickname: name, token: nextToken() });
  await once(socket, "player:joined");
  return socket;
}

async function scenarioSwitchGameMidGame() {
  const { host, roomCode } = await createRoom();
  const players = [];
  for (const name of ["A", "B", "C", "D", "E"]) players.push(await joinPlayer(roomCode, name));

  host.emit("host:select-game", { code: roomCode, gameId: "avalon" });
  const roles = players.map((p) => once(p, "game:avalon-role"));
  host.emit("host:avalon-start", { code: roomCode });
  await Promise.all(roles);

  // The host went "Back to Lobby" from the setup screen without a reset
  // and picks BotC: the Avalon game is abandoned.
  const resets = players.map((p) => once(p, "room:reset"));
  host.emit("host:select-game", { code: roomCode, gameId: "botc" });
  await Promise.all(resets);
  host.emit("host:botc-request-state", { code: roomCode });
  await sleep(200);

  // BotC can now be dealt normally in the same room.
  const statePromise = once(host, "host:botc-state");
  host.emit("host:botc-start", { code: roomCode });
  const { state } = await statePromise;
  assertTrue(state.seats.length === 5, "BotC should deal 5 seats after the switch");
  console.log("  PASS — switching games mid-game ends the old one and BotC starts cleanly");

  host.close();
  players.forEach((p) => p.close());
}

async function scenarioEmptyPayloads() {
  const { host, roomCode } = await createRoom();
  const player = await joinPlayer(roomCode, "Solo");
  const events = [
    "host:select-game", "host:reset-room", "host:botc-request-state", "host:avalon-start",
    "player:vote", "player:ready", "player:submit-prompt", "wheel:add-punishment", "wheel:remove-punishment",
  ];
  for (const e of events) {
    host.emit(e);
    player.emit(e);
  }
  const xmas = await connect("/christmas");
  for (const e of ["xmas:hello", "xmas:join", "xmas:admin-login", "xmas:admin-add-points"]) xmas.emit(e, null);
  await sleep(300);

  // The server is still up and serving new rooms.
  const other = await createRoom();
  assertTrue(/^[A-Z0-9]{4}$/.test(other.roomCode), "a new room can still be created");
  console.log("  PASS — events with no payload do not take the server down");

  [host, player, xmas, other.host].forEach((s) => s.close());
}

async function main() {
  process.env.PORT = String(PORT);
  require(path.join(__dirname, "..", "index.js"));
  await sleep(300);

  try {
    await scenarioSwitchGameMidGame();
    await scenarioEmptyPayloads();
    console.log("\nALL ROBUSTNESS E2E SCENARIOS PASSED");
    process.exit(0);
  } catch (err) {
    console.error("Robustness E2E FAILED:", err.stack || err.message);
    process.exit(1);
  }
}

main();
