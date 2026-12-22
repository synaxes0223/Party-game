// admin.js
// Christmas admin: log in with the event password, then run the scoreboards:
// an Overall tab with totals, one tab per game with +/- point buttons, and
// for Find the Imposter the 5-round group plan with result buttons.

const socket = io("/christmas");
const PASSWORD_KEY = "xmas-admin-password";
const TAB_KEY = "xmas-admin-tab";
const QUICK_POINTS = [1, 5, 10];
// Keep in step with IMPOSTER_WIN_POINTS / CREW_WIN_POINTS in christmas/eventStore.js.
const IMPOSTER_WIN_POINTS = 3;
const CREW_WIN_POINTS = 1;

let players = [];
let games = [];
let plan = null;
let history = [];
let votes = [];
let scoresVisible = false; // whether guests' phones show points and ranks // all votes, newest first (results only once revealed)
let loggedIn = false;
let activeTab = readTab();
let viewedRound = null; // round shown in the plan panel; null = follow current
// Host screens opened for groups: key "planId-round-group" -> { iframe, round, group }.
const hostFrames = new Map();
let activeHostKey = null;

const $ = (id) => document.getElementById(id);

function readTab() {
  try {
    return sessionStorage.getItem(TAB_KEY) || "overall";
  } catch (err) {
    return "overall";
  }
}

function savedPassword() {
  try {
    return sessionStorage.getItem(PASSWORD_KEY);
  } catch (err) {
    return null;
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, onClick) {
  const b = el("button", className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function gameName(g) {
  return tr(g.name);
}

function showError(msg) {
  $("admin-error").textContent = msg || "";
}

// ---- login ----------------------------------------------------------------
function login(password) {
  socket.emit("xmas:admin-login", { password });
}

// Admin rights belong to the socket, so log in again after every reconnect.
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
  if (!joinInfo) loadJoinInfo();
  $("admin-login").hidden = true;
  $("admin-main").hidden = false;
  $("admin-login-error").textContent = "";
  render();
});

socket.on("xmas:admin-login-failed", ({ error }) => {
  try {
    sessionStorage.removeItem(PASSWORD_KEY);
  } catch (err) {
    // ignore
  }
  $("admin-login-error").textContent = tr(error);
});

socket.on("xmas:admin-error", ({ error }) => showError(tr(error)));

socket.on("xmas:state", (state) => {
  // The first state after login is the guest view, which leaves scores out.
  players = state.players.map((p) => ({ scores: {}, total: 0, ...p }));
  games = state.games;
  plan = state.plan;
  scoresVisible = state.scoresVisible === true;
  if (loggedIn) render();
});

socket.on("xmas:votes", ({ votes: list }) => {
  votes = list || [];
  if (loggedIn && activeTab === "vote") renderVotes();
});

socket.on("xmas:history", ({ history: list }) => {
  history = list;
  renderHistory();
});

function emit(event, payload) {
  showError("");
  socket.emit(event, payload);
}

// ---- tabs -----------------------------------------------------------------
function renderTabs() {
  const nav = $("admin-tabs");
  nav.innerHTML = "";
  const tabs = [{ id: "overall", label: t("Overall") }]
    .concat(games.map((g, i) => ({ id: g.id, label: `${i + 1}. ${gameName(g)}` })))
    .concat([{ id: "vote", label: t("Vote") }]);
  if (!tabs.some((tab) => tab.id === activeTab)) activeTab = "overall";
  for (const tab of tabs) {
    const b = button(tab.label, "admin-tab", () => {
      activeTab = tab.id;
      try {
        sessionStorage.setItem(TAB_KEY, activeTab);
      } catch (err) {
        // ignore
      }
      render();
    });
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(tab.id === activeTab));
    b.setAttribute("data-no-i18n", "");
    nav.appendChild(b);
  }
}

// ---- overall --------------------------------------------------------------
function renderOverall() {
  $("scores-visibility").classList.toggle("shown", scoresVisible);
  $("scores-visibility-status").textContent = scoresVisible
    ? t("Guests can see their points and ranks.")
    : t("Points and ranks are hidden on guests' phones (only you can see them).");
  $("btn-scores-visibility").textContent = scoresVisible ? t("Hide again") : t("Reveal to everyone");
  $("admin-count").textContent = players.length ? `(${players.length})` : "";
  $("admin-empty").hidden = players.length > 0;
  $("overall-table").hidden = players.length === 0;

  const head = $("overall-head");
  head.innerHTML = "";
  head.append(el("th", "", "#"), el("th", "", t("Name")), el("th", "", t("Phone")));
  games.forEach((g, i) => {
    const th = el("th", "num", `${i + 1}. ${gameName(g)}`);
    th.setAttribute("data-no-i18n", "");
    head.appendChild(th);
  });
  head.append(el("th", "num", t("Total")), el("th", "", ""));
  for (const th of head.children) th.setAttribute("scope", "col");

  const rows = $("overall-rows");
  rows.innerHTML = "";
  for (const p of players) {
    const row = el("tr");
    const name = el("td", "col-name", p.name);
    name.setAttribute("data-no-i18n", "");
    const phone = el("td");
    phone.appendChild(
      p.hasPhone
        ? el("span", "phone-badge on", t("Joined"))
        : el("span", "phone-badge off", t("Name only"))
    );
    row.append(el("td", "col-rank", String(p.rank)), name, phone);
    for (const g of games) row.appendChild(el("td", "num", String(p.scores[g.id] || 0)));
    row.appendChild(el("td", "col-total", String(p.total)));

    const menu = el("td", "col-menu");
    const box = el("div", "row-menu");
    box.append(
      button(t("Rename"), "link-btn", () => {
        const next = prompt(t("New name for {name}:", { name: p.name }), p.name);
        if (next && next.trim() && next.trim() !== p.name) {
          emit("xmas:admin-rename", { playerId: p.id, name: next });
        }
      }),
      ...(p.hasPhone
        ? [
            button(t("Unlink phone"), "link-btn", () => {
              if (confirm(t("Unlink {name}'s phone? Points stay; they (or someone else) can join with this name again.", { name: p.name }))) {
                emit("xmas:admin-unlink-phone", { playerId: p.id });
              }
            }),
          ]
        : []),
      // Same guest, two entries (joined again from another browser/phone
      // under a new name): move the old entry's points and name onto this one.
      button(t("Merge…"), "link-btn", () => {
        const typed = prompt(
          t("{name} is someone who already joined on another phone or browser? Type their old name to move those points here:", { name: p.name })
        );
        if (!typed || !typed.trim()) return;
        const wanted = typed.trim().toLowerCase();
        const from = players.find((o) => o.id !== p.id && o.name.toLowerCase() === wanted);
        if (!from) {
          showError(t("No other player is called {name}.", { name: typed.trim() }));
          return;
        }
        if (confirm(t("Move {old}'s {score} points onto {name}, rename them {old}, and remove the old entry?", { old: from.name, score: from.total, name: p.name }))) {
          showError("");
          emit("xmas:admin-merge", { fromId: from.id, intoId: p.id });
        }
      }),
      button(t("Remove"), "link-btn danger", () => {
        if (confirm(t("Remove {name} and their points?", { name: p.name }))) {
          emit("xmas:admin-remove", { playerId: p.id });
        }
      })
    );
    menu.appendChild(box);
    row.appendChild(menu);
    rows.appendChild(row);
  }
}

// ---- one game's scoreboard -----------------------------------------------
function givePoints(playerId, gameId, points) {
  emit("xmas:admin-add-points", { playerId, gameId, points, reason: $("admin-reason").value });
}

