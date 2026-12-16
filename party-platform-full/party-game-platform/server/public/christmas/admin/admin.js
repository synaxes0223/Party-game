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
  players = state.players;
  games = state.games;
  plan = state.plan;
  if (loggedIn) render();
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
  const tabs = [{ id: "overall", label: t("🏆 Overall") }].concat(
    games.map((g, i) => ({ id: g.id, label: `${i + 1}. ${gameName(g)}` }))
  );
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
        ? el("span", "phone-badge on", t("📱 Joined"))
        : el("span", "phone-badge off", t("✏️ Name only"))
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
  $("btn-generate-plan").textContent = plan ? t("Remake groups") : t("Make groups");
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
    const label = `${t("Round {n}", { n: r + 1 })} ${done === round.groups.length ? "✅" : `${done}/${round.groups.length}`}`;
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
      button(hostFrames.has(key) ? t("🎮 Show host screen") : t("🎮 Host this group"), "xmas-btn host-btn", () =>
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
      button(t("🙌 Group won"), "pt-btn", () => record("crew")),
      button(t("😈 Imposter won"), "pt-btn minus", () => record("imposter"))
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
}

$("btn-generate-plan").addEventListener("click", () => {
  if (plan && !confirm(t("Make new groups for everyone? Points already given stay, but saved results on the old groups are no longer shown."))) {
    return;
  }
  viewedRound = null;
  emit("xmas:admin-generate-plan", {});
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
    const close = el("span", "host-tab-close", "✕");
    close.setAttribute("role", "button");
    close.setAttribute("aria-label", t("Close"));
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      if (confirm(t("Close this host screen? The game room stays open; you can open it again."))) closeHost(key);
    });
    tab.appendChild(close);
    tabs.appendChild(tab);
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
    list.appendChild(el("li", p.hasPhone ? "" : "off", `${p.hasPhone ? "📱" : "⏳"} ${p.name}`));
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
  toggle.textContent = showSongNames ? t("🙈 Hide song names") : t("👁 Show song names");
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
      songs.forEach((song, i) => masked.appendChild(el("span", "", `${song.fromFolder ? "📁" : "🎵"} ${i + 1}`)));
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
          li.appendChild(el("span", "meta", t("📁 music folder")));
          if (song.played) li.appendChild(el("span", "meta", t("✓ played")));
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
  $("tab-overall").hidden = Boolean(game);
  $("join-panel").hidden = Boolean(game);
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
