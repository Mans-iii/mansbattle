/**
 * MansBattle engine. Pure rules: no storage, no DOM, inputs are never mutated.
 *
 * Where the contract was open, the more careful reading was taken:
 * - milestoneStatus takes an optional 4th argument `content` ({MOVES}), because a path only
 *   holds move ids. Without it (or for an unknown move) both areas must be cleared to unlock.
 * - Unanswered or malformed red-flag answers (including []) mean 'stop'. A missing or
 *   out-of-range pain score means 'stop'.
 * - A clearance counts only with who, a valid date and what was allowed, all filled in.
 * - A session belongs to the local day it ENDED. A pass also needs different start days.
 *   Every clean session on the two latest clean days must reach the pass with a normal morning.
 * - Clean = ended, not stopped (for any reason), at least one set, no numb/pinch, and all
 *   scores before and after 0-2. Unfinished sessions earn nothing but their flare-ups count.
 * - stopped:'pain' or 'numb' also counts as a flare-up. "7 days" includes the 7th day.
 * - Progress is judged against the unadjusted level and normal sets, so 'lighter' holds the level.
 *   A session cannot raise a level if a later one of that move was not clean or had a bad morning,
 *   or while the move is paused. The first clean loaded session sets the starting weight.
 * - A changed morning answer is only accepted from 'normal' to 'worse'.
 * - finishSession always returns passedMilestone null: passes are decided in setMorning.
 * - detrain returns { state, action:'none'|'repeat'|'lower', gapDays, value, kg }. The caller saves
 *   `state`; calling it again for the same gap does not lower twice. Both value and kg drop 10%.
 * - A recovery milestone in a later phase is 'locked' if a clearance is missing, 'later' if only
 *   time is missing. today() lists every recovery step already open (newest 5) as one routine.
 * - prefs.focus puts that path right after recovery on strength and skill days. If the day lacks it,
 *   the day's last other path makes room. Easy days, and a focus with nothing to do, change nothing.
 * - A path with rotate:true has no order: every open step is 'current'. today() gives up to 3 of them,
 *   the step practised longest ago first. Ties go to the main muscle trained longest ago outside recovery,
 *   then path order. Only earlier days count, so the picks stay put while today's are being done.
 *   A step already done today stays in. A move that another path uses that day is not listed twice.
 * - target() and setMorning() take an optional last argument `now` (default: the current time),
 *   used only for the 7-day trouble window.
 * - A clearance made after a red flag is kept in blocks.redFlagCleared, so the red flag still counts
 *   as recent trouble for its 7 days. Sessions dated ahead of `now` count as recent too.
 * - points() takes an optional `now` (default: the current time) for the two "today" flags.
 */

const AREAS = ['back', 'shoulder'];
const DAY_MS = 864e5;
const ROTATE_ITEMS = 3;

// ---------- small helpers ----------
const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

function toDate(value) {
  // A bare YYYY-MM-DD would be read as UTC; treat it as a local date.
  const m = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(value);
}
/** Whole-day number of the LOCAL calendar day, safe across DST. */
export function dayNo(value) {
  const d = toDate(value);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}
const endOf = (s) => s.endedAt || s.startedAt;
const sessionDay = (s) => dayNo(endOf(s));
const byTime = (a, b) => toDate(endOf(a)) - toDate(endOf(b)) || toDate(a.startedAt) - toDate(b.startedAt);
const byDate = (a, b) => toDate(a.date) - toDate(b.date);

function score(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return isNum(n) && n >= 0 && n <= 10 ? n : NaN;
}
const scoresOf = (s) => [s.before, s.after].flatMap((p) => AREAS.map((a) => score(p && p[a])));

const isClean = (s) =>
  !!s.endedAt && !s.stopped && !s.numb && !s.pinch && s.sets.length > 0 && scoresOf(s).every((n) => n <= 2);
const isFlare = (s) =>
  !!s.numb || !!s.pinch || s.morning === 'worse' || s.stopped === 'pain' || s.stopped === 'numb' ||
  scoresOf(s).some((n) => n >= 5);

