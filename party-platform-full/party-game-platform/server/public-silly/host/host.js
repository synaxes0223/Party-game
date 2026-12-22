const socket = io();
window.__hostSocket = socket;

// The host tab lives on the phone that is also running the server, so Android
// backgrounding it is routine. On every (re)connect, try to walk back into the
// room this tab was last hosting.
// Christmas mode: the admin page embeds this screen as
// /host/?xmas=<round>-<group>&plan=<planId>&seat=... to run one Find the
// Imposter group. The room is created straight away, linked to that group
// (the server records the result when the game ends), and only that game is
// offered.
const XMAS = (() => {
  const params = new URLSearchParams(window.location.search);
  const m = /^(\d+)-(\d+)$/.exec(params.get("xmas") || "");
  if (!m) return null;
  return { round: Number(m[1]), group: Number(m[2]), planId: Number(params.get("plan")) };
})();
const XMAS_GAME_ID = "find-the-imposter";

// Christmas rooms get a first tab on the track-select screen listing the
// event's song library (managed on the admin page).
if (XMAS) {
  const tabs = document.querySelector("#screen-track-select .source-tabs");
  const tabBtn = document.createElement("button");
  tabBtn.type = "button";
  tabBtn.className = "tab-btn";
  tabBtn.dataset.tab = "xmas";
  tabBtn.textContent = "Christmas songs";
  tabs.prepend(tabBtn);
  const panel = document.createElement("div");
  panel.id = "tab-xmas";
  panel.className = "tab-panel";
  panel.innerHTML = `
    <p class="hint">Pick a category to start the round. Everyone gets one random song from it; the imposter gets a different one. Song names stay hidden.</p>
    <div id="xmas-song-list" class="pair-list"></div>
    <p id="xmas-song-empty" class="hint" hidden>No categories with 2+ songs yet. Add them on the admin page (Find the Imposter tab → Song library).</p>
    <button type="button" id="btn-xmas-songs-refresh" class="btn-secondary">Refresh list</button>`;
  document.getElementById("tab-builtin").before(panel);
  panel.querySelector("#btn-xmas-songs-refresh").addEventListener("click", () => {
    socket.emit("host:get-christmas-songs", { code: roomCode });
  });
}

let xmasCategories = [];

function renderXmasSongs() {
  const list = document.getElementById("xmas-song-list");
  if (!list) return;
  list.innerHTML = "";
  const playable = xmasCategories.filter((c) => c.count >= 2);
  document.getElementById("xmas-song-empty").hidden = playable.length > 0;
  for (const cat of playable) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "game-card xmas-song-card";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = cat.name === "Uncategorized" ? t("Uncategorized") : cat.name;
    name.setAttribute("data-no-i18n", "");
    const desc = document.createElement("div");
    desc.className = "desc";
    desc.textContent = t("{count} songs · {used} played here", { count: cat.count, used: cat.used });
    card.append(name, desc);
    card.addEventListener("click", () => {
      document.getElementById("track-select-error").textContent = "";
      socket.emit("host:select-christmas-category", { code: roomCode, category: cat.name });
    });
    list.appendChild(card);
  }
}

socket.on("game:christmas-songs", (data) => {
  xmasCategories = (data && data.categories) || [];
  renderXmasSongs();
});

// What is playing this round, hidden until the host asks: the admin running
// this screen is usually playing too.
let xmasNowPlaying = null;
let xmasRevealed = false;

function renderXmasNowPlaying() {
  let box = document.getElementById("xmas-now-playing");
  if (!XMAS || !xmasNowPlaying) {
    if (box) box.hidden = true;
    return;
  }
  if (!box) {
    box = document.createElement("div");
    box.id = "xmas-now-playing";
    box.className = "xmas-now-playing";
    document.getElementById("playback-controls").after(box);
  }
  box.hidden = false;
  box.innerHTML = "";
  const head = document.createElement("p");
  head.className = "hint";
  const cat = document.createElement("strong");
  cat.textContent = xmasNowPlaying.category === "Uncategorized" ? t("Uncategorized") : xmasNowPlaying.category;
  cat.setAttribute("data-no-i18n", "");
  head.append(t("Category:") + " ", cat);
  box.appendChild(head);
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "btn-secondary";
  toggle.setAttribute("aria-pressed", String(xmasRevealed));
  toggle.textContent = xmasRevealed ? t("Hide songs") : t("Show songs");
  toggle.addEventListener("click", () => {
    xmasRevealed = !xmasRevealed;
    renderXmasNowPlaying();
  });
  box.appendChild(toggle);
  if (xmasRevealed) {
    for (const [icon, label, song] of [
      ["headphones", t("Everyone"), xmasNowPlaying.normalName],
      ["triangle-alert", t("Imposter"), xmasNowPlaying.imposterName],
    ]) {
      const line = document.createElement("p");
      line.className = "xmas-song-line";
      const nameEl = document.createElement("span");
      nameEl.textContent = song;
      nameEl.setAttribute("data-no-i18n", "");
      line.dataset.ico = icon;
      line.append(`${label}: `, nameEl);
      box.appendChild(line);
    }
  }
}

socket.on("game:christmas-now-playing", (data) => {
  xmasNowPlaying = data;
  xmasRevealed = false;
  renderXmasNowPlaying();
});

const HOST_ROOM_KEY = window.sessionScope ? `party-host-room:${window.sessionScope}` : "party-host-room";

function createRoom() {
  const payload = { token: window.sessionToken };
  if (XMAS) {
    let password = null;
    try { password = sessionStorage.getItem("xmas-admin-password"); } catch (err) {}
    payload.christmas = { ...XMAS, password };
  }
  socket.emit("host:create-room", payload);
}

socket.on("connect", () => {
  let lastCode = null;
  try { lastCode = localStorage.getItem(HOST_ROOM_KEY); } catch (err) {}
  if (lastCode) {
    socket.emit("host:reclaim-room", { code: lastCode, token: window.sessionToken });
  } else if (XMAS && !roomCode) {
    createRoom();
  }
});

let roomCode = null;
let selectedGameId = null;
let hasStartedFirstRound = false;
let activePlayerCount = 0;
let lastKnownRound = 0;
let gamesById = {};

const screens = {
  start: document.getElementById("screen-start"),
  lobby: document.getElementById("screen-lobby"),
  trackSelect: document.getElementById("screen-track-select"),
  setup: document.getElementById("screen-setup"),
  referee: document.getElementById("screen-referee"),
  game: document.getElementById("screen-game"),
  wordSelect: document.getElementById("screen-word-select"),
  wordRound: document.getElementById("screen-word-round"),
  avalonSetup: document.getElementById("screen-avalon-setup"),
  avalonRoleReveal: document.getElementById("screen-avalon-role-reveal"),
  avalonProgress: document.getElementById("screen-avalon-progress"),
  avalonResults: document.getElementById("screen-avalon-results"),
  roundResults: document.getElementById("screen-round-results"),
  results: document.getElementById("screen-results"),
  wwtPromptSelect: document.getElementById("screen-wwt-prompt-select"),
  wwtAnswering: document.getElementById("screen-wwt-answering"),
  wwtGuessing: document.getElementById("screen-wwt-guessing"),
  wwtReveal: document.getElementById("screen-wwt-reveal"),
  wwtRoundResults: document.getElementById("screen-wwt-round-results"),
  wwtResults: document.getElementById("screen-wwt-results"),
  xpPromptSelect: document.getElementById("screen-xp-prompt-select"),
  xpAnswering: document.getElementById("screen-xp-answering"),
  xpReveal: document.getElementById("screen-xp-reveal"),
  xpResults: document.getElementById("screen-xp-results"),
  ptbPromptSelect: document.getElementById("screen-ptb-prompt-select"),
  ptbTicking: document.getElementById("screen-ptb-ticking"),
  ptbBoom: document.getElementById("screen-ptb-boom"),
  ptbResults: document.getElementById("screen-ptb-results"),
  smSetup: document.getElementById("screen-sm-setup"),
  smBoard: document.getElementById("screen-sm-board"),
  smResults: document.getElementById("screen-sm-results"),
};

// Only Word Wolf uses "wolf" wording in the shared round-results/final-
// results screens; every other game (today, just Find the Imposter) keeps
// the original "imposter" wording unchanged.
function roleLabel() {
  return selectedGameId === "word-wolf" ? "wolf" : "imposter";
}

function showScreen(name) {
  document.querySelectorAll(".error").forEach((el) => (el.textContent = ""));
  // Includes the Clocktower screens, which are not in the list above.
  document.querySelectorAll(".screen.active").forEach((s) => s.classList.remove("active"));
  screens[name].classList.add("active");
}

document.getElementById("btn-create-room").addEventListener("click", () => {
  createRoom();
});

