const socket = io();
window.__playerSocket = socket;

let roomCode = null;
let myId = null;
let currentPlayers = [];
let selectedVoteTarget = null;
let iAmEliminated = false;
// room:player-list only reflects join/disconnect, never in-game elimination
// (the server's publicRoomView has no notion of it) — so the vote candidate
// list must track eliminations itself from game:round-results, accumulated
// across every round, or a voter could target an already-eliminated player.
// The server silently drops such a vote (no error emitted back), and since
// voting has no timer, that would hang the round forever with no recovery.
let eliminatedPlayerIds = new Set();
let currentGameId = null;
let myAvalonRole = null;
let avalonSelectedTeam = new Set();

const screens = {
  join: document.getElementById("screen-join"),
  waiting: document.getElementById("screen-waiting"),
  audioReady: document.getElementById("screen-audio-ready"),
  wordReveal: document.getElementById("screen-word-reveal"),
  playing: document.getElementById("screen-playing"),
  slipUpPlay: document.getElementById("screen-slipup-play"),
  roundResults: document.getElementById("screen-round-results"),
  spectator: document.getElementById("screen-spectator"),
  results: document.getElementById("screen-results"),
  wwtAnswering: document.getElementById("screen-wwt-answering"),
  wwtGuessing: document.getElementById("screen-wwt-guessing"),
  wwtReveal: document.getElementById("screen-wwt-reveal"),
  wwtRoundResults: document.getElementById("screen-wwt-round-results"),
  wwtResults: document.getElementById("screen-wwt-results"),
  xpAnswering: document.getElementById("screen-xp-answering"),
  xpReveal: document.getElementById("screen-xp-reveal"),
  xpResults: document.getElementById("screen-xp-results"),
  ptbTicking: document.getElementById("screen-ptb-ticking"),
  ptbBoom: document.getElementById("screen-ptb-boom"),
  ptbResults: document.getElementById("screen-ptb-results"),
  smMissions: document.getElementById("screen-sm-missions"),
  smResults: document.getElementById("screen-sm-results"),
  avalonRoleReveal: document.getElementById("screen-avalon-role-reveal"),
  avalonTeamProposal: document.getElementById("screen-avalon-team-proposal"),
  avalonTeamVote: document.getElementById("screen-avalon-team-vote"),
  avalonQuest: document.getElementById("screen-avalon-quest"),
  avalonAssassin: document.getElementById("screen-avalon-assassin"),
  avalonResults: document.getElementById("screen-avalon-results"),
};

// Only Word Wolf uses "wolf" wording in the shared round-results/final-
// results screens; every other game (today, just Find the Imposter) keeps
// the original "imposter" wording unchanged.
function roleLabel() {
  return currentGameId === "word-wolf" ? "wolf" : "imposter";
}

// " (you)" / " (you!)" suffix after a nickname, translated.
// (Chinese uses full-width brackets, so no space before them.)
function youSuffix(isMe) {
  return isMe ? (i18n.isZh() ? "" : " ") + t("(you)") : "";
}
function youWonSuffix(youWon) {
  return youWon ? (i18n.isZh() ? "" : " ") + t("(you!)") : "";
}

// Avalon role ids come from the server in lowercase ("merlin",
// "loyal-servant"…). Players see the
// proper role name in both languages.
const AVALON_ROLE_NAMES = {
  merlin: "Merlin",
  percival: "Percival",
  "loyal-servant": "Loyal Servant of Arthur",
  assassin: "Assassin",
  morgana: "Morgana",
  minion: "Minion of Mordred",
};
function avalonRoleName(id) {
  const name = AVALON_ROLE_NAMES[id];
  return name ? t(name) : tr(id);
}

socket.on("room:game-selected", ({ gameId }) => {
  currentGameId = gameId;
  Cast.setGame(gameId);
  const usesPromptPipeline = gameId === "who-wrote-that" || gameId === "x-people" || gameId === "pass-the-bomb";
  document.getElementById("wwt-submit-widget").style.display = usesPromptPipeline ? "block" : "none";
  const submitLabel =
    gameId === "x-people" ? t("Submit a question") :
    gameId === "pass-the-bomb" ? t("Submit a category") :
    t("Submit a prompt");
  document.getElementById("btn-toggle-submit-prompt").textContent = submitLabel;
});

function showScreen(name) {
  document.querySelectorAll(".screen.active").forEach((s) => s.classList.remove("active"));
  screens[name].classList.add("active");
}

socket.on("connect", () => {
  myId = window.sessionToken;
});

// ---- Join flow ----
document.getElementById("btn-join").addEventListener("click", attemptJoin);
document.getElementById("input-code").addEventListener("keydown", (e) => {
  if (e.key === "Enter") attemptJoin();
});
document.getElementById("input-nickname").addEventListener("keydown", (e) => {
  if (e.key === "Enter") attemptJoin();
});

// Links from /christmas open this page as /player/?name=Alice so guests only
// type the room code shown on the host's screen.
// With both name and code (the Christmas page's "Join the game" button once
// the group's room is open) the player joins straight away: saving it as the
// current session makes the normal on-connect rejoin pick it up.
(function prefillFromLink() {
  const params = new URLSearchParams(window.location.search);
  const name = (params.get("name") || "").slice(0, 20);
  const code = (params.get("code") || "").slice(0, 4).toUpperCase();
  if (name) document.getElementById("input-nickname").value = name;
  if (code) document.getElementById("input-code").value = code;
  if (name && code) {
    try {
      localStorage.setItem("partyGameSession", JSON.stringify({ code, nickname: name }));
    } catch (err) {
      // the join button still works
    }
  } else if (name) {
    document.getElementById("input-code").focus();
  }
  if (params.get("from") === "christmas") {
    const back = document.createElement("a");
    back.href = "/christmas/";
    back.className = "back-to-christmas";
    back.dataset.ico = "arrow-left";
    back.textContent = t("Christmas page");
    document.querySelector(".topbar .lead").appendChild(back);
  }
})();

function attemptJoin() {
  const code = document.getElementById("input-code").value.trim().toUpperCase();
  const nickname = document.getElementById("input-nickname").value.trim();
  document.getElementById("join-error").textContent = "";

  if (!code || !nickname) {
    document.getElementById("join-error").textContent = t("Enter both room code and your name.");
    return;
  }
  socket.emit("player:join-room", { code, nickname, token: window.sessionToken });
}

socket.on("player:join-error", ({ error }) => {
  document.getElementById("join-error").textContent = tr(error);
  // A stale saved session (e.g. the game ended, or this game doesn't support
  // reconnect) shouldn't keep retrying silently -- drop it and let the user
  // join fresh from the visible join screen.
  localStorage.removeItem("partyGameSession");
});

