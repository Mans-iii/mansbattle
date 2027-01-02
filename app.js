/**
 * Screens. Rules live in engine.js, scores in body.js, the figure in bodymap.js, storage in store.js,
 * wording of proposals in coach.js. All text reaches the page as text nodes, never as HTML.
 *
 * `state` is the saved training data. `ui` is small screen memory in its own key:
 *   screen   {at, before, clean, pending} the red-flag and pain screen of this sitting. `at` is the last
 *            touch. Gone after leaving practice or 15 idle minutes, so old scores are never used again.
 *            clean: go on with the planned moves; false swaps in easier ones. pending: scored 3 or more and has
 *            not picked how to go on yet. fewer: does fewer reps. chosen: picked already, so it is not asked again.
 *   queue    moves still to come in this sitting
 *   sitting  ids of the sessions of this sitting, for the "What you trained" screen
 *   eased    id of an open session that is already the easier move
 *   noNumb   [{date, pinch}] weekly checks without numbness: they have no onset time to store as a check
 * Every way into practice goes through go(), and go() asks engine.canTrain.
 */
import { MOVES, PATHS, WEEK, SOURCES } from './content.js';
import * as engine from './engine.js';
import * as store from './store.js';
import * as coach from './coach.js';
import { bodyMap, workoutGain } from './body.js';
import { render as renderMap } from './bodymap.js';

const content = { MOVES, PATHS, WEEK };
const UI_KEY = 'mansbattle.ui';
const SUGGEST_KEY = 'mansbattle.suggest';
const MINUTE = 6e4;
const SITTING_MS = 15 * MINUTE;
const DAY_MS = 864e5;
const RED_FLAGS = [
  'Pain, tingling, weakness or numbness in both legs',
  'Loss of feeling around your genitals or anus',
  'New trouble peeing, or loss of bladder or bowel control',
  'New changes in sexual feeling or function',
  'Chest pain, or back pain after a serious accident',
  'New weakness in one leg or arm',
  'Sudden severe or fast-worsening pain, or feeling feverish with pain',
];
const NUMB_WARNING =
  'If numbness is in both legs or around your genitals or anus, or you have new trouble peeing or controlling your bowels, get emergency care now. Do not drive yourself.';
const PAIN_ADVICE =
  'Rest counts. If it is severe, getting worse or does not settle, see a doctor or physio.';
const EMERGENCY = 'Get emergency care now. Do not drive yourself.';

const now = () => new Date();
const $ = (id) => document.getElementById(id);
const root = $('app');

// ---------- page helpers ----------
const SVG_TAGS = new Set(['svg', 'path', 'rect', 'circle', 'polyline', 'text']);
/** h('button', { class, onclick, ... }, ...children). Strings become text nodes. */
function h(tag, props, ...children) {
  const isSvg = SVG_TAGS.has(tag);
  const node = isSvg
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
const button = (text, onclick, kind = '', props = {}) =>
  h('button', { type: 'button', class: kind, onclick, ...props }, text);
const heading = (text) => h('h1', { tabindex: '-1' }, text);
let nextId = 0;
const uid = () => `f${++nextId}`;

function announce(text, urgent = false) {
  const region = $(urgent ? 'alert' : 'live');
  region.textContent = '';
  setTimeout(() => {
    region.textContent = text;
  }, 60);
}
function field(label, props, hint) {
  const id = uid();
  const input = h(props.rows ? 'textarea' : 'input', {
    id,
    'aria-describedby': hint ? `${id}h` : null,
    autocomplete: 'off',
    ...props,
  });
  const node = h(
    'div',
    { class: 'field' },
    h('label', { for: id }, label),
    hint && h('p', { id: `${id}h`, class: 'dim' }, hint),
    input,
  );
  return { node, input };
}
function errorLine() {
  const node = h('p', { class: 'error', role: 'alert' });
  return {
    node,
    show(text, input) {
      node.textContent = text;
      if (input) input.focus();
    },
  };
}
/** Radio group. value() is null until something is chosen: nothing is ever filled in for the user. */
function radios(legend, options, kind) {
  const name = uid();
  const node = h(
    'fieldset',
    null,
    h('legend', null, legend),
    h(
      'div',
      { class: kind },
      options.map(([value, text]) =>
        h(
          'label',
          { class: 'pick' },
          h('input', { type: 'radio', name, value: String(value) }),
          h('span', null, text),
        ),
      ),
    ),
  );
  return {
    node,
    first: node.querySelector('input'),
    value: () => {
      const on = node.querySelector('input:checked');
      return on ? on.value : null;
    },
  };
}
function scale(legend, low = '0 no pain', high = '10 worst') {
  const group = radios(
    legend,
    Array.from({ length: 11 }, (_, i) => [i, String(i)]),
    'scale',
  );
  group.node.append(h('div', { class: 'ends' }, h('span', null, low), h('span', null, high)));
  const read = group.value;
  return { ...group, value: () => (read() === null ? null : Number(read())) };
}
const yesNo = (legend) => {
  const group = radios(
    legend,
    [
      ['no', 'No'],
      ['yes', 'Yes'],
    ],
    'two',
  );
  return { ...group, value: () => (group.value() === null ? null : group.value() === 'yes') };
};
/** "72,5" and "72.5" both work. Returns NaN for anything else. */
const readNumber = (text) =>
  /^\d+([.,]\d+)?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN;

const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2.2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
};
// The four tab icons are one set: fine even lines, round ends. Shapes marked 'tint' get a soft fill on the open tab.
const FINE = { ...LINE, 'stroke-width': 1.6 };
const TINT = { ...FINE, class: 'tint' };
const ICONS = {
  play: () => [h('path', { d: 'M8 5l12 7-12 7z', fill: 'currentColor' })],
  check: () => [
    h('path', { d: 'M5 12l5 5 9-10', fill: 'none', stroke: 'currentColor', 'stroke-width': 3 }),
  ],
  later: () => [h('circle', { cx: 12, cy: 12, r: 4, fill: 'currentColor' })],
  body: () => [
    h('circle', { cx: 12, cy: 4.9, r: 2.3, ...TINT }),
    h('path', { d: 'M5.2 9.3c2 .9 4.3 1.3 6.8 1.3s4.8-.4 6.8-1.3', ...FINE }),
    h('path', { d: 'M9.7 10.5v4.4L8.3 20.8M14.3 10.5v4.4l1.4 5.9', ...FINE }),
  ],
  paths: () => [
    h('path', { d: 'M8.3 18.2h6.4a3.1 3.1 0 0 0 0-6.2H9.3a3.1 3.1 0 0 1 0-6.2h6.4', ...FINE }),
    h('circle', { cx: 6, cy: 18.2, r: 2.3, ...TINT }),
    h('circle', { cx: 18, cy: 5.8, r: 2.3, ...TINT }),
  ],
  coach: () => [
    h('path', {
      d: 'M12 4.2c4.8 0 8.4 3.1 8.4 7.2s-3.6 7.2-8.4 7.2c-1.1 0-2.1-.15-3-.45L4.9 19.8l.95-3.5C4.4 15 3.6 13.3 3.6 11.4c0-4.1 3.6-7.2 8.4-7.2z',
      ...TINT,
    }),
  ],
  send: () => [h('path', { d: 'M12 19V5M6 11l6-6 6 6', ...LINE })],
  info: () => [
    h('circle', { cx: 12, cy: 12, r: 9, ...LINE }),
    h('path', { d: 'M12 11v5M12 7.6v.2', ...LINE }),
  ],
  settings: () => [
    h('path', { d: 'M4 8h9M19 8h1M4 16h1M11 16h9', ...LINE }),
    h('circle', { cx: 16, cy: 8, r: 2.6, ...LINE }),
    h('circle', { cx: 8, cy: 16, r: 2.6, ...LINE }),
  ],
  wins: () => [
    h('path', { d: 'M8.6 13.6L7.4 20.6l4.6-2.5 4.6 2.5-1.2-7', ...FINE }),
    h('circle', { cx: 12, cy: 9, r: 5.5, ...TINT }),
  ],
};
const icon = (name, size = 26) =>
  h(
    'svg',
    { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
    ICONS[name](),
  );

const iconButton = (name, label, onclick) =>
  h('button', { type: 'button', class: 'round', 'aria-label': label, onclick }, icon(name));

function openSheet(title, build, closeText = 'Close') {
  const id = uid();
  const box = h('div', { class: 'stack' });
  const dialog = h('dialog', { 'aria-labelledby': id }, box);
  const close = () => dialog.close();
  box.append(
    h('h2', { id, tabindex: '-1' }, title),
    ...build(close).filter(Boolean),
    button(closeText, close),
  );
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('h2').focus();
  dialog.scrollTop = 0;
}

// ---------- words ----------
const { dayNo } = engine;
const dateText = (value, options = { day: 'numeric', month: 'short', year: 'numeric' }) => {
  const plain = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
  return (
    plain ? new Date(+plain[1], plain[2] - 1, +plain[3]) : new Date(value)
  ).toLocaleDateString('en-GB', options);
};
const localDay = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = (items) => items.join(' and ');
const amount = (move, value, kg) =>
  `${plural(value, move.unit === 'seconds' ? 'second' : 'rep')}${move.perSide ? ' each side' : ''}${kg ? ` with ${kg} kg` : ''}`;
const pathOf = (id) => PATHS.find((p) => p.id === id);
/** The figure doing the move, then its how-to as points. The box holds its place until the figure is there, and says so if it cannot be drawn. */
function showMove(move) {
  const box = h('div', { class: 'mover' });
  const failed = () =>
    box.replaceWith(
      h(
        'p',
        { class: 'dim' },
        'The moving figure could not be shown. Close the app fully and open it again.',
      ),
    );
  import('./human/index.js')
    .then(({ figure }) => {
      if (box.isConnected) box.append(figure(move, failed));
    })
    .catch(failed);
  return [
    box,
    h(
      'ul',
      { class: 'how' },
      move.how.split(/(?<=[.!?])\s+/).map((text) => h('li', null, text)),
    ),
  ];
}
const milestoneOf = (id) => PATHS.flatMap((p) => p.milestones).find((m) => m.id === id);

const webLink = (text, url) =>
  h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);

// ---------- saved data ----------
/** Shown inside another page: storage may be missing, or cleared when that page closes. */
const isPreview = window.self !== window.top;
const APP_VERSION = 14; // the same number as in sw.js
const loaded = store.load(now());
let state = loaded.state;
let storageOk = loaded.ok;