// The host screen is normally opened on the host's own device, where
// window.location.host is `localhost` — useless to players. Ask the server
// which LAN address they should actually dial, and show it as a QR code so
// nobody has to type an IP at a party.
async function renderJoinInfo() {
  const urlEl = document.getElementById("join-url");
  const qrEl = document.getElementById("join-qr");
  const altEl = document.getElementById("join-url-alt");
  const fallback = `${window.location.protocol}//${window.location.host}/player/`;

  qrEl.innerHTML = "";
  altEl.textContent = "";

  let info = null;
  try {
    const res = await fetch("/api/join-info", { cache: "no-store" });
    if (res.ok) info = await res.json();
  } catch (err) {
    info = null;
  }

  const primary = (info && info.primaryJoinUrl) || fallback;
  urlEl.textContent = primary;
  if (info && info.qrSvg) qrEl.innerHTML = info.qrSvg;

  // More than one interface (e.g. WiFi client + hotspot) means the primary
  // guess can be the wrong one; list the rest so the host can try another.
  const others = ((info && info.joinUrls) || []).filter((u) => u !== primary);
  if (others.length) altEl.textContent = t("If that does not work, try: {urls}", { urls: others.join("  |  ") });
}

// A party can run on a hotspot with no internet at all, and YouTube playback
// silently needs one. Probe for real reachability rather than trusting
// navigator.onLine, which reports true for an internet-less hotspot.
async function isInternetReachable() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    await fetch("https://www.youtube.com/generate_204", {
      mode: "no-cors",
      cache: "no-store",
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    return true;
  } catch (err) {
    return false;
  }
}

async function applyYoutubeAvailability() {
  const tabBtn = document.querySelector('.tab-btn[data-tab="youtube"]');
  const notice = document.getElementById("yt-offline-notice");
  const useBtn = document.getElementById("btn-select-youtube");
  if (!tabBtn) return;

  const online = await isInternetReachable();
  tabBtn.disabled = !online;
  tabBtn.title = online ? "" : t("No internet on this network");
  if (notice) notice.hidden = online;
  if (useBtn) useBtn.disabled = !online;
}

socket.on("host:room-created", ({ room, games }) => {
  try { localStorage.setItem(HOST_ROOM_KEY, room.code); } catch (err) {}
  roomCode = room.code;
  document.getElementById("room-code").textContent = room.code;
  renderJoinInfo();
  gamesById = Object.fromEntries(games.map((g) => [g.id, g]));
  if (XMAS) {
    // A fresh Christmas room goes straight to Find the Imposter.
    selectedGameId = XMAS_GAME_ID;
    socket.emit("host:select-game", { code: roomCode, gameId: XMAS_GAME_ID });
    setStartButtonLabel();
  }
  renderGameList(games);
  updateStartButton();
  showScreen("lobby");
});

socket.on("host:room-updated", ({ room }) => {
  renderPlayers(room.players);
});

socket.on("host:room-reclaimed", ({ room, games, gameId, gameInProgress }) => {
  // A socket reconnect (WiFi blip, laptop woke up) on a page that is still
  // showing this room's game: keep that screen instead of jumping to the
  // lobby in the middle of a round.
  const activeId = (document.querySelector(".screen.active") || {}).id;
  const stayOnScreen = roomCode === room.code && activeId !== "screen-start" && activeId !== "screen-lobby";
  roomCode = room.code;
  document.getElementById("room-code").textContent = room.code;
  renderJoinInfo();
  gamesById = Object.fromEntries(games.map((g) => [g.id, g]));
  if (gameId) {
    selectedGameId = gameId;
    setStartButtonLabel();
  }
  renderGameList(games);
  renderPlayers(room.players);
  if (stayOnScreen) return;
  showScreen("lobby");
  // A reloaded page cannot rebuild a running game's screen (Blood on the
  // Clocktower can, and does so itself), so say a game is still open and
  // offer to end it rather than leave the host stuck.
  showRunningGameNotice(gameInProgress && gameId !== "botc" ? gameId : null);
});

let runningGameId = null;

function showRunningGameNotice(gameId) {
  runningGameId = gameId;
  const box = document.getElementById("lobby-game-running");
  box.hidden = !gameId;
  if (!gameId) return;
  const game = gamesById[gameId];
  document.getElementById("lobby-game-running-text").textContent = t(
    "A game of {game} is still open from before this page reloaded. Its screen can't be restored here.",
    { game: game ? tr(game.name) : gameId }
  );
}

document.getElementById("btn-end-running-game").addEventListener("click", () => {
  socket.emit("host:reset-room", { code: roomCode });
});

socket.on("host:reclaim-failed", () => {
  // The room is gone (swept, or the server restarted). Forget it so the next
  // connect does not keep asking.
  try { localStorage.removeItem(HOST_ROOM_KEY); } catch (err) {}
  if (XMAS) createRoom();
});

function renderPlayers(players) {
  const list = document.getElementById("player-list");
  const countEl = document.getElementById("player-count");
  const emptyHint = document.getElementById("player-empty-hint");

  countEl.textContent = players.length;
  activePlayerCount = players.length;
  list.innerHTML = "";
  players.forEach((p) => {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = p.nickname;
    name.setAttribute("data-no-i18n", "");
    li.appendChild(name);
    // A phone that locked or switched apps keeps its place; it just shows as
    // offline until it comes back. Someone who really left can be removed.
    if (p.connected === false) {
      li.classList.add("offline");
      const tag = document.createElement("span");
      tag.className = "offline-tag";
      tag.textContent = t("offline");
      li.appendChild(tag);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "player-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", t("Remove {name}", { name: p.nickname }));
      remove.addEventListener("click", () => {
        if (confirm(t("Remove {name} from the room?", { name: p.nickname }))) {
          socket.emit("host:remove-player", { code: roomCode, playerId: p.id });
        }
      });
      li.appendChild(remove);
    }
    list.appendChild(li);
  });
  emptyHint.style.display = players.length === 0 ? "block" : "none";
  updateStartButton();
}

let lastGameList = [];

function setStartButtonLabel() {
  document.getElementById("btn-start-game").textContent =
    selectedGameId === "slip-up" || selectedGameId === "avalon" ? t("Continue to Setup") : t("Continue to Round 1");
}

function renderGameList(games) {
  if (XMAS) games = games.filter((g) => g.id === XMAS_GAME_ID);
  lastGameList = games;
  const container = document.getElementById("game-list");
  container.innerHTML = "";
  games.forEach((g) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "game-card game-tile" + (g.id === selectedGameId ? " selected" : "");
    card.dataset.gameId = g.id;
    card.setAttribute("aria-pressed", String(g.id === selectedGameId));
    card.innerHTML = `
      <span class="name">${tr(g.name)}</span>
      <span class="players-req">${t("{min}-{max} players", { min: g.minPlayers, max: g.maxPlayers })}</span>
      <span class="tile-cast" aria-hidden="true">${Cast.gameMascot(g.id)}</span>
    `;
    card.addEventListener("click", () => {
      // Picking another game ends the open one on the server.
      if (runningGameId && g.id !== runningGameId) showRunningGameNotice(null);
      selectedGameId = g.id;
      markSelectedGame();
      socket.emit("host:select-game", { code: roomCode, gameId: g.id });
      setStartButtonLabel();
      updateStartButton();
    });
    container.appendChild(card);
  });
}

function markSelectedGame() {
  document.querySelectorAll(".game-tile").forEach((c) => {
    const on = c.dataset.gameId === selectedGameId;
    c.classList.toggle("selected", on);
    c.setAttribute("aria-pressed", String(on));
  });
}

// JS-rendered lobby text follows a language switch right away; other screens
// pick it up at their next render.
window.addEventListener("i18n:change", () => {
  if (lastGameList.length) renderGameList(lastGameList);
  if (runningGameId) showRunningGameNotice(runningGameId);
  setStartButtonLabel();
  updateStartButton();
  renderWheelList();
  renderXmasSongs();
  renderXmasNowPlaying();
  if (!wheelSpinning) drawWheel(0);
});

function updateStartButton() {
  const btn = document.getElementById("btn-start-game");
  const hint = document.getElementById("start-btn-hint");
  const playerCount = document.querySelectorAll("#player-list li").length;
  const selectedGame = gamesById[selectedGameId];
  const detail = document.getElementById("game-detail");
  detail.hidden = !selectedGame;
  detail.textContent = selectedGame ? tr(selectedGame.description) : "";
  const enabled = !!(selectedGame && playerCount >= selectedGame.minPlayers && playerCount <= selectedGame.maxPlayers);
  btn.disabled = !enabled;
  if (!enabled && selectedGame) {
    hint.textContent = t("Needs {min}–{max} players ({count} joined)", {
      min: selectedGame.minPlayers,
      max: selectedGame.maxPlayers,
      count: playerCount,
    });
  } else {
    hint.textContent = enabled ? "" : t("Pick a game to get going.");
  }
}

// ---- top bar: room code for latecomers, and a way out of any game ----
function updateTopbar() {
  const active = document.querySelector(".screen.active");
  const inGame = Boolean(roomCode && active && !["screen-start", "screen-lobby"].includes(active.id));
  document.getElementById("topbar-room").hidden = !inGame;
  document.getElementById("topbar-code").textContent = roomCode || "";
  document.getElementById("btn-quit-game").hidden = !inGame;
  document.getElementById("btn-wheel-toggle").hidden = !roomCode;
}
new MutationObserver(updateTopbar).observe(document.getElementById("app"), { subtree: true, attributes: true, attributeFilter: ["class"] });
updateTopbar();