// The host removed this phone from the lobby: forget the room so it doesn't
// rejoin by itself.
socket.on("room:removed", () => {
  localStorage.removeItem("partyGameSession");
  roomCode = null;
  document.getElementById("join-error").textContent = t("The host removed you from the room.");
  showScreen("join");
});

socket.on("player:joined", ({ room }) => {
  roomCode = room.code;
  renderPlayerList(room.players);
  const nicknameInput = document.getElementById("input-nickname").value.trim();
  const savedNickname = JSON.parse(localStorage.getItem("partyGameSession") || "null")?.nickname;
  localStorage.setItem(
    "partyGameSession",
    JSON.stringify({ code: room.code, nickname: nicknameInput || savedNickname || "" })
  );
  document.getElementById("btn-wheel-submit-toggle").style.display = "";
  showScreen("waiting");
});

// A rejoin lands here instead of player:joined. The room view is the same
// shape, so reuse the same screen transition; the game module re-sends this
// player's private state separately.
socket.on("player:rejoined", ({ room }) => {
  roomCode = room.code;
  renderPlayerList(room.players);
  document.getElementById("btn-wheel-submit-toggle").style.display = "";
  showScreen("waiting");
});

// ---- Reconnect: silently reclaim a saved session whenever the socket
// (re)connects -- on first load, and after a phone-lock / tab-switch drop.
// The server keys the seat off the persistent token, so re-sending
// player:join-room lands as a player:rejoined and the game module re-sends
// this player's private state. ----
function attemptSavedSessionRejoin() {
  const saved = JSON.parse(localStorage.getItem("partyGameSession") || "null");
  if (!saved || !saved.code || !saved.nickname) return;
  socket.emit("player:join-room", {
    code: saved.code,
    nickname: saved.nickname,
    token: window.sessionToken,
  });
}

socket.on("connect", attemptSavedSessionRejoin);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && roomCode) {
    attemptSavedSessionRejoin();
  }
});

socket.on("room:player-list", ({ players }) => {
  currentPlayers = players;
  renderPlayerList(players);
});

// ---- Word Wolf: word reveal ----
socket.on("game:reveal-word", ({ word }) => {
  document.getElementById("word-reveal-text").textContent = i18n.trIn("word", word);
  showScreen("wordReveal");
});

// ---- Avalon: role reveal + phase routing ----
socket.on("game:avalon-role", (role) => {
  myAvalonRole = role;
  const teamLabel = role.team === "good" ? t("Good") : t("Evil");
  document.getElementById("avalon-role-team").textContent = `${teamLabel} — ${avalonRoleName(role.role)}`;

  let detail = "";
  if (role.role === "merlin") {
    detail = t("You see Evil: {names}", { names: role.evilPlayers.map((p) => p.nickname).join(", ") });
  } else if (role.role === "percival") {
    detail = t("Merlin and Morgana (in some order): {names}", { names: role.percivalPair.map((p) => p.nickname).join(", ") });
  } else if (role.evilPlayers.length > 0) {
    detail = t("Your fellow Evil players: {names}", { names: role.evilPlayers.map((p) => p.nickname).join(", ") });
  } else {
    detail = t("You have no special knowledge this game.");
  }
  document.getElementById("avalon-role-detail").textContent = detail;
});

const AVALON_PHASE_SCREEN = {
  "role-reveal": "avalonRoleReveal",
  "team-proposal": "avalonTeamProposal",
  "team-vote": "avalonTeamVote",
  quest: "avalonQuest",
  "quest-result": "avalonTeamProposal", // Task 15 renders a distinct wait message for this phase on the same screen
  assassin: "avalonAssassin",
};

socket.on("game:avalon-state", (state) => {
  if (state.phase === "game-over") return; // handled by game:avalon-results
  const screenName = AVALON_PHASE_SCREEN[state.phase];
  if (screenName) showScreen(screenName);
});

socket.on("game:avalon-state", (state) => {
  // "quest-result" reuses this same screen (per Task 14's routing table)
  // while the host reviews the outcome and clicks Next Quest — show a plain
  // wait message instead of stale leader/picker content from the last
  // team-proposal phase.
  if (state.phase === "quest-result") {
    document.getElementById("avalon-proposal-status").textContent =
      t("Quest resolved — waiting for the host to start the next quest…");
    document.getElementById("avalon-team-picker").innerHTML = "";
    document.getElementById("btn-avalon-submit-team").disabled = true;
    return;
  }
  if (state.phase !== "team-proposal") return;
  const amLeader = state.leaderId === myId;
  document.getElementById("avalon-proposal-status").textContent = amLeader
    ? t("You're the leader — pick {n} players for the quest.", { n: state.teamSize })
    : t("Waiting for {name} to propose a team of {n}.", { name: state.leaderNickname, n: state.teamSize });
  document.getElementById("avalon-proposal-error").textContent = "";

  const picker = document.getElementById("avalon-team-picker");
  const submitBtn = document.getElementById("btn-avalon-submit-team");
  picker.innerHTML = "";
  avalonSelectedTeam = new Set();
  submitBtn.disabled = true;

  if (!amLeader) return;

  currentPlayers.forEach((p) => {
    const row = document.createElement("label");
    row.className = "entry-row";
    row.innerHTML = `<input type="checkbox" data-id="${p.id}" /><span>${p.nickname}</span>`;
    const checkbox = row.querySelector("input");
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) avalonSelectedTeam.add(p.id);
      else avalonSelectedTeam.delete(p.id);
      submitBtn.disabled = avalonSelectedTeam.size !== state.teamSize;
    });
    picker.appendChild(row);
  });
});

document.getElementById("btn-avalon-submit-team").addEventListener("click", () => {
  socket.emit("player:avalon-propose-team", {
    code: roomCode,
    teamPlayerIds: Array.from(avalonSelectedTeam),
  });
});

socket.on("game:avalon-propose-rejected", ({ reason }) => {
  document.getElementById("avalon-proposal-error").textContent = tr(reason);
});

socket.on("game:avalon-state", (state) => {
  if (state.phase !== "team-vote") return;
  document.getElementById("avalon-vote-team-text").textContent =
    t("Proposed team: {names}", { names: state.currentTeam.map((p) => p.nickname).join(", ") });
  document.getElementById("avalon-team-vote-status").textContent = "";
  document.getElementById("btn-avalon-approve").disabled = false;
  document.getElementById("btn-avalon-reject").disabled = false;
});

