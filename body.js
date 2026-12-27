/**
 * Body map scores. Pure: no imports, no storage, no DOM, inputs are never mutated.
 *
 * Where the contract was open, the more careful reading was taken:
 * - A usable session has ended (not in the future), has sets, no numb or pinch, was not stopped for
 *   pain or numbness, has all four pain scores at 0-2, and no worse morning. Stopping early still
 *   counts. engine.wins uses the same rule for best sets; a test compares the two.
 * - Two sessions of an unloaded move are compared over the sets both have, so a skipped set is no gain.
 * - "Last 90 days" is counted in LOCAL days and includes the 90th.
 * - bodyMap numbers are rounded to 1 decimal, so before, after and change always add up on screen.
 * - workoutGain: `before` is null when there was nothing to compare with (first session, or first
 *   score). `change` is then 0: a first score is a starting point, not a gain.
 *   In progress mode `after` is `before` moved by the direct comparison with the previous session, so
 *   the sign is always right. `moves` counts the moves compared (the benchmark lift in score mode).
 * - byMove holds a muscle's progress per move (0 after one session). groupChange compares only the moves
 *   in both maps, so starting a new move never looks like a loss.
 */

const SCORE_DAYS = 90;
const AREAS = ['back', 'shoulder'];

/** Strength Level, men, one-rep max in kg: [median, elite] at 70 and 75 kg body weight. */
const std = (lift, m70, e70, m75, e75) => ({ lift, kg70: [m70, e70], kg75: [m75, e75] });
export const STANDARDS = {
  upchest: std('Incline bench press', 75, 119, 81, 126),
  chest: std('Bench press', 85, 136, 92, 144),
  fdelt: std('Shoulder press', 54, 90, 58, 96),
  sdelt: std('Dumbbell lateral raise, each arm', 15, 32, 16, 33),
  rdelt: std('Face pull', 42, 88, 44, 91),
  biceps: std('Barbell curl', 41, 74, 44, 77),
  triceps: std('Triceps pushdown', 50, 98, 53, 102),
  forearm: std('Wrist curl', 39, 102, 41, 106),
  abs: std('Cable crunch', 62, 122, 65, 126),
  traps: std('Barbell shrug', 108, 205, 117, 217),
  mid: std('Bent over row', 77, 127, 83, 134),
  lats: std('Lat pulldown', 77, 123, 81, 128),
  glute: std('Hip thrust', 129, 257, 139, 272),
  quads: std('Leg extension', 95, 169, 99, 175),
  hams: std('Seated leg curl', 76, 134, 79, 139),
  calves: std('Machine calf raise', 126, 260, 134, 271),
};

/** Same members as the groups in bodyart.js; a test checks both lists of ids. */
export const GROUP_MUSCLES = {
  shoulders: ['fdelt', 'sdelt', 'rdelt'],
  chest: ['upchest', 'chest'],
  arms: ['biceps', 'triceps', 'forearm'],
  core: ['abs', 'oblique'],
  upback: ['traps', 'mid', 'lats'],
  lowback: ['lower'],
  glutes: ['glute', 'sglute'],
  legs: ['quads', 'hams', 'calves'],
};
const GROUP_OF = Object.fromEntries(
  Object.entries(GROUP_MUSCLES).flatMap(([group, list]) => list.map((id) => [id, group])),
);

// ---------- small helpers ----------
const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const round1 = (n) => Math.round((n + Number.EPSILON) * 10) / 10 || 0; // never -0
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

function toDate(value) {
  // A bare YYYY-MM-DD would be read as UTC; treat it as a local date.
  const m = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(value);
}
function dayNo(value) {
  const d = toDate(value);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}

// ---------- the score ----------
/** [median, elite] for this body weight, or null for a muscle with no ranking. */
export function marks(muscleId, bodyKg) {
  if (!has(STANDARDS, muscleId) || !isNum(bodyKg) || bodyKg <= 0) return null;
  const { kg70, kg75 } = STANDARDS[muscleId];
  const step = (Math.min(90, Math.max(60, bodyKg)) - 70) / 5;
  return kg70.map((low, i) => low + (kg75[i] - low) * step);
}

/** Estimated one-rep max. 0 when there is no weight or no full rep. */
export function e1rm(kg, reps) {
  if (!isNum(kg) || !isNum(reps) || kg <= 0 || reps < 1) return 0;
  return reps === 1 ? kg : kg * (1 + Math.min(reps, 12) / 30);
}