document.getElementById("btn-quit-game").addEventListener("click", () => document.getElementById("quit-sheet").showModal());
document.getElementById("btn-quit-confirm").addEventListener("click", () => {
  document.getElementById("quit-sheet").close();
  selectedGameId = null;
  socket.emit("host:reset-room", { code: roomCode });
});

document.getElementById("btn-start-game").addEventListener("click", () => {
  Cast.setGame(selectedGameId);
  document.getElementById("lobby-error").textContent = "";
  if (selectedGameId === "slip-up") {
    enterSlipUpSetup();
  } else if (selectedGameId === "word-wolf") {
    enterWordSelect();
  } else if (selectedGameId === "who-wrote-that") {
    enterWwtPromptSelect();
  } else if (selectedGameId === "x-people") {
    enterXpPromptSelect();
  } else if (selectedGameId === "pass-the-bomb") {
    enterPtbPromptSelect();
  } else if (selectedGameId === "secret-missions") {
    enterSmSetup();
  } else if (selectedGameId === "avalon") {
    enterAvalonSetup();
  } else if (selectedGameId === "botc") {
    if (window.__botcEnterSetup) window.__botcEnterSetup(roomCode);
  } else {
    enterTrackSelect();
  }
});

socket.on("host:error", ({ error: rawError }) => {
  const error = tr(rawError);
  document.getElementById("lobby-error").textContent = error;
  document.getElementById("track-select-error").textContent = error;
  document.getElementById("slipup-setup-error").textContent = error;
  document.getElementById("slipup-referee-error").textContent = error;
  document.getElementById("word-select-error").textContent = error;
  document.getElementById("wwt-prompt-select-error").textContent = error;
  document.getElementById("xp-prompt-select-error").textContent = error;
  document.getElementById("ptb-prompt-select-error").textContent = error;
  document.getElementById("sm-setup-error").textContent = error;
  document.getElementById("avalon-setup-error").textContent = error;
});

// ---- Track selection ----
// game:track-pairs fires from two different moments: (1) the instant a game
// is selected in the lobby — before players may have joined, so this must
// NOT jump the host off the lobby's player-count gate; and (2) after
// host:next-round, where there's no gating button and the host should land
// on track-select immediately. hasStartedFirstRound distinguishes the two:
// only case (2) auto-navigates; case (1) just caches the pairs and waits for
// the "Continue to Round 1" button.
socket.on("game:track-pairs", ({ pairs }) => {
  renderPairList(pairs);
  if (hasStartedFirstRound) {
    enterTrackSelect();
  }
});

let selectedUploadIds = { normal: null, imposter: null };

function enterTrackSelect() {
  document.getElementById("active-count").textContent = activePlayerCount;
  document.getElementById("round-title").textContent = t("Round {n}", { n: lastKnownRound + 1 });
  document.getElementById("track-select-error").textContent = "";
  selectedUploadIds = { normal: null, imposter: null };
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  const firstTab = XMAS ? "xmas" : "builtin";
  document.querySelector(`.tab-btn[data-tab="${firstTab}"]`).classList.add("active");
  document.getElementById(`tab-${firstTab}`).classList.add("active");
  if (XMAS) socket.emit("host:get-christmas-songs", { code: roomCode });
  applyYoutubeAvailability();
  showScreen("trackSelect");
}

function renderPairList(pairs) {
  const container = document.getElementById("pair-list");
  container.innerHTML = "";
  pairs.forEach((pair) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "game-card";
    card.innerHTML = `<div class="name">${tr(pair.label)}</div>`;
    card.addEventListener("click", () => {
      document.getElementById("track-select-error").textContent = "";
      socket.emit("host:select-track-pair", { code: roomCode, pairId: pair.id });
    });
    container.appendChild(card);
  });
}

// ---- Word Wolf: word-source selection ----
function enterWordSelect() {
  document.getElementById("word-active-count").textContent = activePlayerCount;
  document.getElementById("word-round-title").textContent = t("Round {n}", { n: lastKnownRound + 1 });
  document.getElementById("word-select-error").textContent = "";
  document.getElementById("custom-normal-word").value = "";
  document.getElementById("custom-imposter-word").value = "";
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  document.querySelector('.tab-btn[data-tab="auto"]').classList.add("active");
  document.getElementById("tab-auto").classList.add("active");
  showScreen("wordSelect");
}

socket.on("game:word-select-ready", () => {
  enterWordSelect();
});

document.getElementById("btn-select-auto-pair").addEventListener("click", () => {
  document.getElementById("word-select-error").textContent = "";
  socket.emit("host:select-auto-pair", { code: roomCode });
});

document.getElementById("btn-select-custom-pair").addEventListener("click", () => {
  document.getElementById("word-select-error").textContent = "";
  const normalWord = document.getElementById("custom-normal-word").value.trim();
  const imposterWord = document.getElementById("custom-imposter-word").value.trim();
  socket.emit("host:select-custom-pair", { code: roomCode, normalWord, imposterWord });
});

document.getElementById("btn-reveal-words").addEventListener("click", () => {
  socket.emit("host:reveal-words", { code: roomCode });
  document.getElementById("word-round-status").textContent = t("The words are out. Talk it over, then vote on your phones.");
  document.getElementById("btn-reveal-words").style.display = "none";
});

// ---- Who Wrote That?: prompt-select, answering, guessing, reveal, scores ----
let wwtSpice = 2;
let wwtLastRound = 0;

function enterWwtPromptSelect() {
  document.getElementById("wwt-round-title").textContent = t("Round {n}", { n: wwtLastRound + 1 });
  document.getElementById("wwt-prompt-select-error").textContent = "";
  document.getElementById("wwt-custom-prompt").value = "";
  document.getElementById("wwt-ai-topic").value = "";
  document.getElementById("wwt-ai-batch").innerHTML = "";
  document.getElementById("btn-approve-prompts").style.display = "none";
  document.querySelectorAll('.tab-btn[data-tab^="wwt-"]').forEach((b) => b.classList.remove("active"));
  document.querySelectorAll('.tab-panel[id^="tab-wwt-"]').forEach((p) => p.classList.remove("active"));
  document.querySelector('.tab-btn[data-tab="wwt-draw"]').classList.add("active");
  document.getElementById("tab-wwt-draw").classList.add("active");
  showScreen("wwtPromptSelect");
}

socket.on("game:prompt-select-ready", () => {
  if (selectedGameId === "x-people") enterXpPromptSelect();
  else if (selectedGameId === "pass-the-bomb") enterPtbPromptSelect();
  else enterWwtPromptSelect();
});

socket.on("game:prompt-sources", ({ aiAvailable }) => {
  document.getElementById("wwt-ai-unavailable").style.display = aiAvailable ? "none" : "block";
  document.getElementById("wwt-ai-controls").style.display = aiAvailable ? "block" : "none";
  document.getElementById("xp-ai-unavailable").style.display = aiAvailable ? "none" : "block";
  document.getElementById("xp-ai-controls").style.display = aiAvailable ? "block" : "none";
  document.getElementById("ptb-ai-unavailable").style.display = aiAvailable ? "none" : "block";
  document.getElementById("ptb-ai-controls").style.display = aiAvailable ? "block" : "none";
  document.getElementById("sm-ai-unavailable").style.display = aiAvailable ? "none" : "block";
});

document.querySelectorAll(".spice-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    btn.closest(".spice-tabs").querySelectorAll(".spice-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const spice = Number(btn.dataset.spice);
    const screenId = btn.closest("section").id;
    if (screenId === "screen-wwt-prompt-select") wwtSpice = spice;
    else if (screenId === "screen-xp-prompt-select") xpSpice = spice;
    else if (screenId === "screen-ptb-prompt-select") ptbSpice = spice;
    else if (screenId === "screen-sm-setup") smSpice = spice;
    socket.emit("host:set-spice", { code: roomCode, spice });
  });
});

document.getElementById("btn-draw-prompt").addEventListener("click", () => {
  document.getElementById("wwt-prompt-select-error").textContent = "";
  socket.emit("host:draw-prompt", { code: roomCode });
});

document.getElementById("btn-custom-prompt").addEventListener("click", () => {
  document.getElementById("wwt-prompt-select-error").textContent = "";
  const text = document.getElementById("wwt-custom-prompt").value.trim();
  socket.emit("host:custom-prompt", { code: roomCode, text });
});

document.getElementById("btn-generate-prompts").addEventListener("click", () => {
  const genBtn = document.getElementById("btn-generate-prompts");
  if (genBtn.disabled) return;
  document.getElementById("wwt-prompt-select-error").textContent = "";
  const topic = document.getElementById("wwt-ai-topic").value.trim();
  genBtn.disabled = true;
  genBtn.textContent = t("Generating…");
  socket.emit("host:generate-prompts", { code: roomCode, topic, spice: wwtSpice, count: 10 });
});

