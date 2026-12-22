// index.js
// Party Game Platform - server entry point.
// Serves host/player web pages and coordinates rooms via Socket.io.

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const { stripFileTags } = require("./games/stripAudioTags");
const multer = require("multer");
const { Server } = require("socket.io");

const roomService = require("./roomService");
const gameRegistry = require("./games/registry");
const uploadStore = require("./games/uploadStore");
const promptLogic = require("./games/promptLogic");
const aiPromptService = require("./games/aiPromptService");
const wheelLogic = require("./games/wheelLogic");
const findTheImposter = require("./games/findTheImposter");
const { createMusicLibrary } = require("./games/musicLibrary");
const lanInfo = require("./lanInfo");
const designs = require("./designs");
const { isValidToken } = require("./sessionToken");
const { createStore: createChristmasStore } = require("./christmas/eventStore");
const { attachChristmas } = require("./christmas/socket");
const { guardHandlers } = require("./safeSocket");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Christmas event: joined players and points, saved under data/ so a restart
// keeps the scores. The admin password comes from CHRISTMAS_ADMIN_PASSWORD,
// or is generated once and printed at startup.
const christmasStore = createChristmasStore({
  filePath: path.join(__dirname, "data", "christmas.json"),
  // Song-library uploads live in uploads/ next to every other host upload.
  fileExists: (url) => fs.existsSync(path.join(__dirname, url.replace(/^\/+/, ""))),
});
const christmasAdminPassword = christmasStore.ensureAdminPassword(process.env.CHRISTMAS_ADMIN_PASSWORD);
// Music-folder songs shaped like Christmas library songs: each sub-folder of
// music/ is a category for the Christmas host screen (see musicLibrary.js).
function christmasFolderSongs() {
  return musicLibrary.scan().map((x) => ({
    id: x.id,
    relPath: x.relPath,
    name: x.name,
    category: x.category,
    played: x.played,
    track: { sourceType: "upload", audioUrl: x.url, startSeconds: 0 },
  }));
}
const christmas = attachChristmas(io, christmasStore, { folderSongs: () => christmasFolderSongs() });

const UPLOADS_DIR = path.join(__dirname, "uploads");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

app.use(
  designs.createDesignStatic({
    classicDir: path.join(__dirname, "public"),
    sillyDir: path.join(__dirname, "public-silly"),
  })
);
app.use("/audio", express.static(path.join(__dirname, "audio")));
app.use("/uploads", express.static(UPLOADS_DIR));

// Find the Imposter's fixed music folder: drop MP3s in, they are picked up
// on the next scan (no restart). Played songs are tracked in played.txt.
const MUSIC_DIR = process.env.MUSIC_DIR || path.join(__dirname, "music");
fs.mkdirSync(MUSIC_DIR, { recursive: true });
// Only audio is served: played.txt lives in this folder and must stay
// private (it would tell the host which songs a game used).
app.use("/music", (req, res, next) => (/\.(mp3|mp4)$/i.test(req.path) ? next() : res.status(404).end()));
app.use("/music", express.static(MUSIC_DIR));
const musicLibrary = createMusicLibrary({ dir: MUSIC_DIR });
findTheImposter.setMusicLibrary(musicLibrary);

// Players reach this server by reading an address off the host's screen, and
// the obvious thing to type is the bare host:port. Without this they land on
// a 404 at exactly the moment the party is waiting on them.
app.get("/", (req, res) => res.redirect("/player/"));

app.get("/api/games", (req, res) => {
  res.json(gameRegistry.listGames());
});

// The host screen is usually opened on the host's own device as
// http://localhost:3000/host/, so the page itself cannot derive a join URL
// players could actually reach. The server knows its LAN addresses; it hands
// them over here, along with a pre-rendered QR code for the primary one.
app.get("/api/join-info", (req, res) => {
  const info = lanInfo.buildJoinInfo(lanInfo.getLanAddresses(), PORT);
  res.json({ ...info, qrSvg: lanInfo.buildQrSvg(info.primaryJoinUrl) });
});