function renderGame(game) {
  const index = games.indexOf(game);
  $("game-title").textContent = `${index + 1}. ${gameName(game)}`;

  // Highest in this game first, so the panel reads like that game's scoreboard.
  const sorted = players.slice().sort((a, b) => (b.scores[game.id] || 0) - (a.scores[game.id] || 0));
  const rows = $("game-rows");
  rows.innerHTML = "";
  let rank = 0;
  sorted.forEach((p, i) => {
    const pts = p.scores[game.id] || 0;
    if (i === 0 || pts !== (sorted[i - 1].scores[game.id] || 0)) rank = i + 1;
    const row = el("tr");
    const name = el("td", "col-name", p.name);
    name.setAttribute("data-no-i18n", "");
    row.append(el("td", "col-rank", String(rank)), name, el("td", "col-score", String(pts)));

    const cell = el("td", "col-points");
    const controls = el("div", "points-controls");
    for (const n of QUICK_POINTS) {
      const b = button(`+${n}`, "pt-btn", () => givePoints(p.id, game.id, n));
      b.setAttribute("aria-label", t("Give {n} points to {name}", { n, name: p.name }));
      controls.appendChild(b);
    }
    const minus = button("−1", "pt-btn minus", () => givePoints(p.id, game.id, -1));
    minus.setAttribute("aria-label", t("Take 1 point from {name}", { name: p.name }));
    controls.appendChild(minus);

    const custom = el("input", "xmas-input pt-custom");
    custom.type = "number";
    custom.step = "1";
    custom.placeholder = t("± pts");
    custom.setAttribute("aria-label", t("Custom points for {name}", { name: p.name }));
    const apply = button(t("Give"), "pt-btn", () => {
      const n = Number(custom.value);
      if (!Number.isInteger(n) || n === 0) {
        showError(t("Points must be a whole number (not 0)."));
        return;
      }
      givePoints(p.id, game.id, n);
      custom.value = "";
    });
    custom.addEventListener("keydown", (e) => {
      if (e.key === "Enter") apply.click();
    });
    controls.append(custom, apply);
    cell.appendChild(controls);
    row.appendChild(cell);
    rows.appendChild(row);
  });
}

$("btn-rename-game").addEventListener("click", () => {
  const game = games.find((g) => g.id === activeTab);
  if (!game) return;
  const next = prompt(t("New name for this game:"), gameName(game));
  if (next && next.trim()) emit("xmas:admin-rename-game", { gameId: game.id, name: next });
});

// ---- Find the Imposter groups --------------------------------------------
function memberName(m) {
  return m.name || t("(removed)");
}

function renderPlan() {
  $("plan-points-rule").textContent = t(
    "Points: if the group catches the imposter, everyone else in the group gets +{crew}. If the imposter wins, the imposter gets +{imp}.",
    { crew: CREW_WIN_POINTS, imp: IMPOSTER_WIN_POINTS }
  );
  $("btn-generate-plan").textContent = plan ? t("Spin again") : t("Spin the wheel");
  $("btn-replay-roll").hidden = !plan;
  renderRollPicker();
  $("plan-empty").hidden = Boolean(plan);
  const noPhone = players.filter((p) => !p.hasPhone).map((p) => p.name);
  $("plan-no-phone").hidden = noPhone.length === 0;
  $("plan-no-phone").textContent = t("Not joined on a phone yet (needed for this game): {names}", { names: noPhone.join(", ") });
  const tabs = $("plan-rounds");
  const box = $("plan-groups");
  tabs.innerHTML = "";
  box.innerHTML = "";
  if (!plan) return;

  const shown = viewedRound === null ? plan.current : Math.min(viewedRound, plan.rounds.length - 1);
  plan.rounds.forEach((round, r) => {
    const done = round.groups.filter((g) => g.result).length;
    const label = `${t("Round {n}", { n: r + 1 })} ${done === round.groups.length ? "✓" : `${done}/${round.groups.length}`}`;
    const b = button("", "plan-round-tab", () => {
      viewedRound = r;
      renderPlan();
    });
    b.textContent = label;
    if (r === plan.current) b.prepend(el("span", "dot", "● "));
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(r === shown));
    b.setAttribute("data-no-i18n", "");
    tabs.appendChild(b);
  });

  const currentRow = el("div", "plan-current-row");
  if (shown === plan.current) {
    currentRow.appendChild(el("span", "", t("● This is the current round — players see it highlighted.")));
  } else {
    currentRow.appendChild(
      button(t("Make round {n} the current round", { n: shown + 1 }), "xmas-btn", () => {
        viewedRound = null;
        emit("xmas:admin-set-round", { round: shown });
      })
    );
  }
  box.appendChild(currentRow);

  const grid = el("div", "plan-groups-grid");
  plan.rounds[shown].groups.forEach((group, gi) => {
    const card = el("div", "plan-group");
    card.appendChild(el("h3", "", t("Group {g}", { g: String.fromCharCode(65 + gi) })));
    const list = el("ul");
    list.setAttribute("data-no-i18n", "");
    for (const m of group.members) list.appendChild(el("li", m.name ? "" : "removed", memberName(m)));
    card.appendChild(list);

    if (group.room) {
      const status = {
        playing: t("playing"),
        finished: t("finished — points saved"),
        unmatched: t("finished — record by hand"),
      }[group.room.status] || "";
      const line = el("p", "room-line");
      line.append(document.createTextNode(t("Room") + " "), el("strong", "", group.room.code), document.createTextNode(` · ${status}`));
      card.appendChild(line);
    }
    const key = hostKey(shown, gi);
    card.appendChild(
      button(hostFrames.has(key) ? t("Show host screen") : t("Host this group"), "xmas-btn host-btn", () =>
        openHost(shown, gi)
      )
    );

    const select = el("select", "xmas-input");
    select.setAttribute("aria-label", t("Who was the imposter in group {g}?", { g: String.fromCharCode(65 + gi) }));
    select.appendChild(new Option(t("Who was the imposter?"), ""));
    for (const m of group.members) {
      if (m.name) select.appendChild(new Option(m.name, m.id));
    }
    if (group.result) select.value = group.result.imposterId;
    card.appendChild(select);

    const record = (winner) => {
      if (!select.value) {
        showError(t("Pick the imposter first."));
        select.focus();
        return;
      }
      emit("xmas:admin-record-result", { round: shown, group: gi, imposterId: select.value, winner });
    };
    const buttons = el("div", "result-buttons");
    buttons.append(
      button(t("Group won"), "pt-btn", () => record("crew")),
      button(t("Imposter won"), "pt-btn minus", () => record("imposter"))
    );
    card.appendChild(buttons);

    if (group.result) {
      const imp = group.members.find((m) => m.id === group.result.imposterId);
      const text = group.result.winner === "imposter"
        ? t("Saved: imposter {name} won (+{n})", { name: imp ? memberName(imp) : "?", n: IMPOSTER_WIN_POINTS })
        : t("Saved: imposter {name} was caught (others +{n})", { name: imp ? memberName(imp) : "?", n: CREW_WIN_POINTS });
      const result = el("p", "result", text);
      result.appendChild(document.createTextNode(" "));
      result.appendChild(
        button(t("Undo"), "link-btn", () => {
          emit("xmas:admin-record-result", { round: shown, group: gi, imposterId: null, winner: null });
        })
      );
      card.appendChild(result);
    }
    grid.appendChild(card);
  });
  box.appendChild(grid);
  box.appendChild(renderPlayerSchedule());
}