socket.on("game:generated-prompts", ({ prompts }) => {
  const genBtn = document.getElementById("btn-generate-prompts");
  genBtn.disabled = false;
  genBtn.textContent = t("Generate");
  const container = document.getElementById("wwt-ai-batch");
  container.innerHTML = "";
  prompts.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "ai-batch-row";
    row.innerHTML = `<input type="checkbox" id="ai-prompt-${i}" checked /><span>${tr(p.text)}</span>`;
    container.appendChild(row);
  });
  document.getElementById("btn-approve-prompts").style.display = prompts.length ? "block" : "none";
  document.getElementById("btn-approve-prompts").dataset.prompts = JSON.stringify(prompts);
});

document.getElementById("btn-approve-prompts").addEventListener("click", () => {
  const btn = document.getElementById("btn-approve-prompts");
  const prompts = JSON.parse(btn.dataset.prompts || "[]");
  const approved = prompts.filter((p, i) => document.getElementById(`ai-prompt-${i}`).checked);
  socket.emit("host:approve-prompts", { code: roomCode, prompts: approved });
  document.getElementById("wwt-ai-batch").innerHTML = "";
  btn.style.display = "none";
});

socket.on("game:submission-count", ({ count }) => {
  document.getElementById("wwt-submission-count").textContent = count;
  document.getElementById("xp-submission-count").textContent = count;
  document.getElementById("ptb-submission-count").textContent = count;
});

socket.on("game:prompt", ({ round, text }) => {
  if (selectedGameId === "x-people") {
    xpLastRound = round;
    document.getElementById("xp-answering-title").textContent = t("Round {n} — X People In This Room", { n: round });
    document.getElementById("xp-answering-prompt").textContent = tr(text);
    document.getElementById("xp-answer-progress-text").textContent = t("{answered} / {total} players answered", { answered: 0, total: 0 });
    showScreen("xpAnswering");
    return;
  }
  if (selectedGameId !== "who-wrote-that") return;
  wwtLastRound = round;
  document.getElementById("wwt-answering-title").textContent = t("Round {n} — Who Wrote That?", { n: round });
  document.getElementById("wwt-answering-prompt").textContent = tr(text);
  showScreen("wwtAnswering");
});

socket.on("game:answer-progress", ({ answered, total }) => {
  if (selectedGameId === "x-people") {
    document.getElementById("xp-answer-progress-text").textContent = t("{answered} / {total} players answered", { answered, total });
    return;
  }
  document.getElementById("wwt-answer-progress-text").textContent = t("{answered} / {total} players answered", { answered, total });
});

document.getElementById("btn-force-answers").addEventListener("click", () => {
  socket.emit("host:force-answers", { code: roomCode });
});

socket.on("game:show-answer", ({ answerNumber, totalAnswers, text }) => {
  document.getElementById("wwt-answer-counter").textContent = t("Answer {n} of {total}", { n: answerNumber, total: totalAnswers });
  document.getElementById("wwt-current-answer").textContent = text;
  document.getElementById("wwt-vote-progress-text").textContent = t("0 votes in");
  showScreen("wwtGuessing");
});

socket.on("game:answer-reveal", ({ authorNickname, text, correctGuessers, fooledCount, authorBonus, voided }) => {
  document.getElementById("wwt-reveal-text").textContent = text;
  if (voided) {
    document.getElementById("wwt-reveal-detail").textContent = t("{name} disconnected — this answer is voided, no points awarded.", { name: authorNickname });
  } else {
    const guesserNames = correctGuessers.map((g) => g.nickname).join(", ") || t("nobody");
    document.getElementById("wwt-reveal-detail").textContent =
      t("Written by {name}. Correctly guessed by: {guessers}. Fooled {fooled} — +{bonus} bonus.", {
        name: authorNickname,
        guessers: guesserNames,
        fooled: fooledCount,
        bonus: authorBonus,
      });
  }
  showScreen("wwtReveal");
});

document.getElementById("btn-next-answer").addEventListener("click", () => {
  socket.emit("host:next-answer", { code: roomCode });
});

function renderWwtScoreboard(listEl, scores) {
  listEl.innerHTML = "";
  scores.forEach((s) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${s.nickname}</span><span>${s.score}</span>`;
    listEl.appendChild(li);
  });
}

document.getElementById("btn-wwt-next-round").addEventListener("click", () => {
  socket.emit("host:next-round", { code: roomCode });
});

document.getElementById("btn-wwt-end-game").addEventListener("click", () => {
  socket.emit("host:end-game", { code: roomCode });
});

document.getElementById("btn-wwt-play-again").addEventListener("click", () => {
  selectedGameId = null;
  socket.emit("host:reset-room", { code: roomCode });
});

// ---- X People In This Room: prompt-select, answering, count reveal, scores ----
let xpSpice = 2;
let xpLastRound = 0;

function enterXpPromptSelect() {
  document.getElementById("xp-round-title").textContent = t("Round {n}", { n: xpLastRound + 1 });
  document.getElementById("xp-prompt-select-error").textContent = "";
  document.getElementById("xp-custom-prompt").value = "";
  document.getElementById("xp-ai-topic").value = "";
  document.getElementById("xp-ai-batch").innerHTML = "";
  document.getElementById("btn-xp-approve-prompts").style.display = "none";
  document.querySelectorAll('.tab-btn[data-tab^="xp-"]').forEach((b) => b.classList.remove("active"));
  document.querySelectorAll('.tab-panel[id^="tab-xp-"]').forEach((p) => p.classList.remove("active"));
  document.querySelector('.tab-btn[data-tab="xp-draw"]').classList.add("active");
  document.getElementById("tab-xp-draw").classList.add("active");
  showScreen("xpPromptSelect");
}

document.getElementById("btn-xp-draw-prompt").addEventListener("click", () => {
  document.getElementById("xp-prompt-select-error").textContent = "";
  socket.emit("host:draw-prompt", { code: roomCode });
});

document.getElementById("btn-xp-custom-prompt").addEventListener("click", () => {
  document.getElementById("xp-prompt-select-error").textContent = "";
  const text = document.getElementById("xp-custom-prompt").value.trim();
  socket.emit("host:custom-prompt", { code: roomCode, text });
});

document.getElementById("btn-xp-generate-prompts").addEventListener("click", () => {
  document.getElementById("xp-prompt-select-error").textContent = "";
  const topic = document.getElementById("xp-ai-topic").value.trim();
  socket.emit("host:generate-prompts", { code: roomCode, topic, spice: xpSpice, count: 10 });
});

socket.on("game:generated-prompts", ({ prompts }) => {
  if (selectedGameId !== "x-people") return;
  const container = document.getElementById("xp-ai-batch");
  container.innerHTML = "";
  prompts.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "ai-batch-row";
    row.innerHTML = `<input type="checkbox" id="xp-ai-prompt-${i}" checked /><span>${tr(p.text)}</span>`;
    container.appendChild(row);
  });
  document.getElementById("btn-xp-approve-prompts").style.display = prompts.length ? "block" : "none";
  document.getElementById("btn-xp-approve-prompts").dataset.prompts = JSON.stringify(prompts);
});

document.getElementById("btn-xp-approve-prompts").addEventListener("click", () => {
  const btn = document.getElementById("btn-xp-approve-prompts");
  const prompts = JSON.parse(btn.dataset.prompts || "[]");
  const approved = prompts.filter((p, i) => document.getElementById(`xp-ai-prompt-${i}`).checked);
  socket.emit("host:approve-prompts", { code: roomCode, prompts: approved });
  document.getElementById("xp-ai-batch").innerHTML = "";
  btn.style.display = "none";
});

document.getElementById("btn-xp-force-answers").addEventListener("click", () => {
  socket.emit("host:force-answers", { code: roomCode });
});

function renderXpScoreboard(listEl, scores) {
  listEl.innerHTML = "";
  scores.forEach((s) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${s.nickname}</span><span>${s.score}</span>`;
    listEl.appendChild(li);
  });
}

socket.on("game:count-reveal", ({ round, yesCount, playerCount, results, scores }) => {
  document.getElementById("xp-reveal-title").textContent = t("Round {n} Reveal", { n: round });
  document.getElementById("xp-count-display").textContent = yesCount;
  document.getElementById("xp-reveal-subtitle").textContent = t("out of {count} players said yes", { count: playerCount });

  const predictionList = document.getElementById("xp-prediction-results");
  predictionList.innerHTML = "";
  results.forEach((r) => {
    const li = document.createElement("li");
    li.dataset.name = r.nickname;
    li.innerHTML = `<span>${t("{name} guessed {n}", { name: r.nickname, n: r.prediction })}</span><span>+${r.points}</span>`;
    predictionList.appendChild(li);
  });

  renderXpScoreboard(document.getElementById("xp-scoreboard"), scores);
  showScreen("xpReveal");
});

document.getElementById("btn-xp-next-round").addEventListener("click", () => {
  socket.emit("host:next-round", { code: roomCode });
});