function readKey(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function writeKey(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* kept in memory only */
  }
}
const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const savedUi = readKey(UI_KEY);
const ui = {
  noteSeen: false,
  pathId: null,
  screen: null,
  queue: [],
  sitting: [],
  eased: null,
  noNumb: [],
  restSkipped: null,
  ...(isRecord(savedUi) ? savedUi : {}),
};
if (!isRecord(ui.screen) || !isRecord(ui.screen.before)) ui.screen = null;
ui.queue = (Array.isArray(ui.queue) ? ui.queue : []).filter(
  (i) => i && MOVES[i.moveId] && milestoneOf(i.milestoneId) && pathOf(i.pathId),
);
ui.sitting = (Array.isArray(ui.sitting) ? ui.sitting : []).filter((id) => typeof id === 'string');
ui.noNumb = (Array.isArray(ui.noNumb) ? ui.noNumb : []).filter(
  (c) => isRecord(c) && !Number.isNaN(Date.parse(c.date)) && c.pinch >= 0 && c.pinch <= 10,
);
let snoozedAt = Number(readKey(SUGGEST_KEY)) || 0;

const saveUi = () => writeKey(UI_KEY, ui);
/** Every change goes through here. */
function commit(next) {
  state = next;
  storageOk = store.save(state);
}
/** Another log takes over, but it cannot lift a block that is on in the one it replaces. */
function keepBlock(next, old) {
  const held = engine.trainingBlock(old, now());
  if (!held || (held === 'redflag' && next.blocks.redFlagAt)) return next;
  return engine.setBlock(next, held, held === 'redflag' ? new Date(old.blocks.redFlagAt) : now());
}
const blocked = () => engine.trainingBlock(state, now());
const block = (kind) => {
  commit(engine.setBlock(state, kind, now()));
  ui.screen = null;
  ui.queue = [];
  saveUi();
};
function snoozeSuggestion() {
  snoozedAt = +now();
  writeKey(SUGGEST_KEY, snoozedAt);
}

// ---------- the open session ----------
const active = () => state.sessions.findLast((s) => !s.endedAt) || null;
const lastTouch = (s) => +new Date(s.sets.at(-1)?.at || s.startedAt);
const isUntouched = (s) => !s.sets.length && !s.stopped && !s.numb && !s.pinch;
/** True when only the closing questions are left. */
const isLogged = (s) =>
  !!s.stopped || !MOVES[s.moveId] || s.sets.length >= engine.target(MOVES[s.moveId], state).sets;
const updateActive = (changes) => {
  const open = active();
  commit({
    ...state,
    sessions: state.sessions.map((s) => (s === open ? { ...s, ...changes } : s)),
  });
};
const dropActive = () => {
  const open = active();
  commit({ ...state, sessions: state.sessions.filter((s) => s !== open) });
};

const screenAge = () => (ui.screen ? +now() - ui.screen.at : Infinity);
const screenFresh = () => screenAge() >= 0 && screenAge() < SITTING_MS;
const endSitting = () => {
  ui.screen = null;
  ui.queue = [];
  saveUi();
};

/** Any tap or key in practice keeps the sitting alive; written to storage at most twice a minute. */
let touchSaved = 0;
function touch() {
  if (!screenFresh()) return;
  ui.screen.at = +now();
  if (Math.abs(ui.screen.at - touchSaved) > MINUTE / 2) {
    touchSaved = ui.screen.at;
    saveUi();
  }
}

const canUse = (move) => engine.canTrain(move, state, now()).ok;
/** Nearest easier move that is open, not paused and not left out by the user. */
function easierOf(move) {
  const { avoid, place } = state.prefs;
  const seen = new Set([move.id]);
  for (let m = MOVES[move.easier]; m && !seen.has(m.id); m = MOVES[m.easier]) {
    if (canUse(m) && !avoid.includes(m.id) && !(place === 'home' && m.place === 'gym')) return m;
    seen.add(m.id);
  }
  return null;
}
const ease = (item) => {
  if (item.eased) return item;
  const move = easierOf(MOVES[item.moveId]);
  return move && { ...item, moveId: move.id, eased: true };
};
/** Drops what may not be trained now, swaps in easier moves if the user picked that, and returns the next item. */
function nextItem() {
  const seen = new Set();
  ui.queue = ui.queue
    .map((i) => (ui.screen && !ui.screen.clean ? ease(i) : i))
    .filter((i) => i && canUse(MOVES[i.moveId]) && !seen.has(i.moveId) && seen.add(i.moveId));
  saveUi();
  return ui.queue[0] || null;
}
const doneToday = (milestoneId) =>
  state.sessions.some(
    (s) => s.milestoneId === milestoneId && s.endedAt && dayNo(s.endedAt) === dayNo(now()),
  );
const asQueueItem = (i) => ({ pathId: i.path.id, milestoneId: i.milestone.id, moveId: i.move.id });

function plan() {
  const { day: entry, items, warmup } = engine.today(content, state, now());
  const recovery = items.filter((i) => i.path.id === 'recover');
  const training = items.filter((i) => i.path.id !== 'recover');
  const minutes = engine.estimateMinutes(items, state) + (warmup ? warmup.minutes : 0);
  return { entry, recovery, training, warmup, minutes };
}
const openRoutine = () => plan().recovery.filter((i) => canUse(i.move));
/** Recovery moves not done yet today, or all of them for another round. */
function routineQueue() {
  const open = openRoutine();
  const left = open.filter((i) => !doneToday(i.milestone.id));
  return (left.length ? left : open).map(asQueueItem);
}

// ---------- navigation ----------
const views = {};
let view = 'body';
let cleanUp = null;
let renderedDay = 0;
let flash = '';

const TABS = [
  ['body', 'Body'],
  ['paths', 'Paths'],
  ['coach', 'Coach'],
  ['wins', 'Wins'],
];
const isTab = (name) => TABS.some(([id]) => id === name);
function show(name, args) {
  if (name !== 'coach') closeProposals();
  const isFirst = !root.firstChild; // a fresh page should not grab focus
  if (cleanUp) cleanUp();
  cleanUp = null;
  document.querySelectorAll('dialog').forEach((d) => d.close());
  view = name;
  renderedDay = dayNo(now());
  if (isTab(name) && ui.screen) {
    ui.screen = null;
    saveUi();
  } // left practice: ask again next time
  root.className = isTab(name) ? `tabbed tab-${name}` : '';
  root.replaceChildren(...[views[name](args)].flat().filter(Boolean));
  $('tabs').hidden = !isTab(name);
  $('tabs').replaceChildren(
    ...TABS.map(([id, text]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-current': id === name ? 'page' : null,
          onclick: () => {
            openGroup = null;
            if (id === 'coach') drawChat();
            else show(id);
          },
        },
        icon(id),
        h('span', null, text),
      ),
    ),
  );
  window.scrollTo(0, 0);
  const title = root.querySelector('h1');
  if (title && !isFirst) title.focus({ preventScroll: true });
}
/** Redraw without moving the page. */
function refresh(name) {
  const y = window.scrollY;
  show(name);
  window.scrollTo(0, y);
}
const fullScreen = (title, { red = false, small = '', leave = null }, ...children) => [
  h(
    'header',
    { class: red ? 'top red' : 'top' },
    leave,
    small && h('div', null, small),
    heading(title),
  ),
  h('div', { class: 'body' }, children),
];
const mapButton = (kind = '') => button('Back to map', () => show('body'), kind);

// ---------- first run ----------
views.welcome = () =>
  fullScreen(
    'Before you start',
    {},
    h(
      'p',
      null,
      'This logs training. It does not diagnose. Get any pain or numbness checked before heavier work.',
    ),
    h(
      'p',
      null,
      'If something pinches or hurts, you choose: fewer reps, another exercise, or stop.',
    ),
    isPreview
      ? previewCard()
      : h(
          'p',
          { class: 'dim' },
          'Your log stays on this phone. Save a backup in Wins, under Settings, now and then.',
        ),
    button(
      'Got it',
      () => {
        ui.noteSeen = true;
        saveUi();
        commit(state); // keeps the start date
        try {
          navigator.storage?.persist?.().catch(() => {});
        } catch {
          /* not offered here */
        }
        show('body');
      },
      'main',
    ),
  );

// ---------- body ----------
const previewCard = () =>
  h('p', { class: 'card notice' }, h('strong', null, 'Preview: your log may not be kept here.'));
function storageCard() {
  if (isPreview) return view === 'body' && previewCard();
  return (
    !storageOk &&
    h(
      'div',
      { class: 'card notice', role: 'alert' },
      h('h3', null, 'Not saved on this phone'),
      h(
        'p',
        null,
        'This browser is not keeping your log. Export a backup in Wins, under Settings, before you close the app.',
      ),
    )
  );
}
const redFlagText = () =>
  `You reported a warning sign on ${dateText(state.blocks.redFlagAt, { weekday: 'long', day: 'numeric', month: 'short' })}. ${EMERGENCY}`;
/** Stays at the top of every tab until a doctor has checked the warning sign. */
function redFlagBanner() {
  return (
    blocked() === 'redflag' &&
    h(
      'section',
      { class: 'banner', 'aria-labelledby': 'banner' },
      h('h2', { id: 'banner' }, 'Do not train'),
      h('p', null, redFlagText()),
      button('A doctor has checked this', openDoctorForm),
    )
  );
}
/** Numbness closes training for the rest of the day. */
function closedCard() {
  if (blocked() !== 'numb') return null;
  return h(
    'section',
    { class: 'card caution', 'aria-labelledby': 'closed' },
    h('h2', { id: 'closed' }, 'Training is closed until tomorrow'),
    h('p', null, 'You noted numbness today.'),
    h('p', null, h('strong', null, NUMB_WARNING)),
    button('Check the warning signs', () => show('redFlags', { back: 'body' }), 'warn'),
  );
}
function openDoctorForm() {
  openSheet('A doctor has checked this', (close) => {
    const by = field('Who checked you?', { maxlength: 120 }, 'Name and role');
    const date = field('Date of the check', {
      type: 'date',
      min: localDay(new Date(state.blocks.redFlagAt)),
      max: localDay(now()),
    });
    const tickId = uid();
    const tick = h('input', { type: 'checkbox', id: tickId });
    const error = errorLine();
    const submit = (event) => {
      event.preventDefault();
      const [who, when] = [by.input.value.trim(), date.input.value];
      if (!who) return error.show('Enter who checked you.', by.input);
      if (!/^\d{4}-\d\d-\d\d$/.test(when) || when > localDay(now()))
        return error.show('Enter the date, today or earlier.', date.input);
      if (dayNo(when) < dayNo(state.blocks.redFlagAt))
        return error.show(
          'The check must be on or after the day you reported the warning sign.',
          date.input,
        );
      if (!tick.checked) return error.show('Tick the box to confirm a doctor checked this.', tick);
      const next = engine.clearRedFlag(state, { by: who, date: when }, now());
      if (engine.trainingBlock(next, now()) === 'redflag')
        return error.show('That could not be saved. Check the name and date.', by.input);
      commit(next);
      flash = 'Saved. The questions still come before every practice.';
      close();
      return show('body');
    };
    return [
      h(
        'p',
        null,
        'Training stays closed until a doctor has looked at the warning sign you reported.',
      ),
      h(
        'form',
        { class: 'stack', novalidate: true, onsubmit: submit },
        by.node,
        date.node,
        h(
          'div',
          { class: 'tick' },
          tick,
          h('label', { for: tickId }, 'A doctor told me I can train again'),
        ),
        error.node,
        button('Save and open training', submit, 'main'),
      ),
    ];
  });
}
function unfinishedCard() {
  const open = active();
  if (!open) return null;
  const isToday = dayNo(open.startedAt) === dayNo(now());
  return h(
    'div',
    { class: 'card outline' },
    h('h2', null, 'Unfinished session'),
    h(
      'p',
      null,
      `${MOVES[open.moveId]?.name || 'A move'}, ${plural(open.sets.length, 'set')} logged${isToday ? '' : ` on ${dateText(open.startedAt)}`}.`,
    ),
    !isLogged(open) && closedReason(open) && h('p', null, h('strong', null, closedReason(open))),
    h('div', { class: 'row' }, unfinishedActions(open, isToday)),
  );
}
const CLOSED = {
  redflag: 'You reported a warning sign, so this move is closed.',
  numb: 'You noted numbness today, so this move is closed.',
  paused: 'This move is paused after numbness twice in a week, so it cannot go on.',
};
const CLOSED_WHY = {
  redflag: 'Training is closed until a doctor has checked the warning sign you reported.',
  numb: 'Training is closed until tomorrow, because you noted numbness.',
};
const closedReason = (open) =>
  CLOSED[engine.canTrain(MOVES[open.moveId], state, now()).reason] || '';
