// eventStore.js
// State for the Christmas event: who has joined, their points in each of the
// event's games, and the Find the Imposter group plan. One event per server —
// everyone who opens /christmas joins the same one.
//
// Players are keyed by their private session token (from /shared/session.js),
// but the rest of the world only ever sees a separate random publicId: the
// token is what lets someone act as that player, so it never leaves the
// server except back to its own owner.
//
// Saved to a JSON file after every change so a server restart mid-party
// keeps everybody's points.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { planRounds } = require("./groupPlanner");

const MAX_NAME_LENGTH = 20;
const MAX_GAME_NAME_LENGTH = 40;
const MAX_REASON_LENGTH = 60;
const MAX_POINTS_PER_CHANGE = 10000;
const HISTORY_LIMIT = 500;

const IMPOSTER_GAME_ID = "g2";
const PLAN_ROUNDS = 5;
// Find the Imposter results: the imposter alone gets more for surviving; when
// the group catches them, everyone else in the group gets a point.
const IMPOSTER_WIN_POINTS = 3;
const CREW_WIN_POINTS = 1;

function defaultGames() {
  return [
    { id: "g1", name: "Game 1", kind: "scoreboard" },
    { id: IMPOSTER_GAME_ID, name: "Find the Imposter", kind: "imposter" },
    { id: "g3", name: "Game 3", kind: "scoreboard" },
  ];
}

function emptyState() {
  return { games: defaultGames(), players: {}, history: [], plan: null, adminPassword: null };
}

// Files saved before per-game scores had a single `score`; keep it in game 1.
function migrate(state) {
  for (const p of Object.values(state.players)) {
    if (!p.scores) {
      p.scores = {};
      if (p.score) p.scores.g1 = p.score;
    }
    delete p.score;
  }
  if (!Array.isArray(state.games) || state.games.length === 0) state.games = defaultGames();
  return state;
}