document.getElementById("btn-xp-end-game").addEventListener("click", () => {
  socket.emit("host:end-game", { code: roomCode });
});

document.getElementById("btn-xp-play-again").addEventListener("click", () => {
  selectedGameId = null;
  socket.emit("host:reset-room", { code: roomCode });
});

// ---- Pass The Bomb: prompt-select, ticking ring, boom, final tally ----
let ptbSpice = 2;
let ptbLastRound = 0;

function enterPtbPromptSelect() {
  document.getElementById("ptb-round-title").textContent = t("Round {n}", { n: ptbLastRound + 1 });
  document.getElementById("ptb-prompt-select-error").textContent = "";
  document.getElementById("ptb-custom-prompt").value = "";
  document.getElementById("ptb-ai-topic").value = "";
  document.getElementById("ptb-ai-batch").innerHTML = "";
  document.getElementById("btn-ptb-approve-prompts").style.display = "none";
  document.querySelectorAll('.tab-btn[data-tab^="ptb-"]').forEach((b) => b.classList.remove("active"));
  document.querySelectorAll('.tab-panel[id^="tab-ptb-"]').forEach((p) => p.classList.remove("active"));
  document.querySelector('.tab-btn[data-tab="ptb-draw"]').classList.add("active");
  document.getElementById("tab-ptb-draw").classList.add("active");
  showScreen("ptbPromptSelect");
}

document.getElementById("btn-ptb-draw-prompt").addEventListener("click", () => {
  document.getElementById("ptb-prompt-select-error").textContent = "";
  socket.emit("host:draw-prompt", { code: roomCode });
});

document.getElementById("btn-ptb-custom-prompt").addEventListener("click", () => {
  document.getElementById("ptb-prompt-select-error").textContent = "";
  const text = document.getElementById("ptb-custom-prompt").value.trim();
  socket.emit("host:custom-prompt", { code: roomCode, text });
});

document.getElementById("btn-ptb-generate-prompts").addEventListener("click", () => {
  document.getElementById("ptb-prompt-select-error").textContent = "";
  const topic = document.getElementById("ptb-ai-topic").value.trim();
  socket.emit("host:generate-prompts", { code: roomCode, topic, spice: ptbSpice, count: 10 });
});

socket.on("game:generated-prompts", ({ prompts }) => {
  if (selectedGameId !== "pass-the-bomb") return;
  const container = document.getElementById("ptb-ai-batch");
  container.innerHTML = "";
  prompts.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "ai-batch-row";
    row.innerHTML = `<input type="checkbox" id="ptb-ai-prompt-${i}" checked /><span>${tr(p.text)}</span>`;
    container.appendChild(row);
  });
  document.getElementById("btn-ptb-approve-prompts").style.display = prompts.length ? "block" : "none";
  document.getElementById("btn-ptb-approve-prompts").dataset.prompts = JSON.stringify(prompts);
});

document.getElementById("btn-ptb-approve-prompts").addEventListener("click", () => {
  const btn = document.getElementById("btn-ptb-approve-prompts");
  const prompts = JSON.parse(btn.dataset.prompts || "[]");
  const approved = prompts.filter((p, i) => document.getElementById(`ptb-ai-prompt-${i}`).checked);
  socket.emit("host:approve-prompts", { code: roomCode, prompts: approved });
  document.getElementById("ptb-ai-batch").innerHTML = "";
  btn.style.display = "none";
});

let ptbHolderId = null;
let ptbRing = [];

function renderPtbRing() {
  const container = document.getElementById("ptb-ring");
  container.innerHTML = "";
  ptbRing.forEach((p) => {
    const el = document.createElement("div");
    el.className = "ptb-ring-member" + (p.id === ptbHolderId ? " holding" : "");
    el.textContent = p.nickname;
    if (p.id === ptbHolderId) el.dataset.ico = "bomb";
    el.dataset.playerId = p.id;
    container.appendChild(el);
  });
}

socket.on("game:bomb-started", ({ round, category, ring, holderId }) => {
  ptbLastRound = round;
  ptbRing = ring;
  ptbHolderId = holderId;
  document.getElementById("ptb-round-title-active").textContent = t("Round {n} — Pass The Bomb", { n: round });
  document.getElementById("ptb-category").textContent = tr(category);
  renderPtbRing();
  showScreen("ptbTicking");
});

socket.on("game:bomb-passed", ({ holderId }) => {
  ptbHolderId = holderId;
  renderPtbRing();
});