function submitAvalonTeamVote(approve) {
  document.getElementById("btn-avalon-approve").disabled = true;
  document.getElementById("btn-avalon-reject").disabled = true;
  document.getElementById("avalon-team-vote-status").textContent = t("Vote submitted — waiting for others…");
  socket.emit("player:avalon-team-vote", { code: roomCode, approve });
}

document.getElementById("btn-avalon-approve").addEventListener("click", () => submitAvalonTeamVote(true));
document.getElementById("btn-avalon-reject").addEventListener("click", () => submitAvalonTeamVote(false));

socket.on("game:avalon-team-vote-result", ({ approved, votes }) => {
  const breakdown = votes.map((v) => `${v.nickname}: ${v.approve ? "✓" : "✗"}`).join(" · ");
  document.getElementById("avalon-team-vote-status").textContent =
    approved ? t("Approved! ({breakdown})", { breakdown }) : t("Rejected. ({breakdown})", { breakdown });
});

function isAvalonEvil() {
  return myAvalonRole && ["assassin", "morgana", "minion"].includes(myAvalonRole.role);
}

socket.on("game:avalon-state", (state) => {
  if (state.phase !== "quest") return;
  const onTeam = state.currentTeam.some((p) => p.id === myId);
  document.getElementById("avalon-quest-text").textContent = onTeam
    ? t("You're on the quest — submit your vote.")
    : t("{names} are on a secret mission…", { names: state.currentTeam.map((p) => p.nickname).join(", ") });
  document.getElementById("avalon-quest-status").textContent = "";

  document.getElementById("btn-avalon-success").style.display = onTeam ? "inline-block" : "none";
  document.getElementById("btn-avalon-fail").style.display = onTeam && isAvalonEvil() ? "inline-block" : "none";
  document.getElementById("btn-avalon-success").disabled = false;
  document.getElementById("btn-avalon-fail").disabled = false;
});

function submitAvalonQuestVote(success) {
  document.getElementById("btn-avalon-success").disabled = true;
  document.getElementById("btn-avalon-fail").disabled = true;
  document.getElementById("avalon-quest-status").textContent = t("Vote submitted — waiting for the rest of the team…");
  socket.emit("player:avalon-quest-vote", { code: roomCode, success });
}

document.getElementById("btn-avalon-success").addEventListener("click", () => submitAvalonQuestVote(true));
document.getElementById("btn-avalon-fail").addEventListener("click", () => submitAvalonQuestVote(false));

socket.on("game:avalon-quest-vote-rejected", ({ reason }) => {
  document.getElementById("btn-avalon-success").disabled = false;
  document.getElementById("btn-avalon-fail").disabled = false;
  document.getElementById("avalon-quest-status").textContent = tr(reason);
});

let avalonAssassinTarget = null;

socket.on("game:avalon-state", (state) => {
  if (state.phase !== "assassin") return;
  const amAssassin = state.assassinId === myId;
  document.getElementById("avalon-assassin-status").textContent = amAssassin
    ? t("Pick who you think Merlin is.")
    : t("The Assassin is deciding Merlin's fate…");

  const picker = document.getElementById("avalon-assassin-picker");
  const confirmBtn = document.getElementById("btn-avalon-confirm-assassin");
  picker.innerHTML = "";
  avalonAssassinTarget = null;
  confirmBtn.disabled = true;
  confirmBtn.style.display = amAssassin ? "inline-block" : "none";

  if (!amAssassin) return;

  currentPlayers
    .filter((p) => p.id !== myId)
    .forEach((p) => {
      const btn = document.createElement("button");
      btn.className = "vote-btn";
      btn.textContent = p.nickname;
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => {
        avalonAssassinTarget = p.id;
        document.querySelectorAll("#avalon-assassin-picker .vote-btn").forEach((b) => {
          b.classList.remove("selected");
          b.setAttribute("aria-pressed", "false");
        });
        btn.classList.add("selected");
        btn.setAttribute("aria-pressed", "true");
        confirmBtn.disabled = false;
      });
      picker.appendChild(btn);
    });
});

document.getElementById("btn-avalon-confirm-assassin").addEventListener("click", () => {
  if (!avalonAssassinTarget) return;
  document.getElementById("btn-avalon-confirm-assassin").disabled = true;
  document.querySelectorAll("#avalon-assassin-picker .vote-btn").forEach((b) => (b.disabled = true));
  socket.emit("player:avalon-assassin-guess", { code: roomCode, targetId: avalonAssassinTarget });
});

socket.on("game:avalon-results", ({ winner, roles }) => {
  const winnerText =
    winner === null
      ? t("Game interrupted — a player disconnected.")
      : winner === "good"
        ? t("Good wins! The quests were completed.")
        : t("Evil wins!");
  document.getElementById("avalon-results-winner").textContent = winnerText;

  const list = document.getElementById("avalon-results-list");
  list.innerHTML = "";
  roles.forEach((r) => {
    const youTag = youSuffix(r.id === myId);
    const li = document.createElement("li");
    li.innerHTML = `<span>${r.nickname}${youTag}</span><span>${avalonRoleName(r.role)} (${t(r.team)})</span>`;
    list.appendChild(li);
  });
  showScreen("avalonResults");
});

document.getElementById("btn-start-voting").addEventListener("click", () => {
  selectedVoteTarget = null;
  renderVoteOptions(currentPlayers);
  showScreen("playing");
  document.getElementById("vote-status").textContent = "";
});

// ---- Who Wrote That?: persistent prompt-submission widget ----
document.getElementById("btn-toggle-submit-prompt").addEventListener("click", () => {
  const panel = document.getElementById("wwt-submit-panel");
  panel.style.display = panel.style.display === "block" ? "none" : "block";
});

document.getElementById("btn-submit-prompt").addEventListener("click", () => {
  const input = document.getElementById("wwt-submit-input");
  const text = input.value.trim();
  if (!text) return;
  socket.emit("player:submit-prompt", { code: roomCode, text });
});

socket.on("player:prompt-accepted", () => {
  document.getElementById("wwt-submit-input").value = "";
  document.getElementById("wwt-submit-status").textContent = t("Sent! It'll show up in a future round.");
});

socket.on("player:prompt-rejected", ({ error }) => {
  document.getElementById("wwt-submit-status").textContent = tr(error);
});

// ---- Who Wrote That?: answering ----
let wwtAnswerSubmitted = false;