function createStore({ filePath, now = () => Date.now(), random = Math.random } = {}) {
  let state = emptyState();

  if (filePath && fs.existsSync(filePath)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(filePath, "utf8"));
      state = migrate({ ...emptyState(), ...loaded });
    } catch (err) {
      // A corrupt file must not stop the party: keep it aside, start fresh.
      fs.renameSync(filePath, `${filePath}.corrupt-${now()}`);
    }
  }

  function save() {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, filePath);
  }

  function cleanText(value, max) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
  }

  function nameTaken(name, exceptToken) {
    const lower = name.toLowerCase();
    return Object.entries(state.players).some(
      ([token, p]) => token !== exceptToken && p.name.toLowerCase() === lower
    );
  }

  function findByPublicId(publicId) {
    const entry = Object.entries(state.players).find(([, p]) => p.publicId === publicId);
    return entry ? { token: entry[0], player: entry[1] } : null;
  }

  function findGame(gameId) {
    return state.games.find((g) => g.id === gameId) || null;
  }

  function total(p) {
    return state.games.reduce((sum, g) => sum + (p.scores[g.id] || 0), 0);
  }

  function publicView(p) {
    const scores = {};
    for (const g of state.games) scores[g.id] = p.scores[g.id] || 0;
    return { id: p.publicId, name: p.name, scores, total: total(p), joinedAt: p.joinedAt };
  }

  // Highest total first; ties keep join order. Rank is shared on ties
  // (1, 2, 2, 4).
  function leaderboard() {
    const list = Object.values(state.players)
      .map(publicView)
      .sort((a, b) => b.total - a.total || a.joinedAt - b.joinedAt);
    let rank = 0;
    list.forEach((p, i) => {
      if (i === 0 || p.total !== list[i - 1].total) rank = i + 1;
      p.rank = rank;
    });
    return list;
  }

  function games() {
    return state.games.map((g) => ({ ...g }));
  }

  function join(token, name) {
    const clean = cleanText(name, MAX_NAME_LENGTH);
    if (!clean) return { error: "Please enter your name." };
    if (nameTaken(clean, token)) return { error: "That name is already taken." };
    const existing = state.players[token];
    if (existing) {
      existing.name = clean;
    } else {
      state.players[token] = {
        publicId: crypto.randomBytes(6).toString("hex"),
        name: clean,
        scores: {},
        joinedAt: now(),
      };
    }
    save();
    return { player: publicView(state.players[token]) };
  }

  function getByToken(token) {
    const p = state.players[token];
    return p ? publicView(p) : null;
  }

  function logChange(player, gameId, points, reason, by) {
    state.history.unshift({
      at: now(),
      playerId: player.publicId,
      name: player.name,
      gameId,
      points,
      reason: cleanText(reason, MAX_REASON_LENGTH),
      by,
    });
    state.history.length = Math.min(state.history.length, HISTORY_LIMIT);
  }

  function applyPoints(player, gameId, points, reason, by) {
    player.scores[gameId] = (player.scores[gameId] || 0) + points;
    logChange(player, gameId, points, reason, by);
  }

  function addPoints(publicId, gameId, points, reason, by = "admin") {
    const found = findByPublicId(publicId);
    if (!found) return { error: "Player not found." };
    if (!findGame(gameId)) return { error: "Game not found." };
    const n = Number(points);
    if (!Number.isInteger(n) || n === 0 || Math.abs(n) > MAX_POINTS_PER_CHANGE) {
      return { error: "Points must be a whole number (not 0)." };
    }
    applyPoints(found.player, gameId, n, reason, by);
    save();
    return { player: publicView(found.player) };
  }

  function renamePlayer(publicId, name) {
    const found = findByPublicId(publicId);
    if (!found) return { error: "Player not found." };
    const clean = cleanText(name, MAX_NAME_LENGTH);
    if (!clean) return { error: "Please enter your name." };
    if (nameTaken(clean, found.token)) return { error: "That name is already taken." };
    found.player.name = clean;
    save();
    return { player: publicView(found.player) };
  }

  function renameGame(gameId, name) {
    const game = findGame(gameId);
    if (!game) return { error: "Game not found." };
    const clean = cleanText(name, MAX_GAME_NAME_LENGTH);
    if (!clean) return { error: "Please enter a game name." };
    game.name = clean;
    save();
    return { game: { ...game } };
  }

  function remove(publicId) {
    const found = findByPublicId(publicId);
    if (!found) return { error: "Player not found." };
    delete state.players[found.token];
    save();
    return { removedToken: found.token };
  }

  function resetScores() {
    for (const p of Object.values(state.players)) p.scores = {};
    state.history = [];
    if (state.plan) {
      for (const round of state.plan.rounds) for (const g of round.groups) g.result = null;
    }
    save();
  }

  function removeAll() {
    const tokens = Object.keys(state.players);
    state.players = {};
    state.history = [];
    state.plan = null;
    save();
    return tokens;
  }

  function history() {
    return state.history.slice();
  }

  // ---- Find the Imposter group plan ---------------------------------------

  // Plans every player who has joined so far. Regenerating replaces the old
  // plan; points already given stay (they're in the scores/history).
  function generatePlan() {
    const ids = Object.values(state.players)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => p.publicId);
    if (ids.length < 3) return { error: "Need at least 3 players to make groups." };
    const rounds = planRounds(ids, PLAN_ROUNDS, { random });
    state.plan = {
      createdAt: now(),
      current: 0,
      rounds: rounds.map((groups) => ({
        groups: groups.map((members) => ({ members, result: null })),
      })),
    };
    save();
    return { plan: getPlan() };
  }

  function clearPlan() {
    state.plan = null;
    save();
    return {};
  }

  function setCurrentRound(index) {
    if (!state.plan) return { error: "No groups yet." };
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= state.plan.rounds.length) return { error: "No such round." };
    state.plan.current = i;
    save();
    return {};
  }

  function groupLabel(roundIndex, groupIndex) {
    return `R${roundIndex + 1} ${String.fromCharCode(65 + groupIndex)}`;
  }

  function resultAwards(group, result) {
    if (!result) return [];
    if (result.winner === "imposter") return [[result.imposterId, IMPOSTER_WIN_POINTS]];
    return group.members.filter((id) => id !== result.imposterId).map((id) => [id, CREW_WIN_POINTS]);
  }

  // Records who the imposter was and who won, giving the points. Recording
  // again (or clearing with winner null) first takes back the earlier points,
  // so a misclick can be corrected without double counting.
  function recordResult(roundIndex, groupIndex, imposterId, winner) {
    if (!state.plan) return { error: "No groups yet." };
    const round = state.plan.rounds[roundIndex];
    const group = round && round.groups[groupIndex];
    if (!group) return { error: "No such group." };
    if (winner !== null && winner !== "imposter" && winner !== "crew") return { error: "Pick who won." };
    if (winner !== null && !group.members.includes(imposterId)) {
      return { error: "Pick the imposter from this group." };
    }

    const label = groupLabel(roundIndex, groupIndex);
    for (const [id, pts] of resultAwards(group, group.result)) {
      const found = findByPublicId(id);
      if (found) applyPoints(found.player, IMPOSTER_GAME_ID, -pts, `${label} undo`, "result");
    }
    group.result = winner === null ? null : { imposterId, winner };
    const why = winner === "imposter" ? `${label} imposter won` : `${label} group won`;
    for (const [id, pts] of resultAwards(group, group.result)) {
      const found = findByPublicId(id);
      if (found) applyPoints(found.player, IMPOSTER_GAME_ID, pts, why, "result");
    }
    save();
    return {};
  }

  function planGroup(planId, roundIndex, groupIndex) {
    if (!state.plan || state.plan.createdAt !== Number(planId)) return null;
    const round = state.plan.rounds[Number(roundIndex)];
    return (round && round.groups[Number(groupIndex)]) || null;
  }

  // A live Find the Imposter room is hosting this group (from the admin
  // page). Players' "Join the game" button then carries its room code.
  function setGroupRoom(planId, roundIndex, groupIndex, code) {
    const group = planGroup(planId, roundIndex, groupIndex);
    if (!group) return { error: "These groups have changed. Reload the admin page." };
    group.room = { code, status: "playing" };
    save();
    return {};
  }

  // The hosted game ended: turn session tokens into players and record the
  // result exactly as the admin's buttons would.
  function recordGameResult(planId, roundIndex, groupIndex, imposterToken, winner) {
    const group = planGroup(planId, roundIndex, groupIndex);
    if (!group) return { error: "These groups have changed. Reload the admin page." };
    const imposter = state.players[imposterToken];
    if (!imposter || !group.members.includes(imposter.publicId)) {
      if (group.room) group.room.status = "unmatched";
      save();
      return { error: "The imposter wasn't in this group's list, so no points were given. Record it by hand." };
    }
    const result = recordResult(Number(roundIndex), Number(groupIndex), imposter.publicId, winner);
    if (result.error) return result;
    if (group.room) group.room.status = "finished";
    save();
    return {};
  }

  function nameOf(publicId) {
    const found = findByPublicId(publicId);
    return found ? found.player.name : null;
  }

  // The plan as shown to everyone: ids plus current names (a player removed
  // after planning shows as name null).
  function getPlan() {
    if (!state.plan) return null;
    return {
      id: state.plan.createdAt,
      current: state.plan.current,
      rounds: state.plan.rounds.map((round) => ({
        groups: round.groups.map((g) => ({
          members: g.members.map((id) => ({ id, name: nameOf(id) })),
          result: g.result ? { ...g.result } : null,
          room: g.room ? { ...g.room } : null,
        })),
      })),
    };
  }

  // The admin password is set once (from the environment, or generated) and
  // kept in the file so it survives restarts.
  function ensureAdminPassword(fromEnv) {
    if (fromEnv) {
      state.adminPassword = String(fromEnv);
    } else if (!state.adminPassword) {
      state.adminPassword = crypto.randomInt(100000, 1000000).toString();
    }
    save();
    return state.adminPassword;
  }

  function checkAdminPassword(attempt) {
    if (!state.adminPassword || typeof attempt !== "string") return false;
    const a = Buffer.from(attempt);
    const b = Buffer.from(state.adminPassword);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  return {
    join,
    getByToken,
    addPoints,
    renamePlayer,
    renameGame,
    remove,
    resetScores,
    removeAll,
    leaderboard,
    games,
    history,
    generatePlan,
    clearPlan,
    setCurrentRound,
    recordResult,
    setGroupRoom,
    recordGameResult,
    getPlan,
    ensureAdminPassword,
    checkAdminPassword,
  };
}

module.exports = {
  createStore,
  MAX_NAME_LENGTH,
  IMPOSTER_GAME_ID,
  IMPOSTER_WIN_POINTS,
  CREW_WIN_POINTS,
  PLAN_ROUNDS,
};