// The Christmas page's join link and QR code, for the admin page to show so
// guests can scan their way in.
app.get("/api/christmas-join-info", (req, res) => {
  const { joinUrls } = lanInfo.buildJoinInfo(lanInfo.getLanAddresses(), PORT);
  const urls = joinUrls.map((u) => u.replace(/\/player\/?$/, "/christmas/"));
  const primary = urls[0] || null;
  res.json({ urls, primaryUrl: primary, qrSvg: primary ? lanInfo.buildQrSvg(primary) : null });
});

const uploadStorage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});
const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(mp3|mp4)$/i.test(file.originalname);
    cb(ok ? null : new Error("Only .mp3 and .mp4 files are allowed."), ok);
  },
});

app.post("/api/upload-audio", (req, res) => {
  upload.single("audio")(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded." });
    }
    try {
      stripFileTags(req.file.path);
    } catch (e) {
      console.warn("Could not strip tags from upload:", e.message);
    }
    const file = uploadStore.addFile({
      originalName: req.file.originalname,
      storedFilename: req.file.filename,
    });
    res.json({ id: file.id, originalName: file.originalName, url: file.url });
  });
});

function printLanUrl() {
  const { joinUrls } = lanInfo.buildJoinInfo(lanInfo.getLanAddresses(), PORT);
  console.log(`\nServer running on port ${PORT}`);
  console.log(`Host:    http://localhost:${PORT}/host/`);
  joinUrls.forEach((u, i) => console.log(`Players: ${u}${i === 0 ? "  <-- try this one first" : ""}`));
  if (joinUrls.length === 0) {
    console.log("No LAN address found - turn WiFi or the hotspot on, then restart.");
  }
  console.log("");
}

// Shared guard for every host-only, in-game action below: confirms the room
// exists, the caller is its host, and a game module is selected, then hands
// off to `handler`.
// Ends whatever game the room is on and puts it back in the lobby.
function abandonCurrentGame(room) {
  if (room.gameId) {
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onReset) game.onReset(room);
  }
  room.state = "lobby";
  room.gameId = null;
  room.gameState = null;
  for (const p of room.players.values()) p.ready = false;
}

function withHostGame(socket, code, handler) {
  const room = roomService.getRoom(code);
  if (!room || room.hostId !== socket.data.token) return;
  const game = gameRegistry.getGame(room.gameId);
  if (!game) return;
  const result = handler(room, game);
  if (result && result.error) socket.emit("host:error", { error: result.error });
}