function unfinishedActions(open, isToday) {
  const logged = isLogged(open);
  const closed = !logged && !canUse(MOVES[open.moveId]);
  const finishIt = (stopped) => () => {
    if (stopped) updateActive({ stopped });
    show('after');
  };
  const remove = (text) =>
    button(text, () => {
      dropActive();
      show('body');
    });
  // Numbness is part of the record, so that session can only be finished.
  if (closed)
    return [button('Finish as stopped', finishIt('early'), 'dark'), !open.numb && remove('Remove')];
  return [
    isToday && !logged && button('Continue', go, 'dark'),
    isUntouched(open)
      ? remove('Remove it')
      : button('Finish it', finishIt(logged ? null : 'early')),
  ];
}

function morningCard() {
  const pending = engine.pendingMorning(state, now());
  if (!pending.length) return null;
  const first = dayNo(pending[0].endedAt);
  const group = pending.filter((s) => dayNo(s.endedAt) === first);
  const answer = (value) => () => {
    let next = state;
    const passed = [];
    for (const session of group) {
      const result = engine.setMorning(next, session.id, value, content);
      next = result.state;
      if (result.passedMilestone) passed.push(milestoneOf(result.passedMilestone).name);
    }
    commit(next);
    if (value === 'worse')
      flash = 'Saved. Those moves go down one step. If it does not settle, see a doctor or physio.';
    else flash = passed.length ? `Step passed: ${list(passed)}.` : 'Saved. Thanks.';
    show('body');
  };
  return h(
    'div',
    { class: 'card outline' },
    h('h2', null, 'How was the morning after?'),
    h(
      'p',
      null,
      `After ${dateText(pending[0].endedAt, { weekday: 'long', day: 'numeric', month: 'short' })}: ${[...new Set(group.map((s) => MOVES[s.moveId]?.name || s.moveId))].join(', ')}.`,
    ),
    h(
      'div',
      { class: 'row' },
      button('Same as normal', answer('normal'), 'dark'),
      button('Worse than normal', answer('worse')),
    ),
  );
}

function checkCard() {
  if ([...state.checks, ...ui.noNumb].some((c) => dayNo(now()) - dayNo(c.date) < 7)) return null;
  return h(
    'div',
    { class: 'card split' },
    h(
      'div',
      null,
      h('h3', null, 'Weekly check'),
      h('p', { class: 'dim' }, 'Two numbers from normal life'),
    ),
    button('Add', openCheck, '', { 'aria-label': 'Add weekly check' }),
  );
}
function openCheck() {
  openSheet('Weekly check', () => {
    const numb = radios(
      'Did numbness start while you stood this week?',
      [
        ['yes', 'Yes, it did'],
        ['no', 'No numbness this week'],
      ],
      'two',
    );
    const stand = field(
      'Numbness started after how many minutes?',
      { inputmode: 'numeric' },
      'Do not test this on purpose. Use what happened in normal life.',
    );
    stand.node.hidden = true;
    numb.node.addEventListener('change', () => {
      stand.node.hidden = numb.value() !== 'yes';
    });
    const pinch = scale('Right shoulder pinch this week', '0 none', '10 worst');
    const error = errorLine();
    return [
      numb.node,
      stand.node,
      pinch.node,
      error.node,
      button(
        'Save check',
        () => {
          if (numb.value() === null)
            return error.show('Choose yes or no numbness first.', numb.first);
          const hadNumb = numb.value() === 'yes';
          const standMin = readNumber(stand.input.value);
          if (hadNumb && !(standMin >= 0 && standMin <= 1440))
            return error.show('Enter minutes from 0 to 1440.', stand.input);
          if (pinch.value() === null)
            return error.show('Choose a number for the shoulder pinch.', pinch.first);
          // One check a day, of either kind. Without numbness there is no onset time, so none is stored.
          const otherDay = (c) => dayNo(c.date) !== dayNo(now());
          ui.noNumb = ui.noNumb.filter(otherDay);
          if (hadNumb) commit(engine.addCheck(state, { standMin, pinch: pinch.value() }, now()));
          else {
            ui.noNumb.push({ date: now().toISOString(), pinch: pinch.value() });
            if (!state.checks.every(otherDay))
              commit({ ...state, checks: state.checks.filter(otherDay) });
          }
          saveUi();
          flash = hadNumb
            ? 'Weekly check saved. The numbers are in Wins.'
            : 'Weekly check saved: no numbness this week.';
          return show('body');
        },
        'main',
      ),
    ];
  });
}

const doneMark = () => h('span', { class: 'done' }, icon('check', 22), 'Done');
/** One main button that always starts the next thing: recovery first, then the first open move not done yet. */
function todayCard() {
  const { entry, recovery, training, warmup, minutes } = plan();
  const closed = blocked(); // the plan stays readable, but nothing can be started
  const open = recovery.filter((i) => canUse(i.move));
  const routineDone =
    recovery.length > 0 && (open.length ? open : recovery).every((i) => doneToday(i.milestone.id));
  const started = !routineDone && open.some((i) => doneToday(i.milestone.id));
  const left = training.filter((i) => !doneToday(i.milestone.id) && canUse(i.move));
  const routineNext = !routineDone && open.length > 0;
  const row = (title, sub, action) =>
    h(
      'div',
      { class: 'split item' },
      h('div', null, h('strong', null, title), h('span', { class: 'dim' }, sub)),
      action,
    );
  let main = null;
  if (!closed && routineNext)
    main = button(
      `${started ? 'Go on with' : 'Start'} recovery routine`,
      () => start(routineQueue()),
      'main',
    );
  else if (!closed && left.length)
    main = button(
      `Start ${left[0].move.name.toLowerCase()}`,
      () => start([asQueueItem(left[0])]),
      'main',
    );
  const openList = () =>
    openSheet('Today\u2019s moves', () => [
      h('p', { class: 'dim' }, 'An easy day or a rest day counts too.'),
      h(
        'div',
        { class: 'list' },
        row(
          'Recovery routine',
          recovery.map((i) => i.move.name).join(', '),
          routineDone
            ? doneMark()
            : closed || open.length
              ? null
              : h('span', { class: 'done' }, 'Paused'),
        ),
        training.map((i) => {
          const off = i.paused ? 'Paused' : '';
          return row(
            i.move.name,
            i.path.name,
            doneToday(i.milestone.id)
              ? doneMark()
              : closed
                ? null
                : off
                  ? button(off, () => stepSheet(i.path, i.milestone), '', {
                      'aria-label': `${off}: ${i.move.name}. Why?`,
                    })
                  : button('Start', () => start([asQueueItem(i)]), '', {
                      'aria-label': `Start ${i.move.name}`,
                    }),
          );
        }),
      ),
    ]);
  return h(
    'section',
    { class: 'card', 'aria-label': 'Today' },
    h(
      'div',
      { class: 'split' },
      h('h2', null, entry.title),
      h('span', { class: 'dim' }, `${minutes} min`),
    ),
    warmup && !closed && h('p', { class: 'dim' }, warmup.text),
    main,
    !main &&
      !closed &&
      routineDone &&
      h('p', { class: 'done' }, icon('check', 22), 'All done for today'),
    button('See today\u2019s moves', openList, 'link'),
  );
}

// ---------- the body map ----------
let openGroup = null; // the part that is zoomed in, while the app stays open
const currentMap = () => bodyMap(state, content, now());
/** Every move of an open or passed step. */
const reachable = () =>
  [
    ...new Set(
      PATHS.flatMap((path) => {
        const states = stepStates(path);
        return path.milestones
          .filter((_, i) => states[i] === 'current' || states[i] === 'passed')
          .map((m) => MOVES[m.moveId]);
      }),
    ),
  ].filter(canUse);
