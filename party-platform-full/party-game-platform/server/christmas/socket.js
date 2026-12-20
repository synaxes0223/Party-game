// socket.js
// The /christmas socket.io namespace: players join the event and see the
// leaderboard; the admin page logs in with a password and manages points.
// Christmas mini games award points through store.addPoints and then call
// broadcast() so every screen updates.

const { isValidToken } = require("../sessionToken");
const { guardHandlers } = require("../safeSocket");

const ADMIN_ROOM = "admins";

// The generated password is only 6 digits, so cap wrong guesses across all
// connections: after MAX_FAILURES within the window, logins pause.
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 60 * 1000;

// folderSongs(): the server music folder's songs (read-only here), shown to
// admins next to the library.
function attachChristmas(io, store, { folderSongs = () => [] } = {}) {
  const nsp = io.of("/christmas");
  let failures = [];

  // Admins get every score; guests get them only once the admin has made
  // them visible (store.publicLeaderboard strips them otherwise).
  function snapshot({ admin = false } = {}) {
    return {
      players: admin ? store.leaderboard() : store.publicLeaderboard(),
      scoresVisible: store.scoresVisible(),
      games: store.games(),
      plan: store.getPlan(),
      vote: store.voteView(),
    };
  }

  function broadcast() {
    nsp.except(ADMIN_ROOM).emit("xmas:state", snapshot());
    nsp.to(ADMIN_ROOM).emit("xmas:state", snapshot({ admin: true }));
    nsp.to(ADMIN_ROOM).emit("xmas:history", { history: store.history() });
    nsp.to(ADMIN_ROOM).emit("xmas:songs", songsPayload());
    nsp.to(ADMIN_ROOM).emit("xmas:votes", { votes: store.voteList() });
  }

  function songsPayload() {
    const folder = folderSongs().map((x) => ({
      id: x.id,
      name: x.name,
      category: x.category,
      played: x.played,
      track: x.track,
    }));
    return { songs: store.songs(), folder };
  }

  function sendMe(socket) {
    socket.emit("xmas:me", { player: store.publicPlayer(store.getByToken(socket.data.token)) });
    socket.emit("xmas:my-vote", store.myVote(socket.data.token));
  }

  nsp.on("connection", (socket) => {
    guardHandlers(socket);
    socket.emit("xmas:state", snapshot());

    // ---- players ----
    socket.on("xmas:hello", ({ token } = {}) => {
      if (!isValidToken(token)) return;
      socket.data.token = token;
      socket.join(token);
      sendMe(socket);
    });

    socket.on("xmas:join", ({ name } = {}) => {
      if (!socket.data.token) return;
      const result = store.join(socket.data.token, name);
      if (result.error) {
        socket.emit("xmas:join-error", { error: result.error });
        return;
      }
      sendMe(socket);
      broadcast();
    });

    // A guest's own ballot goes back only to their own devices.
    socket.on("xmas:vote", ({ candidateId } = {}) => {
      if (!socket.data.token) return;
      const result = store.castVote(socket.data.token, candidateId);
      if (result.error) {
        socket.emit("xmas:vote-error", { error: result.error });
        return;
      }
      nsp.to(socket.data.token).emit("xmas:my-vote", result);
      broadcast();
    });

    // ---- admin ----
    socket.on("xmas:admin-login", ({ password } = {}) => {
      const t = Date.now();
      failures = failures.filter((at) => t - at < FAILURE_WINDOW_MS);
      if (failures.length >= MAX_FAILURES) {
        socket.emit("xmas:admin-login-failed", { error: "Too many wrong tries. Wait a minute and try again." });
        return;
      }
      if (!store.checkAdminPassword(password)) {
        failures.push(t);
        socket.emit("xmas:admin-login-failed", { error: "Wrong password." });
        return;
      }
      socket.data.isAdmin = true;
      socket.join(ADMIN_ROOM);
      socket.emit("xmas:admin-ok", {});
      socket.emit("xmas:state", snapshot({ admin: true }));
      socket.emit("xmas:history", { history: store.history() });
      socket.emit("xmas:songs", songsPayload());
      socket.emit("xmas:votes", { votes: store.voteList() });
    });

    function adminAction(event, handler) {
      socket.on(event, (payload = {}) => {
        if (!socket.data.isAdmin) return;
        const result = handler(payload) || {};
        if (result.error) {
          socket.emit("xmas:admin-error", { error: result.error });
          return;
        }
        broadcast();
      });
    }

    // The music folder is rescanned on request (songs copied in while the
    // server runs).
    socket.on("xmas:admin-refresh-songs", () => {
      if (socket.data.isAdmin) socket.emit("xmas:songs", songsPayload());
    });

    adminAction("xmas:admin-add-points", ({ playerId, gameId, points, reason }) =>
      store.addPoints(playerId, gameId, points, reason)
    );
    adminAction("xmas:admin-add-players", ({ names }) => {
      const result = store.addPlayers(names);
      if (!result.error) socket.emit("xmas:admin-players-added", { added: result.added.length, skipped: result.skipped });
      return result;
    });
    adminAction("xmas:admin-unlink-phone", ({ playerId }) => {
      const result = store.unlinkPhone(playerId);
      if (!result.error && result.removedToken) nsp.to(result.removedToken).emit("xmas:me", { player: null });
      return result;
    });
    adminAction("xmas:admin-add-songs", ({ songs }) => store.addSongs(songs));
    adminAction("xmas:admin-update-song", ({ id, name, category }) => store.updateSong(id, { name, category }));
    adminAction("xmas:admin-remove-song", ({ id }) => store.removeSong(id));
    adminAction("xmas:admin-rename-game", ({ gameId, name }) => store.renameGame(gameId, name));
    // The admin who rolled gets the new plan directly, to play the roulette.
    adminAction("xmas:admin-generate-plan", ({ playerIds }) => {
      const result = store.generatePlan({ playerIds });
      if (!result.error) socket.emit("xmas:admin-plan-rolled", { plan: result.plan });
      return result;
    });
    adminAction("xmas:admin-clear-plan", () => store.clearPlan());

    // Votes. Ending one, or asking to replay a past reveal, sends the full
    // results to this admin screen only; the reveal marks it revealed when it
    // reaches the winner, and only then do phones get the ranking.
    adminAction("xmas:admin-vote-start", ({ title }) => store.startVote(title));
    adminAction("xmas:admin-vote-end", () => {
      const result = store.endVote();
      if (!result.error) socket.emit("xmas:admin-vote-results", result);
      return result;
    });
    adminAction("xmas:admin-vote-results", ({ id }) => {
      const result = store.voteResults(id);
      if (!result.error) socket.emit("xmas:admin-vote-results", result);
      return result;
    });
    adminAction("xmas:admin-vote-revealed", ({ id }) => store.markVoteRevealed(id));
    adminAction("xmas:admin-vote-delete", ({ id }) => store.deleteVote(id));
    adminAction("xmas:admin-set-round", ({ round }) => store.setCurrentRound(round));
    adminAction("xmas:admin-record-result", ({ round, group, imposterId, winner }) =>
      store.recordResult(Number(round), Number(group), imposterId, winner === undefined ? null : winner)
    );

    // Players find themselves in the leaderboard by id, so renames and
    // score changes reach them through broadcast(); only removal needs a
    // direct message, to send them back to the join form.
    adminAction("xmas:admin-rename", ({ playerId, name }) => store.renamePlayer(playerId, name));
    adminAction("xmas:admin-remove", ({ playerId }) => {
      const result = store.remove(playerId);
      if (!result.error && result.removedToken) nsp.to(result.removedToken).emit("xmas:me", { player: null });
      return result;
    });
    // The old entry's device is sent back to the join form, like a removal.
    adminAction("xmas:admin-merge", ({ fromId, intoId }) => {
      const result = store.merge(fromId, intoId);
      if (!result.error && result.removedToken) nsp.to(result.removedToken).emit("xmas:me", { player: null });
      return result;
    });
    adminAction("xmas:admin-reset-scores", () => store.resetScores());
    adminAction("xmas:admin-set-scores-visible", ({ visible }) => store.setScoresVisible(visible === true));
    adminAction("xmas:admin-remove-all", () => {
      for (const token of store.removeAll()) nsp.to(token).emit("xmas:me", { player: null });
    });
  });

  // Called by the host:create-room handler when the admin page opens a host
  // screen for one Find the Imposter group. Checks the admin password, ties
  // the room to the group, and records the result when the game ends.
  function linkRoom(room, link = {}) {
    if (!store.checkAdminPassword(link.password)) return { error: "Wrong password." };
    const { planId, round, group } = link;
    const linked = store.setGroupRoom(planId, round, group, room.code);
    if (linked.error) return linked;
    room.christmas = { planId, round, group, recordedState: null, usedSongs: [] };
    room.onGameFinished = ({ gameState, imposterId, winner }) => {
      if (room.christmas.recordedState === gameState) return;
      room.christmas.recordedState = gameState;
      const result = store.recordGameResult(planId, round, group, imposterId, winner);
      if (result.error) nsp.to(ADMIN_ROOM).emit("xmas:admin-error", { error: result.error });
      broadcast();
    };
    broadcast();
    return {};
  }

  return { broadcast, linkRoom };
}

module.exports = { attachChristmas };