const moveSessions = (state, moveId) =>
  state.sessions.filter((s) => s.moveId === moveId && s.endedAt).sort(byTime);

const setsReach = (sets, count, value, kg) =>
  sets.length >= count && sets.every((x) => x.value >= value && (x.kg || 0) >= kg);

const isCleared = (state, area) => {
  const c = state.clearance && state.clearance[area];
  const filled = (v) => typeof v === 'string' && v.trim() !== '';
  return !!c && filled(c.by) && filled(c.allowed) && filled(c.date) && !Number.isNaN(+toDate(c.date));
};

const stepOf = (move) => (move.unit === 'seconds' ? 5 : 1);
function levelOf(state, move) {
  const l = has(state.levels, move.id) ? state.levels[move.id] : {};
  return {
    value: isNum(l.value) && l.value >= 1 ? l.value : move.low,
    kg: isNum(l.kg) && l.kg >= 0 ? l.kg : 0,
  };
}
const getMove = (content, id) => (content && has(content.MOVES, id) ? content.MOVES[id] : null);
function findMilestone(content, id) {
  for (const path of content.PATHS) {
    const milestone = path.milestones.find((m) => m.id === id);
    if (milestone) return milestone;
  }
  return null;
}

// ---------- state ----------
export function newState(now) {
  return {
    schema: 1,
    createdAt: now.toISOString(),
    clearance: { back: null, shoulder: null },
    sessions: [],
    passed: {},
    body: [],
    levels: {},
    checks: [],
    prefs: { focus: null, intensity: 'normal', minutes: null, avoid: [], place: 'any' },
    blocks: { redFlagAt: null, numbAt: null, painAt: null },
    moveOk: {},
    lastBackupAt: null,
  };
}

// ---------- safety ----------
export function redFlagResult(answersArray) {
  const ok = Array.isArray(answersArray) && answersArray.length > 0 && answersArray.every((a) => a === false);
  return ok ? 'ok' : 'stop';
}

export function isLocked(move, state) {
  const needed = move && Array.isArray(move.requires) ? move.requires : AREAS;
  return needed.filter((area) => !isCleared(state, area));
}

export function painRule({ back, shoulder, numb, pinch }) {
  if (numb) return 'end';
  const scores = [score(back), score(shoulder)];
  if (pinch || !scores.every((n) => n < 5)) return 'stop'; // NaN also lands here
  return scores.some((n) => n > 2) ? 'easier' : 'ok';
}

const FLARE_DAYS = 7;
const flareDays = (state, moveId) =>
  state.sessions.filter((s) => s.moveId === moveId && isFlare(s)).map(sessionDay);
const within = (later, earlier) => later - earlier >= 0 && later - earlier <= FLARE_DAYS;

export function flareUps(state, moveId, now) {
  const today = dayNo(now);
  return flareDays(state, moveId).filter((d) => within(today, d)).length;
}

export function isPaused(state, moveId, now) {
  const today = dayNo(now);
  const days = flareDays(state, moveId);
  // A recent flare-up that itself had another one in the week before it.
  return days.some((d, i) => within(today, d) && days.some((e, j) => j !== i && within(d, e)));
}

// ---------- blocks and the single gate ----------
const blocksOf = (state) => ({ redFlagAt: null, numbAt: null, painAt: null, ...(state.blocks || {}) });
const isNumbSession = (s) => !!s.numb || s.stopped === 'numb';
const isPainSession = (s) => !!s.pinch || s.stopped === 'pain' || scoresOf(s).some((n) => n >= 5);

export function setBlock(state, kind, now) {
  const key = { redflag: 'redFlagAt', numb: 'numbAt', pain: 'painAt' }[kind];
  return key ? { ...state, blocks: { ...blocksOf(state), [key]: now.toISOString() } } : state;
}