// One row per planned player: their group in each round, how many games
// they play, and how many of the others they share a group with at least once.
function renderPlayerSchedule() {
  const wrap = el("div", "schedule");
  wrap.appendChild(el("h3", "", t("Who plays when")));
  const rows = new Map(); // id -> { name, groups: [letter|null per round], met: Set }
  plan.rounds.forEach((round, r) => {
    round.groups.forEach((group, gi) => {
      for (const m of group.members) {
        if (!rows.has(m.id)) rows.set(m.id, { name: memberName(m), groups: plan.rounds.map(() => null), met: new Set() });
        const row = rows.get(m.id);
        row.groups[r] = String.fromCharCode(65 + gi);
        for (const other of group.members) if (other.id !== m.id) row.met.add(other.id);
      }
    });
  });
  const others = rows.size - 1;
  const table = el("table", "schedule-table");
  const head = el("tr");
  head.appendChild(el("th", "", t("Player")));
  plan.rounds.forEach((_, r) => {
    const th = el("th", r === plan.current ? "current" : "", t("Round {n}", { n: r + 1 }));
    head.appendChild(th);
  });
  head.appendChild(el("th", "", t("Games")));
  head.appendChild(el("th", "", t("Played with")));
  const thead = el("thead");
  thead.appendChild(head);
  table.appendChild(thead);
  const body = el("tbody");
  const sorted = [...rows.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  for (const row of sorted) {
    const tr = el("tr");
    tr.appendChild(el("td", "name", row.name));
    row.groups.forEach((g, r) => {
      const td = el("td", `grp${g ? ` grp-${g}` : " none"}${r === plan.current ? " current" : ""}`, g ? t("Group {g}", { g }) : "—");
      tr.appendChild(td);
    });
    const games = row.groups.filter(Boolean).length;
    tr.appendChild(el("td", `count${games === plan.rounds.length ? " ok" : " short"}`, `${games}/${plan.rounds.length}`));
    tr.appendChild(el("td", `count${row.met.size === others ? " ok" : ""}`, `${row.met.size}/${others}`));
    body.appendChild(tr);
  }
  table.appendChild(body);
  const scroller = el("div", "schedule-scroll");
  scroller.setAttribute("data-no-i18n", "");
  scroller.appendChild(table);
  wrap.appendChild(scroller);
  const everyoneFull = sorted.every((row) => row.groups.every(Boolean));
  wrap.appendChild(
    el(
      "p",
      `hint schedule-summary${everyoneFull ? " ok" : ""}`,
      everyoneFull
        ? t("All {n} players play all {r} rounds.", { n: rows.size, r: plan.rounds.length })
        : t("Not everyone plays every round — check the Games column.")
    )
  );
  return wrap;
}

$("btn-generate-plan").addEventListener("click", () => {
  const ids = rollPickedIds();
  if (ids.length < 3) {
    showError(t("Need at least 3 players to make groups."));
    return;
  }
  if (plan && !confirm(t("Make new groups for everyone? Points already given stay, but saved results on the old groups are no longer shown."))) {
    return;
  }
  viewedRound = null;
  rollSound.unlock();
  emit("xmas:admin-generate-plan", { playerIds: ids });
});

// ---- Group roulette ---------------------------------------------------------
// The admin picks who plays; the server makes the mixed 5-round plan, and the
// wheel then "draws" it name by name on a full-screen view for the room.

const ROLL_EXCLUDED_KEY = "xmas-roll-excluded";
const WHEEL_COLORS = ["#cf2238", "#ffc72e", "#0b6b45", "#ffe3ea"]; // red and green carry white text

// Unticked players (so someone who joins later is ticked by default).
const rollExcluded = new Set(readRollExcluded());

function readRollExcluded() {
  try {
    return JSON.parse(sessionStorage.getItem(ROLL_EXCLUDED_KEY) || "[]");
  } catch (err) {
    return [];
  }
}

function saveRollExcluded() {
  try {
    sessionStorage.setItem(ROLL_EXCLUDED_KEY, JSON.stringify([...rollExcluded]));
  } catch (err) {
    // not remembered across reloads
  }
}

function rollPickedIds() {
  return players.filter((p) => !rollExcluded.has(p.id)).map((p) => p.id);
}

// Keep in step with groupSizes() in christmas/groupPlanner.js.
function previewGroupSizes(n) {
  if (n <= 0) return [];
  if (n < 6) return [n];
  const count = Math.max(1, Math.round(n / 4));
  return Array.from({ length: count }, (_, i) => Math.floor(n / count) + (i < n % count ? 1 : 0));
}

function renderRollPicker() {
  const box = $("roll-players");
  box.innerHTML = "";
  const sorted = players.slice().sort((a, b) => a.joinedAt - b.joinedAt);
  for (const p of sorted) {
    const label = el("label", "roll-chip");
    const box2 = el("input");
    box2.type = "checkbox";
    box2.checked = !rollExcluded.has(p.id);
    box2.addEventListener("change", () => {
      if (box2.checked) rollExcluded.delete(p.id);
      else rollExcluded.add(p.id);
      saveRollExcluded();
      renderRollPicker();
    });
    label.append(box2, document.createTextNode(` ${p.name}${p.hasPhone ? "" : ""}`));
    if (!box2.checked) label.classList.add("off");
    box.appendChild(label);
  }
  const n = rollPickedIds().length;
  const sizes = previewGroupSizes(n);
  $("roll-count").textContent = t("{n} picked · {groups} each round · everyone plays 5 rounds", {
    n,
    groups: sizes.length ? sizes.join("+") : "—",
  });
  const warning = $("roll-warning");
  warning.hidden = n < 3 || n % 4 === 0;
  warning.textContent = n < 3
    ? ""
    : t("For groups of exactly 4, pick 4, 8, 12… players. With {n} the groups will be {groups}.", { n, groups: sizes.join("+") });
}

$("btn-roll-all").addEventListener("click", () => {
  rollExcluded.clear();
  saveRollExcluded();
  renderRollPicker();
});
$("btn-roll-none").addEventListener("click", () => {
  for (const p of players) rollExcluded.add(p.id);
  saveRollExcluded();
  renderRollPicker();
});

// A soft tick each time a slice passes the pointer, and a chime on a pick.
// Browsers only allow sound after a click, so unlock() runs on the Spin click.
const rollSound = (() => {
  let ctx = null;
  let on = true;
  function unlock() {
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === "suspended") ctx.resume();
    } catch (err) {
      ctx = null;
    }
  }
  function beep(freq, length, volume) {
    if (!on || !ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    osc.type = "triangle";
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + length);
  }
  return {
    unlock,
    tick: () => beep(1400, 0.04, 0.08),
    chime: () => {
      beep(880, 0.25, 0.15);
      setTimeout(() => beep(1320, 0.35, 0.12), 110);
    },
    // A snare-like roll that swells over `ms`.
    drumroll: (ms) => {
      if (!on || !ctx) return;
      const length = Math.floor(ctx.sampleRate * 0.05);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const hits = Math.floor(ms / 55);
      for (let i = 0; i < hits; i++) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = 0.05 + 0.3 * (i / hits);
        src.connect(gain).connect(ctx.destination);
        src.start(ctx.currentTime + (i * ms) / hits / 1000);
      }
    },
    fanfare: () => {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
        setTimeout(() => beep(f, i === 5 ? 0.9 : 0.22, 0.18), [0, 140, 280, 420, 620, 760][i])
      );
    },
    toggle: () => (on = !on),
    get on() {
      return on;
    },
  };
})();

function showSoundState(id) {
  const b = $(id);
  b.dataset.ico = rollSound.on ? "volume-2" : "volume-x";
  b.textContent = rollSound.on ? t("Sound on") : t("Sound off");
  b.setAttribute("aria-pressed", String(rollSound.on));
}

const wheel = {
  names: [], // [{ id, name }]
  angle: 0, // canvas radians; slice i starts at angle + i * slice
  highlight: -1,
};

