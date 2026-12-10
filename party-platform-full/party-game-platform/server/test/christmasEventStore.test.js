const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStore } = require("../christmas/eventStore");

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xmas-"));
  return path.join(dir, "christmas.json");
}

test("join creates a player with 0 points and a public id that is not the token", () => {
  const store = createStore();
  const { player } = store.join("token-aaaaaaaa", "  Alice ");
  assert.strictEqual(player.name, "Alice");
  assert.strictEqual(player.score, 0);
  assert.notStrictEqual(player.id, "token-aaaaaaaa");
  assert.deepStrictEqual(store.getByToken("token-aaaaaaaa"), player);
});

test("join rejects empty and duplicate names (case-insensitive), but the same token may rejoin", () => {
  const store = createStore();
  assert.ok(store.join("token-aaaaaaaa", "   ").error);
  store.join("token-aaaaaaaa", "Alice");
  assert.ok(store.join("token-bbbbbbbb", "alice").error);
  const again = store.join("token-aaaaaaaa", "ALICE");
  assert.strictEqual(again.player.name, "ALICE");
  assert.strictEqual(store.leaderboard().length, 1);
});

test("addPoints changes the score, logs history and validates input", () => {
  const store = createStore();
  const { player } = store.join("token-aaaaaaaa", "Alice");
  assert.strictEqual(store.addPoints(player.id, 5, "won round 1").player.score, 5);
  assert.strictEqual(store.addPoints(player.id, -2).player.score, 3);
  assert.ok(store.addPoints(player.id, 0).error);
  assert.ok(store.addPoints(player.id, 1.5).error);
  assert.ok(store.addPoints(player.id, "abc").error);
  assert.ok(store.addPoints("nope", 1).error);
  const h = store.history();
  assert.strictEqual(h.length, 2);
  assert.strictEqual(h[0].points, -2);
  assert.strictEqual(h[1].reason, "won round 1");
});

test("leaderboard sorts by score and shares rank on ties", () => {
  let clock = 0;
  const store = createStore({ now: () => ++clock });
  const a = store.join("token-aaaaaaaa", "A").player;
  const b = store.join("token-bbbbbbbb", "B").player;
  const c = store.join("token-cccccccc", "C").player;
  store.addPoints(b.id, 10);
  store.addPoints(c.id, 10);
  store.addPoints(a.id, 3);
  const board = store.leaderboard();
  assert.deepStrictEqual(board.map((p) => [p.name, p.rank]), [["B", 1], ["C", 1], ["A", 3]]);
});

test("rename, remove, resetScores and removeAll", () => {
  const store = createStore();
  const a = store.join("token-aaaaaaaa", "A").player;
  const b = store.join("token-bbbbbbbb", "B").player;
  assert.ok(store.rename(a.id, "B").error);
  assert.strictEqual(store.rename(a.id, "Ann").player.name, "Ann");
  store.addPoints(a.id, 4);
  store.resetScores();
  assert.ok(store.leaderboard().every((p) => p.score === 0));
  assert.strictEqual(store.history().length, 0);
  assert.strictEqual(store.remove(b.id).removedToken, "token-bbbbbbbb");
  assert.strictEqual(store.getByToken("token-bbbbbbbb"), null);
  assert.deepStrictEqual(store.removeAll(), ["token-aaaaaaaa"]);
  assert.strictEqual(store.leaderboard().length, 0);
});

test("state and admin password survive a restart via the JSON file", () => {
  const file = tmpFile();
  const first = createStore({ filePath: file });
  const pw = first.ensureAdminPassword();
  assert.match(pw, /^\d{6}$/);
  const a = first.join("token-aaaaaaaa", "Alice").player;
  first.addPoints(a.id, 7);

  const second = createStore({ filePath: file });
  assert.strictEqual(second.ensureAdminPassword(), pw);
  assert.ok(second.checkAdminPassword(pw));
  assert.ok(!second.checkAdminPassword("000000x"));
  assert.ok(!second.checkAdminPassword(undefined));
  assert.strictEqual(second.getByToken("token-aaaaaaaa").score, 7);
});

test("an environment password overrides the stored one", () => {
  const file = tmpFile();
  createStore({ filePath: file }).ensureAdminPassword();
  const store = createStore({ filePath: file });
  assert.strictEqual(store.ensureAdminPassword("santa2026"), "santa2026");
  assert.ok(store.checkAdminPassword("santa2026"));
});

test("a corrupt save file is set aside instead of crashing", () => {
  const file = tmpFile();
  fs.writeFileSync(file, "{not json");
  const store = createStore({ filePath: file });
  assert.strictEqual(store.leaderboard().length, 0);
  assert.ok(fs.readdirSync(path.dirname(file)).some((f) => f.includes(".corrupt-")));
});

test("merge moves points and name onto the newer device and drops the old entry", () => {
  const store = createStore();
  const old = store.join("token-oldphone1", "Alice").player;
  store.addPoints(old.id, 7, "won");
  const fresh = store.join("token-newphone1", "Alice 2").player;
  store.addPoints(fresh.id, 2);

  const result = store.merge(old.id, fresh.id);
  assert.strictEqual(result.removedToken, "token-oldphone1");
  assert.strictEqual(result.player.name, "Alice");
  assert.strictEqual(result.player.score, 9);
  assert.strictEqual(store.getByToken("token-oldphone1"), null);
  assert.strictEqual(store.getByToken("token-newphone1").score, 9);
  assert.strictEqual(store.leaderboard().length, 1);
  assert.strictEqual(store.history()[0].points, 7);

  assert.ok(store.merge(fresh.id, fresh.id).error);
  assert.ok(store.merge("nope", fresh.id).error);
});

test("merge survives a restart", () => {
  const file = tmpFile();
  const store = createStore({ filePath: file });
  const a = store.join("token-oldphone1", "Bob").player;
  store.addPoints(a.id, 4);
  const b = store.join("token-newphone1", "Bob2").player;
  store.merge(a.id, b.id);
  const reloaded = createStore({ filePath: file });
  assert.deepStrictEqual(
    reloaded.leaderboard().map((p) => [p.name, p.score]),
    [["Bob", 4]]
  );
});