/** 50 at the median, 100 at the elite mark, straight on above that. Not capped here. */
export function scoreOf(oneRep, m) {
  if (!m || !isNum(oneRep)) return null;
  const [median, elite] = m;
  if (oneRep <= 0) return 0;
  return oneRep <= median ? (oneRep / median) * 50 : 50 + ((oneRep - median) / (elite - median)) * 50;
}

// ---------- sessions ----------
function isUsable(s, today) {
  if (!s.endedAt || !(dayNo(s.endedAt) <= today)) return false;
  if (s.numb || s.pinch || s.stopped === 'pain' || s.stopped === 'numb') return false;
  if (s.morning === 'worse') return false;
  if (![s.before, s.after].every((p) => p && AREAS.every((a) => isNum(p[a]) && p[a] >= 0 && p[a] <= 2))) return false;
  return Array.isArray(s.sets) && s.sets.some((x) => x.value > 0);
}
const bestSet = (s) => Math.max(0, ...s.sets.map((x) => e1rm(x.kg, x.value)));

/** Percent change between two sessions of one move, or null when there is nothing to compare with. */
function percentChange(from, to, move) {
  const count = Math.min(from.sets.length, to.sets.length);
  const measure = (s) => (move.loadable ? bestSet(s) : mean(s.sets.slice(0, count).map((x) => x.value || 0)));
  const start = measure(from);
  return start > 0 ? (measure(to) / start - 1) * 100 : null;
}

const isCleared = (state, area) => {
  const c = state.clearance && state.clearance[area];
  return !!c && ['by', 'date', 'allowed'].every((k) => typeof c[k] === 'string' && c[k].trim() !== '') &&
    !Number.isNaN(+toDate(c.date));
};

function bodyWeight(state, today) {
  const known = (state.body || []).filter((b) => isNum(b.kg) && b.kg > 0 && dayNo(b.date) <= today);
  // The latest entry; on a tie the one written last.
  return known.length ? known.reduce((a, b) => (toDate(b.date) >= toDate(a.date) ? b : a)).kg : null;
}

/** Usable sessions of known moves, oldest first. */
const usableSessions = (state, content, today) => (state.sessions || [])
  .filter((s) => has(content.MOVES, s.moveId) && isUsable(s, today))
  .sort((a, b) => toDate(a.endedAt) - toDate(b.endedAt));

// ---------- the map ----------
export function bodyMap(state, content, now) {
  const today = dayNo(now);
  const bodyKg = bodyWeight(state, today);
  const moves = Object.values(content.MOVES);
  const usable = usableSessions(state, content, today);
  const trains = (s, id) => (content.MOVES[s.moveId].muscles || []).includes(id);

  /** Percent change per move, first usable session to the latest one. Null until there are two to compare. */
  const changes = new Map();
  for (const move of moves) {
    const seen = usable.filter((s) => s.moveId === move.id && (!move.loadable || bestSet(s) > 0));
    changes.set(move.id, seen.length >= 2 ? percentChange(seen[0], seen.at(-1), move) : null);
  }

  const muscles = {};
  for (const id of Object.keys(GROUP_OF)) {
    const mine = usable.filter((s) => trains(s, id));
    const bench = moves.find((m) => m.std === id) || null;
    const best = !bench ? 0 : Math.max(0, ...usable
      .filter((s) => s.moveId === bench.id && today - dayNo(s.endedAt) <= SCORE_DAYS).map(bestSet));
    const m = marks(id, bodyKg);
    const score = best > 0 && m ? round1(Math.min(100, scoreOf(best, m))) : null;
    const byMove = Object.fromEntries(mine.map((s) => [s.moveId, changes.get(s.moveId)]));
    const moved = Object.values(byMove).filter((n) => n !== null);
    muscles[id] = {
      mode: score !== null ? 'score' : mine.length ? 'progress' : 'none',
      score,
      progress: !mine.length ? null : moved.length ? round1(mean(moved)) : 0,
      locked: bench ? AREAS.filter((a) => bench.requires.includes(a) && !isCleared(state, a)) : [],
      lift: has(STANDARDS, id) ? STANDARDS[id].lift : null,
      best: best > 0 ? round1(best) : null,
      marks: m && m.map(round1),
      sessions: mine.length,
      byMove: Object.fromEntries(Object.entries(byMove).map(([k, n]) => [k, n ?? 0])),
    };
  }

  const groups = {};
  for (const [id, list] of Object.entries(GROUP_MUSCLES)) {
    const members = list.map((k) => muscles[k]);
    const scores = members.filter((x) => x.mode === 'score').map((x) => x.score);
    const progress = members.filter((x) => x.progress !== null).map((x) => x.progress);
    groups[id] = {
      mode: scores.length ? 'score' : progress.length ? 'progress' : 'none',
      score: scores.length ? round1(mean(scores)) : null,
      progress: progress.length ? round1(mean(progress)) : null,
      locked: AREAS.filter((a) => members.some((x) => x.locked.includes(a))),
      lift: null, best: null, marks: null,
      sessions: usable.filter((s) => list.some((k) => trains(s, k))).length,
    };
  }
  return { bodyKg, muscles, groups };
}