function drawWheel() {
  const canvas = $("roll-wheel");
  const g = canvas.getContext("2d");
  const size = canvas.width;
  const r = size / 2 - 8;
  g.clearRect(0, 0, size, size);
  g.save();
  g.translate(size / 2, size / 2);
  const n = wheel.names.length;
  if (n === 0) {
    g.restore();
    return;
  }
  const slice = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const start = wheel.angle + i * slice;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, r, start, start + slice);
    g.closePath();
    const colour = i === wheel.highlight ? "#0c3325" : WHEEL_COLORS[(n % WHEEL_COLORS.length === 1 && i === n - 1 ? i + 1 : i) % WHEEL_COLORS.length];
    g.fillStyle = colour;
    g.fill();
    g.strokeStyle = "#ffffff";
    g.lineWidth = 4;
    g.stroke();
    g.save();
    g.rotate(start + slice / 2);
    g.textAlign = "right";
    g.textBaseline = "middle";
    g.fillStyle = ["#ffc72e", "#ffe3ea"].includes(colour) ? "#0c3325" : "#fff";
    const fontSize = Math.max(16, Math.min(40, (r * slice) / 2.2));
    g.font = `700 ${fontSize}px Rubik, "PingFang SC", "Microsoft YaHei", sans-serif`;
    let label = wheel.names[i].name || "?";
    while (label.length > 1 && g.measureText(label).width > r * 0.72) label = label.slice(0, -1);
    if (label !== (wheel.names[i].name || "?")) label += "…";
    g.fillText(label, r - 18, 0);
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, r * 0.14, 0, Math.PI * 2);
  g.fillStyle = "#ffffff";
  g.fill();
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = r * (i % 2 ? 0.045 : 0.1);
    g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  g.closePath();
  g.fillStyle = "#cf2238";
  g.fill();
  g.restore();
}

const POINTER = -Math.PI / 2; // the ▼ sits at the top
const SKIPPED = new Error("skipped");
let rollRun = null; // { skipped } for the animation in progress

function checkSkip(run) {
  if (run.skipped || rollRun !== run) throw SKIPPED;
}

