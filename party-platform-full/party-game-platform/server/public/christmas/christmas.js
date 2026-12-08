// christmas.js
// The /christmas hub: a festive landing page listing Christmas mini games.
// To add a game, push an entry to CHRISTMAS_GAMES — { id, emoji, name,
// description, href } — and add its Chinese name/description to
// /shared/i18n/zh-christmas.js.

const CHRISTMAS_GAMES = [];

function renderGames() {
  const list = document.getElementById("xmas-game-list");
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
  const el = document.getElementById("xmas-countdown");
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
  const box = document.getElementById("snow");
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
}

render();
startSnow();
window.addEventListener("i18n:change", render);
