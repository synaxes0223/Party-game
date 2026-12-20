const test = require("node:test");
const assert = require("node:assert");
const { createStore } = require("../christmas/eventStore");

function setup(n = 4) {
  let clock = 1000;
  const store = createStore({ now: () => ++clock });
  const tokens = Array.from({ length: n }, (_, i) => `token-${String(i).padStart(8, "0")}`);
  const players = tokens.map((tk, i) => store.join(tk, `P${i}`).player);
  return { store, tokens, players };
}

test("a vote needs a title, and only one vote can be open at a time", () => {
  const { store } = setup();
  assert.ok(store.startVote("   ").error);
  const { vote } = store.startVote("  Tonight's MVP ");
  assert.strictEqual(vote.title, "Tonight's MVP");
  assert.strictEqual(vote.status, "open");
  assert.ok(store.startVote("Another").error, "already one open");
});

test("players vote for someone else, may change their vote, and cannot vote for themselves", () => {
  const { store, tokens, players } = setup();
  store.startVote("MVP");
  assert.ok(store.castVote(tokens[0], players[0].id).error, "no self-vote");
  assert.ok(store.castVote(tokens[0], "nobody").error, "unknown candidate");
  assert.ok(store.castVote("token-unknown0", players[1].id).error, "must have joined");
  assert.strictEqual(store.castVote(tokens[0], players[1].id).candidateId, players[1].id);
  store.castVote(tokens[0], players[2].id); // changed mind
  store.castVote(tokens[1], players[2].id);
  const view = store.voteView();
  assert.strictEqual(view.voterCount, 2);
  assert.strictEqual(view.results, undefined, "no tallies while open");
  assert.deepStrictEqual(view.votedIds.sort(), [players[0].id, players[1].id].sort());
  assert.strictEqual(store.myVote(tokens[0]).candidateId, players[2].id);
  assert.strictEqual(store.myVote(tokens[3]).candidateId, null);
});

test("ending a vote ranks by votes with shared ranks, and results go public only once revealed", () => {
  const { store, tokens, players } = setup(5);
  const id = store.startVote("MVP").vote.id;
  store.castVote(tokens[0], players[1].id);
  store.castVote(tokens[2], players[1].id);
  store.castVote(tokens[1], players[3].id);
  store.castVote(tokens[3], players[4].id);
  store.castVote(tokens[4], players[3].id);
  const ended = store.endVote();
  assert.strictEqual(ended.vote.status, "closed");
  assert.deepStrictEqual(
    ended.vote.results.map((r) => [r.name, r.votes, r.rank]),
    [["P1", 2, 1], ["P3", 2, 1], ["P4", 1, 3]]
  );
  assert.ok(store.castVote(tokens[0], players[2].id).error, "closed");
  assert.strictEqual(store.voteView().results, undefined, "hidden until revealed");
  assert.ok(store.markVoteRevealed(id).vote);
  assert.strictEqual(store.voteView().results.length, 3);
  assert.strictEqual(store.voteView().revealed, true);
});

test("past votes are kept newest first and can be deleted; a new vote can start after the last one ends", () => {
  const { store, tokens, players } = setup();
  const first = store.startVote("Best dressed").vote.id;
  store.castVote(tokens[0], players[1].id);
  store.endVote();
  const second = store.startVote("MVP").vote.id;
  assert.notStrictEqual(first, second);
  assert.deepStrictEqual(store.voteList().map((v) => v.title), ["MVP", "Best dressed"]);
  assert.strictEqual(store.myVote(tokens[0]).candidateId, null, "a new vote starts empty");
  assert.strictEqual(store.voteResults(first).vote.results[0].name, "P1");
  store.deleteVote(second);
  assert.deepStrictEqual(store.voteList().map((v) => v.title), ["Best dressed"]);
  assert.strictEqual(store.voteView().id, first, "phones show the latest remaining vote");
});

test("merging players moves their ballots; removing everyone clears votes", () => {
  const { store, tokens, players } = setup();
  store.startVote("MVP");
  store.castVote(tokens[0], players[1].id);
  store.merge(players[1].id, players[2].id);
  store.endVote();
  const res = store.voteResults(store.voteList()[0].id).vote.results;
  assert.deepStrictEqual(res.map((r) => [r.id, r.votes]), [[players[2].id, 1]]);
  store.removeAll();
  assert.strictEqual(store.voteView(), null);
});

test("votes survive a restart", () => {
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "xmas-vote-")), "christmas.json");
  const a = createStore({ filePath: file });
  const tk = ["token-aaaaaaaa", "token-bbbbbbbb"];
  const p = tk.map((t, i) => a.join(t, `N${i}`).player);
  a.startVote("MVP");
  a.castVote(tk[0], p[1].id);
  const b = createStore({ filePath: file });
  assert.strictEqual(b.voteView().voterCount, 1);
  assert.strictEqual(b.myVote(tk[0]).candidateId, p[1].id);
});
