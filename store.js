/**
 * Saving, loading, export and import. Nothing here throws.
 * load() may add `recovered: true` when the main copy was unreadable and the previous one was used.
 * Unreadable data is never overwritten without first being copied to 'mansbattle.v1.unreadable'.
 * load(), tidy() and importText() also limit what they read: numbers are capped and at most one session stays
 * open (the newest; others are closed as stopped early). A clearance dated in the future makes an
 * import fail; load() and tidy() drop only that clearance, so the log is never lost over one date.
 */
import { newState, dayNo } from './engine.js';
import { MOVES } from './content.js';

const KEY = 'mansbattle.v1';
const PREV = 'mansbattle.v1.prev';
const UNREADABLE = 'mansbattle.v1.unreadable';
const PROBE = 'mansbattle.v1.probe';

// Holds the newest state (as text) only while the browser refuses to store it.
let unsaved = null;

function storage() {
  try {
    return globalThis.localStorage || null; // the getter itself can throw in a sandbox
  } catch {
    return null;
  }
}
function read(key) {
  try {
    const text = storage().getItem(key);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}
function write(key, text) {
  try {
    storage().setItem(key, text);
    return true;
  } catch {
    return false;
  }
}
function canWrite() {
  if (!write(PROBE, '1')) return false;
  try {
    storage().removeItem(PROBE);
  } catch { /* a leftover probe is harmless */ }
  return true;
}

// ---------- validation ----------
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v, min = 0, max = Infinity) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isDate = (v) => isText(v) && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v));
const isScores = (v) => isObj(v) && isNum(v.back, 0, 10) && isNum(v.shoulder, 0, 10);
const orNull = (check) => (v) => v === null || check(v);
const oneOf = (...list) => (v) => list.includes(v);
const listOf = (check) => (v) => Array.isArray(v) && v.every(check);
const mapOf = (check) => (v) => isObj(v) && Object.values(v).every(check);

const isClearance = orNull((c) => isObj(c) && isText(c.by) && isDate(c.date) && isText(c.allowed));
const isSet = (x) => isObj(x) && isNum(x.value) && (x.kg == null || isNum(x.kg)) && (isDate(x.at) || isNum(x.at));
const isSession = (s) =>
  isObj(s) && [s.id, s.pathId, s.milestoneId, s.moveId].every(isText) &&
  isDate(s.startedAt) && orNull(isDate)(s.endedAt) &&
  isScores(s.before) && orNull(isScores)(s.after) && listOf(isSet)(s.sets) &&
  typeof s.numb === 'boolean' && typeof s.pinch === 'boolean' &&
  oneOf(null, 'normal', 'worse')(s.morning) && oneOf(null, 'pain', 'numb', 'early')(s.stopped);
const isPrefs = (p) =>
  isObj(p) && orNull(isText)(p.focus) && oneOf('lighter', 'normal', 'harder')(p.intensity) &&
  orNull((n) => isNum(n, 10, 60))(p.minutes) && listOf(isText)(p.avoid) && oneOf('any', 'home', 'gym')(p.place);

const isBlocks = (b) =>
  isObj(b) && orNull(isDate)(b.redFlagAt) && orNull(isDate)(b.numbAt) && orNull(isDate)(b.painAt) &&
  (b.redFlagCleared == null || (isObj(b.redFlagCleared) && isDate(b.redFlagCleared.flaggedAt)));

const FIELDS = {
  rev: ['change count', (v) => v === undefined || (Number.isSafeInteger(v) && v >= 0)],
  createdAt: ['start date', isDate],
  clearance: ['clearances', (c) => isObj(c) && isClearance(c.back) && isClearance(c.shoulder)],
  sessions: ['sessions', (v) => listOf(isSession)(v) && new Set(v.map((s) => s.id)).size === v.length],
  passed: ['passed milestones', mapOf(isDate)],
  body: ['body weight entries', listOf((b) => isObj(b) && isDate(b.date) && isNum(b.kg, 1, 500))],
  levels: ['levels', mapOf((l) => isObj(l) && isNum(l.value, 1) && isNum(l.kg))],
  checks: ['weekly checks', listOf((c) => isObj(c) && isDate(c.date) && isNum(c.standMin, 0, 1440) && isNum(c.pinch, 0, 10))],
  prefs: ['preferences', isPrefs],
  blocks: ['training blocks', isBlocks],
  moveOk: ['confirmed moves', mapOf(isDate)],
  lastBackupAt: ['backup date', orNull(isDate)],
};

/** Parse and check everything before returning anything. */
function parseState(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'This backup is incomplete or is not valid. Nothing was changed.' };
  }
  if (!isObj(raw)) return { error: 'This is not a MansBattle backup. Nothing was changed.' };
  if (raw.schema !== 1) return { error: 'This backup is from a different version. Nothing was changed.' };
  // Fields added after the first release may be missing; wrong ones are still refused.
  const { prefs, checks, blocks, moveOk } = newState(new Date(0));
  const state = { ...raw };
  if (state.checks === undefined) state.checks = checks;
  if (state.prefs === undefined) state.prefs = prefs;
  else if (isObj(state.prefs)) state.prefs = { ...prefs, ...state.prefs };
  if (state.blocks === undefined) state.blocks = blocks;
  else if (isObj(state.blocks)) state.blocks = { ...blocks, ...state.blocks };
  if (state.moveOk === undefined) state.moveOk = moveOk;
  for (const [key, [label, check]] of Object.entries(FIELDS)) {
    if (!check(state[key])) return { error: `This backup has a problem in its ${label}. Nothing was changed.` };
  }
  return { state };
}

