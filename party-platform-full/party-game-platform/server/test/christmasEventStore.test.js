const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStore, IMPOSTER_WIN_POINTS, CREW_WIN_POINTS } = require("../christmas/eventStore");

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xmas-"));
  return path.join(dir, "christmas.json");
}

function withPlayers(store, n) {
  return Array.from({ length: n }, (_, i) => store.join(`token-${String(i).padStart(8, "0")}`, `P${i}`).player);
}

test("the event has 3 games, the 2nd being Find the Imposter", () => {
  const games = createStore().games();
  assert.deepStrictEqual(games.map((g) => g.id), ["g1", "g2", "g3"]);
  assert.strictEqual(games[1].kind, "imposter");
});

test("join creates a player with 0 points in every game and a public id that is not the token", () => {
  const store = createStore();
  const { player } = store.join("token-aaaaaaaa", "  Alice ");
  assert.strictEqual(player.name, "Alice");
  assert.deepStrictEqual(player.scores, { g1: 0, g2: 0, g3: 0 });
  assert.strictEqual(player.total, 0);
  assert.notStrictEqual(player.id, "token-aaaaaaaa");
  assert.deepStrictEqual(store.getByToken("token-aaaaaaaa"), player);
});

test("join rejects empty and duplicate names (case-insensitive), but the same token may rejoin", () => {
  const store = createStore();
  assert.ok(store.join("token-aaaaaaaa", "   ").error);
  store.join("token-aaaaaaaa", "Alice");
  assert.ok(store.join("token-bbbbbbbb", "alice").error);
  assert.strictEqual(store.join("token-aaaaaaaa", "ALICE").player.name, "ALICE");
  assert.strictEqual(store.leaderboard().length, 1);
});

test("addPoints is per game, totals add up, history records the game, input is validated", () => {
  const store = createStore();
  const { player } = store.join("token-aaaaaaaa", "Alice");
  store.addPoints(player.id, "g1", 5, "won round 1");
  const after = store.addPoints(player.id, "g3", -2).player;
  assert.deepStrictEqual(after.scores, { g1: 5, g2: 0, g3: -2 });
  assert.strictEqual(after.total, 3);
  assert.ok(store.addPoints(player.id, "g1", 0).error);
  assert.ok(store.addPoints(player.id, "g1", 1.5).error);
  assert.ok(store.addPoints(player.id, "nope", 1).error);
  assert.ok(store.addPoints("nope", "g1", 1).error);
  const h = store.history();
  assert.strictEqual(h.length, 2);
  assert.strictEqual(h[0].gameId, "g3");
  assert.strictEqual(h[1].reason, "won round 1");
});

test("leaderboard sorts by total and shares rank on ties", () => {
  let clock = 0;
  const store = createStore({ now: () => ++clock });
  const [a, b, c] = withPlayers(store, 3);
  store.addPoints(b.id, "g1", 10);
  store.addPoints(c.id, "g1", 4);
  store.addPoints(c.id, "g3", 6);
  store.addPoints(a.id, "g2", 3);
  assert.deepStrictEqual(store.leaderboard().map((p) => [p.name, p.rank]), [["P1", 1], ["P2", 1], ["P0", 3]]);
});

test("renameGame, renamePlayer, remove, resetScores and removeAll", () => {
  const store = createStore();
  const [a, b] = withPlayers(store, 2);
  assert.strictEqual(store.renameGame("g1", " Gift Relay ").game.name, "Gift Relay");
  assert.ok(store.renameGame("g1", " ").error);
  assert.ok(store.renamePlayer(a.id, "P1").error);
  assert.strictEqual(store.renamePlayer(a.id, "Ann").player.name, "Ann");
  store.addPoints(a.id, "g1", 4);
  store.resetScores();
  assert.ok(store.leaderboard().every((p) => p.total === 0));
  assert.strictEqual(store.history().length, 0);
  assert.strictEqual(store.remove(b.id).removedToken, "token-00000001");
  assert.strictEqual(store.removeAll().length, 1);
  assert.strictEqual(store.leaderboard().length, 0);
});

