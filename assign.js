import { RULES, RECOMMENDED } from './data.js';

const VOTABLE = RULES.filter((r) => !r.fixed).map((r) => r.id);
const FIRST = RULES.find((r) => r.fixed === 'first').id;
const LAST = RULES.find((r) => r.fixed === 'last').id;
const FIT = Object.fromEntries(RULES.filter((r) => r.fit).map((r) => [r.id, r.fit]));

// votes: [{ rule_id }]. Returns rule ids ordered by votes (desc), ties by list order.
export function tally(votes) {
  const counts = new Map();
  for (const v of votes) {
    if (VOTABLE.includes(v.rule_id)) counts.set(v.rule_id, (counts.get(v.rule_id) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([id, n]) => ({ id, n }));
}

// Picks `k` rules: top voted first, then the recommended set, then list order.
export function pickRules(votes, k) {
  const chosen = [];
  const add = (id) => { if (chosen.length < k && !chosen.includes(id)) chosen.push(id); };
  tally(votes).forEach((t) => add(t.id));
  RECOMMENDED.forEach(add);
  VOTABLE.forEach(add);
  return chosen;
}

function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// routeIds: pub ids in walking order. Returns { pubId: ruleId }.
// First pub gets the jumper check, last gets no rules. A 'late' rule takes the
// slot just before the last; 'early' rules go in the first half; the rest are shuffled.
export function assignRules(routeIds, votes, rand = Math.random) {
  const n = routeIds.length;
  const out = {};
  if (n === 0) return out;
  out[routeIds[0]] = FIRST;
  if (n === 1) return out;
  out[routeIds[n - 1]] = LAST;

  const slots = routeIds.slice(1, n - 1); // middle pubs, in order
  const k = slots.length;
  if (k === 0) return out;

  const picked = pickRules(votes, k);
  const free = new Set(slots.map((_, i) => i));
  const place = (i, id) => { out[slots[i]] = id; free.delete(i); };

  const late = picked.filter((id) => FIT[id] === 'late');
  const early = picked.filter((id) => FIT[id] === 'early');
  const rest = picked.filter((id) => !FIT[id]);

  // late: from the end backwards
  for (const id of late) {
    const i = [...free].sort((a, b) => b - a)[0];
    place(i, id);
  }
  // early: random slot in the first half if one is free, else anywhere
  const half = Math.max(1, Math.ceil(k / 2));
  for (const id of early) {
    const firstHalf = [...free].filter((i) => i < half);
    const pool = firstHalf.length ? firstHalf : [...free];
    place(pool[Math.floor(rand() * pool.length)], id);
  }
  const order = shuffle([...free].sort((a, b) => a - b), rand);
  rest.forEach((id, j) => place(order[j], id));
  return out;
}