socket.on("game:prompt", ({ text }) => {
  if (currentGameId !== "who-wrote-that") return;
  wwtAnswerSubmitted = false;
  document.getElementById("wwt-prompt-text").textContent = tr(text);
  document.getElementById("wwt-answer-input").value = "";
  document.getElementById("wwt-answer-input").disabled = false;
  document.getElementById("btn-submit-answer").disabled = false;
  document.getElementById("wwt-answer-status").textContent = "";
  showScreen("wwtAnswering");
});

document.getElementById("btn-submit-answer").addEventListener("click", () => {
  const text = document.getElementById("wwt-answer-input").value.trim();
  if (!text) return;
  socket.emit("player:submit-answer", { code: roomCode, text });
  wwtAnswerSubmitted = true;
  document.getElementById("wwt-answer-status").textContent = t("Answer submitted — you can still edit it until everyone's in.");
});

document.getElementById("wwt-answer-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("btn-submit-answer").click();
});

socket.on("player:answer-rejected", ({ error }) => {
  document.getElementById("wwt-answer-status").textContent = tr(error);
});

// ---- Who Wrote That?: guessing ----
let wwtSelectedVote = null;

socket.on("game:show-answer", ({ text }) => {
  wwtSelectedVote = null;
  document.getElementById("wwt-shown-answer").textContent = text;
  document.getElementById("wwt-vote-status").textContent = "";
  document.getElementById("btn-wwt-confirm-vote").disabled = true;
  renderWwtVoteOptions();
  showScreen("wwtGuessing");
});

function renderWwtVoteOptions() {
  const container = document.getElementById("wwt-vote-list");
  container.innerHTML = "";
  const candidates = currentPlayers.filter((p) => p.id !== myId);
  candidates.forEach((p) => {
    const btn = document.createElement("button");
    btn.className = "vote-btn";
    btn.textContent = p.nickname;
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => {
      wwtSelectedVote = p.id;
      document.querySelectorAll("#wwt-vote-list .vote-btn").forEach((b) => {
        b.classList.remove("selected");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("selected");
      btn.setAttribute("aria-pressed", "true");
      document.getElementById("btn-wwt-confirm-vote").disabled = false;
    });
    container.appendChild(btn);
  });
}

document.getElementById("btn-wwt-confirm-vote").addEventListener("click", () => {
  if (!wwtSelectedVote) return;
  socket.emit("player:vote-author", { code: roomCode, votedForId: wwtSelectedVote });
  document.querySelectorAll("#wwt-vote-list .vote-btn").forEach((b) => (b.disabled = true));
  document.getElementById("btn-wwt-confirm-vote").disabled = true;
  document.getElementById("wwt-vote-status").textContent = t("Guess submitted — waiting for others…");
});

// ---- Who Wrote That?: reveal, round results, final results ----
socket.on("game:answer-reveal", ({ authorNickname, text, correctGuessers, fooledCount, authorBonus, voided }) => {
  document.getElementById("wwt-reveal-text").textContent = text;
  if (voided) {
    document.getElementById("wwt-reveal-detail").textContent = t("{name} disconnected — voided, no points.", { name: authorNickname });
  } else {
    const guesserNames = correctGuessers.map((g) => g.nickname).join(", ") || t("nobody");
    document.getElementById("wwt-reveal-detail").textContent =
      t("Written by {author}. Correctly guessed by: {guessers}. Fooled {fooled} — +{bonus} bonus.", {
        author: authorNickname,
        guessers: guesserNames,
        fooled: fooledCount,
        bonus: authorBonus,
      });
  }
  showScreen("wwtReveal");
});

// ---- X People In This Room: yes/no + prediction, count reveal, scores ----
let xpAnswer = null;
let xpPrediction = 0;
let xpMaxPrediction = 0;

socket.on("game:prompt", ({ text, playerCount }) => {
  if (currentGameId !== "x-people") return;
  xpAnswer = null;
  xpPrediction = 0;
  xpMaxPrediction = playerCount;
  document.getElementById("xp-prompt-text").textContent = tr(text);
  document.getElementById("xp-player-count").textContent = playerCount;
  document.getElementById("xp-prediction-value").textContent = "0";
  document.getElementById("xp-answer-status").textContent = "";
  document.getElementById("btn-xp-submit").disabled = true;
  updateXpStepperEnabled();
  document.querySelectorAll(".yesno-btn").forEach((b) => {
    b.classList.remove("selected");
    b.setAttribute("aria-pressed", "false");
    b.disabled = false;
  });
  showScreen("xpAnswering");
});

function updateXpSubmitEnabled() {
  document.getElementById("btn-xp-submit").disabled = xpAnswer === null;
}

document.getElementById("btn-xp-yes").addEventListener("click", () => {
  xpAnswer = true;
  document.getElementById("btn-xp-yes").classList.add("selected");
  document.getElementById("btn-xp-yes").setAttribute("aria-pressed", "true");
  document.getElementById("btn-xp-no").classList.remove("selected");
  document.getElementById("btn-xp-no").setAttribute("aria-pressed", "false");
  updateXpSubmitEnabled();
});

document.getElementById("btn-xp-no").addEventListener("click", () => {
  xpAnswer = false;
  document.getElementById("btn-xp-no").classList.add("selected");
  document.getElementById("btn-xp-no").setAttribute("aria-pressed", "true");
  document.getElementById("btn-xp-yes").classList.remove("selected");
  document.getElementById("btn-xp-yes").setAttribute("aria-pressed", "false");
  updateXpSubmitEnabled();
});

// Disable − at 0 and + at the player count. Not called after submit, so
// both buttons stay disabled until the next game:prompt.
function updateXpStepperEnabled() {
  document.getElementById("btn-xp-dec").disabled = xpPrediction <= 0;
  document.getElementById("btn-xp-inc").disabled = xpPrediction >= xpMaxPrediction;
}

document.getElementById("btn-xp-dec").addEventListener("click", () => {
  xpPrediction = Math.max(0, xpPrediction - 1);
  document.getElementById("xp-prediction-value").textContent = xpPrediction;
  updateXpStepperEnabled();
});

document.getElementById("btn-xp-inc").addEventListener("click", () => {
  xpPrediction = Math.min(xpMaxPrediction, xpPrediction + 1);
  document.getElementById("xp-prediction-value").textContent = xpPrediction;
  updateXpStepperEnabled();
});

document.getElementById("btn-xp-submit").addEventListener("click", () => {
  if (xpAnswer === null) return;
  socket.emit("player:submit-response", { code: roomCode, answer: xpAnswer, prediction: xpPrediction });
  document.querySelectorAll(".yesno-btn").forEach((b) => (b.disabled = true));
  document.getElementById("btn-xp-dec").disabled = true;
  document.getElementById("btn-xp-inc").disabled = true;
  document.getElementById("btn-xp-submit").disabled = true;
  document.getElementById("xp-answer-status").textContent = t("Submitted — waiting for others…");
});

socket.on("game:count-reveal", ({ yesCount, playerCount, results }) => {
  if (currentGameId !== "x-people") return;
  document.getElementById("xp-count-display").textContent = yesCount;
  document.getElementById("xp-reveal-subtitle").textContent = t("out of {n} players said yes", { n: playerCount });
  const mine = results.find((r) => r.id === myId);
  document.getElementById("xp-my-result").textContent = mine
    ? t("You guessed {n} — +{points} points", { n: mine.prediction, points: mine.points })
    : "";
  showScreen("xpReveal");
});

// ---- Pass The Bomb: holder gets the giant PASS button, everyone else waits ----
socket.on("game:bomb-started", ({ category, holderId }) => {
  if (currentGameId !== "pass-the-bomb") return;
  document.getElementById("ptb-category").textContent = tr(category);
  updatePtbHolderUi(holderId);
  showScreen("ptbTicking");
});

socket.on("game:bomb-passed", ({ holderId }) => {
  if (currentGameId !== "pass-the-bomb") return;
  updatePtbHolderUi(holderId);
});

function updatePtbHolderUi(holderId) {
  const iAmHolder = holderId === myId;
  document.getElementById("btn-ptb-pass").style.display = iAmHolder ? "block" : "none";
  document.getElementById("ptb-holder-status").textContent = iAmHolder
    ? t("Your bomb! Talk fast!")
    : t("Phew. Someone else has the bomb.");
}

document.getElementById("btn-ptb-pass").addEventListener("click", () => {
  socket.emit("player:pass-bomb", { code: roomCode });
});

socket.on("game:bomb-exploded", ({ holderNickname }) => {
  if (currentGameId !== "pass-the-bomb") return;
  document.getElementById("ptb-boom-text").textContent = t("{name} was holding the bomb. A moment of silence, please.", { name: holderNickname });
  showScreen("ptbBoom");
});

function renderPtbTallyPlayer(listEl, booms) {
  listEl.innerHTML = "";
  booms
    .slice()
    .sort((a, b) => a.count - b.count)
    .forEach((b) => {
      const li = document.createElement("li");
      const youTag = youSuffix(b.id === myId);
      li.innerHTML = `<span>${b.nickname}${youTag}</span><span>${b.count} ${t("booms")}</span>`;
      listEl.appendChild(li);
    });
}

// ---- Secret Mission Bingo: your missions, live board, accusations ----
let smLatestBoard = [];

function renderSmMyMissions(missions) {
  const container = document.getElementById("sm-my-missions");
  container.innerHTML = "";
  missions.forEach((m) => {
    const row = document.createElement("div");
    row.className = "sm-mission-card";
    const claimBtn =
      m.status === "open"
        ? `<button class="btn-secondary" data-mission-id="${m.id}">${t("Claim")}</button>`
        : `<span class="hint">${t(m.status)}</span>`;
    row.innerHTML = `<span class="text">${tr(m.text)}</span>${claimBtn}`;
    container.appendChild(row);
  });
  container.querySelectorAll("button[data-mission-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      socket.emit("player:claim-mission", { code: roomCode, missionId: btn.dataset.missionId });
    });
  });
}