function renderPtbTally(listEl, booms) {
  listEl.innerHTML = "";
  booms
    .slice()
    .sort((a, b) => a.count - b.count)
    .forEach((b) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${b.nickname}</span><span>${b.count} ${t("booms")}</span>`;
      listEl.appendChild(li);
    });
}

socket.on("game:bomb-exploded", ({ holderNickname, booms }) => {
  document.getElementById("ptb-boom-text").textContent = t("{name} was holding the bomb. A moment of silence, please.", { name: holderNickname });
  renderPtbTally(document.getElementById("ptb-boom-tally"), booms);
  showScreen("ptbBoom");
});

document.getElementById("btn-ptb-next-round").addEventListener("click", () => {
  socket.emit("host:next-round", { code: roomCode });
});

document.getElementById("btn-ptb-end-game").addEventListener("click", () => {
  socket.emit("host:end-game", { code: roomCode });
});

document.getElementById("btn-ptb-play-again").addEventListener("click", () => {
  selectedGameId = null;
  socket.emit("host:reset-room", { code: roomCode });
});

// ---- Secret Mission Bingo: setup, live board, reveal ----
let smSpice = 3;

function enterSmSetup() {
  document.getElementById("sm-setup-error").textContent = "";
  document.getElementById("sm-ai-topic").value = "";
  document.getElementById("sm-ai-batch").innerHTML = "";
  document.getElementById("btn-sm-approve-prompts").style.display = "none";
  showScreen("smSetup");
}

document.getElementById("btn-sm-generate-prompts").addEventListener("click", () => {
  document.getElementById("sm-setup-error").textContent = "";
  const topic = document.getElementById("sm-ai-topic").value.trim();
  socket.emit("host:generate-prompts", { code: roomCode, topic, spice: smSpice, count: 15 });
});

socket.on("game:generated-prompts", ({ prompts }) => {
  if (selectedGameId !== "secret-missions") return;
  const container = document.getElementById("sm-ai-batch");
  container.innerHTML = "";
  prompts.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "ai-batch-row";
    row.innerHTML = `<input type="checkbox" id="sm-ai-prompt-${i}" checked /><span>${tr(p.text)}</span>`;
    container.appendChild(row);
  });
  document.getElementById("btn-sm-approve-prompts").style.display = prompts.length ? "block" : "none";
  document.getElementById("btn-sm-approve-prompts").dataset.prompts = JSON.stringify(prompts);
});

document.getElementById("btn-sm-approve-prompts").addEventListener("click", () => {
  const btn = document.getElementById("btn-sm-approve-prompts");
  const prompts = JSON.parse(btn.dataset.prompts || "[]");
  const approved = prompts.filter((p, i) => document.getElementById(`sm-ai-prompt-${i}`).checked);
  socket.emit("host:approve-prompts", { code: roomCode, prompts: approved });
  document.getElementById("sm-ai-batch").innerHTML = "";
  btn.style.display = "none";
});

document.getElementById("btn-sm-start-night").addEventListener("click", () => {
  document.getElementById("sm-setup-error").textContent = "";
  socket.emit("host:start-missions", { code: roomCode });
});

document.getElementById("btn-sm-back-to-lobby").addEventListener("click", () => {
  showScreen("lobby");
});

function renderSmBoard(listEl, missions) {
  listEl.innerHTML = "";
  missions.forEach((m) => {
    const row = document.createElement("div");
    row.className = `sm-board-row status-${m.status}`;
    row.innerHTML = `<span>${tr(m.text)}</span><span class="status">${t(m.status)}</span>`;
    listEl.appendChild(row);
  });
}

socket.on("game:mission-board", ({ missions, scores }) => {
  if (selectedGameId !== "secret-missions") return;
  renderSmBoard(document.getElementById("sm-board-list"), missions);
  renderWwtScoreboard(document.getElementById("sm-scoreboard"), scores);
  showScreen("smBoard");
});

socket.on("game:accusation-result", ({ accuserNickname, targetNickname, hit }) => {
  if (selectedGameId !== "secret-missions") return;
  document.getElementById("sm-accusation-toast").textContent = hit
    ? t("{accuser} correctly busted {target}!", { accuser: accuserNickname, target: targetNickname })
    : t("{accuser} accused {target} and missed.", { accuser: accuserNickname, target: targetNickname });
});

document.getElementById("btn-sm-end-game").addEventListener("click", () => {
  socket.emit("host:end-game", { code: roomCode });
});

document.getElementById("btn-sm-play-again").addEventListener("click", () => {
  selectedGameId = null;
  socket.emit("host:reset-room", { code: roomCode });
});

// ---- Round start / playback ----
socket.on("game:started", ({ round, playerCount }) => {
  hasStartedFirstRound = true;
  lastKnownRound = round;

  if (selectedGameId === "word-wolf") {
    document.getElementById("word-round-title-active").textContent = t("Round {n} — Word Wolf", { n: round });
    document.getElementById("word-round-status").textContent = t("{count} players in this round. Ready when you are.", { count: playerCount });
    document.getElementById("btn-reveal-words").style.display = "block";
    showScreen("wordRound");
    return;
  }

  document.getElementById("round-title").textContent = t("Round {n}", { n: round });
  document.getElementById("game-title-active").textContent = t("Round {n} — Find the Imposter", { n: round });
  document.getElementById("progress-text").textContent = t("Loading audio on {count} devices…", { count: playerCount });
  document.getElementById("progress-fill").style.width = "0%";
  setPlaybackButtons("loading");
  showScreen("game");
});

socket.on("game:ready-progress", ({ ready, total }) => {
  document.getElementById("progress-text").textContent = t("{ready} / {total} devices ready", { ready, total });
  document.getElementById("progress-fill").style.width = `${(ready / total) * 100}%`;
});

socket.on("game:all-ready", () => {
  document.getElementById("progress-text").textContent = t("Everyone's ready — hit Play when you are.");
  setPlaybackButtons("ready");
});

document.getElementById("btn-play").addEventListener("click", () => {
  socket.emit("host:play-audio", { code: roomCode });
  setPlaybackButtons("playing");
});
document.getElementById("btn-pause").addEventListener("click", () => {
  socket.emit("host:pause-audio", { code: roomCode });
  setPlaybackButtons("paused");
});
document.getElementById("btn-resume").addEventListener("click", () => {
  socket.emit("host:resume-audio", { code: roomCode });
  setPlaybackButtons("playing");
});
document.getElementById("btn-restart").addEventListener("click", () => {
  socket.emit("host:restart-audio", { code: roomCode });
  setPlaybackButtons("playing");
});

function setPlaybackButtons(state) {
  const buttons = {
    play: document.getElementById("btn-play"),
    pause: document.getElementById("btn-pause"),
    resume: document.getElementById("btn-resume"),
    restart: document.getElementById("btn-restart"),
  };
  Object.values(buttons).forEach((b) => (b.style.display = "none"));
  if (state === "ready") {
    buttons.play.style.display = "block";
  } else if (state === "playing") {
    buttons.pause.style.display = "block";
    buttons.restart.style.display = "block";
  } else if (state === "paused") {
    buttons.resume.style.display = "block";
    buttons.restart.style.display = "block";
  }
}

socket.on("game:vote-progress", ({ voted, total }) => {
  if (selectedGameId === "who-wrote-that") {
    document.getElementById("wwt-vote-progress-text").textContent = t("{voted} / {total} players voted", { voted, total });
    return;
  }
  if (selectedGameId === "word-wolf") {
    document.getElementById("word-round-status").textContent = t("{voted} / {total} players voted", { voted, total });
    return;
  }
  document.getElementById("progress-text").textContent = t("{voted} / {total} players voted", { voted, total });
  document.getElementById("progress-fill").style.width = `${(voted / total) * 100}%`;
});

// ---- Round results ----
socket.on("game:round-results", (payload) => {
  if (selectedGameId === "who-wrote-that") {
    renderWwtScoreboard(document.getElementById("wwt-round-scoreboard"), payload.scores);
    showScreen("wwtRoundResults");
    return;
  }
  const { round, eliminated, wasImposter, remainingActive } = payload;
  activePlayerCount = remainingActive;
  document.getElementById("round-results-title").textContent = t("Round {n} Results", { n: round });
  const role = t(roleLabel());
  const vars = { name: eliminated && eliminated.nickname, role, count: remainingActive };
  const text = !eliminated
    ? t("No one was eliminated this round. {count} players remain.", vars)
    : wasImposter
      ? t("{name} was voted out — they were the {role}. {count} players remain.", vars)
      : t("{name} was voted out — they were NOT the {role}. {count} players remain.", vars);
  document.getElementById("round-elimination-text").textContent = text;
  showScreen("roundResults");
});

document.getElementById("btn-next-round").addEventListener("click", () => {
  socket.emit("host:next-round", { code: roomCode });
});

// ---- Final results ----
socket.on("game:results", (payload) => {
  if (selectedGameId === "secret-missions") {
    const { winners, reveal, scores } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    document.getElementById("sm-winner-text").textContent =
      winners.length > 1
        ? t("Tied: {names}!", { names: winnerNames })
        : t("{names} wins the night!", { names: winnerNames });
    const revealList = document.getElementById("sm-reveal-list");
    revealList.innerHTML = "";
    reveal.forEach((m) => {
      const row = document.createElement("div");
      row.className = `sm-board-row status-${m.status}`;
      row.innerHTML = `<span>${tr(m.text)}</span><span class="status">${m.ownerNickname} — ${t(m.status)}</span>`;
      revealList.appendChild(row);
    });
    renderWwtScoreboard(document.getElementById("sm-final-scoreboard"), scores);
    showScreen("smResults");
    return;
  }
  if (selectedGameId === "pass-the-bomb") {
    const { winners, booms } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    document.getElementById("ptb-winner-text").textContent =
      winners.length > 1
        ? t("Tied fewest booms: {names}!", { names: winnerNames })
        : t("{names} had the fewest booms!", { names: winnerNames });
    renderPtbTally(document.getElementById("ptb-final-tally"), booms);
    showScreen("ptbResults");
    return;
  }
  if (selectedGameId === "x-people") {
    const { winners, scores } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    document.getElementById("xp-winner-text").textContent =
      winners.length > 1
        ? t("It's a tie: {names}!", { names: winnerNames })
        : t("{names} wins!", { names: winnerNames });
    renderXpScoreboard(document.getElementById("xp-final-scoreboard"), scores);
    showScreen("xpResults");
    return;
  }
  if (selectedGameId === "who-wrote-that") {
    const { winners, scores } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    document.getElementById("wwt-winner-text").textContent =
      winners.length > 1
        ? t("It's a tie: {names}!", { names: winnerNames })
        : t("{names} wins!", { names: winnerNames });
    renderWwtScoreboard(document.getElementById("wwt-final-scoreboard"), scores);
    showScreen("wwtResults");
    return;
  }

  const { imposter, winner, results } = payload;
  const role = roleLabel();
  const roleTag = `<em class="tag">${t(role === "wolf" ? "Wolf" : "Imposter")}</em>`;
  const winnerText = winner === "crew"
    ? t("Busted! The crew caught the {role}.", { role: t(role) })
    : t("Fooled you all! The {role} got away.", { role: t(role) });
  document.getElementById("imposter-reveal").textContent = imposter
    ? t("{result} It was {name}.", { result: winnerText, name: imposter.nickname })
    : winnerText;

  const list = document.getElementById("results-list");
  list.innerHTML = "";
  results.forEach((r) => {
    const li = document.createElement("li");
    if (r.wasImposter) li.classList.add("was-imposter");
    const status = r.eliminated ? t("eliminated") : t("survived");
    li.innerHTML = `<span>${r.nickname}${r.wasImposter ? roleTag : ""}</span><span>${status}</span>`;
    list.appendChild(li);
  });

  showScreen("results");
});

document.getElementById("btn-play-again").addEventListener("click", () => {
  selectedGameId = null;
  socket.emit("host:reset-room", { code: roomCode });
});

socket.on("room:reset", ({ room }) => {
  showRunningGameNotice(null);
  hasStartedFirstRound = false;
  lastKnownRound = 0;
  wwtLastRound = 0;
  wwtSpice = 2;
  xpLastRound = 0;
  xpSpice = 2;
  ptbLastRound = 0;
  ptbSpice = 2;
  ptbHolderId = null;
  ptbRing = [];
  smSpice = 3;
  document.querySelectorAll(".spice-btn").forEach((b) => b.classList.remove("active"));
  [
    ["#screen-wwt-prompt-select", wwtSpice],
    ["#screen-xp-prompt-select", xpSpice],
    ["#screen-ptb-prompt-select", ptbSpice],
    ["#screen-sm-setup", smSpice],
  ].forEach(([sel, val]) => {
    const btn = document.querySelector(`${sel} .spice-btn[data-spice="${val}"]`);
    if (btn) btn.classList.add("active");
  });
  renderPlayers(room.players);
  markSelectedGame();
  showScreen("lobby");
});

// ---- Track-select tabs ----
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tabContainer = btn.closest(".screen");
    tabContainer.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    tabContainer.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "upload") {
      socket.emit("host:list-uploaded-files", { code: roomCode });
    }
    if (btn.dataset.tab === "xmas") {
      socket.emit("host:get-christmas-songs", { code: roomCode });
    }
  });
});

// ---- YouTube tab ----
document.getElementById("btn-select-youtube").addEventListener("click", () => {
  document.getElementById("track-select-error").textContent = "";
  const normalUrl = document.getElementById("yt-normal-url").value.trim();
  const normalStart = Number(document.getElementById("yt-normal-start").value) || 0;
  const imposterUrl = document.getElementById("yt-imposter-url").value.trim();
  const imposterStart = Number(document.getElementById("yt-imposter-start").value) || 0;
  socket.emit("host:select-youtube-pair", {
    code: roomCode,
    normal: { url: normalUrl, startSeconds: normalStart },
    imposter: { url: imposterUrl, startSeconds: imposterStart },
  });
});

// ---- Uploaded-files tab ----
document.getElementById("btn-upload-file").addEventListener("click", async () => {
  const input = document.getElementById("upload-file-input");
  const file = input.files[0];
  const statusEl = document.getElementById("upload-status");
  if (!file) {
    statusEl.textContent = t("Choose a file first.");
    return;
  }
  statusEl.textContent = t("Uploading…");
  const form = new FormData();
  form.append("audio", file);
  try {
    const res = await fetch("/api/upload-audio", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) {
      statusEl.textContent = data.error ? tr(data.error) : t("Upload failed.");
      return;
    }
    statusEl.textContent = t("Uploaded {file}.", { file: data.originalName });
    input.value = "";
    socket.emit("host:list-uploaded-files", { code: roomCode });
  } catch (err) {
    statusEl.textContent = t("Upload failed — check your connection.");
  }
});

socket.on("game:uploaded-files", ({ files }) => {
  renderUploadFileList(files);
});

function renderUploadFileList(files) {
  const container = document.getElementById("upload-file-list");
  container.innerHTML = "";
  if (files.length === 0) {
    container.innerHTML = `<p class="hint">${t("No files uploaded yet.")}</p>`;
    return;
  }
  // Rows are built with textContent and button references (no innerHTML,
  // no attribute selectors): folder song names come straight from the
  // file system and may contain quotes, # or other characters.
  const slotButtons = { normal: [], imposter: [] };
  const highlight = (role) => {
    slotButtons[role].forEach(({ btn, id }) => btn.classList.toggle("selected", selectedUploadIds[role] === id));
  };

  files.forEach((f) => {
    const row = document.createElement("div");
    row.className = "upload-file-row";
    if (f.played) row.classList.add("played");

    const name = document.createElement("span");
    name.textContent = f.source === "folder" ? `${f.originalName}` : f.originalName;
    row.appendChild(name);

    if (f.source === "folder") {
      const label = document.createElement("label");
      label.className = "played-toggle";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = Boolean(f.played);
      box.addEventListener("change", () => {
        socket.emit("host:set-music-played", { code: roomCode, songId: f.id, played: box.checked });
      });
      label.appendChild(box);
      label.appendChild(document.createTextNode(` ${t("Played")}`));
      row.appendChild(label);
    }

    ["normal", "imposter"].forEach((role) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-secondary btn-slot";
      btn.textContent = role === "normal" ? t("Normal") : t("Imposter");
      btn.addEventListener("click", () => {
        selectedUploadIds[role] = selectedUploadIds[role] === f.id ? null : f.id;
        highlight(role);
      });
      slotButtons[role].push({ btn, id: f.id });
      row.appendChild(btn);
    });

    container.appendChild(row);
  });

  // Re-apply the current selection: this re-runs whenever the tab is
  // revisited, a file is uploaded or a played mark changes, and
  // selectedUploadIds persists across those re-renders.
  highlight("normal");
  highlight("imposter");
}

document.getElementById("btn-select-upload").addEventListener("click", () => {
  document.getElementById("track-select-error").textContent = "";
  socket.emit("host:select-upload-pair", {
    code: roomCode,
    normalFileId: selectedUploadIds.normal,
    imposterFileId: selectedUploadIds.imposter,
  });
});

// ---- Music folder: random draw + played list ----
document.getElementById("btn-random-music").addEventListener("click", () => {
  document.getElementById("track-select-error").textContent = "";
  socket.emit("host:select-random-music", { code: roomCode });
});

document.getElementById("btn-reset-music-played").addEventListener("click", () => {
  socket.emit("host:reset-music-played", { code: roomCode });
});

// ---- Slip-Up: setup screen ----
let slipUpEntryPool = [];
let slipUpExcludedIds = new Set();
let slipUpCustomEntries = [];

socket.on("game:entry-pool", ({ entries }) => {
  slipUpEntryPool = entries;
  slipUpExcludedIds = new Set();
  slipUpCustomEntries = [];
  renderEntryChecklist();
  renderCustomEntryList();
});

function enterSlipUpSetup() {
  document.getElementById("slipup-setup-error").textContent = "";
  showScreen("setup");
}

document.getElementById("btn-slipup-back-to-lobby").addEventListener("click", () => {
  showScreen("lobby");
});

function enterAvalonSetup() {
  document.getElementById("avalon-setup-error").textContent = "";
  document.getElementById("avalon-player-count").textContent =
    document.querySelectorAll("#player-list li").length;
  showScreen("avalonSetup");
}

document.getElementById("btn-avalon-back-to-lobby").addEventListener("click", () => {
  showScreen("lobby");
});

document.getElementById("btn-avalon-start").addEventListener("click", () => {
  document.getElementById("avalon-setup-error").textContent = "";
  socket.emit("host:avalon-start", { code: roomCode });
});

document.getElementById("btn-avalon-begin").addEventListener("click", () => {
  socket.emit("host:avalon-begin", { code: roomCode });
});

document.getElementById("btn-avalon-next-quest").addEventListener("click", () => {
  socket.emit("host:next-round", { code: roomCode });
});

const AVALON_PHASE_LABEL = {
  "team-proposal": (s) =>
    t("Waiting for {leader} to propose a team of {size}.", { leader: s.leaderNickname, size: s.teamSize }),
  "team-vote": (s) =>
    t("{names} — team is being voted on.", { names: s.currentTeam.map((p) => p.nickname).join(", ") }),
  quest: (s) => t("{names} are on a secret mission…", { names: s.currentTeam.map((p) => p.nickname).join(", ") }),
  "quest-result": () => t("Quest resolved."),
  assassin: () => t("The Assassin is deciding Merlin's fate…"),
};

function renderQuestTrack(questResults) {
  return questResults.map((r) => (r === "success" ? "✓" : "✗")).join(" ") || t("no quests completed yet");
}

socket.on("game:avalon-state", (state) => {
  if (state.phase === "role-reveal") {
    showScreen("avalonRoleReveal");
    return;
  }
  if (state.phase === "game-over") return; // handled by Task 13's game:avalon-results listener

  document.getElementById("avalon-progress-title").textContent = t("Avalon — Quest {n}", { n: state.questIndex + 1 });
  // Skip updating progress-status during quest-result phase; game:avalon-quest-result
  // listener already set the more informative "Quest succeeded!/failed!" text
  if (state.phase !== "quest-result") {
    const label = AVALON_PHASE_LABEL[state.phase];
    document.getElementById("avalon-progress-status").textContent = label ? label(state) : "";
  }
  document.getElementById("avalon-quest-track").textContent =
    t("Quests so far: {track}", { track: renderQuestTrack(state.questResults) });
  document.getElementById("btn-avalon-next-quest").style.display =
    state.phase === "quest-result" ? "block" : "none";
  // Clear stale vote breakdown when phase changes away from team-vote
  if (state.phase !== "team-vote") {
    document.getElementById("avalon-vote-breakdown").innerHTML = "";
  }
  showScreen("avalonProgress");
});

socket.on("game:avalon-team-vote-result", ({ approved, votes }) => {
  const list = document.getElementById("avalon-vote-breakdown");
  list.innerHTML = "";
  votes.forEach((v) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${v.nickname}</span><span>${v.approve ? t("approve") : t("reject")}</span>`;
    list.appendChild(li);
  });
  document.getElementById("avalon-progress-status").textContent =
    approved ? t("Team approved!") : t("Team rejected — next leader is up.");
});