test("generatePlan makes 5 rounds where everyone plays every round in groups of 3-4", () => {
  const store = createStore();
  assert.ok(store.generatePlan().error, "needs at least 3 players");
  const players = withPlayers(store, 8);
  const plan = store.generatePlan().plan;
  assert.strictEqual(plan.rounds.length, 5);
  assert.strictEqual(plan.current, 0);
  for (const round of plan.rounds) {
    const ids = round.groups.flatMap((g) => g.members.map((m) => m.id));
    assert.deepStrictEqual(ids.slice().sort(), players.map((p) => p.id).sort());
    assert.deepStrictEqual(round.groups.map((g) => g.members.length), [4, 4]);
  }
  assert.ok(store.setCurrentRound(4).error === undefined);
  assert.strictEqual(store.getPlan().current, 4);
  assert.ok(store.setCurrentRound(5).error);
});

test("generatePlan with playerIds plans only the picked players, each playing all 5 rounds in groups of 4", () => {
  const store = createStore();
  const players = withPlayers(store, 10);
  const picked = players.slice(0, 8).map((p) => p.id);
  const plan = store.generatePlan({ playerIds: picked.concat(["no-such-id", picked[0]]) }).plan;
  assert.strictEqual(plan.rounds.length, 5);
  const plays = new Map();
  for (const round of plan.rounds) {
    assert.deepStrictEqual(round.groups.map((g) => g.members.length), [4, 4]);
    for (const g of round.groups) for (const m of g.members) plays.set(m.id, (plays.get(m.id) || 0) + 1);
  }
  assert.deepStrictEqual([...plays.keys()].sort(), picked.slice().sort());
  for (const n of plays.values()) assert.strictEqual(n, 5);
  assert.ok(store.generatePlan({ playerIds: picked.slice(0, 2) }).error, "needs at least 3 picked players");
  assert.ok(store.generatePlan({ playerIds: ["x", "y", "z"] }).error, "unknown ids do not count");
  assert.strictEqual(store.getPlan().id, plan.id, "a failed roll keeps the old plan");
});

test("recordResult gives points, and re-recording or clearing takes the old points back", () => {
  const store = createStore();
  withPlayers(store, 4);
  const plan = store.generatePlan().plan;
  const members = plan.rounds[0].groups[0].members.map((m) => m.id);
  const [imp, ...crew] = members;
  const g2 = (id) => store.leaderboard().find((p) => p.id === id).scores.g2;

  assert.ok(store.recordResult(0, 0, "someone-else", "crew").error);
  assert.ok(store.recordResult(0, 0, imp, "draw").error);

  store.recordResult(0, 0, imp, "crew");
  assert.strictEqual(g2(imp), 0);
  crew.forEach((id) => assert.strictEqual(g2(id), CREW_WIN_POINTS));

  store.recordResult(0, 0, imp, "imposter"); // correct a misclick
  assert.strictEqual(g2(imp), IMPOSTER_WIN_POINTS);
  crew.forEach((id) => assert.strictEqual(g2(id), 0));
  assert.deepStrictEqual(store.getPlan().rounds[0].groups[0].result, { imposterId: imp, winner: "imposter" });

  store.recordResult(0, 0, null, null); // clear
  members.forEach((id) => assert.strictEqual(g2(id), 0));
  assert.strictEqual(store.getPlan().rounds[0].groups[0].result, null);
});

test("state and admin password survive a restart via the JSON file", () => {
  const file = tmpFile();
  const first = createStore({ filePath: file });
  const pw = first.ensureAdminPassword();
  assert.match(pw, /^\d{6}$/);
  const [a] = withPlayers(first, 3);
  first.addPoints(a.id, "g3", 7);
  first.renameGame("g1", "Gift Relay");
  first.generatePlan();

  const second = createStore({ filePath: file });
  assert.strictEqual(second.ensureAdminPassword(), pw);
  assert.ok(second.checkAdminPassword(pw));
  assert.ok(!second.checkAdminPassword("000000x"));
  assert.ok(!second.checkAdminPassword(undefined));
  assert.strictEqual(second.getByToken("token-00000000").scores.g3, 7);
  assert.strictEqual(second.games()[0].name, "Gift Relay");
  assert.strictEqual(second.getPlan().rounds.length, 5);
});

test("an old single-score save file moves its points into game 1", () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({
    players: { "token-aaaaaaaa": { publicId: "abc", name: "Old", score: 9, joinedAt: 1 } },
    history: [],
  }));
  assert.deepStrictEqual(createStore({ filePath: file }).getByToken("token-aaaaaaaa").scores, { g1: 9, g2: 0, g3: 0 });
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