socket.on("game:your-missions", ({ missions }) => {
  if (currentGameId !== "secret-missions") return;
  renderSmMyMissions(missions);
  showScreen("smMissions");
});

function renderSmAccuseOptions() {
  const playerSelect = document.getElementById("sm-accuse-player");
  const missionSelect = document.getElementById("sm-accuse-mission");
  // Preserve the player's current picks across rebuilds (the board is
  // re-sent whenever any mission changes status).
  const prevPlayer = playerSelect.value;
  const prevMission = missionSelect.value;

  playerSelect.innerHTML = "";
  currentPlayers
    .filter((p) => p.id !== myId)
    .forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.nickname;
      playerSelect.appendChild(opt);
    });

  missionSelect.innerHTML = "";
  smLatestBoard
    .filter((m) => m.status !== "busted")
    .forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = tr(m.text);
      missionSelect.appendChild(opt);
    });

  restoreSelectValue(playerSelect, prevPlayer);
  restoreSelectValue(missionSelect, prevMission);
}

function restoreSelectValue(select, value) {
  if (!value) return;
  const exists = Array.from(select.options).some((o) => o.value === value);
  if (exists) select.value = value;
}

socket.on("game:mission-board", ({ missions, accusationsLeft }) => {
  if (currentGameId !== "secret-missions") return;
  smLatestBoard = missions;

  const container = document.getElementById("sm-public-board");
  container.innerHTML = "";
  missions.forEach((m) => {
    const row = document.createElement("div");
    row.className = `sm-board-row status-${m.status}`;
    row.innerHTML = `<span>${tr(m.text)}</span><span class="status">${t(m.status)}</span>`;
    container.appendChild(row);
  });

  renderSmAccuseOptions();

  const mine = (accusationsLeft || []).find((a) => a.id === myId);
  if (mine) {
    document.getElementById("sm-accusations-left").textContent = mine.left;
    document.getElementById("btn-sm-accuse").disabled = mine.left <= 0;
  }
});

document.getElementById("btn-sm-accuse").addEventListener("click", () => {
  const targetPlayerId = document.getElementById("sm-accuse-player").value;
  const missionId = document.getElementById("sm-accuse-mission").value;
  if (!targetPlayerId || !missionId) return;
  socket.emit("player:accuse", { code: roomCode, targetPlayerId, missionId });
  document.getElementById("sm-accuse-status").textContent = t("Accusation submitted…");
});

socket.on("game:accusation-result", ({ accuserNickname, targetNickname, hit }) => {
  if (currentGameId !== "secret-missions") return;
  document.getElementById("sm-accuse-status").textContent = hit
    ? t("{accuser} correctly busted {target}!", { accuser: accuserNickname, target: targetNickname })
    : t("{accuser} accused {target} and missed.", { accuser: accuserNickname, target: targetNickname });
});

socket.on("player:mission-action-rejected", ({ error }) => {
  if (currentGameId !== "secret-missions") return;
  document.getElementById("sm-accuse-status").textContent = tr(error);
});

function renderWwtScoreboardPlayer(listEl, scores) {
  listEl.innerHTML = "";
  scores.forEach((s) => {
    const li = document.createElement("li");
    const youTag = youSuffix(s.id === myId);
    li.innerHTML = `<span>${s.nickname}${youTag}</span><span>${s.score}</span>`;
    listEl.appendChild(li);
  });
}