io.on("connection", (socket) => {
  // A bug in one handler must not crash every room at the party.
  guardHandlers(socket);

  // Identity is the client's persistent token, not socket.id. Joining a room
  // named after it means every existing io.to(playerId) emit keeps working
  // across reconnects without the game modules changing.
  function bindIdentity(token) {
    if (!isValidToken(token)) return false;
    socket.data.token = token;
    socket.join(token);
    return true;
  }

  // ---- HOST: create room ----
  socket.on("host:create-room", ({ token, christmas: christmasLink } = {}) => {
    if (!bindIdentity(token)) {
      socket.emit("host:error", { error: "Missing or malformed session token" });
      return;
    }
    const room = roomService.createRoom(token);
    if (christmasLink) {
      const linked = christmas.linkRoom(room, christmasLink);
      if (linked.error) socket.emit("host:error", { error: linked.error });
    }
    socket.join(room.code);
    socket.emit("host:room-created", {
      room: roomService.publicRoomView(room),
      games: gameRegistry.listGames(),
    });
    socket.emit("wheel:list-updated", { items: room.punishmentWheel.items });
  });

  // ---- HOST: reclaim a room after reconnecting ----
  socket.on("host:reclaim-room", ({ code, token } = {}) => {
    if (!bindIdentity(token)) return;
    const room = roomService.reclaimHost(code, token);
    if (!room) {
      socket.emit("host:reclaim-failed", { code });
      return;
    }
    socket.join(room.code);
    socket.emit("host:room-reclaimed", {
      room: roomService.publicRoomView(room),
      games: gameRegistry.listGames(),
      gameId: room.gameId,
      // A reloaded host page cannot rebuild a running game's screen, so it
      // needs to know one is running to offer a way out.
      gameInProgress: Boolean(room.gameId && room.gameState),
    });
    io.in(room.code).emit("room:host-reconnected", {});
  });

  // ---- PLAYER: join room ----
  socket.on("player:join-room", ({ code, nickname, token } = {}) => {
    if (!bindIdentity(token)) {
      socket.emit("player:join-error", { error: "Missing or malformed session token" });
      return;
    }
    const result = roomService.joinRoom(code, token, nickname);
    if (result.error) {
      socket.emit("player:join-error", { error: result.error });
      return;
    }
    const room = result.room;
    socket.join(room.code);
    socket.emit(result.rejoined ? "player:rejoined" : "player:joined", {
      room: roomService.publicRoomView(room),
    });
    socket.emit("wheel:list-updated", { items: room.punishmentWheel.items });
    // Someone (re)joining while the host is away should see the same
    // "waiting for the host" notice as everyone else.
    if (!room.hostConnected) socket.emit("room:host-disconnected", {});

    // A returning player has lost every private message the game sent them,
    // so let the game module re-send whatever that player is entitled to see.
    if (result.rejoined && room.gameId && room.gameState) {
      const game = gameRegistry.getGame(room.gameId);
      if (game && game.onPlayerRejoined) game.onPlayerRejoined(room, io, token);
    }

    io.to(room.hostId).emit("host:room-updated", {
      room: roomService.publicRoomView(room),
    });
    io.in(room.code).emit("room:player-list", {
      players: roomService.publicRoomView(room).players,
    });

    // A joining socket only just entered the socket.io room, so it never saw
    // the original room:game-selected broadcast if the game was already
    // picked before it connected (always true on a reconnect, since that
    // only happens mid-game). Without this, the client's currentGameId stays
    // null forever and every currentGameId-gated handler silently no-ops.
    if (room.gameId) {
      const currentGame = gameRegistry.getGame(room.gameId);
      if (currentGame) socket.emit("room:game-selected", { gameId: room.gameId, meta: currentGame.meta });
    }
  });

  // ---- HOST: select a game ----
  // ---- HOST: remove a player from the lobby (someone who left for good) ----
  socket.on("host:remove-player", ({ code, playerId } = {}) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;
    const result = roomService.removePlayer(code, playerId);
    if (result.error) {
      socket.emit("host:error", { error: result.error });
      return;
    }
    io.to(playerId).emit("room:removed", {});
    const view = roomService.publicRoomView(room);
    socket.emit("host:room-updated", { room: view });
    io.in(room.code).emit("room:player-list", { players: view.players });
  });

  socket.on("host:select-game", ({ code, gameId }) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;
    const game = gameRegistry.getGame(gameId);
    if (!game) return;

    // Picking a different game while the last one still has live state (the
    // host left a setup screen with "Back to Lobby" after the game started)
    // abandons that game. Without this, room.gameId would name the new game
    // while room.gameState still belonged to the old one, and the new game's
    // handlers would read a state shaped for another game.
    if (room.gameState && room.gameId !== gameId) {
      abandonCurrentGame(room);
      io.in(room.code).except(room.hostId).emit("room:reset", {
        room: roomService.publicRoomView(room),
      });
    }

    room.gameId = gameId;
    io.in(room.code).emit("room:game-selected", {
      gameId,
      meta: game.meta,
    });
    if (game.getTrackPairs) {
      socket.emit("game:track-pairs", { pairs: game.getTrackPairs() });
    }
    if (game.getEntryPool) {
      socket.emit("game:entry-pool", { entries: game.getEntryPool() });
    }
    if (game.meta.usesPromptPipeline) {
      if (game.initGameState) game.initGameState(room);
      socket.emit("game:prompt-sources", { aiAvailable: aiPromptService.isAvailable() });
    }
  });

  // ---- HOST: prompt pipeline -- spice level, drawing, custom prompts ----
  socket.on("host:set-spice", ({ code, spice }) => {
    withHostGame(socket, code, (room, game) => (game.onSetSpice ? game.onSetSpice(room, io, Number(spice)) : {}));
  });

  socket.on("host:draw-prompt", ({ code }) => {
    withHostGame(socket, code, (room, game) => (game.onDrawPrompt ? game.onDrawPrompt(room, io) : {}));
  });

  socket.on("host:custom-prompt", ({ code, text }) => {
    withHostGame(socket, code, (room, game) => (game.onCustomPrompt ? game.onCustomPrompt(room, io, text) : {}));
  });

  // ---- PLAYER: secretly submit a prompt for future rounds ----
  socket.on("player:submit-prompt", ({ code, text }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (!game || !game.meta.usesPromptPipeline || !game.onPromptSubmitted) return;
    const result = game.onPromptSubmitted(room, io, socket.data.token, text);
    if (result && result.error) socket.emit("player:prompt-rejected", { error: result.error });
    else socket.emit("player:prompt-accepted", {});
  });

  // ---- HOST: AI prompt generation (topic -> batch -> host approves) ----
  socket.on("host:generate-prompts", async ({ code, topic, spice, count }) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;
    const game = gameRegistry.getGame(room.gameId);
    if (!game || !game.meta.usesPromptPipeline) return;

    const result = await aiPromptService.generatePrompts({
      gameId: game.meta.id,
      topic,
      spice: Number(spice),
      count: Number(count),
    });
    if (result.error) socket.emit("host:error", { error: result.error });
    else socket.emit("game:generated-prompts", { prompts: result.prompts });
  });

  socket.on("host:approve-prompts", ({ code, prompts }) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;
    const game = gameRegistry.getGame(room.gameId);
    if (!game || !game.meta.usesPromptPipeline || !room.gameState) return;

    const ps = room.gameState.promptState;
    (prompts || []).forEach((p) => {
      const validated = promptLogic.validateSubmission(p.text);
      if (validated.error) return;
      const insertAt = Math.floor(Math.random() * (ps.queue.length + 1));
      ps.queue.splice(insertAt, 0, { text: validated.text, spice: p.spice, source: "ai" });
    });
    socket.emit("game:submission-count", { count: ps.queue.length });
  });

  // ---- Who Wrote That?: answering, guessing, round/game flow ----
  socket.on("player:submit-answer", ({ code, text }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (!game || !game.onSubmitAnswer) return;
    const result = game.onSubmitAnswer(room, io, socket.data.token, text);
    if (result && result.error) socket.emit("player:answer-rejected", { error: result.error });
  });

  socket.on("host:force-answers", ({ code }) => {
    withHostGame(socket, code, (room, game) => (game.onForceAnswers ? game.onForceAnswers(room, io) : {}));
  });

  socket.on("player:vote-author", ({ code, votedForId }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onVoteAuthor) game.onVoteAuthor(room, io, socket.data.token, votedForId);
  });

  socket.on("host:next-answer", ({ code }) => {
    withHostGame(socket, code, (room, game) => (game.onNextAnswer ? game.onNextAnswer(room, io) : {}));
  });

  // ---- X People In This Room: private yes/no + prediction responses ----
  socket.on("player:submit-response", ({ code, answer, prediction }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onSubmitResponse) game.onSubmitResponse(room, io, socket.data.token, answer, prediction);
  });

  // ---- Pass The Bomb: holder passes the bomb along ----
  socket.on("player:pass-bomb", ({ code }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onPassBomb) game.onPassBomb(room, io, socket.data.token);
  });

  // ---- Secret Mission Bingo: deal missions, claim, accuse ----
  socket.on("host:start-missions", ({ code }) => {
    withHostGame(socket, code, (room, game) => (game.onStartMissions ? game.onStartMissions(room, io) : {}));
  });

  socket.on("player:claim-mission", ({ code, missionId }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (!game || !game.onClaimMission) return;
    const result = game.onClaimMission(room, io, socket.data.token, missionId);
    if (result && result.error) socket.emit("player:mission-action-rejected", { error: result.error });
  });

  socket.on("player:accuse", ({ code, targetPlayerId, missionId }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (!game || !game.onAccuse) return;
    const result = game.onAccuse(room, io, socket.data.token, targetPlayerId, missionId);
    if (result && result.error) socket.emit("player:mission-action-rejected", { error: result.error });
  });

  // ---- HOST: pick a track pair (also starts the round) ----
  socket.on("host:select-track-pair", ({ code, pairId }) => {
    withHostGame(socket, code, (room, game) => game.onSelectTrackPair(room, io, pairId));
  });

  // ---- HOST: pick a YouTube URL pair (also starts the round) ----
  socket.on("host:select-youtube-pair", ({ code, normal, imposter }) => {
    withHostGame(socket, code, (room, game) => game.onSelectYoutubePair(room, io, { normal, imposter }));
  });

  // ---- HOST: pick an uploaded-file pair (also starts the round) ----
  socket.on("host:select-upload-pair", ({ code, normalFileId, imposterFileId }) => {
    withHostGame(socket, code, (room, game) => game.onSelectUploadPair(room, io, { normalFileId, imposterFileId }));
  });

  // ---- HOST (Christmas rooms): the event's song library ----
  // The host screen only sees categories. Song names go to the host for the
  // round it starts, hidden behind a reveal button (the admin often plays too).
  function sendChristmasSongs(room) {
    socket.emit("game:christmas-songs", {
      categories: christmasStore.songCategories(room.christmas.usedSongs, christmasFolderSongs()),
    });
  }

  socket.on("host:get-christmas-songs", ({ code } = {}) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token || !room.christmas) return;
    sendChristmasSongs(room);
  });

  socket.on("host:select-christmas-category", ({ code, category } = {}) => {
    withHostGame(socket, code, (room, game) => {
      if (!room.christmas || !game.onSelectResolvedPair) return { error: "Unknown track pair." };
      const drawn = christmasStore.drawSongPair(category, room.christmas.usedSongs, christmasFolderSongs());
      if (drawn.error) return drawn;
      const result = game.onSelectResolvedPair(room, io, drawn);
      if (result.error) return result;
      for (const song of [drawn.normalSong, drawn.imposterSong]) {
        if (!room.christmas.usedSongs.includes(song.id)) room.christmas.usedSongs.push(song.id);
      }
      socket.emit("game:christmas-now-playing", {
        category: drawn.category,
        normalName: drawn.normalSong.name,
        imposterName: drawn.imposterSong.name,
      });
      sendChristmasSongs(room);
      return result;
    });
  });

  // ---- HOST: random pair from the music folder (also starts the round) ----
  socket.on("host:select-random-music", ({ code }) => {
    withHostGame(socket, code, (room, game) =>
      game.onSelectRandomMusic ? game.onSelectRandomMusic(room, io) : { error: "Not supported." }
    );
  });

  // ---- HOST: mark/unmark a music-folder song as played, or reset all ----
  socket.on("host:set-music-played", ({ code, songId, played }) => {
    withHostGame(socket, code, (room, game) => {
      if (!game.onSetMusicPlayed) return { error: "Not supported." };
      const result = game.onSetMusicPlayed(room, io, { songId, played });
      if (!result.error) socket.emit("game:uploaded-files", { files: game.getUploadedFiles() });
      return result;
    });
  });

  socket.on("host:reset-music-played", ({ code }) => {
    withHostGame(socket, code, (room, game) => {
      if (!game.onResetMusicPlayed) return { error: "Not supported." };
      const result = game.onResetMusicPlayed(room, io);
      socket.emit("game:uploaded-files", { files: game.getUploadedFiles() });
      return result;
    });
  });

  // ---- HOST: list the uploaded-file pool ----
  socket.on("host:list-uploaded-files", ({ code }) => {
    withHostGame(socket, code, (room, game) => {
      socket.emit("game:uploaded-files", { files: game.getUploadedFiles ? game.getUploadedFiles() : [] });
      return {};
    });
  });

  // ---- HOST: Word Wolf word selection ----
  socket.on("host:select-auto-pair", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onSelectAutoPair(room, io));
  });

  socket.on("host:select-custom-pair", ({ code, normalWord, imposterWord }) => {
    withHostGame(socket, code, (room, game) => game.onSelectCustomPair(room, io, { normalWord, imposterWord }));
  });

  socket.on("host:reveal-words", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onHostReveal(room, io));
  });

  // ---- HOST: playback control ----
  socket.on("host:play-audio", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onHostPlay(room, io));
  });

  socket.on("host:pause-audio", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onHostPause(room, io));
  });

  socket.on("host:resume-audio", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onHostResume(room, io));
  });

  socket.on("host:restart-audio", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onHostRestart(room, io));
  });

  // ---- HOST: advance to the next round ----
  socket.on("host:next-round", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onNextRound(room, io));
  });

  // ---- HOST: start a Slip-Up session ----
  socket.on("host:start-game", ({ code, excludedIds, customEntries }) => {
    withHostGame(socket, code, (room, game) => game.onStartGame(room, io, { excludedIds, customEntries }));
  });

  // ---- HOST: mark a player as caught (Slip-Up) ----
  socket.on("host:mark-caught", ({ code, targetPlayerId }) => {
    withHostGame(socket, code, (room, game) => game.onMarkCaught(room, io, { targetPlayerId }));
  });

  // ---- HOST: end a session (Slip-Up, and the prompt-pipeline games) ----
  socket.on("host:end-game", ({ code }) => {
    withHostGame(socket, code, (room, game) => (game.onEndGame ? game.onEndGame(room, io) : {}));
  });

  // ---- HOST: start an Avalon game (assigns roles) ----
  socket.on("host:avalon-start", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onStartGame(room, io));
  });

  // ---- HOST: confirm everyone has seen their role, begin quests ----
  socket.on("host:avalon-begin", ({ code }) => {
    withHostGame(socket, code, (room, game) => game.onHostBeginQuests(room, io));
  });

  // ---- PLAYER: leader proposes a quest team ----
  socket.on("player:avalon-propose-team", ({ code, teamPlayerIds }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onProposeTeam) game.onProposeTeam(room, io, socket.data.token, teamPlayerIds);
  });

  // ---- PLAYER: vote to approve/reject the proposed team ----
  socket.on("player:avalon-team-vote", ({ code, approve }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onTeamVote) game.onTeamVote(room, io, socket.data.token, approve);
  });

  // ---- PLAYER: submit a secret quest pass/fail vote ----
  socket.on("player:avalon-quest-vote", ({ code, success }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onQuestVote) game.onQuestVote(room, io, socket.data.token, success);
  });

  // ---- PLAYER: Assassin's final guess at Merlin's identity ----
  socket.on("player:avalon-assassin-guess", ({ code, targetId }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onAssassinGuess) game.onAssassinGuess(room, io, socket.data.token, targetId);
  });

  // ---- PLAYER: confirms audio preloaded ----
  socket.on("player:audio-ready", ({ code }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onPlayerReady) game.onPlayerReady(room, io, socket.data.token);
  });

  // ---- PLAYER: casts vote ----
  socket.on("player:vote", ({ code, votedForId }) => {
    const room = roomService.getRoom(code);
    if (!room || !room.gameId) return;
    const game = gameRegistry.getGame(room.gameId);
    if (game && game.onVote) game.onVote(room, io, socket.data.token, votedForId);
  });

  // ---- HOST: return to lobby / play again ----
  socket.on("host:reset-room", ({ code }) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;
    abandonCurrentGame(room);
    io.in(room.code).emit("room:reset", {
      room: roomService.publicRoomView(room),
    });
  });

  // ---- WHEEL: add a punishment (host or any player; room-level, works
  // regardless of which game, if any, is currently selected) ----
  // Note: wheel:list-updated is intentionally broadcast to the whole room,
  // not host-only. Players' UI has no list view (host.js/player.js keep the
  // spin a soft surprise), but the underlying data reaching player sockets
  // is accepted as low-stakes for a same-WiFi party game — don't "fix" this
  // into a host-only emit without revisiting that call.
  socket.on("wheel:add-punishment", ({ code, text }) => {
    const room = roomService.getRoom(code);
    if (!room) return;

    let addedBy = "player";
    let nickname;
    if (socket.data.token === room.hostId) {
      addedBy = "host";
    } else {
      const player = room.players.get(socket.data.token);
      if (player) nickname = player.nickname;
    }

    const result = wheelLogic.addItem(room.punishmentWheel.items, { text, addedBy, nickname });
    if (result.error) {
      socket.emit("wheel:add-error", { error: result.error });
      return;
    }
    room.punishmentWheel.items = result.items;
    io.in(room.code).emit("wheel:list-updated", { items: room.punishmentWheel.items });
  });

  // ---- WHEEL: remove a punishment (host only) ----
  socket.on("wheel:remove-punishment", ({ code, id }) => {
    const room = roomService.getRoom(code);
    if (!room || room.hostId !== socket.data.token) return;

    const result = wheelLogic.removeItem(room.punishmentWheel.items, id);
    room.punishmentWheel.items = result.items;
    io.in(room.code).emit("wheel:list-updated", { items: room.punishmentWheel.items });
  });

  // ---- Blood on the Clocktower: self-contained socket wiring ----
  gameRegistry.getGame("botc").attach(io, socket, { roomService });

  // ---- Disconnect handling ----
  socket.on("disconnect", () => {
    const token = socket.data.token;
    if (!token) return;

    const result = roomService.markPlayerDisconnected(token);
    if (result) {
      const { room, removed } = result;
      // Only tell the game someone left if the seat is actually gone. A
      // mid-game drop keeps the seat, and telling the game otherwise is what
      // used to destroy the position.
      if (removed && room.gameId && room.gameState) {
        const game = gameRegistry.getGame(room.gameId);
        if (game && game.onPlayerLeft) game.onPlayerLeft(room, io, token);
      }
      io.to(room.hostId).emit("host:room-updated", {
        room: roomService.publicRoomView(room),
      });
      io.in(room.code).emit("room:player-list", {
        players: roomService.publicRoomView(room).players,
      });
    }

    const hostedRoom = roomService.markHostDisconnected(token);
    if (hostedRoom) {
      io.in(hostedRoom.code).emit("room:host-disconnected", {});
    }
  });
});

// Rooms are no longer emptied by disconnects, so reclaim abandoned ones on a
// timer. Unref so the interval never keeps the process alive on its own.
const ROOM_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
setInterval(() => {
  roomService.sweepAbandonedRooms(Date.now(), undefined, (room) => {
    if (room.gameId) {
      const game = gameRegistry.getGame(room.gameId);
      if (game && game.onReset) game.onReset(room);
    }
  });
}, ROOM_SWEEP_INTERVAL_MS).unref();

server.listen(PORT, "0.0.0.0", () => {
  printLanUrl();
  const { joinUrls } = lanInfo.buildJoinInfo(lanInfo.getLanAddresses(), PORT);
  const base = joinUrls.length ? joinUrls[0].replace(/\/player\/?$/, "") : `http://localhost:${PORT}`;
  console.log(`🎄 Christmas (share this): ${base}/christmas/`);
  console.log(`🎵 Music folder (Find the Imposter): ${MUSIC_DIR}`);
  console.log(`🎄 Christmas admin:        http://localhost:${PORT}/christmas/admin/  (password: ${christmasAdminPassword})`);
  console.log("");
});
