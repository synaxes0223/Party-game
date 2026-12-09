// groupPlanner.js
// Splits players into small groups for several rounds so that people play
// with as many different people as possible.
//
// Everyone plays every round. Groups aim for TARGET_SIZE (4) and never go
// below MIN_SIZE (3, the smallest Find the Imposter game): 8 players -> 4+4,
// 7 -> 4+3, 6 -> 3+3, 5 or fewer -> one group.
//
// Mixing: each round is built by many random tries, each improved by swapping
// players between groups, keeping the split whose pairs have met least so far
// (cost = sum over same-group pairs of (times already together)^2, so a third
// meeting costs far more than a second).

const TARGET_SIZE = 4;
const MIN_SIZE = 3;

function groupSizes(n) {
  if (n <= 0) return [];
  if (n < MIN_SIZE * 2) return [n];
  const count = Math.max(1, Math.round(n / TARGET_SIZE));
  const sizes = [];
  for (let i = 0; i < count; i++) {
    sizes.push(Math.floor(n / count) + (i < n % count ? 1 : 0));
  }
  return sizes;
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function shuffle(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function groupCost(group, met) {
  let cost = 0;
  for (let i = 0; i < group.length; i++) {
    for (let j = i + 1; j < group.length; j++) {
      const c = met.get(pairKey(group[i], group[j])) || 0;
      cost += c * c;
    }
  }
  return cost;
}

function splitCost(groups, met) {
  return groups.reduce((sum, g) => sum + groupCost(g, met), 0);
}

// Swap players between groups while any swap lowers the cost.
function improve(groups, met) {
  let improved = true;
  while (improved) {
    improved = false;
    for (let g1 = 0; g1 < groups.length; g1++) {
      for (let g2 = g1 + 1; g2 < groups.length; g2++) {
        for (let i = 0; i < groups[g1].length; i++) {
          for (let j = 0; j < groups[g2].length; j++) {
            const before = groupCost(groups[g1], met) + groupCost(groups[g2], met);
            [groups[g1][i], groups[g2][j]] = [groups[g2][j], groups[g1][i]];
            const after = groupCost(groups[g1], met) + groupCost(groups[g2], met);
            if (after < before) {
              improved = true;
            } else {
              [groups[g1][i], groups[g2][j]] = [groups[g2][j], groups[g1][i]];
            }
          }
        }
      }
    }
  }
  return groups;
}

function bestSplit(players, met, random, tries) {
  const sizes = groupSizes(players.length);
  let best = null;
  let bestCost = Infinity;
  for (let t = 0; t < tries; t++) {
    const order = shuffle(players, random);
    const groups = [];
    let at = 0;
    for (const size of sizes) {
      groups.push(order.slice(at, at + size));
      at += size;
    }
    improve(groups, met);
    const cost = splitCost(groups, met);
    if (cost < bestCost) {
      best = groups;
      bestCost = cost;
      if (cost === 0) break;
    }
  }
  return best;
}

function recordMeetings(groups, met) {
  for (const g of groups) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const k = pairKey(g[i], g[j]);
        met.set(k, (met.get(k) || 0) + 1);
      }
    }
  }
}

// First priority: as few pairs as possible who never share a group. Then:
// spread meetings evenly (sum of squares).
const NEVER_MET_PENALTY = 1000;
function totalCost(met, totalPairs) {
  let cost = 0;
  let metPairs = 0;
  for (const c of met.values()) {
    cost += c * c;
    if (c > 0) metPairs++;
  }
  return cost + (totalPairs - metPairs) * NEVER_MET_PENALTY;
}

function adjust(met, group, who, delta) {
  for (const other of group) {
    if (other === who) continue;
    const k = pairKey(who, other);
    met.set(k, (met.get(k) || 0) + delta);
  }
}

// Whole-plan polish: try swapping two players between groups in any round,
// keeping a swap when it makes the overall meeting counts more even.
function polish(plan, met, totalPairs) {
  let improved = true;
  while (improved) {
    improved = false;
    for (const groups of plan) {
      for (let g1 = 0; g1 < groups.length; g1++) {
        for (let g2 = g1 + 1; g2 < groups.length; g2++) {
          for (let i = 0; i < groups[g1].length; i++) {
            for (let j = 0; j < groups[g2].length; j++) {
              const a = groups[g1][i];
              const b = groups[g2][j];
              const before = totalCost(met, totalPairs);
              adjust(met, groups[g1], a, -1);
              adjust(met, groups[g2], b, -1);
              groups[g1][i] = b;
              groups[g2][j] = a;
              adjust(met, groups[g1], b, 1);
              adjust(met, groups[g2], a, 1);
              if (totalCost(met, totalPairs) < before) {
                improved = true;
              } else {
                adjust(met, groups[g1], b, -1);
                adjust(met, groups[g2], a, -1);
                groups[g1][i] = a;
                groups[g2][j] = b;
                adjust(met, groups[g1], a, 1);
                adjust(met, groups[g2], b, 1);
              }
            }
          }
        }
      }
    }
  }
}

function buildPlan(players, rounds, random, tries) {
  const met = new Map();
  const plan = [];
  for (let r = 0; r < rounds; r++) {
    const groups = bestSplit(players, met, random, tries);
    recordMeetings(groups, met);
    plan.push(groups);
  }
  const totalPairs = (players.length * (players.length - 1)) / 2;
  polish(plan, met, totalPairs);
  return { plan, cost: totalCost(met, totalPairs) };
}

// Returns rounds: [[group, group, ...], ...], each group an array of ids.
function planRounds(playerIds, rounds = 5, { random = Math.random, tries = 40, restarts = 25 } = {}) {
  const players = Array.from(new Set(playerIds));
  if (players.length === 0) return [];
  let best = null;
  for (let i = 0; i < restarts; i++) {
    const attempt = buildPlan(players, rounds, random, tries);
    if (!best || attempt.cost < best.cost) best = attempt;
  }
  return best.plan;
}

// For each pair of players, how many rounds they shared a group.
function meetingCounts(plan) {
  const met = new Map();
  for (const groups of plan) recordMeetings(groups, met);
  return met;
}

module.exports = { planRounds, groupSizes, meetingCounts, pairKey, TARGET_SIZE, MIN_SIZE };
