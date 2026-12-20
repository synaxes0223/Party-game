// voting.js
// The Christmas event's votes ("Tonight's MVP", "Best dressed"…): the admin
// opens a vote with a title, every guest who joined on a phone picks one other
// guest, and when the admin ends it the ranking is revealed on the big screen.
//
// Tallies stay secret while a vote is open (only how many have voted is
// shown), and stay off the guests' phones until the admin has finished the
// reveal. Who voted for whom is never sent anywhere.
//
// Lives inside the event state (state.votes.sessions, newest first) so it is
// saved with everything else; eventStore wires it in.

const crypto = require("crypto");

const MAX_TITLE_LENGTH = 60;
const MAX_SESSIONS = 50;

function createVoting({ getState, save, now, findByToken, findByPublicId, allPlayers }) {
  function sessions() {
    const state = getState();
    if (!state.votes || !Array.isArray(state.votes.sessions)) state.votes = { sessions: [] };
    return state.votes.sessions;
  }

  function latest() {
    return sessions()[0] || null;
  }

  function find(id) {
    return sessions().find((s) => s.id === id) || null;
  }

  // Ballots whose voter and candidate are both still in the event.
  function validBallots(session) {
    return Object.entries(session.ballots).filter(
      ([voter, candidate]) => findByPublicId(voter) && findByPublicId(candidate) && voter !== candidate
    );
  }

  // Most votes first, ties by name; tied entries share a rank (1, 1, 3).
  function results(session) {
    const counts = new Map();
    for (const [, candidate] of validBallots(session)) counts.set(candidate, (counts.get(candidate) || 0) + 1);
    const list = [...counts.entries()]
      .map(([id, votes]) => ({ id, name: findByPublicId(id).name, votes }))
      .sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
    list.forEach((r, i) => {
      r.rank = i > 0 && r.votes === list[i - 1].votes ? list[i - 1].rank : i + 1;
    });
    return list;
  }

  function summary(session, { withResults }) {
    const ballots = validBallots(session);
    const view = {
      id: session.id,
      title: session.title,
      status: session.status,
      revealed: Boolean(session.revealed),
      startedAt: session.startedAt,
      endedAt: session.endedAt || null,
      voterCount: ballots.length,
      eligibleCount: allPlayers().filter((p) => p.token).length,
      votedIds: ballots.map(([voter]) => voter),
    };
    if (withResults) view.results = results(session);
    return view;
  }

  // What every screen sees: the latest vote, with results once revealed.
  function voteView() {
    const s = latest();
    return s ? summary(s, { withResults: Boolean(s.revealed) }) : null;
  }

  // Admin list: all votes, results only for revealed ones (an ended vote's
  // tallies stay a surprise until its reveal).
  function voteList() {
    return sessions().map((s) => summary(s, { withResults: Boolean(s.revealed) }));
  }

  // Admin, for playing the reveal.
  function voteResults(id) {
    const s = find(id);
    if (!s) return { error: "No such vote." };
    if (s.status !== "closed") return { error: "End the vote first." };
    return { vote: summary(s, { withResults: true }) };
  }

  function startVote(title) {
    const clean = typeof title === "string" ? title.trim().slice(0, MAX_TITLE_LENGTH) : "";
    if (!clean) return { error: "Give the vote a title." };
    const open = latest();
    if (open && open.status === "open") return { error: "A vote is already open. End it first." };
    const session = {
      id: `v${crypto.randomBytes(5).toString("hex")}`,
      title: clean,
      status: "open",
      revealed: false,
      startedAt: now(),
      endedAt: null,
      ballots: {},
    };
    sessions().unshift(session);
    sessions().length = Math.min(sessions().length, MAX_SESSIONS);
    save();
    return { vote: summary(session, { withResults: false }) };
  }

  function castVote(token, candidateId) {
    const s = latest();
    if (!s || s.status !== "open") return { error: "Voting is closed." };
    const voter = findByToken(token);
    if (!voter) return { error: "Join first to vote." };
    const candidate = findByPublicId(String(candidateId || ""));
    if (!candidate) return { error: "Player not found." };
    if (candidate.publicId === voter.publicId) return { error: "You can't vote for yourself." };
    s.ballots[voter.publicId] = candidate.publicId;
    save();
    return { voteId: s.id, candidateId: candidate.publicId };
  }

  // The caller's ballot in the latest vote.
  function myVote(token) {
    const s = latest();
    const voter = findByToken(token);
    if (!s || !voter) return { voteId: s ? s.id : null, candidateId: null };
    const candidate = s.ballots[voter.publicId];
    return { voteId: s.id, candidateId: candidate && findByPublicId(candidate) ? candidate : null };
  }

  function endVote() {
    const s = latest();
    if (!s || s.status !== "open") return { error: "No vote is open." };
    s.status = "closed";
    s.endedAt = now();
    save();
    return { vote: summary(s, { withResults: true }) };
  }

  function markVoteRevealed(id) {
    const s = find(id);
    if (!s) return { error: "No such vote." };
    if (s.status !== "closed") return { error: "End the vote first." };
    s.revealed = true;
    save();
    return { vote: summary(s, { withResults: true }) };
  }

  function deleteVote(id) {
    const list = sessions();
    const i = list.findIndex((s) => s.id === id);
    if (i === -1) return { error: "No such vote." };
    list.splice(i, 1);
    save();
    return {};
  }

  // Two entries for one guest were merged: their ballots follow. If both had
  // voted, the kept entry's ballot stays; a ballot that would now be for
  // oneself is dropped.
  function movePlayer(fromId, intoId) {
    for (const s of sessions()) {
      const moved = {};
      for (const [voter, candidate] of Object.entries(s.ballots)) {
        const v = voter === fromId ? intoId : voter;
        const c = candidate === fromId ? intoId : candidate;
        if (v === c) continue;
        if (voter === fromId && s.ballots[intoId]) continue;
        moved[v] = c;
      }
      s.ballots = moved;
    }
  }

  function clearAll() {
    getState().votes = { sessions: [] };
  }

  return {
    voteView,
    voteList,
    voteResults,
    startVote,
    castVote,
    myVote,
    endVote,
    markVoteRevealed,
    deleteVote,
    movePlayer,
    clearAll,
  };
}

module.exports = { createVoting, MAX_TITLE_LENGTH };