/** 'redflag' until cleared; 'numb' and 'pain' to the end of that local day. The gravest one wins. */
export function trainingBlock(state, now) {
  const { redFlagAt, numbAt, painAt } = blocksOf(state);
  if (redFlagAt) return 'redflag';
  const today = dayNo(now);
  const isToday = (at, test) => (at && dayNo(at) === today) ||
    state.sessions.some((s) => test(s) && (sessionDay(s) === today || dayNo(s.startedAt) === today));
  if (isToday(numbAt, isNumbSession)) return 'numb';
  return isToday(painAt, isPainSession) ? 'pain' : null;
}

export function clearRedFlag(state, details, now) {
  const { by, date } = details || {};
  const { redFlagAt } = blocksOf(state);
  const filled = [by, date].every((v) => typeof v === 'string' && v.trim() !== '');
  if (!redFlagAt || !filled) return state;
  const day = dayNo(date);
  if (!(day >= dayNo(redFlagAt) && day <= dayNo(now))) return state; // an unreadable date fails too
  return {
    ...state,
    blocks: { ...blocksOf(state), redFlagAt: null, redFlagCleared: { by: by.trim(), date, flaggedAt: redFlagAt } },
  };
}

export function canTrain(move, state, now) {
  const reason = trainingBlock(state, now) ||
    (!move || isLocked(move, state).length ? 'locked' : isPaused(state, move.id, now) ? 'paused' : null);
  return { ok: !reason, reason };
}

/** Any symptom on any move in the last 7 days. An unreadable date counts as recent. */
export function recentTrouble(state, now) {
  const today = dayNo(now);
  const recent = (day) => !(today - day > FLARE_DAYS);
  const { redFlagAt, numbAt, painAt, redFlagCleared } = blocksOf(state);
  if (redFlagAt || [numbAt, painAt].some((at) => at && recent(dayNo(at)))) return true;
  if (redFlagCleared && recent(dayNo(redFlagCleared.flaggedAt))) return true;
  return (state.sessions || []).some((s) => (isFlare(s) || scoresOf(s).some((n) => n > 2)) && recent(sessionDay(s)));
}

/** True until the user has confirmed that this move is within what the clinician allowed. */
export function needsAllowedCheck(move, state) {
  if (!move.requires.length) return false;
  const okAt = has(state.moveOk, move.id) ? dayNo(state.moveOk[move.id]) : NaN;
  return !move.requires.every((a) => isCleared(state, a) && okAt >= dayNo(state.clearance[a].date));
}

export function confirmAllowed(move, state, now) {
  return { ...state, moveOk: { ...state.moveOk, [move.id]: now.toISOString() } };
}

/** Is this weight a big step up from the last level? Used to catch typing mistakes. */
export function weightJump(move, state, kg) {
  const level = levelOf(state, move).kg;
  const next = Number(kg);
  if (level === 0) return next > 20;
  return next > level * 1.1 + 1e-9 && next > level + (move.stepKg || 0);
}

// ---------- targets ----------
export function target(move, state, now = new Date()) {
  const level = levelOf(state, move);
  const intensity = (state.prefs && state.prefs.intensity) || 'normal';
  let { sets } = move;
  let { value } = level;
  if (intensity === 'lighter') {
    sets = Math.max(1, sets - 1);
    value = Math.max(1, Math.floor((value * 8) / 10));
  } else if (intensity === 'harder' && !recentTrouble(state, now)) {
    const all = moveSessions(state, move.id);
    const lastTwo = all.slice(-2);
    const earned = lastTwo.length === 2 && lastTwo.every((s) => isClean(s) && s.morning !== 'worse');
    const isRecovery = all.some((s) => s.pathId === 'recover');
    if (earned && !isRecovery) sets = Math.max(sets, Math.min(3, sets + 1));
  }
  return { sets, value, kg: level.kg };
}

