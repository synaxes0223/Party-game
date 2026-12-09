// christmas.js
// The /christmas hub: join the event, see your points (per game and total),
// the leaderboard, and — for Find the Imposter — which group you're in each
// round.

const socket = io("/christmas");
let me = null; // { id, name } once joined
let board = [];
let games = [];
let plan = null;

const $ = (id) => document.getElementById(id);

socket.on("connect", () => socket.emit("xmas:hello", { token: window.sessionToken }));

socket.on("xmas:me", ({ player }) => {
  me = player;
  render();
});

socket.on("xmas:join-error", ({ error }) => {
  $("xmas-join-error").textContent = tr(error);
  $("xmas-join-form").querySelector("button").disabled = false;
});

socket.on("xmas:state", (state) => {
  board = state.players;
  games = state.games;
  plan = state.plan;
  render();
});

$("xmas-join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("xmas-name").value.trim();
  if (!name) {
    $("xmas-join-error").textContent = t("Please enter your name.");
    return;
  }
  $("xmas-join-error").textContent = "";
  $("xmas-join-form").querySelector("button").disabled = true;
  socket.emit("xmas:join", { name });
});

function myEntry() {
  return me ? board.find((p) => p.id === me.id) || null : null;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Game names are editable by the admin; built-in default names translate,
// typed ones show as typed.
function gameName(g) {
  return tr(g.name);
}

function renderMe() {
  const joined = Boolean(me);
  $("xmas-join").hidden = joined;
  $("xmas-me").hidden = !joined;
  $("xmas-join-form").querySelector("button").disabled = false;
  if (!joined) return;
  const entry = myEntry() || me;
  $("xmas-me-name").textContent = entry.name;
  $("xmas-me-score").textContent = entry.total ?? 0;
  $("xmas-me-rank").textContent = entry.rank ? `#${entry.rank}` : "–";
  const list = $("xmas-me-breakdown");
  list.innerHTML = "";
  for (const g of games) {
    const li = el("li");
    li.append(el("span", "", gameName(g)), el("span", "pts", String((entry.scores && entry.scores[g.id]) || 0)));
    list.appendChild(li);
  }
}

function renderLeaderboard() {
  const list = $("xmas-leaderboard");
  list.innerHTML = "";
  $("xmas-leaderboard-empty").hidden = board.length > 0;
  for (const p of board) {
    const li = el("li");
    if (me && p.id === me.id) li.classList.add("is-me");
    const medal = p.rank === 1 ? "🥇" : p.rank === 2 ? "🥈" : p.rank === 3 ? "🥉" : String(p.rank);
    const name = el("span", "name", p.name);
    const detail = el("span", "detail", games.map((g) => p.scores[g.id] || 0).join(" · "));
    name.appendChild(detail);
    li.append(el("span", "rank", medal), name, el("span", "score", String(p.total)));
    list.appendChild(li);
  }
}

// Find the Imposter: one line per round showing who I'm grouped with.
function renderSchedule(container) {
  if (!plan) {
    container.appendChild(el("p", "", t("Groups will appear here once the host makes them.")));
    return;
  }
  if (!me) {
    container.appendChild(el("p", "", t("Join above to see your groups.")));
    return;
  }
  const list = el("ul", "xmas-schedule");
  let inPlan = false;
  plan.rounds.forEach((round, r) => {
    const gi = round.groups.findIndex((g) => g.members.some((m) => m.id === me.id));
    if (gi === -1) return;
    inPlan = true;
    const group = round.groups[gi];
    const li = el("li");
    if (r === plan.current) li.classList.add("is-current");
    const label = r === plan.current
      ? t("Round {n} (now)", { n: r + 1 })
      : t("Round {n}", { n: r + 1 });
    const others = group.members
      .filter((m) => m.id !== me.id)
      .map((m) => m.name || t("(removed)"))
      .join(", ");
    li.append(el("span", "round", label), el("span", "who", t("Group {g} with {names}", {
      g: String.fromCharCode(65 + gi),
      names: others,
    })));
    if (group.result) {
      const imp = group.members.find((m) => m.id === group.result.imposterId);
      const impName = imp && imp.name ? imp.name : "?";
      const text = group.result.winner === "imposter"
        ? t("Imposter {name} won", { name: impName })
        : t("Imposter {name} was caught", { name: impName });
      li.appendChild(el("span", "outcome", text));
    }
    list.appendChild(li);
  });
  if (!inPlan) {
    container.appendChild(el("p", "", t("You joined after the groups were made — ask the host to remake them.")));
    return;
  }
  container.appendChild(list);

  // The button joins this round's room once the host has opened it.
  const current = plan.rounds[plan.current];
  const myGroup = current && current.groups.find((g) => g.members.some((m) => m.id === me.id));
  const room = myGroup && myGroup.room;
  if (room && room.status === "playing") {
    const play = el("a", "xmas-btn xmas-play-btn", t("🎧 Join the game (room {code})", { code: room.code }));
    play.href = `/player/?name=${encodeURIComponent(me.name)}&code=${encodeURIComponent(room.code)}&from=christmas`;
    container.appendChild(play);
  } else if (myGroup && myGroup.result) {
    container.appendChild(el("p", "", t("This round is done. Wait for the next round.")));
  } else {
    container.appendChild(el("p", "", t("Waiting for the host to open your group's room…")));
  }
}

function renderGames() {
  const list = $("xmas-game-list");
  list.innerHTML = "";
  const entry = myEntry();
  games.forEach((g, i) => {
    const box = el("section", "xmas-game");
    const head = el("div", "xmas-game-head");
    head.append(el("span", "num", String(i + 1)), el("h3", "", gameName(g)));
    if (entry) head.appendChild(el("span", "my-pts", t("{n} pts", { n: entry.scores[g.id] || 0 })));
    box.appendChild(head);
    if (g.kind === "imposter") {
      box.appendChild(el("p", "", t("Everyone listens to the same song on earphones — except one imposter. Find them!")));
      renderSchedule(box);
    } else {
      box.appendChild(el("p", "", t("Played in person. The host adds the points here.")));
    }
    list.appendChild(box);
  });
}

function renderCountdown() {
  const node = $("xmas-countdown");
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let xmas = new Date(now.getFullYear(), 11, 25);
  if (today > xmas) xmas = new Date(now.getFullYear() + 1, 11, 25);
  const days = Math.round((xmas - today) / 86400000);
  if (days === 0) node.textContent = t("🎄 It's Christmas Day!");
  else if (days === 1) node.textContent = t("⏳ 1 day to Christmas");
  else node.textContent = t("⏳ {days} days to Christmas", { days });
}

function startSnow() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = $("snow");
  const count = window.innerWidth < 600 ? 25 : 45;
  for (let i = 0; i < count; i++) {
    const f = el("span", "flake", Math.random() < 0.7 ? "❄" : "•");
    f.style.left = Math.random() * 100 + "vw";
    f.style.fontSize = 8 + Math.random() * 14 + "px";
    f.style.animationDuration = 8 + Math.random() * 10 + "s";
    f.style.animationDelay = -Math.random() * 18 + "s";
    f.style.setProperty("--drift", (Math.random() * 80 - 40).toFixed(0) + "px");
    box.appendChild(f);
  }
}

function render() {
  renderMe();
  renderGames();
  renderLeaderboard();
  renderCountdown();
}

render();
startSnow();
window.addEventListener("i18n:change", render);
