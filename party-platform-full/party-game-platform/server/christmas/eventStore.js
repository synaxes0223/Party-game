// eventStore.js
// State for the Christmas event: who has joined and their points. One event
// per server — everyone who opens /christmas joins the same one.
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

const MAX_NAME_LENGTH = 20;
const MAX_REASON_LENGTH = 60;
const MAX_POINTS_PER_CHANGE = 10000;
const HISTORY_LIMIT = 500;

function emptyState() {
  return { players: {}, history: [], adminPassword: null };
}

function createStore({ filePath, now = () => Date.now() } = {}) {
  let state = emptyState();

  if (filePath && fs.existsSync(filePath)) {
    try {
      const loaded = JSON.parse(fs.readFileSync(filePath, "utf8"));
      state = { ...emptyState(), ...loaded };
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

  function cleanName(name) {
    return typeof name === "string" ? name.trim().slice(0, MAX_NAME_LENGTH) : "";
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

  function publicView(p) {
    return { id: p.publicId, name: p.name, score: p.score, joinedAt: p.joinedAt };
  }

  // Highest score first; ties keep join order. Rank is shared on ties
  // (1, 2, 2, 4).
  function leaderboard() {
    const list = Object.values(state.players)
      .slice()
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
      .map(publicView);
    let rank = 0;
    list.forEach((p, i) => {
      if (i === 0 || p.score !== list[i - 1].score) rank = i + 1;
      p.rank = rank;
    });
    return list;
  }

  function join(token, name) {
    const clean = cleanName(name);
    if (!clean) return { error: "Please enter your name." };
    const existing = state.players[token];
    if (nameTaken(clean, token)) {
      return {
        error:
          "That name is already taken. Already joined on another phone or browser? Join with another name and ask the host to merge the two.",
      };
    }
    if (existing) {
      existing.name = clean;
    } else {
      state.players[token] = {
        publicId: crypto.randomBytes(6).toString("hex"),
        name: clean,
        score: 0,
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

  function addPoints(publicId, points, reason, by = "admin") {
    const found = findByPublicId(publicId);
    if (!found) return { error: "Player not found." };
    const n = Number(points);
    if (!Number.isInteger(n) || n === 0 || Math.abs(n) > MAX_POINTS_PER_CHANGE) {
      return { error: "Points must be a whole number (not 0)." };
    }
    found.player.score += n;
    state.history.unshift({
      at: now(),
      playerId: publicId,
      name: found.player.name,
      points: n,
      reason: typeof reason === "string" ? reason.trim().slice(0, MAX_REASON_LENGTH) : "",
      by,
    });
    state.history.length = Math.min(state.history.length, HISTORY_LIMIT);
    save();
    return { player: publicView(found.player) };
  }

  function rename(publicId, name) {
    const found = findByPublicId(publicId);
    if (!found) return { error: "Player not found." };
    const clean = cleanName(name);
    if (!clean) return { error: "Please enter your name." };
    if (nameTaken(clean, found.token)) return { error: "That name is already taken." };
    found.player.name = clean;
    save();
    return { player: publicView(found.player) };
  }

  // A guest who opened the page in another browser or on another phone has
  // a new token, so they join again under a temporary name. Merging moves
  // the old entry's points and name onto that new entry (the device they
  // use now) and drops the old one.
  function merge(fromPublicId, intoPublicId) {
    if (fromPublicId === intoPublicId) return { error: "Pick two different players." };
    const from = findByPublicId(fromPublicId);
    const into = findByPublicId(intoPublicId);
    if (!from || !into) return { error: "Player not found." };
    const moved = from.player.score;
    into.player.score += moved;
    into.player.name = from.player.name;
    into.player.joinedAt = Math.min(into.player.joinedAt, from.player.joinedAt);
    delete state.players[from.token];
    if (moved !== 0) {
      state.history.unshift({
        at: now(),
        playerId: intoPublicId,
        name: into.player.name,
        points: moved,
        reason: "Merged from another device",
        kind: "merge", // lets the admin page translate the reason
        by: "admin",
      });
      state.history.length = Math.min(state.history.length, HISTORY_LIMIT);
    }
    save();
    return { player: publicView(into.player), removedToken: from.token };
  }

  function remove(publicId) {
    const found = findByPublicId(publicId);
    if (!found) return { error: "Player not found." };
    delete state.players[found.token];
    save();
    return { removedToken: found.token };
  }

  function resetScores() {
    for (const p of Object.values(state.players)) p.score = 0;
    state.history = [];
    save();
  }

  function removeAll() {
    const tokens = Object.keys(state.players);
    state.players = {};
    state.history = [];
    save();
    return tokens;
  }

  function history() {
    return state.history.slice();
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
    rename,
    merge,
    remove,
    resetScores,
    removeAll,
    leaderboard,
    history,
    ensureAdminPassword,
    checkAdminPassword,
  };
}

module.exports = { createStore, MAX_NAME_LENGTH };