// ---------- limits ----------
// Three times the most any move could ask for.
const MAX_REPS = 3 * 100;
const MAX_SECONDS = 3 * 3600;
const MAX_KG = 300;

/** Areas whose clearance is dated after today. */
const futureClearances = (state, now) =>
  ['back', 'shoulder'].filter((a) => state.clearance[a] && dayNo(state.clearance[a].date) > dayNo(now));

function limit(state, now) {
  const cap = (moveId, x) => {
    const move = Object.hasOwn(MOVES, moveId) ? MOVES[moveId] : null;
    const most = move && move.unit === 'reps' ? MAX_REPS : MAX_SECONDS;
    return { ...x, value: Math.min(x.value, most), ...(x.kg == null ? {} : { kg: Math.min(x.kg, MAX_KG) }) };
  };
  const newestOpen = state.sessions.filter((s) => !s.endedAt)
    .reduce((a, b) => (a && Date.parse(a.startedAt) >= Date.parse(b.startedAt) ? a : b), null);
  const sessions = state.sessions.map((s) => {
    const next = { ...s, sets: s.sets.map((x) => cap(s.moveId, x)) };
    return s.endedAt || s === newestOpen ? next : { ...next, endedAt: s.startedAt, stopped: s.stopped || 'early' };
  });
  const levels = Object.fromEntries(Object.entries(state.levels).map(([id, l]) => [id, cap(id, l)]));
  // A confirmation from the future would outlive a newer clearance, so it has to be asked again.
  const moveOk = Object.fromEntries(Object.entries(state.moveOk).filter(([, at]) => dayNo(at) <= dayNo(now)));
  const clearance = { ...state.clearance };
  for (const area of futureClearances(state, now)) clearance[area] = null;
  return { ...state, sessions, levels, moveOk, clearance };
}

// ---------- public ----------
export function load(now) {
  if (unsaved) return { state: limit(parseState(unsaved).state, now), ok: false };
  const ok = canWrite();
  const mainText = read(KEY);
  const prevText = read(PREV);
  const main = mainText === null ? {} : parseState(mainText);
  if (main.state) return { state: limit(main.state, now), ok };
  const prev = prevText === null ? {} : parseState(prevText);
  if (prev.state) return { state: limit(prev.state, now), ok, recovered: true };
  const isFirstRun = mainText === null && prevText === null;
  return { state: newState(now), ok: ok && isFirstRun };
}

export function save(state) {
  let text;
  try {
    text = JSON.stringify(state);
  } catch {
    return false;
  }
  if (typeof text !== 'string' || !parseState(text).state) return false; // never replace good data with bad
  const old = read(KEY);
  if (old !== null && old !== text) write(parseState(old).state ? PREV : UNREADABLE, old);
  const saved = write(KEY, text);
  unsaved = saved ? null : text;
  return saved;
}

export function exportText(state) {
  try {
    return JSON.stringify(state, null, 2) ?? '';
  } catch {
    return '';
  }
}

export function importText(text, now = new Date()) {
  if (!isText(text)) return { error: 'There is no backup text to read. Nothing was changed.' };
  const { state, error } = parseState(text.trim());
  if (error) return { error };
  if (futureClearances(state, now).length) return { error: 'This backup has a clearance dated in the future. Nothing was changed.' };
  return { state: limit(state, now) };
}

/**
 * The load rule for a copy that did not come from this browser's storage (the phone app's file).
 * Takes text or a state object. `dropped` lists the areas whose clearance had to go.
 */
export function tidy(input, now = new Date()) {
  let text = input;
  if (typeof input !== 'string') {
    try {
      text = JSON.stringify(input);
    } catch {
      text = '';
    }
  }
  if (!isText(text)) return { error: 'There is no saved data to read.' };
  const { state, error } = parseState(text.trim());
  return error ? { error } : { state: limit(state, now), dropped: futureClearances(state, now) };
}

const revOf = (state) => (state && Number.isSafeInteger(state.rev) && state.rev >= 0 ? state.rev : 0);

/** Count one change. Called on every commit, so two copies can be compared. */
export const bump = (state) => ({ ...state, rev: revOf(state) + 1 });

/** The copy with more changes; on a tie the one with more sessions, then `a`. A missing copy loses. */
export function pickNewest(a, b) {
  if (!a || !b) return a || b || null;
  const sessions = (s) => (Array.isArray(s.sessions) ? s.sessions.length : 0);
  return (revOf(b) - revOf(a) || sessions(b) - sessions(a)) > 0 ? b : a;
}