let lastRenderedPlayers = [];
function renderPlayerList(players) {
  const list = document.getElementById("player-list");
  if (!list) return;
  lastRenderedPlayers = players;
  list.innerHTML = "";
  players.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = p.nickname + youSuffix(p.id === myId);
    list.appendChild(li);
  });
}

// ---- Game: audio loading (built-in/upload use <audio>, YouTube uses a
// hidden IFrame Player -- both are dispatched from the same handler based
// on the track's sourceType) ----
const audioEl = document.getElementById("audio-player");
let currentTrack = null;
let ytPlayer = null;
let ytApiReadyPromise = null;

function ensureYouTubeApiLoaded() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiReadyPromise) return ytApiReadyPromise;
  ytApiReadyPromise = new Promise((resolve) => {
    window.onYouTubeIframeAPIReady = resolve;
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(tag);
  });
  return ytApiReadyPromise;
}

function ensureYtPlayer() {
  return ensureYouTubeApiLoaded().then(() => {
    if (ytPlayer) return ytPlayer;
    return new Promise((resolve) => {
      ytPlayer = new YT.Player("youtube-player-container", {
        height: "1",
        width: "1",
        events: {
          onReady: () => resolve(ytPlayer),
          onError: () => {
            document.getElementById("ready-status").textContent =
              t("This video couldn't be loaded — ask the host to pick a different link.");
            document.getElementById("btn-ready").disabled = true;
          },
        },
      });
    });
  });
}

// The phone's lock screen / notification shade shows "now playing" details.
// Give it a neutral label so nobody can read which song they (or others) got.
function hideNowPlayingDetails() {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: "???", artist: "Party Game", album: "" });
  } catch (err) {
    // older browsers: nothing to hide
  }
}

function sameTrack(a, b) {
  if (!a || !b || a.sourceType !== b.sourceType) return false;
  return a.sourceType === "youtube" ? a.videoId === b.videoId : a.audioUrl === b.audioUrl;
}

function showReadyWaiting() {
  document.getElementById("ready-status").textContent = t("Waiting for the host to start playback…");
  document.getElementById("btn-ready").disabled = true;
}

socket.on("game:load-audio", (track) => {
  const rejoin = track.rejoin || null;
  const keepLoaded = rejoin && sameTrack(currentTrack, track);
  currentTrack = track;
  hideNowPlayingDetails();

  // Coming back to the page (app switch, screen lock) re-sends the round.
  // Reloading the same song would cut the music, so leave it alone.
  if (!keepLoaded) {
    if (track.sourceType === "youtube") {
      ensureYtPlayer().then((player) => {
        player.cueVideoById({ videoId: track.videoId, startSeconds: track.startSeconds || 0 });
      });
    } else {
      audioEl.src = track.audioUrl;
      audioEl.load();
    }
  }

  // Mid-song: game:resync follows with the screen and the position.
  if (rejoin && rejoin.phase !== "loading") return;
  if (rejoin && rejoin.ready) {
    showReadyWaiting();
  } else {
    document.getElementById("ready-status").textContent = "";
    document.getElementById("btn-ready").disabled = false;
  }
  showScreen("audioReady");
});

// Phones may refuse to start audio without a tap (after a page reload, or
// once the OS paused it in the background). Then a button asks for one tap
// and plays from where everyone else is.
let playTarget = null; // { startAt, position } of the running song

function songPositionNow() {
  if (!playTarget) return 0;
  return Math.max(0, playTarget.position + (Date.now() - playTarget.startAt));
}

function showResumeButton(show) {
  document.getElementById("btn-resume-audio").hidden = !show;
}

function playFrom(positionMs) {
  if (currentTrack && currentTrack.sourceType === "youtube") {
    if (!ytPlayer) return;
    ytPlayer.seekTo(positionMs / 1000, true);
    ytPlayer.playVideo();
    hideNowPlayingDetails();
    return;
  }
  audioEl.currentTime = positionMs / 1000;
  audioEl
    .play()
    .then(() => {
      showResumeButton(false);
      hideNowPlayingDetails();
    })
    .catch((err) => {
      console.warn("Playback failed:", err);
      showResumeButton(true);
    });
}

document.getElementById("btn-resume-audio").addEventListener("click", () => {
  if (playTarget) playFrom(songPositionNow());
});

function stopFor(pauseAtMs) {
  if (currentTrack && currentTrack.sourceType === "youtube") {
    if (ytPlayer) ytPlayer.pauseVideo();
  } else {
    audioEl.pause();
  }
  if (pauseAtMs !== undefined) playTarget = null;
  showResumeButton(false);
}

function showVoteScreen(voted) {
  selectedVoteTarget = null;
  renderVoteOptions(currentPlayers);
  if (voted) {
    document.querySelectorAll("#vote-list .vote-btn").forEach((b) => (b.disabled = true));
    document.getElementById("vote-status").textContent = t("Vote submitted — waiting for others…");
  } else {
    document.getElementById("vote-status").textContent = "";
  }
  showScreen("playing");
}

socket.on("game:resync", ({ paused, startAt, position, voted }) => {
  // Keep a vote in progress on screen; rebuild it only if it isn't showing.
  if (!screens.playing.classList.contains("active")) showVoteScreen(voted);
  if (paused) {
    stopFor(0);
    return;
  }
  playTarget = { startAt, position };
  const playing =
    currentTrack && currentTrack.sourceType === "youtube"
      ? ytPlayer && ytPlayer.getPlayerState && ytPlayer.getPlayerState() === 1
      : !audioEl.paused && audioEl.readyState > 2;
  if (playing && currentTrack.sourceType !== "youtube") {
    // Still playing: only correct a real drift, so the music doesn't hiccup.
    const drift = Math.abs(audioEl.currentTime * 1000 - songPositionNow());
    if (drift < 1500) return;
  } else if (playing) {
    return;
  }
  setTimeout(() => playFrom(songPositionNow()), Math.max(0, startAt - Date.now()));
});

document.getElementById("btn-ready").addEventListener("click", () => {
  // iOS/Android require a user gesture before audio can be played later —
  // this tap counts as that gesture. We prime playback here (play+immediately
  // pause) so the later synced play() call succeeds without another prompt.
  const markReady = () => {
    socket.emit("player:audio-ready", { code: roomCode });
    document.getElementById("ready-status").textContent = t("Waiting for the host to start playback…");
    document.getElementById("btn-ready").disabled = true;
  };

  if (currentTrack && currentTrack.sourceType === "youtube") {
    ensureYtPlayer().then((player) => {
      player.playVideo();
      setTimeout(() => player.pauseVideo(), 50);
      markReady();
    });
    return;
  }

  hideNowPlayingDetails();
  audioEl.play().then(() => {
    audioEl.pause();
    audioEl.currentTime = 0;
    markReady();
  }).catch(() => {
    // Some browsers block silent priming; still tell server we're ready —
    // playback will be attempted directly at sync time.
    markReady();
  });
});