export function detrain(state, moveId, now) {
  const last = moveSessions(state, moveId).filter((s) => s.sets.length > 0).at(-1);
  const level = has(state.levels, moveId) ? state.levels[moveId] : null;
  const gapDays = last ? dayNo(now) - sessionDay(last) : 0;
  const result = (action, st, l) => ({
    state: st, action, gapDays, value: l ? l.value : null, kg: l ? l.kg : 0,
  });
  if (!level || gapDays < 7) return result('none', state, level);
  if (gapDays < 14) return result('repeat', state, level);
  if (level.easedAfter === last.id) return result('lower', state, level); // already applied
  const eased = {
    value: Math.max(1, Math.floor((level.value * 9) / 10)),
    kg: Math.floor((level.kg * 9) / 5) / 2, // 90%, rounded down to 0.5 kg
    easedAfter: last.id,
  };
  return result('lower', { ...state, levels: { ...state.levels, [moveId]: eased } }, eased);
}

// ---------- sessions ----------
export function finishSession(state, session, content, now) {
  const old = state.sessions.find((s) => s.id === session.id);
  const done = {
    ...session,
    endedAt: session.endedAt || now.toISOString(),
    sets: (session.sets || []).map((x) => ({ ...x })),
    before: session.before ? { ...session.before } : null,
    after: session.after ? { ...session.after } : null,
    numb: !!session.numb,
    pinch: !!session.pinch,
    stopped: session.stopped || null,
    morning: old ? old.morning || null : null,
  };
  const sessions = old
    ? state.sessions.map((s) => (s === old ? done : s))
    : [...state.sessions, done];
  const move = getMove(content, done.moveId);
  let { levels } = state;
  if (move && !has(levels, move.id)) levels = { ...levels, [move.id]: levelOf(state, move) };
  const lifted = Math.max(0, ...done.sets.map((x) => x.kg || 0));
  if (move && move.loadable && isClean(done) && lifted > 0 && lifted < levels[move.id].kg) {
    levels = { ...levels, [move.id]: { ...levels[move.id], kg: lifted } };
  }

  let message = 'Session saved. Tomorrow, tell the app how your morning felt.';
  if (done.numb || done.stopped === 'numb') {
    message = 'Session saved. You noted numbness, so stop for today. If it does not settle or it gets worse, get medical advice.';
  } else if (isFlare(done)) {
    message = 'Session saved. You noted pain or a pinch, so stop for today. This move will not go up.';
  } else if (done.stopped === 'early') {
    message = 'Session saved. Stopping early counts just the same.';
  } else if (!isClean(done)) {
    message = 'Session saved. The target stays where it is for now.';
  }
  return { state: { ...state, sessions, levels }, passedMilestone: null, message };
}

export function pendingMorning(state, now) {
  const today = dayNo(now);
  return state.sessions.filter((s) => s.endedAt && !s.morning && sessionDay(s) < today).sort(byTime);
}

function reachedPass(state, milestone, move) {
  const clean = moveSessions(state, move.id).filter((s) => s.milestoneId === milestone.id && isClean(s));
  const days = [...new Set(clean.map(sessionDay))].slice(-2);
  if (days.length < 2) return null;
  const recent = clean.filter((s) => days.includes(sessionDay(s)));
  const startDays = new Set(recent.map((s) => dayNo(s.startedAt)));
  const { value, kg = 0 } = milestone.pass;
  const all = recent.every(
    // Only the move's normal sets count: an extra 'harder' set cannot spoil a pass.
    (s) => s.morning === 'normal' && s.sets.length >= move.sets && setsReach(s.sets.slice(0, move.sets), move.sets, value, kg),
  );
  return all && startDays.size >= 2 ? recent.at(-1) : null;
}

