// e2e-robustness.js
// One server hosts every room, so no single bad event may crash it. Covers:
//   - an Avalon game abandoned from its setup screen ("Back to Lobby" after
//     Start) and then Blood on the Clocktower picked: the old game must be
//     ended (players sent back to waiting) and the BotC state request must
//     not read the Avalon state (this used to crash the whole server);
//   - events sent with no payload at all, on the main and /christmas
//     namespaces;
//   - other rooms keep working afterwards;
//   - a host who drops mid-game and comes back (WiFi blip or reload) keeps
//     the room: players are told the host is away and back, rejoiners see
//     the notice too, and the reclaimed host learns a game is still open;
//   - a Slip-Up player whose phone drops mid-game keeps their seat and
//     entry (the room used to stay "lobby", so the seat was deleted and
//     every view then carried an entry-less row), and strangers cannot join.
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

async function scenarioHostDropsMidGame() {
  const hostToken = nextToken();
  let host = await connect();
  host.emit("host:create-room", { token: hostToken });
  const { room } = await once(host, "host:room-created");
  const roomCode = room.code;
  const players = [];
  for (const name of ["W", "X", "Y"]) players.push(await joinPlayer(roomCode, name));
  const lateToken = nextToken();
  const late = await connect();
  late.emit("player:join-room", { code: roomCode, nickname: "Late", token: lateToken });
  await once(late, "player:joined");
  host.emit("host:select-game", { code: roomCode, gameId: "word-wolf" });
  host.emit("host:select-auto-pair", { code: roomCode });
  await sleep(200);

  const away = players.map((p) => once(p, "room:host-disconnected"));
  host.close();
  await Promise.all(away);

  // A player whose phone reconnects while the host is away is told so too.
  late.close();
  await sleep(100);
  const lateAgain = await connect();
  const lateNotice = once(lateAgain, "room:host-disconnected");
  lateAgain.emit("player:join-room", { code: roomCode, nickname: "Late", token: lateToken });
  await lateNotice;

  const back = players.map((p) => once(p, "room:host-reconnected"));
  host = await connect();
  const reclaimed = once(host, "host:room-reclaimed");
  host.emit("host:reclaim-room", { code: roomCode, token: hostToken });
  const info = await reclaimed;
  await Promise.all(back);
  assertTrue(info.gameId === "word-wolf", "reclaimed host should learn the selected game");
  assertTrue(info.gameInProgress === true, "reclaimed host should learn a game is still open");

  // The game carries on: the host can still reveal the words.
  const words = players.map((p) => once(p, "game:reveal-word"));
  host.emit("host:reveal-words", { code: roomCode });
  await Promise.all(words);
  console.log("  PASS — a host drop keeps the room and the game; players are told away/back");

  [host, lateAgain, ...players].forEach((s) => s.close());
}

async function scenarioSlipUpDropKeepsSeat() {
  const { host, roomCode } = await createRoom();
  const tokens = [nextToken(), nextToken(), nextToken()];
  const players = [];
  for (const [i, token] of tokens.entries()) {
    const p = await connect();
    p.emit("player:join-room", { code: roomCode, nickname: `S${i}`, token });
    await once(p, "player:joined");
    players.push(p);
  }
  host.emit("host:select-game", { code: roomCode, gameId: "slip-up" });
  const views = players.map((p) => once(p, "game:your-view"));
  host.emit("host:start-game", { code: roomCode, excludedIds: [], customEntries: [] });
  await Promise.all(views);

  players[0].close();
  await sleep(200);

  const stranger = await connect();
  const refused = once(stranger, "player:join-error");
  stranger.emit("player:join-room", { code: roomCode, nickname: "Stranger", token: nextToken() });
  await refused;

  const back = await connect();
  const view = once(back, "game:your-view");
  back.emit("player:join-room", { code: roomCode, nickname: "S0", token: tokens[0] });
  await once(back, "player:rejoined");
  const { others } = await view;
  assertTrue(others.length === 2, "the returning player should still see both others");
  assertTrue(others.every((o) => o.entry && o.entry.text), "every row should carry an entry");

  const referee = once(host, "game:referee-view");
  host.emit("host:mark-caught", { code: roomCode, targetPlayerId: tokens[0] });
  const { players: rows } = await referee;
  assertTrue(rows.length === 3 && rows.every((r) => r.entry), "the referee should still see all 3 dealt players");
  console.log("  PASS — a Slip-Up player who drops mid-game keeps their seat; strangers cannot join");

  [host, stranger, back, players[1], players[2]].forEach((s) => s.close());
}

async function main() {
  process.env.PORT = String(PORT);
  require(path.join(__dirname, "..", "index.js"));
  await sleep(300);

  try {
    await scenarioSwitchGameMidGame();
    await scenarioEmptyPayloads();
    await scenarioHostDropsMidGame();
    await scenarioSlipUpDropKeepsSeat();
    console.log("\nALL ROBUSTNESS E2E SCENARIOS PASSED");
    process.exit(0);
  } catch (err) {
    console.error("Robustness E2E FAILED:", err.stack || err.message);
    process.exit(1);
  }
}

main();