function rollSleep(run, ms) {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const step = () => {
      if (run.skipped || rollRun !== run) return reject(SKIPPED);
      if (performance.now() - started >= ms) return resolve();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// Spin so that slice `index` stops under the pointer.
function spinTo(run, index, duration) {
  const n = wheel.names.length;
  const slice = (Math.PI * 2) / n;
  const jitter = (Math.random() - 0.5) * slice * 0.6;
  const target = POINTER - (index + 0.5) * slice + jitter;
  const twoPi = Math.PI * 2;
  let delta = (((target - wheel.angle) % twoPi) + twoPi) % twoPi;
  delta += twoPi * (duration > 2000 ? 5 : 3);
  const from = wheel.angle;
  const started = performance.now();
  const sliceAt = (a) => Math.floor((((POINTER - a) % twoPi) + twoPi) % twoPi / slice);
  let lastSlice = sliceAt(from);
  return new Promise((resolve, reject) => {
    const step = (now) => {
      if (run.skipped || rollRun !== run) return reject(SKIPPED);
      const p = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      wheel.angle = from + delta * eased;
      const s = sliceAt(wheel.angle);
      if (s !== lastSlice) {
        lastSlice = s;
        rollSound.tick();
      }
      drawWheel();
      if (p < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

function groupLetter(gi) {
  return String.fromCharCode(65 + gi);
}

// filled: per group, how many members are shown so far.
function renderRollGroups(round, filled, justAdded) {
  const box = $("roll-groups");
  box.innerHTML = "";
  round.groups.forEach((group, gi) => {
    const card = el("div", "roll-group");
    card.style.borderTopColor = WHEEL_COLORS[gi % WHEEL_COLORS.length];
    card.appendChild(el("h3", "", t("Group {g}", { g: groupLetter(gi) })));
    const list = el("ol");
    group.members.forEach((m, mi) => {
      const shown = mi < filled[gi];
      const li = el("li", shown ? "" : "empty", shown ? memberName(m) : "？");
      if (justAdded && justAdded[0] === gi && justAdded[1] === mi) li.classList.add("pop");
      list.appendChild(li);
    });
    card.appendChild(list);
    box.appendChild(card);
  });
}

function renderRollHistory(rolled, upTo) {
  const box = $("roll-history");
  box.innerHTML = "";
  for (let r = 0; r < upTo; r++) {
    const row = el("div", "roll-history-row");
    row.appendChild(el("strong", "", t("Round {n}", { n: r + 1 })));
    for (const [gi, group] of rolled.rounds[r].groups.entries()) {
      row.appendChild(el("span", "", `${groupLetter(gi)}: ${group.members.map(memberName).join("、")}`));
    }
    box.appendChild(row);
  }
}

function setRollTitle(text) {
  $("roll-title").textContent = text;
}

function showRollDone(rolled) {
  wheel.highlight = -1;
  // The finished view is the whole table of rounds, large enough for a TV.
  $("roll-groups").innerHTML = "";
  renderRollHistory(rolled, rolled.rounds.length);
  $("roll-history").classList.add("done");
  const n = new Set(rolled.rounds[0].groups.flatMap((g) => g.members.map((m) => m.id))).size;
  setRollTitle(t("All {r} rounds drawn! {n} players, everyone plays {r} times.", { r: rolled.rounds.length, n }));
  $("roll-picked").textContent = "";
  $("btn-roll-skip").hidden = true;
}

async function playRoll(rolled) {
  const run = { skipped: false };
  rollRun = run;
  $("btn-roll-skip").hidden = false;
  $("roll-history").innerHTML = "";
  $("roll-history").classList.remove("done");
  const fast = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  try {
    for (let r = 0; r < rolled.rounds.length; r++) {
      const round = rolled.rounds[r];
      setRollTitle(t("Round {n} of {total}", { n: r + 1, total: rolled.rounds.length }));
      const everyone = round.groups.flatMap((g) => g.members);
      // Start each round from the same order so the wheel looks familiar.
      wheel.names = everyone.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
      wheel.highlight = -1;
      drawWheel();
      const filled = round.groups.map(() => 0);
      renderRollGroups(round, filled);
      renderRollHistory(rolled, r);
      $("roll-picked").textContent = "";
      await rollSleep(run, fast ? 200 : 700);
      // Spin for every group but the last; whoever is left forms the last one.
      for (let gi = 0; gi < round.groups.length - 1 || (round.groups.length === 1 && gi === 0); gi++) {
        for (let mi = 0; mi < round.groups[gi].members.length; mi++) {
          const m = round.groups[gi].members[mi];
          const index = wheel.names.findIndex((w) => w.id === m.id);
          const firstSpin = r === 0 && gi === 0 && mi === 0;
          await spinTo(run, index, fast ? 300 : firstSpin ? 3200 : 1700);
          wheel.highlight = index;
          drawWheel();
          rollSound.chime();
          $("roll-picked").textContent = t("{name} → Group {g}", { name: memberName(m), g: groupLetter(gi) });
          filled[gi] = mi + 1;
          renderRollGroups(round, filled, [gi, mi]);
          await rollSleep(run, fast ? 150 : 650);
          wheel.names.splice(index, 1);
          wheel.highlight = -1;
          drawWheel();
          checkSkip(run);
        }
        if (round.groups.length === 1) break;
      }
      if (round.groups.length > 1) {
        const lastGi = round.groups.length - 1;
        filled[lastGi] = round.groups[lastGi].members.length;
        renderRollGroups(round, filled);
        $("roll-picked").textContent = t("The rest → Group {g}", { g: groupLetter(lastGi) });
        rollSound.chime();
        wheel.names = [];
        drawWheel();
      }
      await rollSleep(run, fast ? 300 : 1600);
    }
    if (rollRun === run) showRollDone(rolled);
  } catch (err) {
    if (err !== SKIPPED) throw err;
    if (rollRun === run) showRollDone(rolled);
  }
}

function openRoll(rolled) {
  $("roll-overlay").hidden = false;
  showSoundState("btn-roll-sound");
  $("btn-roll-skip").focus();
  if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
  playRoll(rolled);
}

function closeRoll() {
  rollRun = null;
  $("roll-overlay").hidden = true;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  $("btn-generate-plan").focus();
}

socket.on("xmas:admin-plan-rolled", ({ plan: rolled }) => {
  if (rolled && rolled.rounds && rolled.rounds.length) openRoll(rolled);
});

$("btn-replay-roll").addEventListener("click", () => {
  if (!plan) return;
  rollSound.unlock();
  openRoll(plan);
});
$("btn-roll-skip").addEventListener("click", () => {
  if (rollRun) rollRun.skipped = true;
});
$("btn-roll-close").addEventListener("click", closeRoll);
$("btn-roll-sound").addEventListener("click", () => {
  rollSound.toggle();
  rollSound.unlock();
  showSoundState("btn-roll-sound");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("roll-overlay").hidden) closeRoll();
});

// ---- embedded host screens -----------------------------------------------
function hostKey(round, group) {
  return `${plan ? plan.id : 0}-${round}-${group}`;
}

function hostLabel(round, group) {
  return t("Round {n} · Group {g}", { n: round + 1, g: String.fromCharCode(65 + group) });
}

// Each group's host screen is the normal /host/ page in Christmas mode, with
// its own seat so several can run side by side in this one browser.
function openHost(round, group) {
  const key = hostKey(round, group);
  if (!hostFrames.has(key)) {
    const iframe = document.createElement("iframe");
    const params = new URLSearchParams({
      xmas: `${round}-${group}`,
      plan: String(plan.id),
      seat: `xmas-${key}`,
    });
    iframe.src = `/host/?${params}`;
    iframe.title = hostLabel(round, group);
    iframe.allow = "autoplay";
    $("host-frames").appendChild(iframe);
    hostFrames.set(key, { iframe, round, group });
  }
  activeHostKey = key;
  render();
  $("host-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeHost(key) {
  const entry = hostFrames.get(key);
  if (!entry) return;
  entry.iframe.remove();
  hostFrames.delete(key);
  if (activeHostKey === key) activeHostKey = hostFrames.keys().next().value || null;
  render();
}

function renderHostPanel(visible) {
  // Frames from an older plan belong to groups that no longer exist.
  for (const [key, entry] of Array.from(hostFrames)) {
    if (!plan || !key.startsWith(`${plan.id}-`)) {
      entry.iframe.remove();
      hostFrames.delete(key);
    }
  }
  if (activeHostKey && !hostFrames.has(activeHostKey)) activeHostKey = hostFrames.keys().next().value || null;
  $("host-panel").hidden = !visible || hostFrames.size === 0;
  const tabs = $("host-tabs");
  tabs.innerHTML = "";
  for (const [key, entry] of hostFrames) {
    const tab = button(hostLabel(entry.round, entry.group), "plan-round-tab", () => {
      activeHostKey = key;
      render();
    });
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(key === activeHostKey));
    tab.setAttribute("data-no-i18n", "");
    const close = el("button", "host-tab-close");
    close.type = "button";
    close.dataset.ico = "x";
    close.setAttribute("aria-label", `${t("Close")}: ${hostLabel(entry.round, entry.group)}`);
    close.addEventListener("click", () => {
      if (confirm(t("Close this host screen? The game room stays open; you can open it again."))) closeHost(key);
    });
    const pair = el("span", "host-tab");
    pair.setAttribute("role", "presentation");
    pair.append(tab, close);
    tabs.appendChild(pair);
    entry.iframe.hidden = key !== activeHostKey;
  }
}

// ---- joining: QR code and typed-in names ---------------------------------
let joinInfo = null;

async function loadJoinInfo() {
  try {
    const res = await fetch("/api/christmas-join-info");
    joinInfo = await res.json();
  } catch (err) {
    joinInfo = null;
  }
  renderJoinInfo();
}

function renderJoinInfo() {
  const url = (joinInfo && joinInfo.primaryUrl) || `${location.origin}/christmas/`;
  for (const id of ["join-qr", "qr-overlay-code"]) {
    $(id).innerHTML = joinInfo && joinInfo.qrSvg ? joinInfo.qrSvg : "";
    // The server's SVG has a fixed size and no viewBox; give it one so it
    // scales up for the full-screen view.
    const svg = $(id).querySelector("svg");
    if (svg && !svg.getAttribute("viewBox")) {
      const w = svg.getAttribute("width") || "240";
      const h = svg.getAttribute("height") || "240";
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.removeAttribute("width");
      svg.removeAttribute("height");
    }
  }
  $("join-url").textContent = url;
  $("qr-overlay-url").textContent = url;
  const others = joinInfo && joinInfo.urls ? joinInfo.urls.slice(1) : [];
  $("join-url-others").textContent = others.length
    ? t("If the QR doesn't open, try: {urls}", { urls: others.join("  ·  ") })
    : joinInfo && joinInfo.qrSvg
      ? ""
      : t("No network address found — connect this computer to Wi-Fi or a hotspot, then reload.");
}

function renderOverlayList() {
  const list = $("qr-overlay-list");
  list.innerHTML = "";
  const joined = players.filter((p) => p.hasPhone).length;
  $("qr-overlay-count").textContent = `${joined}/${players.length}`;
  const sorted = players.slice().sort((a, b) => Number(b.hasPhone) - Number(a.hasPhone) || a.joinedAt - b.joinedAt);
  for (const p of sorted) {
    const li = el("li", p.hasPhone ? "" : "off", p.name);
    li.dataset.ico = p.hasPhone ? "smartphone" : "clock";
    list.appendChild(li);
  }
}

$("btn-show-qr").addEventListener("click", () => {
  renderOverlayList();
  $("qr-overlay").hidden = false;
  $("btn-close-qr").focus();
  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
});

function closeOverlay() {
  $("qr-overlay").hidden = true;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  $("btn-show-qr").focus();
}
$("btn-close-qr").addEventListener("click", closeOverlay);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("qr-overlay").hidden) closeOverlay();
});

$("add-players-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const names = $("add-players-input").value;
  if (!names.trim()) return;
  emit("xmas:admin-add-players", { names });
});

socket.on("xmas:admin-players-added", ({ added, skipped }) => {
  $("add-players-input").value = "";
  let msg = t("Added {n}.", { n: added });
  if (skipped.length) msg += " " + t("Already in the list: {names}", { names: skipped.join(", ") });
  $("add-players-status").textContent = msg;
});

// ---- Find the Imposter song library ---------------------------------------
// Song names are hidden unless the admin chooses to show them: the admin is
// usually a player too and shouldn't spot which song is which.
const SHOW_NAMES_KEY = "xmas-show-song-names";
let songList = [];
let showSongNames = (() => {
  try {
    return sessionStorage.getItem(SHOW_NAMES_KEY) === "1";
  } catch (err) {
    return false;
  }
})();

let folderList = []; // songs in the server's music folder (read-only here)

socket.on("xmas:songs", ({ songs, folder }) => {
  songList = songs || [];
  folderList = (folder || []).map((x) => ({ ...x, category: x.category || "Uncategorized", fromFolder: true }));
  renderSongs();
});

$("btn-refresh-songs").addEventListener("click", () => socket.emit("xmas:admin-refresh-songs"));

function songSourceType() {
  return document.querySelector('input[name="song-type"]:checked').value;
}

document.querySelectorAll('input[name="song-type"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    const yt = songSourceType() === "youtube";
    document.querySelectorAll("#song-form .song-upload").forEach((n) => (n.hidden = yt));
    document.querySelectorAll("#song-form .song-youtube").forEach((n) => (n.hidden = !yt));
  });
});