/** Moves for one muscle that could be started now. */
function openMoves() {
  const moves = reachable();
  return (muscle) =>
    moves
      .filter((m) => m.muscles.includes(muscle))
      .sort((a, b) => a.muscles.indexOf(muscle) - b.muscles.indexOf(muscle))
      .map((m) => m.name.toLowerCase());
}
function mapNote(map, today) {
  const modes = new Set(Object.values(map.muscles).map((m) => m.mode));
  if (modes.has('score')) {
    return h(
      'div',
      { class: 'legend' },
      h('div', { class: 'ramp' }),
      h(
        'div',
        { class: 'ends' },
        h('span', null, '0%'),
        h('span', null, '50% median lifter'),
        h('span', null, '100%'),
      ),
    );
  }
  if (modes.has('progress')) return h('p', { class: 'dim note' }, 'Your change since you started');
  return h(
    'p',
    { class: 'dim note' },
    today.size ? 'Striped parts are in today\u2019s plan' : 'Each part fills in as you train',
  );
}
function weightPrompt() {
  const kg = field('Your body weight in kg', { inputmode: 'decimal' });
  const error = errorLine();
  const save = (event) => {
    event.preventDefault();
    if (!saveWeight(kg.input, error)) return;
    announce('Weight saved.');
    refresh('body');
  };
  const line = h('div', { class: 'inline' });
  kg.input.replaceWith(line);
  line.append(kg.input, button('Save', save, '', { 'aria-label': 'Save body weight' }));
  return h('form', { class: 'weigh', novalidate: true, onsubmit: save }, kg.node, error.node);
}
function saveWeight(input, error) {
  const value = readNumber(input.value);
  if (!(value >= 20 && value <= 400)) {
    error.show('Enter a weight from 20 to 400 kg.', input);
    return false;
  }
  const others = state.body.filter((b) => dayNo(b.date) !== dayNo(now()));
  commit({ ...state, body: [...others, { date: now().toISOString(), kg: value }] });
  return true;
}
function mapSection() {
  const map = currentMap();
  const { recovery, training } = plan();
  // Today's stripes only show while nothing has a number: after that, parts with a number would be missing from them.
  const isNew = Object.values(map.muscles).every((m) => m.mode === 'none');
  const today = new Set(
    blocked() || !isNew
      ? []
      : [...recovery, ...training].filter((i) => canUse(i.move)).flatMap((i) => i.move.muscles),
  );
  const box = h('div');
  renderMap(box, {
    map,
    today,
    works: openMoves(),
    open: openGroup,
    onOpen: (group) => {
      openGroup = group;
    },
  });
  return h(
    'section',
    { class: 'map', 'aria-label': 'Body map' },
    box,
    mapNote(map, today),
    map.bodyKg === null && weightPrompt(),
  );
}
function openScoreInfo() {
  openSheet('How the numbers work', () => [
    h(
      'p',
      null,
      h('strong', null, 'Strength score, like 22%. '),
      'It compares your best lift for that muscle with other people of your body weight. 50% is the median lifter. 100% is stronger than 95% of lifters. Between those points it rises in a straight line.',
    ),
    h(
      'p',
      null,
      'It uses one main lift per muscle, your sets from the last 90 days, and an estimate of what you could lift once.',
    ),
    h(
      'p',
      null,
      h('strong', null, 'Your own change, like +12%. '),
      'Until a main lift is open to you, a part shows how far its moves have come since your first session. It can go down too.',
    ),
    h(
      'p',
      null,
      'The marks come from ',
      webLink('Strength Level', 'https://strengthlevel.com/strength-standards/male/kg'),
      '. They describe men of all ages who log their lifts, so 50% is likely stronger than the average man.',
    ),
    h(
      'p',
      null,
      'The figure is a guide, not a measurement of your muscles. Never lift through pain for a number.',
    ),
  ]);
}
/** One question at a time. The morning after comes first: its answer can change the next session. */
const prompt = () => morningCard() || unfinishedCard() || suggestionCard();
views.body = () => {
  const ask = prompt();
  return [
    redFlagBanner(),
    h(
      'header',
      { class: 'top split' },
      heading('Your body'),
      iconButton('info', 'How the numbers work', openScoreInfo),
    ),
    h(
      'div',
      { class: 'body' },
      storageCard(),
      flashCard(),
      closedCard(),
      ask,
      mapSection(),
      todayCard(),
      !ask && state.sessions.length > 0 && checkCard(),
    ),
  ];
};

/** The coach's own idea, at most once in 3 days. */
function currentIdea() {
  if (blocked() || (+now() - snoozedAt < 3 * DAY_MS && +now() >= snoozedAt)) return null;
  return coach.suggest(state, content, now());
}
/** One line on the map. The idea itself is read and answered in the chat. */
function suggestionCard() {
  const idea = currentIdea();
  if (!idea) return null;
  const open = () => {
    chat.push({ proposal: idea, safety: null, idea: true });
    drawChat();
  };
  return h(
    'div',
    { class: 'card split' },
    h(
      'div',
      null,
      h('h3', null, 'Coach suggestion'),
      h('p', { class: 'dim' }, idea.changes[0].label),
    ),
    button('See', open, 'pill', { 'aria-label': 'See the coach suggestion' }),
  );
}
function flashCard() {
  if (!flash) return null;
  const text = flash;
  flash = '';
  announce(text);
  return h('div', { class: 'card outline' }, h('strong', null, text));
}

function stepStates(path) {
  const phase = engine.phase(state, now());
  return engine.milestoneStatus(path, state, now()).map((status, i) => {
    const m = path.milestones[i];
    if (status === 'passed') return status;
    // Every open recovery step is part of the routine, not only the first.
    if (path.id === 'recover' && !(m.phase > phase)) return 'current';
    return status;
  });
}
const STEP = {
  passed: { icon: 'check', text: (m) => `Passed ${dateText(state.passed[m.id])}` },
  current: { icon: 'play', text: (m) => (blocked() ? 'Closed for now' : passText(m)) },
  later: {
    icon: 'later',
    text: (m) => (m.phase > engine.phase(state, now()) ? `Week ${m.phase === 2 ? 5 : 9}` : 'Next'),
  },
};
const passText = (m) =>
  `${MOVES[m.moveId].sets} sets of ${amount(MOVES[m.moveId], m.pass.value, m.pass.kg)}`;

const recoveryButton = () => button('Start recovery routine', () => start(routineQueue()), 'main');
function pathSection(path) {
  const states = stepStates(path);
  const steps = path.milestones.map((m, i) => {
    const goal = !path.rotate && i === path.milestones.length - 1;
    return h(
      'li',
      null,
      h(
        'button',
        {
          type: 'button',
          class: `step ${states[i]}${goal ? ' goal' : ''}`,
          onclick: () => stepSheet(path, m),
        },
        h('span', { class: 'node' }, icon(STEP[states[i]].icon)),
        h(
          'span',
          null,
          h('b', null, m.name),
          h('span', { class: 'dim' }, `${goal ? 'Goal \u00b7 ' : ''}${STEP[states[i]].text(m)}`),
        ),
      ),
    );
  });
  if (!path.rotate) steps.reverse(); // a climb: the goal is at the top. A rotation has no order.
  let action = null;
  const next = path.rotate ? states.indexOf('current') : -1;
  const at = next === -1 ? states.findIndex((s) => s !== 'passed') : next;
  const milestone = path.milestones[at === -1 ? states.length - 1 : at];
  if (blocked()) action = null;
  else if (path.id === 'recover') action = openRoutine().length ? recoveryButton() : null;
  else {
    const move = MOVES[milestone.moveId];
    action = button(
      `Practise ${move.name.toLowerCase()}`,
      () =>
        canUse(move)
          ? start([{ pathId: path.id, milestoneId: milestone.id, moveId: move.id }])
          : stepSheet(path, milestone),
      'main',
    );
  }
  return h(
    'section',
    { class: 'stack', 'aria-label': `${path.name} steps` },
    h('p', { class: 'dim' }, path.goal),
    action,
    h(
      path.rotate ? 'ul' : 'ol',
      { class: path.rotate ? 'steps loose' : 'steps', reversed: !path.rotate },
      steps,
    ),
  );
}

function pickPath() {
  openSheet('Choose a path', () => [
    h(
      'div',
      { class: 'list' },
      PATHS.map((p) => {
        const done = p.milestones.filter((m) => state.passed[m.id]).length;
        return h(
          'button',
          {
            type: 'button',
            class: 'pickrow',
            'aria-pressed': String(p.id === currentPath().id),
            onclick: () => {
              ui.pathId = p.id;
              saveUi();
              show('paths');
            },
          },
          h('span', null, p.name),
          h('span', { class: 'dim' }, `${done} of ${p.milestones.length}`),
        );
      }),
    ),
  ]);
}
const currentPath = () => pathOf(ui.pathId) || pathOf(state.prefs.focus) || PATHS[0];
views.paths = () => [
  redFlagBanner(),
  h(
    'header',
    { class: 'top split' },
    heading(currentPath().name),
    button('Change', pickPath, 'pill', { 'aria-label': 'Change path' }),
  ),
  h('div', { class: 'body' }, storageCard(), flashCard(), closedCard(), pathSection(currentPath())),
];

function stepSheet(path, milestone) {
  const index = path.milestones.indexOf(milestone);
  const status = stepStates(path)[index];
  const move = MOVES[milestone.moveId];
  const paused = engine.isPaused(state, move.id, now());
  const easier = easierOf(move);
  const item = (m) => ({ pathId: path.id, milestoneId: milestone.id, moveId: m.id });
  openSheet(milestone.name, (close) => {
    const intro = [
      h('p', null, milestone.detail),
      h(
        'p',
        { class: 'dim' },
        `To pass: ${passText(milestone)}, on two different days, with a normal morning after each.`,
      ),
    ];
    const practise = (m, text, kind) =>
      button(
        text,
        () => {
          close();
          start([item(m)]);
        },
        kind,
      );
    const closed = blocked();
    if (closed) return [...intro, h('p', null, h('strong', null, CLOSED_WHY[closed]))];
    if (status === 'later')
      return [
        ...intro,
        h(
          'p',
          null,
          milestone.phase > engine.phase(state, now())
            ? `This opens in week ${milestone.phase === 2 ? 5 : 9} of recovery.`
            : 'Pass the steps below it first.',
        ),
      ];
    if (paused)
      return [
        ...intro,
        h(
          'p',
          null,
          h('strong', null, 'Paused for a week.'),
          ' You felt numb twice in 7 days with this move. If it keeps happening, see a doctor or physio.',
        ),
        easier && practise(easier, `Practise ${easier.name.toLowerCase()} instead`, 'main'),
      ];
    return [
      ...intro,
      ...showMove(move),
      practise(
        move,
        status === 'passed' ? 'Practise again' : `Practise ${move.name.toLowerCase()}`,
        'main',
      ),
    ];
  });
}

// ---------- before practice ----------
function start(queue) {
  if (blocked()) {
    show('body');
    return;
  }
  const open = active();
  if (open && isUntouched(open)) dropActive();
  else if (open) {
    openSheet('Finish the open session first', () => [
      h(
        'p',
        null,
        `${MOVES[open.moveId]?.name || 'A move'} is still open, with ${plural(open.sets.length, 'set')} logged.`,
      ),
      !isLogged(open) && closedReason(open) && h('p', null, closedReason(open)),
      h('div', { class: 'row' }, unfinishedActions(open, dayNo(open.startedAt) === dayNo(now()))),
    ]);
    return;
  }
  ui.queue = queue;
  if (!screenFresh()) ui.sitting = [];
  saveUi();
  go();
}
/** The one door into practice: back to the open session, or on to the next move in line. */
function go() {
  const open = active();
  if (open && isLogged(open)) {
    show('after');
    return;
  }
  if (blocked() || (open && !canUse(MOVES[open.moveId]))) {
    show('body');
    return;
  }
  if (!screenFresh()) {
    show('redFlags');
    return;
  }
  if (ui.screen.pending) {
    show('choose');
    return;
  }
  if (open) {
    show('practice');
    return;
  }
  const item = nextItem();
  if (!item) {
    show('body');
    return;
  }
  const move = MOVES[item.moveId];
  ui.queue.shift();
  const gap = engine.detrain(state, move.id, now());
  const session = {
    id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    startedAt: now().toISOString(),
    endedAt: null,
    pathId: item.pathId,
    milestoneId: item.milestoneId,
    moveId: move.id,
    before: { ...ui.screen.before },
    sets: [],
    after: null,
    numb: false,
    pinch: false,
    morning: null,
    stopped: null,
  };
  if (item.eased) ui.eased = session.id;
  ui.sitting = [...ui.sitting, session.id];
  saveUi();
  commit({ ...gap.state, sessions: [...gap.state.sessions, session] });
  const note = {
    repeat: `${gap.gapDays} days since last time, so the target stays the same.`,
    lower: `${gap.gapDays} days since last time, so the target is 10% lower.`,
  };
  show('practice', { note: note[gap.action] });
}