/** What these sessions changed, for the muscles they trained, main muscles first. */
export function workoutGain(state, sessionIds, content, now) {
  const ids = new Set(sessionIds || []);
  const done = (state.sessions || []).filter((s) => ids.has(s.id) && s.endedAt && has(content.MOVES, s.moveId));
  if (!done.length) return [];
  const rest = { ...state, sessions: state.sessions.filter((s) => !ids.has(s.id)) };
  const old = bodyMap(rest, content, now).muscles;
  const fresh = bodyMap(state, content, now).muscles;
  const usable = usableSessions(state, content, dayNo(now));

  /** Per trained move: progress up to the session before, and up to this one. */
  const compared = new Map();
  for (const id of new Set(done.map((s) => s.moveId))) {
    const move = content.MOVES[id];
    const all = usable.filter((s) => s.moveId === id && (!move.loadable || bestSet(s) > 0));
    const last = all.findLastIndex((s) => ids.has(s.id));
    const earlier = all.slice(0, Math.max(0, last)).filter((s) => !ids.has(s.id));
    const step = earlier.length ? percentChange(earlier.at(-1), all[last], move) : null;
    if (step === null) continue;
    const before = percentChange(earlier[0], earlier.at(-1), move) ?? 0;
    compared.set(id, { before, after: before + (1 + before / 100) * step });
  }

  const gainOf = (muscle) => {
    const { mode } = fresh[muscle];
    if (mode === 'none') return { mode, before: null, after: null, moves: 0 };
    if (mode === 'score') {
      const before = old[muscle].mode === 'score' ? old[muscle].score : null;
      const lifted = usable.some((s) => ids.has(s.id) && content.MOVES[s.moveId].std === muscle);
      return { mode, before, after: fresh[muscle].score, moves: before !== null && lifted ? 1 : 0 };
    }
    const pairs = [...compared].filter(([id]) => (content.MOVES[id].muscles || []).includes(muscle)).map(([, pair]) => pair);
    if (!pairs.length) return { mode, before: null, after: fresh[muscle].progress, moves: 0 };
    return { mode, before: round1(mean(pairs.map((p) => p.before))), after: round1(mean(pairs.map((p) => p.after))), moves: pairs.length };
  };
  const lists = done.map((s) => content.MOVES[s.moveId].muscles || []);
  const order = [...new Set([...lists.map((l) => l[0]), ...lists.flat()])].filter((id) => has(GROUP_OF, id));
  return order.map((muscle) => {
    const { mode, before, after, moves } = gainOf(muscle);
    return { muscle, group: GROUP_OF[muscle], mode, before, after, change: before === null ? 0 : round1(after - before), moves };
  });
}

/** A member's numbers in both maps, or null when they are not the same kind. */
function memberPair(a, b, mode) {
  if (!a || !b || a.mode !== mode || b.mode !== mode || !isNum(a[mode]) || !isNum(b[mode])) return null;
  if (mode === 'score' || !a.byMove || !b.byMove) return [a[mode], b[mode]];
  const shared = Object.keys(b.byMove).filter((id) => has(a.byMove, id));
  return shared.length ? [a, b].map((m) => mean(shared.map((id) => m.byMove[id]))) : null;
}

/** What changed for a group, from members (and their moves) with the same kind of number in both maps. */
export function groupChange(beforeMap, afterMap, groupId) {
  const group = has(afterMap.groups, groupId) ? afterMap.groups[groupId] : null;
  const mode = group ? group.mode : 'none';
  if (mode === 'none') return { mode, before: null, after: null, change: null };
  const pairs = GROUP_MUSCLES[groupId]
    .map((id) => memberPair(beforeMap.muscles[id], afterMap.muscles[id], mode)).filter(Boolean);
  if (!pairs.length) return { mode, before: null, after: group[mode], change: null };
  const before = round1(mean(pairs.map((p) => p[0])));
  const after = round1(mean(pairs.map((p) => p[1])));
  return { mode, before, after, change: round1(after - before) };
}