socket.on("game:avalon-quest-result", ({ outcome }) => {
  document.getElementById("avalon-progress-status").textContent =
    outcome === "success" ? t("Quest succeeded!") : t("Quest failed!");
});

document.getElementById("btn-avalon-play-again").addEventListener("click", () => {
  socket.emit("host:reset-room", { code: roomCode });
});

socket.on("game:avalon-results", ({ winner, roles }) => {
  const winnerText =
    winner === null
      ? t("Game interrupted — a player disconnected.")
      : winner === "good"
        ? t("Good wins! The quests were completed.")
        : t("Evil wins!");
  document.getElementById("avalon-winner-text").textContent = winnerText;

  const list = document.getElementById("avalon-role-list");
  list.innerHTML = "";
  roles.forEach((r) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${r.nickname}</span><span>${tr(r.role)} (${tr(r.team)})</span>`;
    list.appendChild(li);
  });
  showScreen("avalonResults");
});

function renderEntryChecklist() {
  const container = document.getElementById("entry-checklist");
  container.innerHTML = "";
  slipUpEntryPool.forEach((entry) => {
    const row = document.createElement("label");
    row.className = "entry-row";
    const icon = `<i data-ico="${entry.type === "action" ? "person-standing" : "mic"}" aria-hidden="true"></i>`;
    row.innerHTML = `
      <input type="checkbox" checked data-id="${entry.id}" />
      <span>${icon} ${tr(entry.text)}</span>
    `;
    const checkbox = row.querySelector("input");
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        slipUpExcludedIds.delete(entry.id);
      } else {
        slipUpExcludedIds.add(entry.id);
      }
    });
    container.appendChild(row);
  });
}

function renderCustomEntryList() {
  const list = document.getElementById("custom-entry-list");
  list.innerHTML = "";
  slipUpCustomEntries.forEach((entry, index) => {
    const li = document.createElement("li");
    const icon = `<i data-ico="${entry.type === "action" ? "person-standing" : "mic"}" aria-hidden="true"></i>`;
    li.innerHTML = `<span>${icon} ${entry.text}</span>`;
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn-secondary";
    removeBtn.textContent = t("Remove");
    removeBtn.addEventListener("click", () => {
      slipUpCustomEntries.splice(index, 1);
      renderCustomEntryList();
    });
    li.appendChild(removeBtn);
    list.appendChild(li);
  });
}

document.getElementById("btn-add-custom-entry").addEventListener("click", () => {
  const textInput = document.getElementById("custom-entry-text");
  const typeSelect = document.getElementById("custom-entry-type");
  const text = textInput.value.trim();
  if (!text) return;
  slipUpCustomEntries.push({ type: typeSelect.value, text });
  textInput.value = "";
  renderCustomEntryList();
});

document.getElementById("btn-slipup-start").addEventListener("click", () => {
  document.getElementById("slipup-setup-error").textContent = "";
  socket.emit("host:start-game", {
    code: roomCode,
    excludedIds: Array.from(slipUpExcludedIds),
    customEntries: slipUpCustomEntries,
  });
});

// ---- Slip-Up: referee screen ----
socket.on("game:referee-view", ({ players }) => {
  const container = document.getElementById("referee-rows");
  container.innerHTML = "";
  players.forEach((p) => {
    const row = document.createElement("div");
    row.className = "referee-row";
    const icon = `<i data-ico="${p.entry.type === "action" ? "person-standing" : "mic"}" aria-hidden="true"></i>`;
    row.innerHTML = `
      <span>${p.nickname}</span>
      <span>${icon} ${tr(p.entry.text)}</span>
      <button type="button" class="btn-secondary btn-caught" data-id="${p.id}">${t("Caught!")}</button>
    `;
    row.querySelector(".btn-caught").addEventListener("click", () => {
      socket.emit("host:mark-caught", { code: roomCode, targetPlayerId: p.id });
    });
    container.appendChild(row);
  });
  showScreen("referee");
});

socket.on("game:score-update", ({ scores }) => {
  const list = document.getElementById("slipup-scoreboard");
  if (!list) return;
  list.innerHTML = "";
  scores
    .slice()
    .sort((a, b) => a.catchCount - b.catchCount)
    .forEach((s) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${s.nickname}</span><span>${t("{count} caught", { count: s.catchCount })}</span>`;
      list.appendChild(li);
    });
});