let flagsAt = -Infinity; // when "None of these" was last answered; never outlives a reload
/** `back`: opened only to check the list, not to train. It then returns to that tab. */
views.redFlags = ({ back = null, note = '' } = {}) =>
  fullScreen(
    'Do you have any of these?',
    { leave: !back && button('Cancel', () => show('body'), 'link') },
    note && h('p', { class: 'card' }, note),
    h(
      'ul',
      null,
      RED_FLAGS.map((text) => h('li', null, text)),
    ),
    button(
      'None of these',
      () => {
        if (engine.redFlagResult(RED_FLAGS.map(() => false)) !== 'ok') return;
        if (back) {
          show(back);
          return;
        }
        flagsAt = +now();
        show('pain');
      },
      'main',
    ),
    button(
      'Yes, at least one',
      () => {
        // One "yes" is enough, whichever line it was.
        if (engine.redFlagResult(RED_FLAGS.map(() => true)) === 'stop') {
          block('redflag');
          show('emergency');
        }
      },
      'warn',
    ),
  );

views.emergency = () => {
  announce(`Do not train. ${EMERGENCY}`, true);
  return fullScreen(
    'Do not train.',
    { red: true },
    h('h2', null, 'Get emergency care now.'),
    h('p', null, h('strong', null, 'Do not drive yourself.')),
    h('p', null, 'Call your local emergency number, or ask someone to take you.'),
    h('p', null, 'Training stays closed until a doctor has checked this.'),
    mapButton(),
  );
};

const IDLE_NOTE = 'More than 15 minutes went by, so the questions start again.';
function painForm({ submitText, askNumb = true, onSubmit }) {
  const back = scale('Back pain, 0 to 10');
  const shoulder = scale('Right shoulder pain, 0 to 10');
  const numb = askNumb ? yesNo('Numb or tingling right now?') : null;
  const error = errorLine();
  return h(
    'div',
    { class: 'body', style: 'padding:0' },
    back.node,
    shoulder.node,
    numb && numb.node,
    error.node,
    button(
      submitText,
      () => {
        const missing = [back, shoulder, numb].find((g) => g && g.value() === null);
        if (missing) return error.show('Answer every question first.', missing.first);
        return onSubmit(
          { back: back.value(), shoulder: shoulder.value() },
          numb ? numb.value() : false,
        );
      },
      'main',
    ),
  );
}

views.pain = () =>
  fullScreen(
    'How is it right now?',
    { leave: button('Cancel', () => show('body'), 'link') },
    painForm({
      submitText: 'Continue',
      onSubmit(before, numb) {
        const flagsOld = +now() - flagsAt > SITTING_MS;
        const rule = engine.painRule({ ...before, numb, pinch: false });
        if (rule !== 'end') {
          if (flagsOld) {
            show('redFlags', { note: IDLE_NOTE });
            return;
          }
          ui.screen = { at: +now(), before, clean: true, pending: rule === 'choose' };
          saveUi();
          go();
          return;
        }
        block('numb');
        if (active()) {
          // came back to an open session, but it is numb now
          updateActive({ numb: true, stopped: 'numb' });
          finish(before, false);
          return;
        }
        endSitting();
        show('notToday');
      },
    }),
  );

views.notToday = () => {
  announce('You are numb or tingling. Do not train today.', true);
  return fullScreen(
    'Not today',
    { red: true },
    h('h2', null, 'Numb or tingling: do not train.'),
    h('p', null, h('strong', null, NUMB_WARNING)),
    h('p', null, 'Have the numbness checked by a doctor or physio.'),
    h('p', null, 'Training is closed until tomorrow. Rest counts. Nothing is lost.'),
    mapButton('dark'),
  );
};

const fewerOf = (value) => Math.max(1, Math.round(value * 0.6));
/** Pain of 3 or more: the user picks how to go on. Nothing is closed. */
views.choose = () => {
  const open = active();
  const goesOn = open && open.id === ui.eased; // already the easier move
  const current =
    open && !goesOn
      ? [{ pathId: open.pathId, milestoneId: open.milestoneId, moveId: open.moveId }]
      : [];
  const seen = new Set(goesOn ? [open.moveId] : []);
  const queue = [...current, ...ui.queue]
    .map(ease)
    .filter((i) => i && !seen.has(i.moveId) && seen.add(i.moveId));
  const names = queue.map((i) => MOVES[i.moveId].name.toLowerCase());
  const pick = (choice) => {
    ui.screen = { ...ui.screen, pending: false, chosen: true, ...choice };
    saveUi();
    go();
  };
  return fullScreen(
    'How do you want to train?',
    {},
    h(
      'p',
      null,
      `You noted pain: back ${ui.screen.before.back}, right shoulder ${ui.screen.before.shoulder}. Pick what fits today.`,
    ),
    button('Do fewer reps', () => pick({ fewer: true }), 'main'),
    names.length > 0 &&
      button(
        names.length > 1 ? 'Do easier exercises' : `Do ${names[0]}`,
        () => {
          if (open && !goesOn) {
            if (isUntouched(open)) dropActive();
            else closeForSwap({ ...ui.screen.before });
          }
          ui.queue = queue;
          pick({ clean: false });
        },
        'dark',
      ),
    names.length > 1 && h('p', { class: 'dim' }, `Easier: ${names.join(', ')}.`),
    button('Keep the plan', () => pick({})),
    button('Skip today', () => {
      endSitting();
      show('body');
    }),
    h('p', { class: 'dim' }, PAIN_ADVICE),
  );
};
/** Other moves for the same main muscle, the easier one first. The sets done so far are kept. */
function openSwap(move) {
  const open = active();
  const { avoid, place } = state.prefs;
  const fits = (m) =>
    m.id !== move.id &&
    canUse(m) &&
    !avoid.includes(m.id) &&
    !(place === 'home' && m.place === 'gym');
  const easier = easierOf(move);
  const others = [
    ...new Set([
      easier,
      ...reachable().filter((m) => fits(m) && m.muscles.includes(move.muscles[0])),
    ]),
  ]
    .filter(Boolean)
    .slice(0, 5);
  const swap = (m) => () => {
    ui.queue.unshift({
      pathId: open.pathId,
      milestoneId: open.milestoneId,
      moveId: m.id,
      eased: true,
    });
    saveUi();
    if (isUntouched(open)) dropActive();
    else closeForSwap();
    go();
  };
  openSheet('Change the exercise', (close) => [
    h(
      'div',
      { class: 'list' },
      others.map((m) =>
        h(
          'button',
          {
            type: 'button',
            class: 'pickrow',
            onclick: () => {
              close();
              swap(m)();
            },
          },
          h('span', null, m.name),
          m === easier && h('span', { class: 'dim' }, 'Easier'),
        ),
      ),
    ),
    button(ui.queue.length ? 'Skip to the next one' : 'Leave it out today', () => {
      close();
      if (isUntouched(open)) dropActive();
      else closeForSwap();
      if (ui.queue.length) go();
      else show('body');
    }),
  ]);
}
/** Ends the open session so an easier move can start. Its sets are kept. */
function closeForSwap(after = null) {
  const open = { ...active(), stopped: 'early', after };
  commit(engine.finishSession(state, open, content, now()).state);
}

// ---------- practice ----------
let audio = null;
function wakeAudio() {
  // must run inside a tap on iPhone
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume().catch(() => {});
  } catch {
    audio = null;
  }
}
function beep() {
  try {
    const at = audio.currentTime;
    for (const delay of [0, 0.25]) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = 880;
      volume.gain.setValueAtTime(0.25, at + delay);
      volume.gain.exponentialRampToValueAtTime(0.001, at + delay + 0.2);
      tone.connect(volume).connect(audio.destination);
      tone.start(at + delay);
      tone.stop(at + delay + 0.2);
    }
  } catch {
    /* no sound here; the screen and aria-live still say it */
  }
}
let wakeLock = null;
async function keepAwake() {
  try {
    if (wakeLock || document.visibilityState !== 'visible') return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
    if (view !== 'practice') wakeLock.release();
  } catch {
    wakeLock = null;
  }
}
const letSleep = () => {
  try {
    wakeLock?.release();
  } catch {
    /* already gone */
  }
};

/** Counts down to a clock time, so it stays right after the phone was locked. */
function countdown(node, endsAt, onEnd) {
  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    const text =
      left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : String(left);
    if (node.textContent !== text) node.textContent = text;
    if (left === 0) {
      clearInterval(timer);
      onEnd();
    }
  };
  const timer = setInterval(tick, 200);
  tick();
  return () => clearInterval(timer);
}