test("a hosted game's result is recorded by session token, once per group link", () => {
  const store = createStore();
  const players = withPlayers(store, 4);
  const plan = store.generatePlan().plan;
  const tokenOf = (id) => `token-${String(players.findIndex((p) => p.id === id)).padStart(8, "0")}`;
  const [imp, ...crew] = plan.rounds[0].groups[0].members.map((m) => m.id);

  assert.ok(store.setGroupRoom(plan.id + 1, 0, 0, "ABCD").error, "stale plan id is refused");
  assert.deepStrictEqual(store.setGroupRoom(plan.id, 0, 0, "ABCD"), {});
  assert.deepStrictEqual(store.getPlan().rounds[0].groups[0].room, { code: "ABCD", status: "playing" });

  assert.deepStrictEqual(store.recordGameResult(plan.id, 0, 0, tokenOf(imp), "imposter"), {});
  const g2 = (id) => store.leaderboard().find((p) => p.id === id).scores.g2;
  assert.strictEqual(g2(imp), IMPOSTER_WIN_POINTS);
  crew.forEach((id) => assert.strictEqual(g2(id), 0));
  assert.strictEqual(store.getPlan().rounds[0].groups[0].room.status, "finished");

  // An imposter who isn't a member (e.g. a stranger joined the room) gives no points.
  assert.ok(store.recordGameResult(plan.id, 0, 0, "token-unknown1", "crew").error);
  assert.strictEqual(store.getPlan().rounds[0].groups[0].room.status, "unmatched");
  assert.strictEqual(g2(imp), IMPOSTER_WIN_POINTS);
});

test("admin adds players by name; a phone joining with that name claims the player and keeps points", () => {
  const store = createStore();
  const res = store.addPlayers("Ann, Bob\nCindy，Ann");
  assert.strictEqual(res.added.length, 3);
  assert.deepStrictEqual(res.skipped, ["Ann"]);
  const ann = store.leaderboard().find((p) => p.name === "Ann");
  assert.strictEqual(ann.hasPhone, false);
  store.addPoints(ann.id, "g1", 5);

  const claimed = store.join("token-aaaaaaaa", "ann");
  assert.strictEqual(claimed.claimed, true);
  assert.strictEqual(claimed.player.id, ann.id);
  assert.strictEqual(claimed.player.scores.g1, 5);
  assert.strictEqual(claimed.player.name, "Ann", "keeps the admin's spelling");
  assert.strictEqual(store.getByToken("token-aaaaaaaa").hasPhone, true);

  assert.ok(store.join("token-bbbbbbbb", "Ann").error, "a claimed name can't be taken by another phone");
  assert.ok(store.join("token-aaaaaaaa", "Bob").error, "a phone can't swap onto another player");
  assert.strictEqual(store.leaderboard().length, 3);
});

test("unlinkPhone turns a player back to name-only so another phone can claim it", () => {
  const store = createStore();
  const { player } = store.join("token-aaaaaaaa", "Ann");
  assert.strictEqual(store.unlinkPhone(player.id).removedToken, "token-aaaaaaaa");
  assert.strictEqual(store.getByToken("token-aaaaaaaa"), null);
  assert.strictEqual(store.join("token-bbbbbbbb", "Ann").player.id, player.id);
});

test("players added without a phone can be grouped and scored; their result can't be auto-read", () => {
  const store = createStore();
  store.addPlayers("A,B,C,D");
  const plan = store.generatePlan().plan;
  assert.strictEqual(plan.rounds[0].groups[0].members.length, 4);
  assert.ok(store.recordGameResult(plan.id, 0, 0, "token-nobody00", "crew").error);
});

