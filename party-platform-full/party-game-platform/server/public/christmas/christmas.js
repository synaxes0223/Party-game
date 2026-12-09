// christmas.js
// The /christmas hub: join the event, see your points and the leaderboard,
// and pick a Christmas mini game.
//
// To add a game, push an entry to CHRISTMAS_GAMES — { id, emoji, name,
// description, href } — and add its Chinese name/description to
// /shared/i18n/zh-christmas.js.

const CHRISTMAS_GAMES = [];

const socket = io("/christmas");
let me = null; // { id, name } once joined
let board = [];

const $ = (id) => document.getElementById(id);

socket.on("connect", () => socket.emit("xmas:hello", { token: window.sessionToken }));

socket.on("xmas:me", ({ player }) => {
  me = player;
  renderMe();
  renderLeaderboard();
});

socket.on("xmas:join-error", ({ error }) => {
  $("xmas-join-error").textContent = tr(error);
  $("xmas-join-form").querySelector("button").disabled = false;
});

socket.on("xmas:leaderboard", ({ players }) => {
  board = players;
  renderLeaderboard();
  renderMe();
});

$("xmas-join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("xmas-name").value.trim();
  if (!name) {
    $("xmas-join-error").textContent = t("Please enter your name.");
    return;
  }
  $("xmas-join-error").textContent = "";
  e.submitter && (e.submitter.disabled = true);
  socket.emit("xmas:join", { name });
});

function myEntry() {
  return me ? board.find((p) => p.id === me.id) : null;
}

function renderMe() {
  const entry = myEntry() || me;
  const joined = Boolean(me);
  $("xmas-join").hidden = joined;
  $("xmas-me").hidden = !joined;
  $("xmas-join-form").querySelector("button").disabled = false;
  if (!joined) return;
  $("xmas-me-name").textContent = entry.name;
  $("xmas-me-score").textContent = entry.score;
  $("xmas-me-rank").textContent = entry.rank ? `#${entry.rank}` : "–";
}

function renderLeaderboard() {
  const list = $("xmas-leaderboard");
  list.innerHTML = "";
  $("xmas-leaderboard-empty").hidden = board.length > 0;
  for (const p of board) {
    const li = document.createElement("li");
    if (me && p.id === me.id) li.classList.add("is-me");
    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = p.rank === 1 ? "🥇" : p.rank === 2 ? "🥈" : p.rank === 3 ? "🥉" : p.rank;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = p.name;
    const score = document.createElement("span");
    score.className = "score";
    score.textContent = p.score;
    li.append(rank, name, score);
    list.appendChild(li);
  }
}

function renderGames() {
  const list = $("xmas-game-list");
  list.innerHTML = "";

  if (CHRISTMAS_GAMES.length === 0) {
    const empty = document.createElement("div");
    empty.className = "xmas-empty";
    const emoji = document.createElement("span");
    emoji.className = "emoji";
    emoji.textContent = "🎅";
    const text = document.createElement("span");
    text.textContent = t("Santa's elves are still wrapping the games. Check back soon!");
    empty.append(emoji, text);
    list.appendChild(empty);
    return;
  }

  for (const game of CHRISTMAS_GAMES) {
    const card = document.createElement("a");
    card.className = "xmas-game-card";
    card.href = game.href;
    const emoji = document.createElement("div");
    emoji.className = "emoji";
    emoji.textContent = game.emoji;
    const name = document.createElement("h3");
    name.textContent = t(game.name);
    const desc = document.createElement("p");
    desc.textContent = t(game.description);
    card.append(emoji, name, desc);
    list.appendChild(card);
  }
}

function renderCountdown() {
  const el = $("xmas-countdown");
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let xmas = new Date(now.getFullYear(), 11, 25);
  if (today > xmas) xmas = new Date(now.getFullYear() + 1, 11, 25);
  const days = Math.round((xmas - today) / 86400000);
  if (days === 0) el.textContent = t("🎄 It's Christmas Day!");
  else if (days === 1) el.textContent = t("⏳ 1 day to Christmas");
  else el.textContent = t("⏳ {days} days to Christmas", { days });
}

function startSnow() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = $("snow");
  const count = window.innerWidth < 600 ? 25 : 45;
  for (let i = 0; i < count; i++) {
    const f = document.createElement("span");
    f.className = "flake";
    f.textContent = Math.random() < 0.7 ? "❄" : "•";
    f.style.left = Math.random() * 100 + "vw";
    f.style.fontSize = 8 + Math.random() * 14 + "px";
    f.style.animationDuration = 8 + Math.random() * 10 + "s";
    f.style.animationDelay = -Math.random() * 18 + "s";
    f.style.setProperty("--drift", (Math.random() * 80 - 40).toFixed(0) + "px");
    box.appendChild(f);
  }
}

function render() {
  renderGames();
  renderCountdown();
  renderMe();
}

render();
startSnow();
window.addEventListener("i18n:change", render);