views.practice = ({ note } = {}) => {
  const open = active();
  const move = MOVES[open.moveId];
  const planned = engine.target(move, state);
  const goal = { ...planned, value: ui.screen.fewer ? fewerOf(planned.value) : planned.value };
  const number = open.sets.length + 1;
  const rest = open.sets.length ? +new Date(open.sets.at(-1).at) + move.restSec * 1000 : 0;
  const resting = rest > Date.now() && ui.restSkipped !== `${open.id}:${open.sets.length}`;
  let stopTimer = null;
  keepAwake();
  cleanUp = () => {
    stopTimer?.();
    letSleep();
  };

  const stopEarly = () => {
    updateActive({ stopped: 'early' });
    show('after');
  };
  const leave = button('Leave, keep for later', () => show('body'), 'link');
  const small = `${pathOf(open.pathId).name}${ui.queue.length ? `, ${ui.queue.length} more after this` : ''}`;

  if (resting) {
    const clock = h('div', { class: 'clock', role: 'timer', 'aria-label': 'Rest time left' });
    const skip = () => {
      ui.restSkipped = `${open.id}:${open.sets.length}`;
      saveUi();
      go();
    };
    cleanUp = () => {
      stopTimer();
      letSleep();
    };
    stopTimer = countdown(clock, rest, () => {
      beep();
      announce(`Rest is over. Set ${number}.`);
      if (!document.querySelector('dialog')) go();
    }); // an open choice stays open
    return fullScreen(
      'Rest',
      { small: `${move.name}. Next: set ${number} of ${goal.sets}`, leave },
      clock,
      button(`Start set ${number}`, skip, 'main'),
      button('Undo last set', () => {
        updateActive({ sets: open.sets.slice(0, -1) });
        go();
      }),
    );
  }

  const unit = move.unit === 'seconds' ? 'Seconds' : 'Reps';
  const value = field(`${unit} you did${move.perSide ? ', each side' : ''}`, {
    inputmode: 'numeric',
    value: String(goal.value),
  });
  const last = open.sets.at(-1);
  const weight = move.loadable
    ? field(
        'Weight in kg',
        { inputmode: 'decimal', value: String(last?.kg ?? goal.kg) },
        goal.kg ? null : 'Start light: a weight you could lift many more times.',
      )
    : null;
  const stepper = ({ node, input }, by, name) => {
    const change = (sign) => () => {
      input.value = String(
        Math.max(0, Math.round(((readNumber(input.value) || 0) + sign * by) * 10) / 10),
      );
      input.dispatchEvent(new Event('input'));
    };
    const box = h('div', { class: 'stepper' });
    input.replaceWith(box);
    box.append(
      button('−', change(-1), '', { 'aria-label': `Less ${name}` }),
      input,
      button('+', change(1), '', { 'aria-label': `More ${name}` }),
    );
    return node;
  };
  const error = errorLine();
  const confirm = h('div', { class: 'card outline', role: 'group', hidden: true });
  const saveSet = (reps, kg) => {
    updateActive({ sets: [...open.sets, { value: reps, kg, at: now().toISOString() }] });
    announce(
      number >= goal.sets
        ? 'Last set saved.'
        : `Set ${number} saved. Rest ${move.restSec} seconds.`,
    );
    go();
  };
  /** Asks inside the page, once per weight: alert boxes do not work everywhere. */
  const askWeight = (reps, kg) => {
    const text = `You entered ${kg} kg. Is that right?`;
    const title = h('h2', { tabindex: '-1' }, text);
    const close = () => {
      confirm.hidden = true;
      done.hidden = false;
    };
    confirm.setAttribute('aria-label', text);
    confirm.replaceChildren(
      title,
      h(
        'p',
        null,
        goal.kg
          ? `Your level is ${goal.kg} kg. This is a big step up.`
          : 'That is a heavy start. Start light: a weight you could lift many more times.',
      ),
      h(
        'div',
        { class: 'row' },
        button(`Yes, ${kg} kg`, () => saveSet(reps, kg), 'dark'),
        button('Change it', () => {
          close();
          weight.input.focus();
          weight.input.select();
        }),
      ),
    );
    confirm.hidden = false;
    done.hidden = true;
    title.focus();
    for (const input of [value.input, weight.input])
      input.addEventListener('input', close, { once: true });
  };
  const log = () => {
    const reps = readNumber(value.input.value);
    const kg = weight ? readNumber(weight.input.value) : 0;
    const most = move.unit === 'seconds' ? 3600 : 100;
    if (!Number.isInteger(reps) || reps > most)
      return error.show(`Enter whole ${unit.toLowerCase()}, 0 to ${most}.`, value.input);
    if (!(kg <= 300)) return error.show('Enter the weight in kg, 0 to 300.', weight.input);
    error.show('');
    wakeAudio();
    if (weight && engine.weightJump(move, state, kg) && !open.sets.some((x) => x.kg === kg))
      return askWeight(reps, kg);
    return saveSet(reps, kg);
  };
  const done = button(number >= goal.sets ? 'Done' : 'Done, start rest', log, 'main');

  let timerBox = null;
  if (move.unit === 'seconds') {
    const clock = h('div', {
      class: 'clock',
      role: 'timer',
      'aria-label': 'Time left',
      hidden: true,
    });
    const sides = move.perSide ? 2 : 1;
    let side = 1;
    const label = () => (sides === 2 ? `Start timer, side ${side}` : 'Start timer');
    const run = button(
      label(),
      () => {
        wakeAudio();
        run.hidden = true;
        clock.hidden = false;
        stopTimer = countdown(clock, Date.now() + goal.value * 1000, () => {
          beep();
          touch(); // holding still for the timer is not being idle
          const more = side < sides;
          announce(more ? 'Time. Now the other side.' : 'Time. Tap Done to log it.');
          side = more ? side + 1 : 1;
          run.textContent = more ? label() : 'Time. Run it again';
          run.hidden = false;
          clock.hidden = !more;
        });
      },
      'dark',
    );
    timerBox = h('div', { class: 'stack' }, clock, run);
  }

  const weightBox = weight && stepper(weight, move.stepKg, 'weight');
  return fullScreen(
    move.name,
    { small, leave },
    note && h('p', { class: 'card' }, note),
    h(
      'div',
      { class: 'target' },
      h(
        'div',
        null,
        h('div', { class: 'big' }, String(goal.value)),
        h(
          'span',
          null,
          h('span', null, unit.toLowerCase()),
          move.perSide && h('span', null, 'each side'),
        ),
      ),
      h(
        'div',
        null,
        h('div', { class: 'big mid' }, `Set ${number}`),
        h(
          'span',
          null,
          h('span', null, `of ${goal.sets}`),
          goal.kg > 0 && h('span', null, `${goal.kg} kg`),
        ),
      ),
    ),
    timerBox,
    goal.kg === 0 && weightBox, // Done is always in reach, so a first weight has to be seen without scrolling
    showMove(move),
    stepper(value, move.unit === 'seconds' ? 5 : 1, unit.toLowerCase()),
    goal.kg > 0 && weightBox,
    h(
      'div',
      { class: 'row' },
      button('Swap exercise', () => openSwap(move)),
      button('Stop early', stopEarly),
    ),
    h('div', { class: 'dock' }, error.node, confirm, done),
  );
};

// ---------- after practice ----------
views.after = () => {
  const open = active();
  const old = +now() - lastTouch(open) > SITTING_MS;
  // The shortcut only repeats scores given in this sitting, never older ones.
  const before = !old && screenFresh() ? ui.screen.before : null;
  const calm = before && !open.numb && !open.pinch && before.back <= 2 && before.shoulder <= 2;
  return fullScreen(
    open.numb ? 'Stop now' : old ? 'How did it feel when you finished?' : 'How is it now?',
    { red: open.numb, small: MOVES[open.moveId]?.name },
    open.numb &&
      h(
        'div',
        { class: 'card caution' },
        h('strong', null, 'No more training today.'),
        h('p', null, NUMB_WARNING),
      ),
    calm &&
      button(
        `Same as before: back ${before.back}, shoulder ${before.shoulder}, not numb`,
        () => finish({ ...before }, false),
        'dark',
      ),
    painForm({ submitText: 'Finish', askNumb: !open.numb, onSubmit: finish }),
  );
};

function finish(after, numb) {
  const open = active();
  const touched = lastTouch(open);
  const session = { ...open, after, numb: open.numb || numb };
  if (numb && !session.stopped) session.stopped = 'numb';
  // An old session belongs to the day it was done, not to today.
  if (+now() - touched > SITTING_MS) session.endedAt = new Date(touched).toISOString();
  if (numb) block('numb');
  const { state: next, message } = engine.finishSession(state, session, content, now());
  commit(next);
  if (session.numb) endSitting();
  else if (screenFresh()) {
    // the newest scores open the next move
    const asks =
      engine.painRule({ ...after, numb: false, pinch: false }) === 'choose' && !ui.screen.chosen;
    ui.screen = { ...ui.screen, at: +now(), before: { ...after }, pending: asks };
    saveUi();
  }
  const ids = ui.sitting.includes(open.id) ? ui.sitting : [open.id];
  show('finished', { message, numb: session.numb, ids });
}

/** After a session: what it changed. After numbness or a warning sign: only the safety text. */
views.finished = ({ message, numb, ids }) => {
  const closed = blocked();
  if (numb || closed) {
    announce(message, true);
    return fullScreen(
      'Saved. Stop for today',
      { red: true },
      h('p', null, message),
      numb && h('p', null, h('strong', null, NUMB_WARNING)),
      closed === 'redflag' && h('p', null, h('strong', null, `Do not train. ${redFlagText()}`)),
      mapButton('dark'),
    );
  }
  if (!nextItem()) {
    const item = plan().training.find((i) => !doneToday(i.milestone.id) && canUse(i.move));
    if (item) ui.queue = [asQueueItem(item)];
    else if (openRoutine().some((i) => !doneToday(i.milestone.id))) ui.queue = routineQueue();
  }
  const next = nextItem() && MOVES[ui.queue[0].moveId].name;
  announce(message);
  const gains = workoutGain(state, ids, content, now());
  const box = h('div');
  const before = bodyMap(
    { ...state, sessions: state.sessions.filter((s) => !ids.includes(s.id)) },
    content,
    now(),
  );
  if (gains.length) renderMap(box, { map: currentMap(), before, gains });
  const lower = gains.some((g) => g.change <= -0.05);
  const leave = () => {
    ui.queue = [];
    ui.sitting = [];
    saveUi();
    show('body');
  };
  return fullScreen(
    'What you trained',
    { small: 'Session saved' },
    box,
    lower &&
      h(
        'p',
        null,
        'Some numbers are lower than last time. That is a normal part of training and still a useful record.',
      ),
    h('p', { class: 'dim' }, message),
    h(
      'div',
      { class: 'dock' },
      next && button(`Next: ${next.toLowerCase()}`, () => start(ui.queue), 'main'),
      button('Back to map', leave, next ? '' : 'main'),
    ),
  );
};

// ---------- coach ----------
/** The talk so far, while the app stays open: { me } or { proposal, safety, done }. Never saved. */
const chat = [];
/** A suggestion fits the log of that moment, so it cannot be applied after leaving the chat or after a newer message. */
function closeProposals() {
  for (const turn of chat)
    if (turn.proposal?.nextPrefs && !turn.done)
      turn.done = 'Not used. Ask again if you still want it.';
}
function fill(turn, result) {
  if (result.safety === 'emergency') block('redflag');
  if (result.safety === 'numb') block('numb');
  Object.assign(turn, {
    proposal: coach.propose(result, state, content, now()),
    safety: result.safety,
  });
  announce(turn.proposal.reply, !!result.safety);
}
/** Puts the newest question, or the coach's own idea, at the top, so the answer below it is read from its start. */
function drawChat() {
  show('coach');
  const mine = [...root.querySelectorAll(chat.at(-1)?.idea ? '.reply' : '.me')].at(-1);
  if (!mine) return;
  mine.style.scrollMarginTop = `${(root.querySelector('.banner')?.offsetHeight || 0) + 16}px`;
  mine.scrollIntoView({ block: 'start' });
}
const REPLY_TITLE = {
  emergency: 'Get emergency care now',
  numb: 'Stop training for now',
  pain: 'You choose what to change',
  unsure: 'Check the warning signs',
};
const ASKS_PLAN = /\b(what|show|see)\b.*\b(plan|settings)\b/i;

