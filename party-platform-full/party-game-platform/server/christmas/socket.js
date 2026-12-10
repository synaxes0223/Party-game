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

function attachChristmas(io, store) {
  const nsp = io.of("/christmas");
  let failures = [];

  function broadcast() {
    const board = store.leaderboard();
    nsp.emit("xmas:leaderboard", { players: board });
    nsp.to(ADMIN_ROOM).emit("xmas:history", { history: store.history() });
  }

  function sendMe(socket) {
    socket.emit("xmas:me", { player: store.getByToken(socket.data.token) });
  }

  nsp.on("connection", (socket) => {
    guardHandlers(socket);
    socket.emit("xmas:leaderboard", { players: store.leaderboard() });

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
      socket.emit("xmas:leaderboard", { players: store.leaderboard() });
      socket.emit("xmas:history", { history: store.history() });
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

    adminAction("xmas:admin-add-points", ({ playerId, points, reason }) =>
      store.addPoints(playerId, points, reason)
    );
    // Players find themselves in the leaderboard by id, so renames and
    // score changes reach them through broadcast(); only removal needs a
    // direct message, to send them back to the join form.
    adminAction("xmas:admin-rename", ({ playerId, name }) => store.rename(playerId, name));
    adminAction("xmas:admin-remove", ({ playerId }) => {
      const result = store.remove(playerId);
      if (!result.error) nsp.to(result.removedToken).emit("xmas:me", { player: null });
      return result;
    });
    // The old entry's device is sent back to the join form, like a removal.
    adminAction("xmas:admin-merge", ({ fromId, intoId }) => {
      const result = store.merge(fromId, intoId);
      if (!result.error) nsp.to(result.removedToken).emit("xmas:me", { player: null });
      return result;
    });
    adminAction("xmas:admin-reset-scores", () => store.resetScores());
    adminAction("xmas:admin-remove-all", () => {
      for (const token of store.removeAll()) nsp.to(token).emit("xmas:me", { player: null });
    });
  });

  return { broadcast };
}

module.exports = { attachChristmas };