function progressed(state, session, move, milestone, now) {
  const level = levelOf(state, move);
  if (recentTrouble(state, now)) return level;
  const all = moveSessions(state, move.id);
  const later = all.slice(all.findIndex((s) => s.id === session.id) + 1);
  if (!isClean(session) || later.some((s) => !isClean(s) || s.morning === 'worse')) return level;
  if (isPaused(state, move.id, endOf(all.at(-1)))) return level;
  if (!setsReach(session.sets, move.sets, level.value, level.kg)) return level;

  if (move.loadable && level.kg === 0) {
    const used = Math.min(...session.sets.map((x) => x.kg || 0));
    if (used > 0) return { value: level.value, kg: used };
  }
  const pass = milestone && milestone.moveId === move.id ? milestone.pass.value : 0;
  const top = Math.max(move.high, pass);
  if (level.value < top) return { ...level, value: Math.min(top, level.value + stepOf(move)) };

  const [a, b] = all.slice(-2);
  const twice = !!b && sessionDay(a) !== sessionDay(b) && [a, b].every(
    (s) => isClean(s) && s.morning === 'normal' && setsReach(s.sets, move.sets, top, level.kg),
  );
  if (twice && move.loadable && move.stepKg > 0) return { value: move.low, kg: level.kg + move.stepKg };
  return level;
}

function lowered(state, move) {
  const level = levelOf(state, move);
  if (move.loadable && move.stepKg > 0 && level.kg > 0) {
    return { ...level, kg: Math.max(0, level.kg - move.stepKg) };
  }
  return { ...level, value: Math.max(1, level.value - stepOf(move)) };
}

export function setMorning(state, sessionId, answer, content, now = new Date()) {
  const session = state.sessions.find((s) => s.id === sessionId);
  const valid = session && session.endedAt && (answer === 'normal' || answer === 'worse') &&
    session.morning !== answer && session.morning !== 'worse';
  if (!valid) return { state, passedMilestone: null };

  const answered = { ...session, morning: answer };
  const next = { ...state, sessions: state.sessions.map((s) => (s === session ? answered : s)) };
  const move = getMove(content, session.moveId);
  if (!move) return { state: next, passedMilestone: null };

  if (answer === 'worse') {
    next.levels = { ...state.levels, [move.id]: lowered(next, move) };
    return { state: next, passedMilestone: null };
  }
  if (isLocked(move, state).length) return { state: next, passedMilestone: null };

  const milestone = findMilestone(content, session.milestoneId);
  const before = levelOf(next, move);
  const after = progressed(next, answered, move, milestone, now);
  if (after.value !== before.value || after.kg !== before.kg) {
    next.levels = { ...state.levels, [move.id]: after };
  }
  if (milestone && milestone.moveId === move.id && !has(state.passed, milestone.id)) {
    const proof = reachedPass(next, milestone, move);
    if (proof) {
      next.passed = { ...state.passed, [milestone.id]: proof.endedAt };
      return { state: next, passedMilestone: milestone.id };
    }
  }
  return { state: next, passedMilestone: null };
}

// ---------- map and day plan ----------
export function phase(state, now) {
  if (!AREAS.every((a) => isCleared(state, a))) return 1;
  const weeks = Math.floor((dayNo(now) - dayNo(state.createdAt)) / 7);
  return weeks >= 8 ? 3 : weeks >= 4 ? 2 : 1;
}

export function milestoneStatus(path, state, now, content) {
  const current = path.milestones.findIndex((m) => !has(state.passed, m.id));
  return path.milestones.map((m, i) => {
    if (has(state.passed, m.id)) return 'passed';
    if (path.rotate) return isLocked(getMove(content, m.moveId), state).length ? 'locked' : 'current';
    if (i !== current) return 'later';
    if (isLocked(getMove(content, m.moveId), state).length) return 'locked';
    if (m.phase > phase(state, now)) {
      return AREAS.every((a) => isCleared(state, a)) ? 'later' : 'locked';
    }
    return 'current';
  });
}

/** Rough length from sets, reps (4 s each), rests and 40 s to set up each move. */
export function estimateMinutes(items, state, now = new Date()) {
  const seconds = items.reduce((sum, { move }) => {
    const { sets, value } = target(move, state, now);
    const work = value * (move.unit === 'seconds' ? 1 : 4) * (move.perSide ? 2 : 1);
    return sum + 40 + sets * work + (sets - 1) * (move.restSec || 0);
  }, 0);
  return Math.max(1, Math.round(seconds / 60));
}