test("song library: add songs in categories, validate, edit, remove, survive restart", () => {
  const file = tmpFile();
  const store = createStore({ filePath: file, fileExists: (url) => url !== "/uploads/gone.mp3" });

  const added = store.addSongs([
    { type: "upload", url: "/uploads/abc-123.mp3", name: "Jingle Bells", category: " Fast ", startSeconds: 12.7 },
    { type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ", startSeconds: 30, category: "Fast" },
  ]);
  assert.ok(!added.error, added.error);
  const [a, b] = added.songs;
  assert.strictEqual(a.category, "Fast");
  assert.deepStrictEqual(a.track, { sourceType: "upload", audioUrl: "/uploads/abc-123.mp3", startSeconds: 12 });
  assert.deepStrictEqual(b.track, { sourceType: "youtube", videoId: "dQw4w9WgXcQ", startSeconds: 30 });
  assert.strictEqual(b.name, "YouTube dQw4w9WgXcQ");

  assert.ok(store.addSongs([{ type: "upload", url: "/uploads/gone.mp3" }]).error);
  assert.ok(store.addSongs([{ type: "upload", url: "/etc/passwd" }]).error);
  assert.ok(store.addSongs([{ type: "youtube", url: "not a link" }]).error);
  assert.ok(store.addSongs([{ type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ", startSeconds: -1 }]).error);
  assert.strictEqual(store.addSongs([
    { type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ" },
    { type: "youtube", url: "nope" },
  ]).error !== undefined, true, "one bad song adds none");
  assert.strictEqual(store.songs().length, 2);

  const c = store.addSongs([{ type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ" }]).songs[0];
  assert.strictEqual(c.category, "Uncategorized");
  assert.deepStrictEqual(store.updateSong(c.id, { category: "Slow", name: "Silent Night" }), {});
  assert.deepStrictEqual(store.songCategories([a.id]), [
    { name: "Fast", count: 2, used: 1 },
    { name: "Slow", count: 1, used: 0 },
  ]);

  assert.strictEqual(createStore({ filePath: file }).songs().length, 3);
  assert.deepStrictEqual(store.removeSong(c.id), {});
  assert.ok(store.removeSong(c.id).error);
  assert.ok(store.updateSong(c.id, { name: "x" }).error);
});

test("drawSongPair picks two different songs from one category, preferring unplayed ones", () => {
  const store = createStore();
  const ids = store.addSongs(
    ["A", "B", "C", "D"].map((name) => ({ type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ", name, category: "Fast" }))
  ).songs.map((x) => x.id);
  store.addSongs([{ type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ", name: "Lonely", category: "Slow" }]);

  assert.ok(store.drawSongPair("Slow").error, "needs 2 songs");
  assert.ok(store.drawSongPair("Nope").error);
  for (let i = 0; i < 30; i++) {
    const d = store.drawSongPair("Fast");
    assert.notStrictEqual(d.normalSong.id, d.imposterSong.id);
    assert.strictEqual(d.category, "Fast");
  }
  // Only C and D unplayed -> those two are used.
  for (let i = 0; i < 20; i++) {
    const d = store.drawSongPair("Fast", [ids[0], ids[1]]);
    assert.deepStrictEqual([d.normalSong.name, d.imposterSong.name].sort(), ["C", "D"]);
  }
  // Fewer than 2 unplayed -> falls back to the whole category.
  const d = store.drawSongPair("Fast", ids.slice(0, 3));
  assert.notStrictEqual(d.normalSong.id, d.imposterSong.id);
});

test("an old save with song pairs is split into single songs", () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({
    players: {},
    songPairs: [{
      id: "p1", label: "x", normalName: "N", imposterName: "I", addedAt: 1,
      normal: { sourceType: "youtube", videoId: "dQw4w9WgXcQ", startSeconds: 0 },
      imposter: { sourceType: "youtube", videoId: "dQw4w9WgXcQ", startSeconds: 5 },
    }],
  }));
  const songs = createStore({ filePath: file }).songs();
  assert.deepStrictEqual(songs.map((x) => [x.name, x.category]), [["N", "Uncategorized"], ["I", "Uncategorized"]]);
});

test("merge moves points game by game and the name onto the newer device", () => {
  const store = createStore();
  const old = store.join("token-oldphone1", "Alice").player;
  store.addPoints(old.id, "g1", 7, "won");
  store.addPoints(old.id, "g3", 1);
  const fresh = store.join("token-newphone1", "Alice 2").player;
  store.addPoints(fresh.id, "g1", 2);

  const result = store.merge(old.id, fresh.id);
  assert.strictEqual(result.removedToken, "token-oldphone1");
  assert.strictEqual(result.player.name, "Alice");
  assert.deepStrictEqual(result.player.scores, { g1: 9, g2: 0, g3: 1 });
  assert.strictEqual(result.player.total, 10);
  assert.strictEqual(store.getByToken("token-oldphone1"), null);
  assert.strictEqual(store.getByToken("token-newphone1").total, 10);
  assert.strictEqual(store.leaderboard().length, 1);
  assert.strictEqual(store.history()[0].kind, "merge");
  assert.strictEqual(store.history()[0].points, 8);
  assert.ok(store.history().every((h) => h.playerId === fresh.id));

  assert.ok(store.merge(fresh.id, fresh.id).error);
  assert.ok(store.merge("nope", fresh.id).error);
});

test("merge onto a name-only entry keeps the phone, and swaps the old entry in the groups", () => {
  const store = createStore();
  const players = withPlayers(store, 4);
  const plan = store.generatePlan().plan;
  const old = players[0];
  const nameOnly = store.addPlayers("Zed").added[0];
  const result = store.merge(old.id, nameOnly.id);
  assert.strictEqual(result.removedToken, null, "the phone moves with the points");
  assert.strictEqual(store.getByToken("token-00000000").id, nameOnly.id);
  const ids = store.getPlan().rounds.flatMap((r) => r.groups.flatMap((g) => g.members.map((m) => m.id)));
  assert.ok(!ids.includes(old.id));
  assert.ok(ids.includes(nameOnly.id));
  assert.strictEqual(plan.rounds.length, store.getPlan().rounds.length);

  // Both already in the groups: refused rather than doubling someone up.
  assert.ok(store.merge(players[1].id, players[2].id).error);
});

test("merge survives a restart", () => {
  const file = tmpFile();
  const store = createStore({ filePath: file });
  const a = store.join("token-oldphone1", "Bob").player;
  store.addPoints(a.id, "g1", 4);
  const b = store.join("token-newphone1", "Bob2").player;
  store.merge(a.id, b.id);
  const reloaded = createStore({ filePath: file });
  assert.deepStrictEqual(reloaded.leaderboard().map((p) => [p.name, p.total]), [["Bob", 4]]);
});

test("a name linked to another phone explains how to merge", () => {
  const store = createStore();
  store.join("token-aaaaaaaa", "Ann");
  assert.match(store.join("token-bbbbbbbb", "Ann").error, /merge/);
});

test("music-folder songs pool with library songs by category, and played ones are avoided", () => {
  const store = createStore();
  store.addSongs([{ type: "youtube", url: "https://youtu.be/dQw4w9WgXcQ", name: "Lib", category: "Fast" }]);
  const folder = [
    { id: "music:Fast/a.mp3", relPath: "Fast/a.mp3", name: "A", category: "Fast", played: false, track: { sourceType: "upload", audioUrl: "/music/Fast/a.mp3", startSeconds: 0 } },
    { id: "music:Fast/b.mp3", relPath: "Fast/b.mp3", name: "B", category: "Fast", played: true, track: { sourceType: "upload", audioUrl: "/music/Fast/b.mp3", startSeconds: 0 } },
    { id: "music:loose.mp3", relPath: "loose.mp3", name: "Loose", category: "", played: false, track: { sourceType: "upload", audioUrl: "/music/loose.mp3", startSeconds: 0 } },
  ];
  assert.deepStrictEqual(store.songCategories([], folder), [
    { name: "Fast", count: 3, used: 1 },
    { name: "Uncategorized", count: 1, used: 0 },
  ]);
  for (let i = 0; i < 20; i++) {
    const d = store.drawSongPair("Fast", [], folder);
    assert.deepStrictEqual([d.normalSong.name, d.imposterSong.name].sort(), ["A", "Lib"], "played B is skipped");
    assert.deepStrictEqual(d.relPaths, ["Fast/a.mp3"]);
  }
  assert.ok(store.drawSongPair("Uncategorized", [], folder).error, "one song is not enough");
});

test("scores and ranks are hidden from guests until the admin shows them", () => {
  const store = createStore();
  const [a, b] = withPlayers(store, 2);
  store.addPoints(b.id, "g1", 5, "");
  assert.strictEqual(store.scoresVisible(), false, "hidden by default");
  const hidden = store.publicLeaderboard();
  assert.deepStrictEqual(hidden.map((p) => p.name), ["P0", "P1"], "join order, so the order gives nothing away");
  for (const p of hidden) {
    assert.strictEqual(p.total, undefined);
    assert.strictEqual(p.rank, undefined);
    assert.strictEqual(p.scores, undefined);
  }
  assert.strictEqual(store.publicPlayer(store.getByToken("token-00000001")).total, undefined);
  assert.strictEqual(store.leaderboard()[0].total, 5, "the admin still sees everything");

  store.setScoresVisible(true);
  assert.strictEqual(store.scoresVisible(), true);
  assert.deepStrictEqual(store.publicLeaderboard().map((p) => [p.name, p.total, p.rank]), [["P1", 5, 1], ["P0", 0, 2]]);
  assert.strictEqual(store.publicPlayer(store.getByToken("token-00000001")).total, 5);
  assert.ok(a);
});
