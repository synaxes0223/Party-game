// admin.js
// Christmas admin: log in with the event password, then give or take points,
// rename or remove players, and reset the event.

const socket = io("/christmas");
const PASSWORD_KEY = "xmas-admin-password";
const QUICK_POINTS = [1, 5, 10];

let players = [];
let history = [];
let loggedIn = false;

const $ = (id) => document.getElementById(id);

function savedPassword() {
  try {
    return sessionStorage.getItem(PASSWORD_KEY);
  } catch (err) {
    return null;
  }
}

function login(password) {
  socket.emit("xmas:admin-login", { password });
}

// Log in again after every reconnect: admin rights belong to the socket.
socket.on("connect", () => {
  const pw = savedPassword();
  if (pw) login(pw);
});

$("admin-login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const pw = $("admin-password").value;
  try {
    sessionStorage.setItem(PASSWORD_KEY, pw);
  } catch (err) {
    // not remembered — a reload will ask again
  }
  login(pw);
});

socket.on("xmas:admin-ok", () => {
  loggedIn = true;
  $("admin-login").hidden = true;
  $("admin-main").hidden = false;
  $("admin-login-error").textContent = "";
});

socket.on("xmas:admin-login-failed", ({ error }) => {
  try {
    sessionStorage.removeItem(PASSWORD_KEY);
  } catch (err) {
    // ignore
  }
  $("admin-login-error").textContent = tr(error);
});

socket.on("xmas:admin-error", ({ error }) => {
  $("admin-error").textContent = tr(error);
});

socket.on("xmas:leaderboard", ({ players: list }) => {
  players = list;
  if (loggedIn) renderPlayers();
});

socket.on("xmas:history", ({ history: list }) => {
  history = list;
  renderHistory();
});

function givePoints(playerId, points) {
  $("admin-error").textContent = "";
  socket.emit("xmas:admin-add-points", { playerId, points, reason: $("admin-reason").value });
}

function makeBtn(label, className, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function renderPlayers() {
  const rows = $("admin-rows");
  rows.innerHTML = "";
  $("admin-count").textContent = players.length ? `(${players.length})` : "";
  $("admin-empty").hidden = players.length > 0;
  $("admin-table").hidden = players.length === 0;

  for (const p of players) {
    const tr_ = document.createElement("tr");

    const rank = document.createElement("td");
    rank.className = "col-rank";
    rank.textContent = p.rank;

    const name = document.createElement("td");
    name.className = "col-name";
    name.setAttribute("data-no-i18n", "");
    name.textContent = p.name;

    const score = document.createElement("td");
    score.className = "col-score";
    score.textContent = p.score;

    const pts = document.createElement("td");
    pts.className = "col-points";
    const controls = document.createElement("div");
    controls.className = "points-controls";
    for (const n of QUICK_POINTS) {
      const b = makeBtn(`+${n}`, "pt-btn", () => givePoints(p.id, n));
      b.setAttribute("aria-label", t("Give {n} points to {name}", { n, name: p.name }));
      controls.appendChild(b);
    }
    const minus = makeBtn("−1", "pt-btn minus", () => givePoints(p.id, -1));
    minus.setAttribute("aria-label", t("Take 1 point from {name}", { name: p.name }));
    controls.appendChild(minus);

    const custom = document.createElement("input");
    custom.type = "number";
    custom.step = "1";
    custom.className = "xmas-input pt-custom";
    custom.placeholder = t("± pts");
    custom.setAttribute("aria-label", t("Custom points for {name}", { name: p.name }));
    const apply = makeBtn(t("Give"), "pt-btn", () => {
      const n = Number(custom.value);
      if (!Number.isInteger(n) || n === 0) {
        $("admin-error").textContent = t("Points must be a whole number (not 0).");
        return;
      }
      givePoints(p.id, n);
      custom.value = "";
    });
    custom.addEventListener("keydown", (e) => {
      if (e.key === "Enter") apply.click();
    });
    controls.append(custom, apply);
    pts.appendChild(controls);

    const menu = document.createElement("td");
    menu.className = "col-menu";
    const menuBox = document.createElement("div");
    menuBox.className = "row-menu";
    menuBox.appendChild(
      makeBtn(t("Rename"), "link-btn", () => {
        const next = prompt(t("New name for {name}:", { name: p.name }), p.name);
        if (next && next.trim() && next.trim() !== p.name) {
          socket.emit("xmas:admin-rename", { playerId: p.id, name: next });
        }
      })
    );
    menuBox.appendChild(
      makeBtn(t("Merge…"), "link-btn", () => {
        const typed = prompt(
          t("{name} is someone who already joined on another phone or browser? Type their old name to move those points here:", { name: p.name })
        );
        if (!typed || !typed.trim()) return;
        const wanted = typed.trim().toLowerCase();
        const from = players.find((o) => o.id !== p.id && o.name.toLowerCase() === wanted);
        if (!from) {
          $("admin-error").textContent = t("No other player is called {name}.", { name: typed.trim() });
          return;
        }
        if (
          confirm(
            t("Move {old}'s {score} points onto {name}, rename them {old}, and remove the old entry?", {
              old: from.name,
              score: from.score,
              name: p.name,
            })
          )
        ) {
          $("admin-error").textContent = "";
          socket.emit("xmas:admin-merge", { fromId: from.id, intoId: p.id });
        }
      })
    );
    menuBox.appendChild(
      makeBtn(t("Remove"), "link-btn danger", () => {
        if (confirm(t("Remove {name} and their points?", { name: p.name }))) {
          socket.emit("xmas:admin-remove", { playerId: p.id });
        }
      })
    );
    menu.appendChild(menuBox);

    tr_.append(rank, name, score, pts, menu);
    rows.appendChild(tr_);
  }
}

function renderHistory() {
  const list = $("admin-history");
  list.innerHTML = "";
  $("admin-history-empty").hidden = history.length > 0;
  for (const h of history.slice(0, 100)) {
    const li = document.createElement("li");
    const time = document.createElement("span");
    time.className = "h-time";
    time.textContent = new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const pts = document.createElement("span");
    pts.className = `h-pts ${h.points > 0 ? "plus" : "minus"}`;
    pts.textContent = h.points > 0 ? `+${h.points}` : String(h.points);
    const what = document.createElement("span");
    what.className = "h-what";
    what.setAttribute("data-no-i18n", "");
    // Admin-typed reasons are shown as typed; only the server's own merge
    // note is translated.
    const reason = h.kind === "merge" ? t(h.reason) : h.reason;
    what.textContent = reason ? `${h.name} — ${reason}` : h.name;
    li.append(time, pts, what);
    list.appendChild(li);
  }
}

$("btn-reset-scores").addEventListener("click", () => {
  if (confirm(t("Set everyone's points back to 0? This also clears the history."))) {
    socket.emit("xmas:admin-reset-scores", {});
  }
});

$("btn-remove-all").addEventListener("click", () => {
  if (confirm(t("Remove ALL players and their points? They will need to join again."))) {
    socket.emit("xmas:admin-remove-all", {});
  }
});

window.addEventListener("i18n:change", () => {
  if (loggedIn) renderPlayers();
  renderHistory();
});