function prefsText({ focus, intensity, minutes, avoid, place }) {
  return [
    `Focus: ${focus ? pathOf(focus)?.name || focus : 'none'}`,
    `Effort: ${intensity}`,
    `Time: ${minutes ? `up to ${minutes} minutes` : 'as planned'}`,
    `Place: ${{ any: 'anywhere', home: 'home moves only', gym: 'gym' }[place]}`,
    avoid.length &&
      `Left out: ${avoid.map((id) => (MOVES[id]?.name || id).toLowerCase()).join(', ')}`,
  ].filter(Boolean);
}
/** Three short things to say, picked for the plan as it is now. */
function ideas() {
  const { focus, intensity, minutes, avoid, place } = state.prefs;
  const changed = focus || minutes || avoid.length || intensity !== 'normal' || place !== 'any';
  return [
    changed && 'Back to normal',
    !minutes && 'Only 20 minutes',
    intensity !== 'lighter' && 'Make it easier',
    !focus && 'Focus on pull-ups',
    'Show my plan',
    'No gym this week',
  ]
    .filter(Boolean)
    .slice(0, 3);
}
function say(said) {
  closeProposals();
  const command = coach.readCommand(said, content, state);
  if (command?.open) {
    show(command.open, { back: 'coach' });
    return;
  }
  const result = command?.result || coach.parse(said.replace(/^\s*\/+/, ''), content);
  const turn = {};
  chat.push({ me: said }, turn);
  if (
    command?.show === 'plan' ||
    (!result.safety && !result.intents.length && ASKS_PLAN.test(said))
  ) {
    Object.assign(turn, {
      safety: null,
      proposal: {
        reply: 'This is your plan now.',
        changes: prefsText(state.prefs).map((label) => ({ label })),
        nextPrefs: null,
      },
    });
    announce(turn.proposal.reply);
  } else fill(turn, result);
  if (result.safety === 'unsure')
    show('redFlags', {
      back: 'coach',
      note: 'What you wrote could be a warning sign. Check this list first.',
    });
  else drawChat();
}
function chatTurn(turn) {
  if (turn.me) return h('p', { class: 'me' }, h('span', { class: 'sr' }, 'You: '), turn.me);
  const { proposal, safety, done } = turn;
  const waits = proposal.nextPrefs && !done;
  const finish = (accept) => () => {
    if (turn.idea) snoozeSuggestion();
    if (accept) commit(coach.apply(state, proposal));
    turn.done = accept ? 'Applied' : 'Not used';
    announce(turn.done);
    refresh('coach');
  };
  return h(
    'section',
    {
      class: safety ? `card ${safety === 'emergency' ? 'alarm' : 'caution'}` : 'stack reply',
      'aria-label': 'Coach',
    },
    safety && h('h2', null, REPLY_TITLE[safety]),
    h('p', null, proposal.reply),
    proposal.changes.length > 0 &&
      h(
        'ul',
        { class: 'changes' },
        proposal.changes.map((c) => h('li', null, c.label)),
      ),
    waits &&
      h(
        'div',
        { class: 'row' },
        button('Apply', finish(true), 'dark'),
        button('Not now', finish(false)),
      ),
    done && h('p', { class: 'done dim' }, done === 'Applied' && icon('check', 20), done),
  );
}

let draft = '';
views.coach = () => {
  if (!chat.length) {
    const idea = currentIdea();
    if (idea) chat.push({ proposal: idea, safety: null, idea: true });
  }
  const text = h('textarea', {
    rows: 1,
    maxlength: 500,
    placeholder: 'Message, or type / for commands',
    'aria-label': 'Message your coach',
    enterkeyhint: 'send',
  });
  text.value = draft;
  // Typing "/" lists the commands in place of the three ideas. Tapping one sends it, or asks for the choice it needs.
  const menu = h('div', {
    class: 'slash',
    id: 'slash',
    role: 'listbox',
    'aria-label': 'Commands',
    hidden: true,
  });
  const ideaRow =
    !blocked() &&
    h(
      'div',
      { class: 'ideas' },
      ideas().map((idea) =>
        button(idea.replace('-', '\u2011'), () => say(idea), '', { 'aria-label': idea }),
      ),
    );
  let items = [];
  let at = 0;
  const mark = () => {
    [...menu.querySelectorAll('[role=option]')].forEach((row, i) => {
      row.setAttribute('aria-selected', String(i === at));
      if (i === at) row.scrollIntoView({ block: 'nearest' });
    });
    if (items.length) text.setAttribute('aria-activedescendant', `slash${at}`);
    else text.removeAttribute('aria-activedescendant');
  };
  const list = (closed = false) => {
    const found = closed ? null : coach.commandMenu(text.value, content, state, !!blocked());
    const open = !!found && !!(found.items.length || found.note);
    items = found?.items || [];
    at = 0;
    menu.hidden = !open;
    if (ideaRow) ideaRow.hidden = !!found;
    menu.replaceChildren(
      ...items.map((item, i) =>
        h(
          'button',
          {
            type: 'button',
            role: 'option',
            id: `slash${i}`,
            tabindex: '-1',
            onclick: () => pick(item),
          },
          h('span', null, item.title),
          item.hint && h('span', { class: 'dim' }, item.hint),
        ),
      ),
      ...(found?.note ? [h('p', { class: 'dim' }, found.note)] : []),
    );
    menu.scrollTop = 0;
    mark();
  };
  const pick = (item) => {
    if (item.more) {
      text.value = draft = `${item.text} `;
      text.focus();
      list();
      announce(`${items.length} choices`);
      return;
    }
    draft = '';
    text.value = '';
    say(item.text);
  };
  menu.addEventListener('pointerdown', (event) => event.preventDefault()); // keeps the keyboard open
  menu.addEventListener('mousedown', (event) => event.preventDefault());
  text.setAttribute('aria-controls', 'slash');
  text.addEventListener('input', () => {
    draft = text.value;
    list();
  });
  const send = (event) => {
    event.preventDefault();
    if (items.length) return pick(items[at]);
    const said = text.value.trim();
    if (!said) return text.focus();
    draft = '';
    text.value = '';
    return say(said);
  };
  text.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (items.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      at = (at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      mark();
    } else if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      list(true);
    } else if (event.key === 'Enter' && !event.shiftKey) send(event);
  });
  list();
  // The button calls the handler directly: a sandboxed frame may block form submission.
  return [
    redFlagBanner(),
    h('header', { class: 'top' }, heading('Coach')),
    h(
      'div',
      { class: 'body' },
      storageCard(),
      closedCard(),
      chat.length
        ? chat.map(chatTurn)
        : h(
            'div',
            { class: 'hello' },
            h('h2', null, 'What should we change?'),
            h(
              'p',
              { class: 'dim' },
              'Tell me about your time, energy, goals or anything that hurts.',
            ),
          ),
    ),
    h(
      'div',
      { class: 'composer' },
      menu,
      ideaRow,
      h(
        'div',
        { class: 'box' },
        text,
        h(
          'button',
          { type: 'button', class: 'send', 'aria-label': 'Send', onclick: send },
          icon('send', 24),
        ),
      ),
      h('p', { class: 'dim' }, 'Built-in rules, not an AI model. Nothing leaves this phone.'),
    ),
  ];
};
// The iPhone keyboard covers the page instead of shrinking it, so the text box moves up with it.
if (window.visualViewport) {
  const lift = () => {
    const covered = window.innerHeight - visualViewport.height - visualViewport.offsetTop;
    document.documentElement.style.setProperty(
      '--keys',
      `${covered > 120 && visualViewport.scale < 1.05 ? covered : 0}px`,
    );
    document.documentElement.classList.toggle('typing-now', covered > 120);
  };
  visualViewport.addEventListener('resize', lift);
  visualViewport.addEventListener('scroll', lift);
}