document.getElementById("btn-slipup-end").addEventListener("click", () => {
  socket.emit("host:end-game", { code: roomCode });
});

socket.on("game:final-results", ({ results }) => {
  document.getElementById("imposter-reveal").textContent =
    results.length > 0
      ? t("{name} wins with the fewest catches!", { name: results[0].nickname })
      : t("No players left to rank.");
  const list = document.getElementById("results-list");
  list.innerHTML = "";
  results.forEach((r) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${r.nickname}</span><span>${t("{count} caught", { count: r.catchCount })}</span>`;
    list.appendChild(li);
  });
  showScreen("results");
});

// ---- Punishment Wheel (room-level, independent of any game) ----
let wheelItems = [];
let wheelSpinning = false;

const wheelPanel = document.getElementById("wheel-panel");
const wheelCanvas = document.getElementById("wheel-canvas");
const wheelCtx = wheelCanvas.getContext("2d");
const wheelColors = ["#ff97cd", "#ffd21f", "#74b4ff", "#ff9d4d", "#5fdca6", "#b69dff"];

document.getElementById("btn-wheel-toggle").addEventListener("click", () => {
  wheelPanel.classList.toggle("hidden");
});
document.getElementById("btn-wheel-close").addEventListener("click", () => {
  wheelPanel.classList.add("hidden");
});

document.getElementById("btn-wheel-add").addEventListener("click", () => {
  const input = document.getElementById("wheel-add-input");
  const text = input.value.trim();
  if (!text) return;
  socket.emit("wheel:add-punishment", { code: roomCode, text });
  input.value = "";
});

document.getElementById("wheel-item-list").addEventListener("click", (e) => {
  if (!e.target.matches("[data-remove-id]")) return;
  socket.emit("wheel:remove-punishment", { code: roomCode, id: e.target.dataset.removeId });
});

document.getElementById("btn-wheel-spin").addEventListener("click", () => {
  if (wheelSpinning || wheelItems.length === 0) return;
  spinWheel();
});

socket.on("wheel:list-updated", ({ items }) => {
  wheelItems = items;
  document.getElementById("wheel-add-error").textContent = "";
  renderWheelList();
  renderXmasSongs();
  renderXmasNowPlaying();
  if (!wheelSpinning) drawWheel(0);
});

socket.on("wheel:add-error", ({ error }) => {
  document.getElementById("wheel-add-error").textContent = tr(error);
});

function renderWheelList() {
  const list = document.getElementById("wheel-item-list");
  list.innerHTML = "";
  wheelItems.forEach((item) => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = item.nickname ? `${item.text} (${item.nickname})` : wheelItemText(item);
    const removeBtn = document.createElement("button");
    removeBtn.textContent = "×";
    removeBtn.setAttribute("aria-label", t("Remove {name}", { name: item.text }));
    removeBtn.dataset.removeId = item.id;
    li.appendChild(label);
    li.appendChild(removeBtn);
    list.appendChild(li);
  });
}

// Built-in punishments come from the server in English; player-added ones are
// shown exactly as typed.
function wheelItemText(item) {
  return item.addedBy === "default" ? tr(item.text) : item.text;
}

// items defaults to the live list; a spin passes the list it started with,
// so an item added or removed mid-spin cannot shift the slices under the
// pointer or change which punishment wins.
function drawWheel(rotation, items = wheelItems) {
  const size = wheelCanvas.width;
  const center = size / 2;
  const radius = center - 4;
  wheelCtx.clearRect(0, 0, size, size);
  if (items.length === 0) return;

  const sliceAngle = (2 * Math.PI) / items.length;
  wheelCtx.save();
  wheelCtx.translate(center, center);
  wheelCtx.rotate(rotation);
  items.forEach((item, i) => {
    const start = i * sliceAngle;
    const end = start + sliceAngle;
    wheelCtx.beginPath();
    wheelCtx.moveTo(0, 0);
    wheelCtx.arc(0, 0, radius, start, end);
    wheelCtx.closePath();
    wheelCtx.fillStyle = wheelColors[i % wheelColors.length];
    wheelCtx.fill();

    wheelCtx.save();
    wheelCtx.rotate(start + sliceAngle / 2);
    wheelCtx.textAlign = "right";
    wheelCtx.fillStyle = "#21153a";
    wheelCtx.font = "600 12px Rubik, system-ui, sans-serif";
    const full = wheelItemText(item);
    const label = full.length > 18 ? full.slice(0, 17) + "…" : full;
    wheelCtx.fillText(label, radius - 6, 4);
    wheelCtx.restore();
  });
  wheelCtx.restore();
}

function spinWheel() {
  wheelSpinning = true;
  document.getElementById("btn-wheel-spin").disabled = true;
  document.getElementById("wheel-result").textContent = "";

  const spinItems = wheelItems.slice();
  const winnerIndex = Math.floor(Math.random() * spinItems.length);
  const sliceAngle = (2 * Math.PI) / spinItems.length;
  // Canvas angle 0 is at 3 o'clock, increasing clockwise. The pointer is
  // fixed visually at the top (12 o'clock == angle -PI/2). Land the winning
  // slice's center under the pointer, plus a few full spins for effect.
  const targetSliceCenter = winnerIndex * sliceAngle + sliceAngle / 2;
  const extraSpins = 4 * 2 * Math.PI;
  const finalRotation = extraSpins + (-Math.PI / 2 - targetSliceCenter);

  const durationMs = 3000;
  const startTime = performance.now();

  function animate(now) {
    const elapsed = now - startTime;
    const t = Math.min(elapsed / durationMs, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    drawWheel(finalRotation * eased, spinItems);
    if (t < 1) {
      requestAnimationFrame(animate);
    } else {
      wheelSpinning = false;
      document.getElementById("btn-wheel-spin").disabled = false;
      document.getElementById("wheel-result").textContent = wheelItemText(spinItems[winnerIndex]);
    }
  }
  requestAnimationFrame(animate);
}