// ---- Game: host-controlled synced playback ----
socket.on("game:play-at", ({ startAt, position }) => {
  const delay = Math.max(0, startAt - Date.now());
  playTarget = { startAt, position: position || 0 };
  setTimeout(() => playFrom(position || 0), delay);
  showVoteScreen(false);
});

socket.on("game:pause-at", ({ pauseAt }) => {
  const delay = Math.max(0, pauseAt - Date.now());
  setTimeout(() => stopFor(pauseAt), delay);
});

// ---- Voting: select a target, then a separate confirm step ----
function renderVoteOptions(players) {
  const container = document.getElementById("vote-list");
  container.innerHTML = "";
  const confirmBtn = document.getElementById("btn-confirm-vote");
  confirmBtn.disabled = true;

  const candidates = players.filter((p) => p.id !== myId && !eliminatedPlayerIds.has(p.id));
  candidates.forEach((p) => {
    const btn = document.createElement("button");
    btn.className = "vote-btn";
    btn.textContent = p.nickname;
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => selectVoteTarget(p.id, btn));
    container.appendChild(btn);
  });

  const skipBtn = document.createElement("button");
  skipBtn.className = "vote-btn";
  skipBtn.dataset.skip = "";
  skipBtn.textContent = t("Skip — no vote this round");
  skipBtn.setAttribute("aria-pressed", "false");
  skipBtn.addEventListener("click", () => selectVoteTarget("skip", skipBtn));
  container.appendChild(skipBtn);
}

function selectVoteTarget(targetId, btnEl) {
  selectedVoteTarget = targetId;
  document.querySelectorAll(".vote-btn").forEach((b) => b.classList.remove("selected"));
  // Scope aria-pressed to this list so Avalon/BotC submit-on-tap buttons stay untouched.
  btnEl.parentElement.querySelectorAll(".vote-btn").forEach((b) => b.setAttribute("aria-pressed", "false"));
  btnEl.classList.add("selected");
  btnEl.setAttribute("aria-pressed", "true");
  document.getElementById("btn-confirm-vote").disabled = false;
}

document.getElementById("btn-confirm-vote").addEventListener("click", () => {
  if (!selectedVoteTarget) return;
  document.querySelectorAll(".vote-btn").forEach((b) => (b.disabled = true));
  document.getElementById("btn-confirm-vote").disabled = true;
  socket.emit("player:vote", { code: roomCode, votedForId: selectedVoteTarget });
  document.getElementById("vote-status").textContent = t("Vote submitted — waiting for others…");
});

socket.on("player:vote-rejected", ({ reason }) => {
  if (currentGameId === "who-wrote-that") {
    wwtSelectedVote = null;
    renderWwtVoteOptions();
    document.getElementById("btn-wwt-confirm-vote").disabled = true;
    document.getElementById("wwt-vote-status").textContent = reason ? tr(reason) : t("That guess couldn't be submitted — pick again.");
    return;
  }
  selectedVoteTarget = null;
  renderVoteOptions(currentPlayers);
  document.getElementById("vote-status").textContent = reason ? tr(reason) : t("That vote couldn't be submitted — pick again.");
});

// ---- Round results ----
socket.on("game:round-results", (payload) => {
  if (currentGameId === "who-wrote-that") {
    renderWwtScoreboardPlayer(document.getElementById("wwt-round-scoreboard"), payload.scores);
    showScreen("wwtRoundResults");
    return;
  }

  const { eliminated, wasImposter, remainingActive } = payload;
  const role = roleLabel();
  // One full sentence per role/outcome so each translates as a whole.
  const VOTED_OUT = {
    imposter: {
      yes: "{name} was voted out — they were the imposter. {n} players remain.",
      no: "{name} was voted out — they were NOT the imposter. {n} players remain.",
    },
    wolf: {
      yes: "{name} was voted out — they were the wolf. {n} players remain.",
      no: "{name} was voted out — they were NOT the wolf. {n} players remain.",
    },
  };
  const text = eliminated
    ? t(VOTED_OUT[role][wasImposter ? "yes" : "no"], {
        name: eliminated.nickname + youSuffix(eliminated.id === myId),
        n: remainingActive,
      })
    : t("No one was eliminated this round. {n} players remain.", { n: remainingActive });

  if (eliminated) {
    eliminatedPlayerIds.add(eliminated.id);
    if (eliminated.id === myId) {
      iAmEliminated = true;
    }
  }

  if (iAmEliminated) {
    document.getElementById("spectator-round-text").textContent = text;
    showScreen("spectator");
  } else {
    document.getElementById("round-elimination-text").textContent = text;
    showScreen("roundResults");
  }
});