$("btn-toggle-song-names").addEventListener("click", () => {
  showSongNames = !showSongNames;
  try {
    sessionStorage.setItem(SHOW_NAMES_KEY, showSongNames ? "1" : "0");
  } catch (err) {
    // not remembered
  }
  renderSongs();
});

function fmtStart(sec) {
  const n = Number(sec) || 0;
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

async function uploadSong(file) {
  const body = new FormData();
  body.append("audio", file);
  const res = await fetch("/api/upload-audio", { method: "POST", body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(tr(data.error || "Upload failed."));
  return data;
}

$("song-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("btn-add-song");
  const category = $("song-category").value.trim();
  const startSeconds = Number($("song-start").value) || 0;
  showError("");
  btn.disabled = true;
  try {
    const songs = [];
    if (songSourceType() === "youtube") {
      const url = $("song-url").value.trim();
      if (!url) throw new Error(t("Add a YouTube link."));
      songs.push({ type: "youtube", url, name: $("song-name").value, category, startSeconds });
    } else {
      const files = Array.from($("song-files").files);
      if (files.length === 0) throw new Error(t("Choose at least one MP3 file."));
      for (let i = 0; i < files.length; i++) {
        $("song-status").textContent = t("Uploading {n} of {total}…", { n: i + 1, total: files.length });
        const uploaded = await uploadSong(files[i]);
        songs.push({
          type: "upload",
          url: uploaded.url,
          name: files[i].name.replace(/\.(mp3|mp4)$/i, ""),
          category,
          startSeconds,
        });
      }
    }
    socket.emit("xmas:admin-add-songs", { songs });
    $("song-status").textContent = t("Added {n} to \"{category}\".", { n: songs.length, category });
    $("song-files").value = "";
    $("song-url").value = "";
    $("song-name").value = "";
    $("song-start").value = "0";
  } catch (err) {
    $("song-status").textContent = "";
    showError(err.message);
  } finally {
    btn.disabled = false;
  }
});

function songCategoriesFromList() {
  const map = new Map();
  for (const song of songList.concat(folderList)) {
    if (!map.has(song.category)) map.set(song.category, []);
    map.get(song.category).push(song);
  }
  return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
}

function songPreview(song) {
  const track = song.track;
  if (track.sourceType === "youtube") {
    const a = el("a", "link-btn", t("Open on YouTube ↗"));
    a.href = `https://www.youtube.com/watch?v=${track.videoId}${track.startSeconds ? `&t=${track.startSeconds}s` : ""}`;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }
  // Plays on this computer only, never on the phones.
  const audio = document.createElement("audio");
  audio.controls = true;
  audio.preload = "none";
  audio.src = track.audioUrl + (track.startSeconds ? `#t=${track.startSeconds}` : "");
  audio.setAttribute("aria-label", t("Preview {name}", { name: song.name }));
  return audio;
}

function renderSongs() {
  const toggle = $("btn-toggle-song-names");
  toggle.textContent = showSongNames ? t("Hide song names") : t("Show song names");
  toggle.setAttribute("aria-pressed", String(showSongNames));

  const groups = songCategoriesFromList();
  const datalist = $("song-category-options");
  datalist.innerHTML = "";
  for (const [name] of groups) datalist.appendChild(new Option(name));

  const box = $("song-categories");
  box.innerHTML = "";
  $("songs-empty").hidden = songList.length + folderList.length > 0;

  for (const [category, songs] of groups) {
    const section = el("section", "song-category");
    const head = el("h3");
    const title = el("span", "", category === "Uncategorized" ? t("Uncategorized") : category);
    title.setAttribute("data-no-i18n", "");
    head.append(title, el("span", "count", t("{n} songs", { n: songs.length })));
    if (songs.length < 2) head.appendChild(el("span", "warn", t("needs at least 2 songs")));
    section.appendChild(head);

    if (!showSongNames) {
      const masked = el("div", "song-masked");
      songs.forEach((song, i) => {
        const chip = el("span", "", String(i + 1));
        chip.dataset.ico = song.fromFolder ? "folder" : "music";
        masked.appendChild(chip);
      });
      section.appendChild(masked);
    } else {
      const rows = el("ul", "song-rows");
      for (const song of songs) {
        const li = el("li");
        const name = el("span", "song-title", song.name);
        name.setAttribute("data-no-i18n", "");
        li.appendChild(name);
        if (song.track.startSeconds) li.appendChild(el("span", "meta", t("from {time}", { time: fmtStart(song.track.startSeconds) })));
        li.appendChild(songPreview(song));

        if (song.fromFolder) {
          // Lives in the music folder: move or delete it there.
          li.appendChild(el("span", "meta", t("music folder")));
          if (song.played) li.appendChild(el("span", "meta", t("played")));
          rows.appendChild(li);
          continue;
        }

        const move = el("select", "xmas-input");
        move.setAttribute("aria-label", t("Category for {name}", { name: song.name }));
        for (const [c] of groups) move.appendChild(new Option(c, c));
        move.appendChild(new Option(t("+ New category…"), "__new__"));
        move.value = song.category;
        move.addEventListener("change", () => {
          let next = move.value;
          if (next === "__new__") {
            next = (prompt(t("New category name:")) || "").trim();
            if (!next) {
              move.value = song.category;
              return;
            }
          }
          emit("xmas:admin-update-song", { id: song.id, category: next });
        });
        li.appendChild(move);

        li.appendChild(
          button(t("Rename"), "link-btn", () => {
            const next = prompt(t("New name for {name}:", { name: song.name }), song.name);
            if (next && next.trim()) emit("xmas:admin-update-song", { id: song.id, name: next });
          })
        );
        li.appendChild(
          button(t("Delete"), "link-btn danger", () => {
            if (confirm(t("Delete \"{name}\" from the song library?", { name: song.name }))) {
              emit("xmas:admin-remove-song", { id: song.id });
            }
          })
        );
        rows.appendChild(li);
      }
      section.appendChild(rows);
    }
    box.appendChild(section);
  }
}

// ---- history --------------------------------------------------------------
function renderHistory() {
  const list = $("admin-history");
  list.innerHTML = "";
  $("admin-history-empty").hidden = history.length > 0;
  for (const h of history.slice(0, 100)) {
    const li = el("li");
    li.appendChild(el("span", "h-time", new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
    li.appendChild(el("span", `h-pts ${h.points > 0 ? "plus" : "minus"}`, h.points > 0 ? `+${h.points}` : String(h.points)));
    const index = games.findIndex((g) => g.id === h.gameId);
    const gameLabel = index >= 0 ? `${index + 1}. ${gameName(games[index])}` : "";
    const parts = [h.name, gameLabel, tr(h.reason)].filter(Boolean);
    const what = el("span", "h-what", parts.join(" — "));
    what.setAttribute("data-no-i18n", "");
    li.appendChild(what);
    list.appendChild(li);
  }
}

// ---- reset ----------------------------------------------------------------
$("btn-reset-scores").addEventListener("click", () => {
  if (confirm(t("Set everyone's points back to 0? This also clears the history."))) {
    emit("xmas:admin-reset-scores", {});
  }
});

$("btn-remove-all").addEventListener("click", () => {
  if (confirm(t("Remove ALL players and their points? They will need to join again."))) {
    emit("xmas:admin-remove-all", {});
  }
});

// ---- render ---------------------------------------------------------------
function render() {
  if (!loggedIn) return;
  renderTabs();
  const game = games.find((g) => g.id === activeTab);
  const isVote = activeTab === "vote";
  $("tab-overall").hidden = Boolean(game) || isVote;
  $("join-panel").hidden = Boolean(game) || isVote;
  $("vote-panel").hidden = !isVote;
  if (isVote) renderVotes();
  if (!$("qr-overlay").hidden) renderOverlayList();
  $("tab-game").hidden = !game;
  $("plan-panel").hidden = !(game && game.kind === "imposter");
  $("songs-panel").hidden = !(game && game.kind === "imposter");
  if (game) renderGame(game);
  else renderOverall();
  if (game && game.kind === "imposter") renderPlan();
  renderHostPanel(Boolean(game && game.kind === "imposter"));
  renderHistory();
}

window.addEventListener("i18n:change", () => {
  render();
  renderSongs();
});


// ---- Votes (MVP etc.) -------------------------------------------------------

const VOTE_IDEAS = ["Tonight's MVP", "Best performance", "Best dressed", "Funniest person", "Most Christmas spirit"];

function openVote() {
  return votes[0] && votes[0].status === "open" ? votes[0] : null;
}

function winnersText(v) {
  if (!v.results || v.results.length === 0) return t("No votes");
  const top = v.results.filter((r) => r.rank === 1);
  return t("{names} ({n} votes)", { names: top.map((r) => r.name).join(" & "), n: top[0].votes });
}

function formatTime(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function renderVotes() {
  const live = openVote();
  $("vote-start-form").hidden = Boolean(live);
  $("vote-live").hidden = !live;

  const ideas = $("vote-ideas");
  ideas.innerHTML = "";
  for (const idea of VOTE_IDEAS) {
    ideas.appendChild(
      button(t(idea), "vote-idea", () => {
        $("vote-title").value = t(idea);
        $("vote-title").focus();
      })
    );
  }

  if (live) {
    $("vote-live-title").textContent = live.title;
    const total = Math.max(live.eligibleCount, live.voterCount);
    $("vote-live-count").textContent = t("{n} of {total} have voted", { n: live.voterCount, total });
    $("vote-progress-bar").style.width = total ? `${Math.round((live.voterCount / total) * 100)}%` : "0%";
    const voted = new Set(live.votedIds);
    const waiting = players.filter((p) => p.hasPhone && !voted.has(p.id)).map((p) => p.name);
    $("vote-live-waiting").textContent = waiting.length ? t("Not voted yet: {names}", { names: waiting.join(", ") }) : t("Everyone has voted!");
  }

  const past = votes.filter((v) => v.status === "closed");
  $("vote-past-empty").hidden = past.length > 0;
  const list = $("vote-past");
  list.innerHTML = "";
  for (const v of past) {
    const li = el("li", "vote-past-item");
    const info = el("div", "vote-past-info");
    const title = el("strong", "", v.title);
    title.setAttribute("data-no-i18n", "");
    info.append(title, el("span", "hint", ` · ${formatTime(v.endedAt || v.startedAt)} · ${t(v.voterCount === 1 ? "{n} vote" : "{n} votes", { n: v.voterCount })}`));
    const result = el("div", "vote-past-result", v.revealed ? winnersText(v) : t("Not revealed yet"));
    result.setAttribute("data-no-i18n", "");
    info.appendChild(result);
    const actions = el("div", "vote-past-actions");
    actions.append(
      button(v.revealed ? t("Replay reveal") : t("Reveal"), v.revealed ? "link-btn" : "xmas-btn", () => {
        rollSound.unlock();
        emit("xmas:admin-vote-results", { id: v.id });
      }),
      button(t("Delete"), "link-btn danger-link", () => {
        if (confirm(t("Delete the vote \"{title}\"? Its results will be gone.", { title: v.title }))) {
          emit("xmas:admin-vote-delete", { id: v.id });
        }
      })
    );
    li.append(info, actions);
    list.appendChild(li);
  }
}

$("vote-start-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = $("vote-title").value.trim();
  if (!title) return;
  emit("xmas:admin-vote-start", { title });
  $("vote-title").value = "";
});

$("btn-vote-end").addEventListener("click", () => {
  const live = openVote();
  if (!live) return;
  if (!confirm(t("End voting for \"{title}\" and start the reveal? Nobody can vote after this.", { title: live.title }))) return;
  rollSound.unlock();
  emit("xmas:admin-vote-end", {});
});

$("btn-vote-cancel").addEventListener("click", () => {
  const live = openVote();
  if (live && confirm(t("Cancel the vote \"{title}\"? Votes so far are thrown away.", { title: live.title }))) {
    emit("xmas:admin-vote-delete", { id: live.id });
  }
});

$("btn-vote-qr").addEventListener("click", () => $("btn-show-qr").click());

// ---- Reveal ----
// Tiers are groups of tied entries. The bottom tiers (up to 2nd place) are
// flipped one per click from the bottom up; the top tier gets the drumroll.
// The same reveal plays a vote's results and the overall points table; a
// "show" says what it is: { title, kicker, sub, results: [{ name, votes,
// rank }] (votes = the number shown), unit(n), tied(n), restLabel, maxTiers,
// empty, onWinner() }.
const REVEAL_TIERS = 5;
let reveal = null; // { show, tiers, shown, next, phase }

function buildTiers(results) {
  const tiers = [];
  for (const r of results) {
    const last = tiers[tiers.length - 1];
    if (last && last.rank === r.rank) last.entries.push(r);
    else tiers.push({ rank: r.rank, votes: r.votes, entries: [r] });
  }
  return tiers;
}

function medalFor(rank) {
  return `#${rank}`;
}

function voteShow(vote) {
  const results = vote.results || [];
  return {
    title: vote.title,
    kicker: t("And the votes are in…"),
    sub: t("{n} votes cast", { n: results.reduce((sum, r) => sum + r.votes, 0) }),
    results,
    unit: (n) => t(n === 1 ? "{n} vote" : "{n} votes", { n: n }),
    tied: (n) => t("Tied with {n} votes each!", { n }),
    restLabel: t("Also got votes: {names}"),
    maxTiers: REVEAL_TIERS,
    empty: t("Nobody voted this time."),
    onWinner: () => {
      if (!vote.revealed) {
        vote.revealed = true;
        emit("xmas:admin-vote-revealed", { id: vote.id });
      }
    },
  };
}

function openReveal(show) {
  const tiers = buildTiers(show.results || []);
  const shown = tiers.slice(0, show.maxTiers || REVEAL_TIERS);
  reveal = { show, tiers, shown, next: shown.length - 1, phase: "intro" };
  const overlay = $("reveal-overlay");
  overlay.classList.remove("drumroll", "crowned");
  overlay.classList.toggle("long-list", shown.length > 6);
  overlay.hidden = false;
  stopConfetti();
  $("reveal-kicker").textContent = show.kicker;
  $("reveal-title").textContent = show.title;
  $("reveal-sub").textContent = show.sub;
  showSoundState("btn-reveal-sound");

  const stage = $("reveal-stage");
  stage.innerHTML = "";
  const box = el("div", "reveal-box");
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = Cast.mascot("gift");
  stage.appendChild(box);

  const list = $("reveal-list");
  list.innerHTML = "";
  // Rows for tiers 2..n, best at the top; hidden until flipped.
  for (let i = 1; i < shown.length; i++) {
    const tier = shown[i];
    const li = el("li", "reveal-row");
    li.dataset.tier = String(i);
    li.appendChild(el("span", `reveal-rank rank-${tier.rank}`, medalFor(tier.rank)));
    const card = el("span", "reveal-card");
    card.appendChild(el("span", "front", "???"));
    const back = el("span", "back");
    back.append(
      el("span", "names", tier.entries.map((e) => e.name).join(" & ")),
      el("span", "votes", show.unit(tier.votes))
    );
    card.appendChild(back);
    li.appendChild(card);
    list.appendChild(li);
  }

  if (tiers.length === 0) {
    reveal.phase = "done";
    box.classList.add("empty");
    $("reveal-sub").textContent = show.empty;
  }
  updateRevealButton();
  $("btn-reveal-next").focus();
  if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

function updateRevealButton() {
  // With a long table, jump straight to the medal places (ranks 1-3).
  $("btn-reveal-jump").hidden = !(reveal.phase === "steps" && reveal.next >= 1 && reveal.shown[reveal.next].rank > 3);
  const b = $("btn-reveal-next");
  b.disabled = reveal.phase === "drumroll";
  if (reveal.phase === "done") b.textContent = t("Done");
  else if (reveal.phase === "intro") b.textContent = t("Start the reveal");
  else if (reveal.next >= 1) b.textContent = t("Reveal {medal}", { medal: medalFor(reveal.shown[reveal.next].rank) });
  else b.textContent = t("Reveal the winner!");
}

function revealNext() {
  if (!reveal) return;
  if (reveal.phase === "done") {
    closeReveal();
    return;
  }
  if (reveal.phase === "drumroll") return;
  if (reveal.phase === "intro") {
    reveal.phase = "steps";
    // Only one tier: straight to the drumroll.
    if (reveal.next >= 1) {
      updateRevealButton();
      return;
    }
  }
  if (reveal.next >= 1) {
    const row = $("reveal-list").querySelector(`[data-tier="${reveal.next}"]`);
    if (row) row.classList.add("flipped");
    rollSound.chime();
    reveal.next--;
    updateRevealButton();
    return;
  }
  revealWinner();
}

function revealWinner() {
  const current = reveal;
  current.phase = "drumroll";
  updateRevealButton();
  const overlay = $("reveal-overlay");
  overlay.classList.add("drumroll");
  $("reveal-stage").firstChild.innerHTML = Cast.mascot("gift", "shock");
  const fast = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = fast ? 600 : 3600;
  rollSound.drumroll(wait);
  setTimeout(() => {
    if (reveal !== current) return;
    const top = current.shown[0];
    overlay.classList.remove("drumroll");
    overlay.classList.add("crowned");
    const stage = $("reveal-stage");
    stage.innerHTML = "";
    const win = el("div", "reveal-winner");
    const crown = el("div", "crown");
    crown.setAttribute("aria-hidden", "true");
    for (const e of top.entries.slice(0, 4)) {
      const face = el("span", "face");
      face.innerHTML = Cast.face(e.name);
      crown.appendChild(face);
    }
    win.appendChild(crown);
    win.appendChild(el("div", "who", top.entries.map((e) => e.name).join(" & ")));
    win.appendChild(
      el("div", "count", top.entries.length > 1 ? current.show.tied(top.votes) : current.show.unit(top.votes))
    );
    stage.appendChild(win);
    rollSound.fanfare();
    startConfetti();
    current.phase = "done";
    updateRevealButton();
    if (current.show.onWinner) current.show.onWinner();
    // Anyone below the shown tiers, in one line.
    const rest = current.tiers.slice(current.shown.length).flatMap((tier) => tier.entries);
    if (rest.length) {
      $("reveal-list").appendChild(
        el("li", "reveal-rest", fill(current.show.restLabel, { names: rest.map((r) => `${r.name} (${r.votes})`).join(", ") }))
      );
    }
  }, wait);
}

function closeReveal() {
  reveal = null;
  stopConfetti();
  $("reveal-overlay").hidden = true;
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

socket.on("xmas:admin-vote-results", ({ vote }) => {
  if (vote) openReveal(voteShow(vote));
});

// Fills {placeholders} in text that was already translated.
function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

$("btn-reveal-jump").addEventListener("click", () => {
  if (!reveal || reveal.phase !== "steps") return;
  for (; reveal.next >= 1 && reveal.shown[reveal.next].rank > 3; reveal.next--) {
    const row = $("reveal-list").querySelector(`[data-tier="${reveal.next}"]`);
    if (row) row.classList.add("flipped");
  }
  rollSound.chime();
  updateRevealButton();
});

// ---- Overall standings on the big screen ----
// Same reveal over the points table; reaching first place also shows
// everyone their points and ranks on their phones.
const BOARD_REVEAL_TIERS = 10;

$("btn-board-reveal").addEventListener("click", () => {
  rollSound.unlock();
  openReveal({
    title: t("Christmas champion"),
    kicker: t("Final standings"),
    sub: t("{n} players · {g} games", { n: players.length, g: games.length }),
    results: players.map((p) => ({ id: p.id, name: p.name, votes: p.total, rank: p.rank })),
    unit: (n) => t("{n} pts", { n }),
    tied: (n) => t("Tied with {n} points each!", { n }),
    restLabel: t("Also played: {names}"),
    maxTiers: BOARD_REVEAL_TIERS,
    empty: t("No one has joined yet."),
    onWinner: () => {
      if (!scoresVisible) emit("xmas:admin-set-scores-visible", { visible: true });
    },
  });
});

$("btn-reveal-next").addEventListener("click", revealNext);
$("btn-reveal-close").addEventListener("click", closeReveal);
$("btn-reveal-sound").addEventListener("click", () => {
  rollSound.toggle();
  rollSound.unlock();
  showSoundState("btn-reveal-sound");
});
document.addEventListener("keydown", (e) => {
  if ($("reveal-overlay").hidden) return;
  if (e.key === "Escape") closeReveal();
  else if ((e.key === " " || e.key === "ArrowRight" || e.key === "Enter") && document.activeElement !== $("btn-reveal-close")) {
    e.preventDefault();
    revealNext();
  }
});

// ---- Confetti ----
let confetti = null;

function startConfetti() {
  stopConfetti();
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const canvas = $("reveal-confetti");
  const g = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#cf2238", "#0b6b45", "#ffc72e", "#ffffff", "#ff8fab"];
  const pieces = Array.from({ length: 220 }, () => ({
    x: canvas.width / 2 + (Math.random() - 0.5) * 200,
    y: canvas.height * 0.45,
    vx: (Math.random() - 0.5) * 22,
    vy: -Math.random() * 22 - 6,
    size: 6 + Math.random() * 8,
    spin: Math.random() * Math.PI,
    vspin: (Math.random() - 0.5) * 0.4,
    color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const started = performance.now();
  const run = { frame: 0 };
  const step = (now) => {
    const age = now - started;
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.vy += 0.45;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.spin += p.vspin;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.spin);
      g.globalAlpha = Math.max(0, 1 - age / 6000);
      g.fillStyle = p.color;
      g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      g.restore();
    }
    if (age < 6000) run.frame = requestAnimationFrame(step);
    else g.clearRect(0, 0, canvas.width, canvas.height);
  };
  run.frame = requestAnimationFrame(step);
  confetti = run;
}

function stopConfetti() {
  if (confetti) cancelAnimationFrame(confetti.frame);
  confetti = null;
  const canvas = $("reveal-confetti");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

$("btn-scores-visibility").addEventListener("click", () => {
  if (!scoresVisible && !confirm(t("Show everyone their points and ranks now?"))) return;
  emit("xmas:admin-set-scores-visible", { visible: !scoresVisible });
});