// ---------- wins ----------
/** Real points only, spaced by date. `label` describes the line for screen readers. */
function lineChart(points, unit, label) {
  const [W, H, L, R, T, B] = [320, 130, 8, 8, 26, 24];
  const times = points.map((p) => +new Date(p.date));
  const values = points.map((p) => p.value);
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const [v0, v1] = [Math.min(...values), Math.max(...values)];
  const x = (t) => L + ((W - L - R) * (t - t0)) / (t1 - t0 || 1);
  const y = (v) => (v1 === v0 ? (T + H - B) / 2 : T + ((H - T - B) * (v1 - v)) / (v1 - v0));
  const end = points.length - 1;
  const mark = (i, anchor) => [
    h('circle', { cx: x(times[i]), cy: y(values[i]), r: 5, class: 'point' }),
    h(
      'text',
      { x: i ? W - 1 : 1, y: y(values[i]) - 11, 'text-anchor': anchor },
      `${values[i]} ${unit}`,
    ),
    h(
      'text',
      { x: i ? W - 1 : 1, y: H - 3, 'text-anchor': anchor },
      dateText(points[i].date, { day: 'numeric', month: 'short' }),
    ),
  ];
  return h(
    'svg',
    {
      class: 'chart',
      viewBox: `0 0 ${W} ${H}`,
      role: 'img',
      'aria-label': `${label}: ${points.map((p) => `${dateText(p.date)} ${p.value} ${unit}`).join(', ')}`,
    },
    h('polyline', {
      points: points.map((p, i) => `${x(times[i])},${y(values[i])}`).join(' '),
      class: 'trend',
    }),
    mark(0, 'start'),
    mark(end, 'end'),
  );
}
function trendSection() {
  const checks = engine.recoveryTrend(state);
  const none = [...ui.noNumb].sort((a, b) => new Date(a.date) - new Date(b.date));
  const every = [...checks, ...none].sort((a, b) => new Date(a.date) - new Date(b.date));
  const pair = (title, points, key, unit) => [
    h(
      'div',
      { class: 'nums' },
      [['First', points[0]], points.length > 1 && ['Latest', points.at(-1)]]
        .filter(Boolean)
        .map(([name, check]) =>
          h(
            'div',
            null,
            h('div', { class: 'big' }, `${check[key]}${unit}`),
            h('div', { class: 'dim' }, `${name}, ${dateText(check.date)}`),
          ),
        ),
    ),
    points.length > 1 &&
      lineChart(
        points.map((c) => ({ date: c.date, value: c[key] })),
        unit.trim() || 'of 10',
        title,
      ),
  ];
  const standing = 'Minutes standing before numbness';
  const pinch = 'Right shoulder pinch, 0 to 10';
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'split' },
      h('h2', null, 'Weekly checks'),
      button('Add', openCheck, 'pill', { 'aria-label': 'Add weekly check' }),
    ),
    every.length
      ? [
          h(
            'div',
            { class: 'stack' },
            h('h3', null, standing),
            checks.length
              ? pair(standing, checks, 'standMin', ' min')
              : h('p', { class: 'dim' }, 'No start time noted yet.'),
            none.length > 0 &&
              h(
                'p',
                null,
                h('strong', null, `No numbness in ${plural(none.length, 'weekly check')}. `),
                `Latest: ${dateText(none.at(-1).date)}. ${none.length > 1 ? 'Those weeks have' : 'That week has'} no start time, so ${none.length > 1 ? 'they are' : 'it is'} not in the minutes above. These notes stay on this phone and are not in a backup.`,
              ),
          ),
          h('div', { class: 'stack' }, h('h3', null, pinch), pair(pinch, every, 'pinch', '')),
        ]
      : h('p', { class: 'dim' }, 'Two numbers from normal life, once a week.'),
  );
}
function openWeight() {
  openSheet('Add body weight', () => {
    const kg = field('Body weight today, kg', { inputmode: 'decimal' });
    const error = errorLine();
    const save = (event) => {
      event.preventDefault();
      if (!saveWeight(kg.input, error)) return;
      flash = 'Weight saved.';
      show('wins');
    };
    return [
      h(
        'form',
        { class: 'stack', novalidate: true, onsubmit: save },
        kg.node,
        error.node,
        button('Save weight', save, 'main'),
      ),
    ];
  });
}
function weightSection(bodyTrend) {
  const points = bodyTrend.map((b) => ({ date: b.date, value: b.kg }));
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'split' },
      h('h2', null, 'Body weight'),
      button('Add', openWeight, 'pill', { 'aria-label': 'Add body weight' }),
    ),
    points.length > 1
      ? lineChart(points, 'kg', 'Body weight')
      : h(
          'p',
          { class: 'dim' },
          points.length
            ? `${points[0].value} kg on ${dateText(points[0].date)}`
            : 'No entries yet.',
        ),
  );
}
function openExport() {
  const markSaved = () => commit(saved);
  const saved = { ...state, lastBackupAt: now().toISOString() };
  const text = store.exportText(saved);
  const name = `mansbattle-${localDay(now())}.json`;
  let file = null;
  try {
    const made = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [made] })) file = made;
  } catch {
    /* text copy below still works */
  }
  openSheet('Export backup', () => {
    const box = field(
      'Backup text',
      { rows: 5, readonly: true, value: text },
      'It holds your health notes. Keep it somewhere private.',
    );
    const status = h('p', { role: 'status' });
    const copy = async () => {
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        box.input.select();
        try {
          ok = document.execCommand('copy');
        } catch {
          ok = false;
        }
      }
      if (ok) markSaved();
      status.textContent = ok
        ? 'Copied. Paste it into a note or file to keep it.'
        : 'Copy was blocked. Select the text and copy it by hand.';
    };
    return [
      file &&
        button(
          'Share backup file',
          async () => {
            try {
              await navigator.share({ files: [file] });
              markSaved();
              status.textContent = 'Backup shared.';
            } catch (error) {
              if (error?.name !== 'AbortError')
                status.textContent = 'Sharing did not work here. Copy the text instead.';
            }
          },
          'main',
        ),
      box.node,
      button('Copy backup text', copy, 'dark'),
      status,
    ];
  });
}
function openImport() {
  openSheet('Import backup', () => {
    const box = field('Paste backup text', { rows: 5, spellcheck: 'false' });
    const file = field('Or choose a backup file', {
      type: 'file',
      accept: '.json,application/json,text/plain',
    });
    const error = errorLine();
    const preview = h('div');
    const clear = () => {
      preview.replaceChildren();
      error.show('');
    };
    box.input.addEventListener('input', clear);
    file.input.addEventListener('change', async () => {
      clear();
      try {
        if (file.input.files[0]) box.input.value = await file.input.files[0].text();
      } catch {
        error.show('That file could not be read. Nothing was changed.');
      }
    });
    const check = () => {
      clear();
      const result = store.importText(box.input.value);
      if (result.error) {
        error.show(result.error, box.input);
        return;
      }
      const s = result.state;
      const title = h('h3', { tabindex: '-1' }, 'This backup holds');
      preview.replaceChildren(
        h(
          'div',
          { class: 'card notice' },
          title,
          h(
            'ul',
            null,
            [
              `Started ${dateText(s.createdAt)}`,
              plural(s.sessions.length, 'session'),
              `${plural(Object.keys(s.passed).length, 'step')} passed`,
              `${plural(s.body.length, 'weight')} and ${plural(s.checks.length, 'weekly check')}`,
            ].map((t) => h('li', null, t)),
          ),
          h(
            'p',
            null,
            `It replaces everything here now, including ${plural(state.sessions.length, 'session')}.`,
          ),
          button(
            'Replace my log',
            () => {
              commit(keepBlock(s, state));
              endSitting();
              flash = 'Backup imported.';
              show('wins');
            },
            'dark',
          ),
        ),
      );
      title.focus();
    };
    return [box.node, file.node, error.node, button('Check backup', check, 'dark'), preview];
  });
}

function openSettings() {
  openSheet('Settings', () => [
    h(
      'section',
      { class: 'card' },
      h('h3', null, 'Backup'),
      h(
        'p',
        { class: 'dim' },
        state.lastBackupAt
          ? `Last export ${dateText(state.lastBackupAt)}`
          : `No export yet. ${isPreview ? 'This preview may not keep your log.' : 'Your log is only on this phone.'}`,
      ),
      h(
        'div',
        { class: 'row' },
        button('Export', openExport, 'dark'),
        button('Import', openImport),
      ),
      h('p', { class: 'dim' }, `App version ${APP_VERSION}`),
    ),
    h(
      'details',
      null,
      h('summary', null, 'Where the exercises come from'),
      h('p', null, 'This logs training. It does not diagnose.'),
      h(
        'ul',
        null,
        SOURCES.map((s) => h('li', null, webLink(s.title, s.url), `. ${s.usedFor}.`)),
      ),
    ),
  ]);
}
views.wins = () => {
  const { passed, sessionsThisWeek, bodyTrend, bestByMove } = engine.wins(state, content, now());
  const best = Object.entries(bestByMove).filter(([id]) => MOVES[id]);
  return [
    redFlagBanner(),
    h(
      'header',
      { class: 'top split' },
      heading('Wins'),
      iconButton('settings', 'Settings', openSettings),
    ),
    h(
      'div',
      { class: 'body' },
      storageCard(),
      flashCard(),
      closedCard(),
      h(
        'div',
        { class: 'nums card' },
        [
          [sessionsThisWeek, sessionsThisWeek === 1 ? 'session this week' : 'sessions this week'],
          [passed.length, passed.length === 1 ? 'step passed' : 'steps passed'],
        ].map(([n, text]) =>
          h('div', null, h('div', { class: 'big' }, n), h('div', { class: 'dim' }, text)),
        ),
      ),
      passed.length > 0 &&
        h(
          'section',
          { class: 'card' },
          h('h2', null, 'Latest steps'),
          h(
            'ul',
            { class: 'plain' },
            passed
              .slice(-3)
              .reverse()
              .map((p) =>
                h(
                  'li',
                  null,
                  h('strong', null, p.name),
                  h('div', { class: 'dim' }, `${pathOf(p.pathId).name}, ${dateText(p.date)}`),
                ),
              ),
          ),
        ),
      best.length > 0 &&
        h(
          'section',
          { class: 'card' },
          h('h2', null, 'Best sets'),
          h(
            'ul',
            { class: 'plain' },
            best.map(([id, b]) =>
              h(
                'li',
                { class: 'split' },
                h('span', null, MOVES[id].name),
                h('strong', null, amount(MOVES[id], b.value, b.kg)),
              ),
            ),
          ),
        ),
      trendSection(),
      weightSection(bodyTrend),
    ),
  ];
};

// ---------- start-up ----------
for (const type of ['pointerdown', 'keydown'])
  document.addEventListener(type, touch, { capture: true, passive: true });
/** 15 idle minutes end the sitting. */
function checkIdle() {
  if (!ui.screen || screenFresh()) return;
  ui.screen = null;
  saveUi();
  if (['practice', 'choose'].includes(view)) show('redFlags', { note: IDLE_NOTE });
  else if (view === 'after') show('after'); // drops the shortcut with the old scores
}
setInterval(checkIdle, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkIdle();
  if (view === 'practice') keepAwake();
  if (
    (view === 'body' || view === 'paths') &&
    renderedDay !== dayNo(now()) &&
    !document.querySelector('dialog')
  )
    show(view);
});
// Another tab changed the log: take over its copy, so this one cannot overwrite it.
window.addEventListener('storage', (event) => {
  if (event.key !== 'mansbattle.v1' || !event.newValue) return;
  state = store.load(now()).state;
  if (
    isTab(view) ||
    (['practice', 'after'].includes(view) && !active()) ||
    (blocked() && view !== 'after' && view !== 'emergency')
  )
    show(isTab(view) ? view : 'body');
});

if (ui.redFlagAt) {
  // version 1 kept a warning sign here for one day only
  if (!blocked()) commit(engine.setBlock(state, 'redflag', new Date(ui.redFlagAt)));
  delete ui.redFlagAt;
  saveUi();
}
if (loaded.recovered)
  flash = 'The newest copy of your log could not be read. The copy before it is open now.';
if (!ui.noteSeen) show('welcome');
else if (screenFresh() && (active() ? MOVES[active().moveId] : ui.screen.pending))
  go(); // back to the same move, or to the open choice
else show('body');

try {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const { serviceWorker } = navigator;
    let had = Boolean(serviceWorker.controller); // the first install is not an update
    let updated = false;
    // The new version opens only from a main screen with nothing open or typed, never in the middle of a session or a chat.
    const openUpdate = () => {
      const busy =
        !['body', 'paths', 'wins'].includes(view) ||
        document.querySelector('dialog') ||
        [...document.querySelectorAll('input, textarea')].some((i) => i.value !== i.defaultValue);
      if (updated && !busy) location.reload();
    };
    serviceWorker.addEventListener('controllerchange', () => {
      updated = had;
      had = true;
      openUpdate();
    });
    serviceWorker
      .register('./sw.js')
      .then((registration) => {
        // A Home Screen app wakes up without loading again, so look for a new version then too.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return;
          openUpdate();
          registration.update().catch(() => {});
        });
      })
      .catch(() => {});
  }
} catch {
  /* sandboxed page: works online only */
}
