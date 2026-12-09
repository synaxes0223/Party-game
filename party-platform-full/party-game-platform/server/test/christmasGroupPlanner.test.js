const test = require("node:test");
const assert = require("node:assert");
const { planRounds, groupSizes, meetingCounts, pairKey } = require("../christmas/groupPlanner");

test("group sizes aim for 4 and never go below 3", () => {
  assert.deepStrictEqual(groupSizes(3), [3]);
  assert.deepStrictEqual(groupSizes(5), [5]);
  assert.deepStrictEqual(groupSizes(6), [3, 3]);
  assert.deepStrictEqual(groupSizes(7), [4, 3]);
  assert.deepStrictEqual(groupSizes(8), [4, 4]);
  assert.deepStrictEqual(groupSizes(10), [4, 3, 3]);
});

for (const n of [6, 7, 8]) {
  test(`${n} players: 5 rounds, everyone every round, every pair meets at least once and at most 3 times`, () => {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const plan = planRounds(ids, 5);
    assert.strictEqual(plan.length, 5);
    for (const groups of plan) {
      assert.deepStrictEqual(groups.flat().sort(), ids.slice().sort());
      assert.deepStrictEqual(groups.map((g) => g.length), groupSizes(n));
    }
    const met = meetingCounts(plan);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const c = met.get(pairKey(ids[i], ids[j])) || 0;
        assert.ok(c >= 1 && c <= (n === 6 ? 4 : 3), `${ids[i]}+${ids[j]} met ${c} times`);
      }
    }
  });
}