export function today(content, state, now) {
  const day = content.WEEK[now.getDay()];
  const prefs = { ...newState(now).prefs, ...state.prefs };

  const fits = (move) =>
    !prefs.avoid.includes(move.id) && !(prefs.place === 'home' && move.place === 'gym');
  /** The move itself, or the nearest easier one that fits and is not locked, or null. */
  const pick = (move) => {
    const seen = new Set();
    for (let m = move; m && !seen.has(m.id); m = getMove(content, m.easier)) {
      if (fits(m) && (m === move || !isLocked(m, state).length)) return m;
      seen.add(m.id);
    }
    return null;
  };
  const item = (path, milestone, move) => ({
    path, milestone, move,
    locked: isLocked(move, state).length > 0,
    paused: isPaused(state, move.id, now),
  });

  /** Up to 3 open steps of a rotate path, longest untrained first. Locked steps are never offered. */
  const rotation = (path, taken) => {
    const todayNo = dayNo(now);
    const earlier = state.sessions.filter((s) => s.endedAt && s.sets.length > 0 && sessionDay(s) < todayNo);
    const last = (test) => Math.max(0, ...earlier.filter(test).map(sessionDay));
    const works = (s, muscle) => ((getMove(content, s.moveId) || {}).muscles || []).includes(muscle);
    const open = path.milestones
      .map((milestone) => ({ milestone, move: getMove(content, milestone.moveId) }))
      .filter(({ move }) => move && !isLocked(move, state).length)
      .map(({ milestone, move }) => ({
        milestone, move,
        done: last((s) => s.milestoneId === milestone.id),
        trained: last((s) => s.pathId !== 'recover' && works(s, (move.muscles || [])[0])),
      }))
      .sort((a, b) => a.done - b.done || a.trained - b.trained); // sort is stable
    const seen = new Set(taken);
    const items = [];
    for (const { milestone, move } of open) {
      if (items.length === ROTATE_ITEMS) break;
      if (isPaused(state, move.id, now)) continue;
      const chosen = pick(move);
      if (!chosen || seen.has(chosen.id) || isPaused(state, chosen.id, now)) continue;
      seen.add(chosen.id);
      items.push(item(path, milestone, chosen));
    }
    return items;
  };

  const plan = (path) => {
    const status = milestoneStatus(path, state, now, content);
    const firstOpen = status.findIndex((s) => s !== 'passed');
    let index = firstOpen === -1 ? path.milestones.length - 1 : firstOpen;
    const moveAt = (i) => getMove(content, path.milestones[i].moveId);

    const move = moveAt(index);
    const chosen = move && pick(move);
    return chosen ? [item(path, path.milestones[index], chosen)] : [];
  };
  /** The whole recovery routine: every step whose phase is open and area is cleared, in path order, newest 5. */
  const routine = (path) => {
    const openPhase = phase(state, now);
    const moveAt = (m) => getMove(content, m.moveId);
    const open = path.milestones.filter((m) => moveAt(m) && !isLocked(moveAt(m), state).length && !(m.phase > openPhase));
    const seen = new Set();
    const items = [];
    for (const m of open.slice(-5)) {
      const chosen = pick(moveAt(m));
      if (chosen && !seen.has(chosen.id)) { seen.add(chosen.id); items.push(item(path, m, chosen)); }
    }
    // Recovery is never dropped, even if every move is on the avoid list.
    if (!items.length) {
      const m = open.at(-1) || path.milestones[0];
      if (moveAt(m)) items.push(item(path, m, moveAt(m)));
    }
    return items;
  };

  const itemsOf = (path, taken = []) =>
    (path.id === 'recover' ? routine(path) : path.rotate ? rotation(path, taken) : plan(path));

  let ids = [...new Set(['recover', ...day.pathIds])];
  const focus = content.PATHS.find((p) => p.id === prefs.focus && p.id !== 'recover' && p.milestones.length);
  if (focus && day.kind !== 'easy' && itemsOf(focus).length) {
    const others = ids.filter((id) => id !== 'recover' && id !== focus.id);
    if (!ids.includes(focus.id)) others.pop(); // keep the day the same length
    ids = ['recover', focus.id, ...others];
  }
  const paths = ids.map((id) => content.PATHS.find((p) => p.id === id)).filter((p) => p && p.milestones.length);
  // Rotating paths choose last, so they can step around what the other paths already use.
  const fixed = new Map(paths.filter((p) => !p.rotate).map((p) => [p.id, itemsOf(p)]));
  const taken = [...fixed.values()].flat().map((i) => i.move.id);
  const items = paths.flatMap((p) => fixed.get(p.id) || itemsOf(p, taken));

  // The warm-up walk is the first thing to go on a short day.
  const warmup = day.warmup && !(isNum(prefs.minutes) && estimateMinutes(items, state, now) + day.warmup.minutes > prefs.minutes) ? day.warmup : null;
  if (isNum(prefs.minutes)) {
    while (items.length > 1 && items.at(-1).path.id !== 'recover' && estimateMinutes(items, state, now) > prefs.minutes) items.pop();
  }
  return { day, items, warmup };
}