// ---- Final results ----
socket.on("game:results", (payload) => {
  if (currentGameId === "secret-missions") {
    const { winners, reveal, scores } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    const youWon = winners.some((w) => w.id === myId);
    document.getElementById("sm-winner-text").textContent =
      (winners.length > 1
        ? t("Tied: {names}!", { names: winnerNames })
        : t("{names} wins the night!", { names: winnerNames })) + youWonSuffix(youWon);
    const revealList = document.getElementById("sm-reveal-list");
    revealList.innerHTML = "";
    reveal.forEach((m) => {
      const row = document.createElement("div");
      row.className = `sm-board-row status-${m.status}`;
      row.innerHTML = `<span>${tr(m.text)}</span><span class="status">${m.ownerNickname} — ${t(m.status)}</span>`;
      revealList.appendChild(row);
    });
    renderWwtScoreboardPlayer(document.getElementById("sm-final-scoreboard"), scores);
    showScreen("smResults");
    return;
  }
  if (currentGameId === "pass-the-bomb") {
    const { winners, booms } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    const youWon = winners.some((w) => w.id === myId);
    document.getElementById("ptb-winner-text").textContent =
      winners.length > 1
        ? t("Tied fewest booms: {names}!", { names: winnerNames }) + youWonSuffix(youWon)
        : t("{names} had the fewest booms!", { names: winnerNames }) + youWonSuffix(youWon);
    renderPtbTallyPlayer(document.getElementById("ptb-final-tally"), booms);
    showScreen("ptbResults");
    return;
  }
  if (currentGameId === "x-people") {
    const { winners, scores } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    const youWon = winners.some((w) => w.id === myId);
    document.getElementById("xp-winner-text").textContent =
      (winners.length > 1
        ? t("It's a tie: {names}!", { names: winnerNames })
        : t("{names} wins!", { names: winnerNames })) + youWonSuffix(youWon);
    renderWwtScoreboardPlayer(document.getElementById("xp-final-scoreboard"), scores);
    showScreen("xpResults");
    return;
  }
  if (currentGameId === "who-wrote-that") {
    const { winners, scores } = payload;
    const winnerNames = winners.map((w) => w.nickname).join(", ");
    const youWon = winners.some((w) => w.id === myId);
    document.getElementById("wwt-winner-text").textContent =
      (winners.length > 1
        ? t("It's a tie: {names}!", { names: winnerNames })
        : t("{names} wins!", { names: winnerNames })) + youWonSuffix(youWon);
    renderWwtScoreboardPlayer(document.getElementById("wwt-final-scoreboard"), scores);
    showScreen("wwtResults");
    return;
  }

  const { imposter, winner, results } = payload;
  const role = roleLabel();
  const roleTag = `<em class="tag">${t(role === "wolf" ? "Wolf" : "Imposter")}</em>`;
  const WINNER_TEXT = {
    imposter: { crew: "Busted! The crew caught the imposter.", escaped: "Fooled you all! The imposter got away." },
    wolf: { crew: "Busted! The crew caught the wolf.", escaped: "Fooled you all! The wolf got away." },
  };
  const winnerText = t(WINNER_TEXT[role][winner === "crew" ? "crew" : "escaped"]);
  document.getElementById("imposter-reveal").textContent = imposter
    ? t("{result} It was {name}.", { result: winnerText, name: imposter.nickname })
    : winnerText;

  const list = document.getElementById("results-list");
  list.innerHTML = "";
  results.forEach((r) => {
    const li = document.createElement("li");
    if (r.wasImposter) li.classList.add("was-imposter");
    const youTag = youSuffix(r.id === myId);
    const status = r.eliminated ? t("eliminated") : t("survived");
    li.innerHTML = `<span>${r.nickname}${youTag}${r.wasImposter ? roleTag : ""}</span><span>${status}</span>`;
    list.appendChild(li);
  });

  showScreen("results");
});

socket.on("room:reset", ({ room }) => {
  iAmEliminated = false;
  eliminatedPlayerIds = new Set();
  currentGameId = null;
  renderPlayerList(room.players);
  document.getElementById("btn-ready").disabled = false;
  document.getElementById("wwt-submit-widget").style.display = "none";
  document.getElementById("wwt-submit-panel").style.display = "none";
  document.getElementById("wwt-submit-status").textContent = "";
  // Keep the saved session: the player is still in this room, and a reload
  // between games should land back in it, not on the join form.
  showScreen("waiting");
});

// The room outlives a host disconnect (a WiFi blip or a reloaded host page
// reclaims it), so a lost host only shows a notice: the player keeps their
// seat and screen, and the notice goes when the host is back.
socket.on("room:host-disconnected", () => {
  document.getElementById("host-offline-banner").hidden = false;
});

socket.on("room:host-reconnected", () => {
  document.getElementById("host-offline-banner").hidden = true;
});

// ---- Slip-Up ----
socket.on("game:your-view", ({ others }) => {
  const container = document.getElementById("slipup-others-list");
  container.innerHTML = "";
  others.forEach((o) => {
    const row = document.createElement("div");
    row.className = "slipup-entry-row";
    const icon = `<i data-ico="${o.entry.type === "action" ? "person-standing" : "mic"}" aria-hidden="true"></i>`;
    row.innerHTML = `<span>${o.nickname}</span><span>${icon} ${tr(o.entry.text)}</span>`;
    container.appendChild(row);
  });
  showScreen("slipUpPlay");
});

socket.on("game:score-update", ({ scores }) => {
  const list = document.getElementById("slipup-scoreboard-player");
  if (!list) return;
  list.innerHTML = "";
  scores
    .slice()
    .sort((a, b) => a.catchCount - b.catchCount)
    .forEach((s) => {
      const li = document.createElement("li");
      const youTag = youSuffix(s.id === myId);
      li.innerHTML = `<span>${s.nickname}${youTag}</span><span>${t("{n} caught", { n: s.catchCount })}</span>`;
      list.appendChild(li);
    });
});

socket.on("game:you-were-caught", () => {
  const toast = document.getElementById("slipup-caught-toast");
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2000);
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
    const youTag = youSuffix(r.id === myId);
    li.innerHTML = `<span>${r.nickname}${youTag}</span><span>${t("{n} caught", { n: r.catchCount })}</span>`;
    list.appendChild(li);
  });
  showScreen("results");
});

// ---- Punishment Wheel submission (room-level, independent of any game) ----
const wheelSubmitPanel = document.getElementById("wheel-submit-panel");

document.getElementById("btn-wheel-submit-toggle").addEventListener("click", () => {
  wheelSubmitPanel.classList.toggle("hidden");
});
document.getElementById("btn-wheel-submit-close").addEventListener("click", () => {
  wheelSubmitPanel.classList.add("hidden");
});

document.getElementById("btn-wheel-submit").addEventListener("click", submitPunishment);
document.getElementById("wheel-submit-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitPunishment();
});

// True while this player's submission awaits the server's confirmation
// (wheel:list-updated) or rejection (wheel:add-error).
let wheelAddPending = false;

function submitPunishment() {
  if (!roomCode) return;
  const input = document.getElementById("wheel-submit-input");
  const text = input.value.trim();
  if (!text) return;
  socket.emit("wheel:add-punishment", { code: roomCode, text });
  input.value = "";
  document.getElementById("wheel-submit-status").textContent = t("Sending…");
  wheelAddPending = true;
}

socket.on("wheel:list-updated", () => {
  if (!wheelAddPending) return;
  wheelAddPending = false;
  const status = document.getElementById("wheel-submit-status");
  status.textContent = t("Added!");
  setTimeout(() => { status.textContent = ""; }, 2000);
});

socket.on("wheel:add-error", ({ error }) => {
  wheelAddPending = false;
  document.getElementById("wheel-submit-status").textContent = tr(error);
});

// Language switch: fixed strings set by JS are swapped back by i18n.apply();
// re-render the waiting-room list so the "(you)" tag follows the language.
window.addEventListener("i18n:change", () => {
  renderPlayerList(lastRenderedPlayers);
});