// ---------- recovery checks ----------
export function addCheck(state, { standMin, pinch }, now) {
  if (!isNum(standMin) || standMin < 0 || standMin > 1440 || !isNum(pinch) || Number.isNaN(score(pinch))) return state;
  const others = (state.checks || []).filter((c) => dayNo(c.date) !== dayNo(now));
  return { ...state, checks: [...others, { date: now.toISOString(), standMin, pinch }] };
}

export function recoveryTrend(state) {
  const points = (state.checks || []).map((c) => ({ ...c })).sort(byDate);
  return { first: points[0] || null, latest: points.at(-1) || null, points };
}

// ---------- wins and points ----------
export function wins(state, content, now) {
  const passed = content.PATHS.flatMap((path) =>
    path.milestones
      .filter((m) => has(state.passed, m.id))
      .map((m) => ({ id: m.id, name: m.name, pathId: path.id, date: state.passed[m.id] })),
  ).sort(byDate);

  const today = dayNo(now);
  const monday = today - ((now.getDay() + 6) % 7);
  const ended = state.sessions.filter((s) => s.endedAt);
  const sessionsThisWeek = ended.filter((s) => sessionDay(s) >= monday && sessionDay(s) <= today).length;

  // Same rule as the body map: a session with pain or a worse morning is never a best.
  const bestByMove = {};
  const counts = (s) => s.morning !== 'worse' && isClean({ ...s, stopped: s.stopped === 'early' ? null : s.stopped });
  for (const s of ended.filter(counts)) {
    for (const set of s.sets) {
      const best = bestByMove[s.moveId];
      const kg = set.kg || 0;
      if (!best || kg > best.kg || (kg === best.kg && set.value > best.value)) {
        bestByMove[s.moveId] = { value: set.value, kg };
      }
    }
  }
  return { passed, sessionsThisWeek, bodyTrend: state.body.map((b) => ({ ...b })).sort(byDate), bestByMove };
}

export function points(state, now = new Date()) {
  const earned = new Set();
  const byPath = {};
  // The first session of each kind in a day earns that day's point for its path.
  for (const s of state.sessions.filter((x) => x.endedAt).sort(byTime)) {
    const key = `${s.pathId === 'recover' ? 'recovery' : 'training'}:${sessionDay(s)}`;
    if (earned.has(key)) continue;
    earned.add(key);
    byPath[s.pathId] = (byPath[s.pathId] || 0) + 1;
  }
  const today = dayNo(now);
  return {
    total: earned.size,
    byPath,
    trainingToday: earned.has(`training:${today}`),
    recoveryToday: earned.has(`recovery:${today}`),
  };
}
