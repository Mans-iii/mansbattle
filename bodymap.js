/**
 * The body map: front and back figure, floating tags, zoom to one body part, list of its muscles.
 * render(container, { map, before, gains, onOpen, open, today, works }) owns everything inside `container`.
 *   map     bodyMap(state) from body.js, after any gains
 *   before  bodyMap(state) without the sessions in `gains`; group tags compare like with like through groupChange
 *   gains   workoutGain(...) or null. With gains only the trained parts stay lit; tags count from before to after.
 *   onOpen  called with a group id, or null for the whole body
 *   open    group to start in
 *   today   Set of muscle ids in today's plan; works(muscleId) -> names of moves open now
 * A part with a number has a solid outline, a part in today's plan has stripes, an untrained part is plain:
 * the three never depend on colour alone.
 * Text goes in as text nodes only.
 */
import { SHAPES, BODY, GROUPS, GROUP_TAGS, MUSCLE_TAGS } from './bodyart.js';
import { STANDARDS, groupChange } from './body.js';

/** Muscle: name and group. */
const MUSCLES = {
  upchest: ['Upper chest', 'chest'],
  chest: ['Main chest', 'chest'],
  fdelt: ['Front shoulder', 'shoulders'],
  sdelt: ['Side shoulder', 'shoulders'],
  rdelt: ['Rear shoulder', 'shoulders'],
  biceps: ['Biceps', 'arms'],
  triceps: ['Triceps', 'arms'],
  forearm: ['Forearms', 'arms'],
  abs: ['Abs', 'core'],
  oblique: ['Side abs', 'core'],
  traps: ['Traps', 'upback'],
  mid: ['Middle back', 'upback'],
  lats: ['Lats', 'upback'],
  lower: ['Lower back', 'lowback'],
  glute: ['Main glutes', 'glutes'],
  sglute: ['Side glutes', 'glutes'],
  quads: ['Quads', 'legs'],
  hams: ['Hamstrings', 'legs'],
  calves: ['Calves', 'legs'],
};
const VIEWS = ['front', 'back'];
const NS = 'http://www.w3.org/2000/svg';
const kids = (group) => Object.keys(MUSCLES).filter((id) => MUSCLES[id][1] === group);
const EMPTY = { mode: 'none', score: null, progress: null, isNew: false, change: null };

// ---------- words and numbers ----------
/** +0.7, −0.3 or 0.0; a true minus sign. */
function signed(n, digits = 0) {
  const text = Math.abs(n).toFixed(digits);
  if (Number(text) === 0) return digits ? text : `+${text}`;
  return `${n > 0 ? '+' : '\u2212'}${text}`;
}
const valueText = (m) =>
  m.mode === 'score'
    ? `${Math.round(m.score)}%`
    : m.mode === 'progress'
      ? `${signed(m.progress)}%`
      : '';
const spoken = (m) =>
  m.mode === 'score'
    ? `strength ${valueText(m)}`
    : m.mode === 'progress'
      ? `${valueText(m)} since you started`
      : 'not trained yet';
const same = (change) => Math.abs(change) < 0.05;
/** What one workout did to one muscle: { text, change } in plain words. */
function gainText({ mode, before, after, change }) {
  const isScore = mode === 'score';
  const show = (n) => (isScore ? `${n.toFixed(1)}%` : `${signed(n, 1)}%`);
  if (typeof after !== 'number') return { text: 'Logged. No number for this one yet.', change: '' };
  if (typeof before !== 'number')
    return {
      text: isScore
        ? `First strength score: ${show(after)}`
        : 'First time for this move. Changes show from the next one.',
      change: '',
    };
  if (same(change))
    return {
      text: isScore
        ? `${show(after)}, your best lift is unchanged`
        : `Same as last time, ${show(after)} since you started`,
      change: '0',
    };
  return {
    text: `${show(before)} to ${show(after)}${isScore ? '' : ' since you started'}`,
    change: signed(change, 1),
  };
}
function hint(id, m, bodyKg) {
  if (!STANDARDS[id]) return 'Shows your own change only.';
  if (!bodyKg) return 'A score also needs your body weight.';
  return `Score starts with: ${m.lift}.`;
}

// ---------- drawing ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(
    ...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''),
  );
  return node;
}
function svgEl(tag, props, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}
/** The drawn right half and its mirror image. */
const both = (make) => [
  svgEl('g', {}, ...make()),
  svgEl('g', { transform: 'matrix(-1 0 0 1 300 0)' }, ...make()),
];
const stripes = (id) =>
  svgEl(
    'pattern',
    { id, width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    svgEl('rect', { class: 'stripe-back', width: 9, height: 9 }),
    svgEl('rect', { class: 'stripe', width: 5, height: 9 }),
  );
const drawView = (view) =>
  svgEl(
    'svg',
    { viewBox: '0 0 300 640', 'aria-hidden': 'true', focusable: 'false' },
    svgEl('defs', {}, stripes(`plan-${view}`)),
    ...both(() => [svgEl('path', { class: 'skin', d: BODY })]),
    svgEl('ellipse', { class: 'skin', cx: 150, cy: 50, rx: 24, ry: 32 }),
    ...Object.entries(SHAPES[view]).flatMap(([id, paths]) =>
      both(() => paths.map((d) => svgEl('path', { class: 'm', 'data-m': id, d }))),
    ),
  );

/** Weak to strong: --m0 at 0%, --mid at 50% (median), --m1 at 100%. The dark theme ends in a light purple, so it stays visible. */
const shade = (p) =>
  p <= 50
    ? `color-mix(in oklab,var(--mid) ${p * 2}%,var(--m0))`
    : `color-mix(in oklab,var(--m1) ${(p - 50) * 2}%,var(--mid))`;
const fillOf = (m) =>
  m.mode === 'score' ? shade(m.score) : m.mode === 'progress' ? 'var(--moved)' : 'var(--none)';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const NEAR = 40; // px: a tap this close to a tag counts as a tap on it

export function render(
  container,
  {
    map,
    before,
    gains = null,
    onOpen = () => {},
    open: startOpen = null,
    today = new Set(),
    works,
  },
) {
  const trained = gains && new Map(gains.map((g) => [g.muscle, g]));
  const trainedGroups = gains && [...new Set(gains.map((g) => MUSCLES[g.muscle][1]))];
  /** A muscle or group as { mode, score|progress, isNew, change }. isNew: a first number, with nothing to compare to. */
  const compared =
    gains &&
    Object.fromEntries(
      trainedGroups.map((group) => {
        const c = groupChange(before, map, group);
        const isNew =
          c.change === null ||
          kids(group)
            .filter((id) => trained.has(id))
            .every((id) => trained.get(id).before === null);
        return [group, isNew ? { ...c, before: null, change: null } : c];
      }),
    );
  const stageOf = (c, isDone) => {
    if (c.mode === 'none') return EMPTY;
    if (c.before === null)
      return { ...EMPTY, mode: isDone ? c.mode : 'none', [c.mode]: c.after, isNew: true };
    return {
      ...EMPTY,
      mode: c.mode,
      [c.mode]: isDone ? c.after : c.before,
      change: isDone && !same(c.change) ? signed(c.change, 1) : null,
    };
  };

  let isDone = !gains || calm(); // false while the numbers from before the workout are showing
  let open = startOpen || (gains && trainedGroups.length === 1 ? trainedGroups[0] : null);
  let hot = null;
  let frame = 0;

  const svgs = Object.fromEntries(VIEWS.map((v) => [v, drawView(v)]));
  const figures = Object.fromEntries(
    VIEWS.map((v) => [
      v,
      el(
        'figure',
        { 'data-view': v },
        svgs[v],
        el('figcaption', {}, v === 'front' ? 'Front' : 'Back'),
      ),
    ]),
  );
  const tagBox = el('div');
  const fig = el('div', { class: 'fig' }, figures.front, figures.back, tagBox);
  const title = el('h2', { tabindex: '-1' });
  const back = el('button', { type: 'button', onclick: () => go(null) }, 'Whole body');
  const top = el('div', { class: 'map-top' }, title, back);
  const listBox = el('div', { class: 'map-list' });
  container.replaceChildren(el('div', { class: 'bodymap' }, top, fig, listBox));
  const shapes = [...fig.querySelectorAll('.m')];

  const nameOf = (id) => (open ? MUSCLES[id][0] : GROUPS[id][0]);
  const at = (id) => {
    if (trained) return stageOf(open ? trained.get(id) : compared[id], isDone);
    return (open ? map.muscles : map.groups)[id];
  };
  const ids = () => {
    if (open) return kids(open).filter((id) => !trained || trained.has(id));
    return trained ? trainedGroups : Object.keys(GROUPS);
  };
  const membersOf = (id) => (open ? [id] : kids(id));
  const boxOf = (group) =>
    group ? [...GROUPS[group][1], (GROUPS[group][1][2] * 4) / 3] : [0, 0, 300, 640];

  // ---------- tags ----------
  let tags = []; // { id, node, view, x, y, w, h }
  function drawTags(pop = false) {
    tags = ids().map((id, i) => {
      const m = at(id);
      const [view, x, y] = (open ? MUSCLE_TAGS : GROUP_TAGS)[id];
      const planned = m.mode === 'none' && membersOf(id).some((k) => today.has(k));
      const label = `${nameOf(id)}, ${m.isNew && isDone ? 'first number' : spoken(m)}${m.change ? `, change ${m.change}` : ''}${planned ? ", in today's plan" : ''}`;
      const node = el(
        'button',
        {
          type: 'button',
          class: `tag ${m.mode}${planned ? ' planned' : ''}${pop ? ' pop' : ''}`,
          'data-id': id,
          'aria-label': label,
          style: `--d:${-i * 0.43}s`,
        },
        el(
          'span',
          {},
          el('em', {}, m.mode === 'none' ? `${nameOf(id)}: not trained yet` : nameOf(id)),
          m.mode === 'none' ? el('i') : el('b', {}, m.isNew ? 'New' : valueText(m)),
          m.change && el('u', {}, m.change),
        ),
      );
      return { id, node, view, x, y, w: 0, h: 0 };
    });
    tagBox.replaceChildren(...tags.map((t) => t.node));
    measure();
  }
  /** Sizes without the opened name, so pointing at one tag never pushes the others around. */
  function measure() {
    tags.forEach((t) => t.node.classList.remove('on'));
    for (const t of tags) [t.w, t.h] = [t.node.offsetWidth, t.node.offsetHeight];
    light(hot);
  }
  const EDGE = 6;
  const GAP = 3;
  function place() {
    const area = fig.getBoundingClientRect();
    if (!area.width) return;
    const keep = (value, half, size) => Math.max(half + EDGE, Math.min(size - half - EDGE, value));
    const spots = tags
      .map((t) => {
        const m = svgs[t.view].getScreenCTM();
        return m && { t, x: m.a * t.x + m.e - area.left, y: m.d * t.y + m.f - area.top };
      })
      .filter(Boolean);
    const settle = () =>
      spots.forEach((s) => {
        s.x = keep(s.x, s.t.w / 2, area.width);
        s.y = keep(s.y, s.t.h / 2, area.height);
      });
    settle();
    for (let round = 0; round < 12; round++) {
      let moved = false;
      for (let i = 0; i < spots.length; i++)
        for (let j = i + 1; j < spots.length; j++) {
          const [a, b] = [spots[i], spots[j]];
          const overX = (a.t.w + b.t.w) / 2 + GAP - Math.abs(a.x - b.x);
          const overY = (a.t.h + b.t.h) / 2 + GAP - Math.abs(a.y - b.y);
          if (overX <= 0.01 || overY <= 0.01) continue;
          const axis = overX < overY ? 'x' : 'y';
          const push = (Math.min(overX, overY) / 2) * (a[axis] <= b[axis] ? 1 : -1);
          a[axis] -= push;
          b[axis] += push;
          moved = true;
        }
      if (!moved) break;
      settle();
    }
    for (const { t, x, y } of spots) {
      const wide = t.node.offsetWidth; // the pointed-at tag also shows its name
      t.node.style.transform = `translate(${keep(x, wide / 2, area.width) - wide / 2}px,${y - t.h / 2}px)`;
    }
  }

  // ---------- highlight ----------
  function light(id) {
    hot = id && ids().includes(id) ? id : null;
    const on = hot ? membersOf(hot) : [];
    shapes.forEach((s) => s.classList.toggle('hot', on.includes(s.dataset.m)));
    tags.forEach((t) => t.node.classList.toggle('on', t.id === hot));
    listBox
      .querySelectorAll('.mrow')
      .forEach((r) => r.classList.toggle('hot', !!hot && on.includes(r.dataset.id)));
    place();
  }

  // ---------- list ----------
  function row(id) {
    const m = map.muscles[id];
    const name = el('span', { class: 'mname' }, MUSCLES[id][0]);
    if (trained) {
      const { text, change } = gainText(trained.get(id));
      return el(
        'div',
        { class: 'mrow', 'data-id': id },
        name,
        change && el('span', { class: 'n' }, change),
        el('small', {}, text),
      );
    }
    const isScore = m.mode === 'score';
    const names = works(id);
    const small = isScore
      ? [
          `${m.lift}: ${m.best.toFixed(1)} kg for one rep, estimated from your sets.`,
          ` 50% is ${Math.round(m.marks[0])} kg, 100% is ${Math.round(m.marks[1])} kg.`,
        ]
      : [m.mode === 'none' && names.length ? `Try ${names[0]}.` : hint(id, m, map.bodyKg)];
    const bar =
      isScore && el('span', { class: 'bar' }, el('i', { style: `width:${m.score}%` }), el('b'));
    return el(
      'div',
      { class: 'mrow', 'data-id': id },
      name,
      m.mode === 'none'
        ? el('span', { class: 'none-yet' }, 'Not trained yet')
        : el('span', { class: 'n' }, valueText(m)),
      bar,
      el('small', {}, ...small),
    );
  }
  function drawList() {
    listBox.replaceChildren(...(open ? ids() : trained ? [...trained.keys()] : []).map(row));
  }

  // ---------- whole picture ----------
  function draw() {
    const used = open ? new Set(ids().map((id) => MUSCLE_TAGS[id][0])) : new Set(VIEWS);
    VIEWS.forEach((v) => {
      figures[v].hidden = !used.has(v);
    });
    fig.classList.toggle('zoom', !!open);
    fig.classList.toggle('one', used.size === 1);
    top.hidden = !open;
    const group = open && map.groups[open];
    title.replaceChildren(
      ...(open
        ? [
            GROUPS[open][0],
            group.mode !== 'none' && !trained ? el('span', { class: 'n' }, valueText(group)) : '',
          ]
        : []
      ).filter(Boolean),
    );
    paint();
    drawList();
    drawTags();
  }
  function paint() {
    shapes.forEach((s) => {
      const id = s.dataset.m;
      const m = trained?.has(id) && !isDone ? stageOf(trained.get(id), false) : map.muscles[id];
      const planned = !open && m.mode === 'none' && today.has(id);
      s.style.fill = planned ? `url(#plan-${s.closest('figure').dataset.view})` : fillOf(m);
      s.classList.toggle('has', m.mode !== 'none');
      s.classList.toggle(
        'off',
        (!!open && MUSCLES[id][1] !== open) || (!!trained && !trained.has(id)),
      );
      s.classList.toggle('planned', planned);
    });
  }
  function zoom(animate) {
    const to = boxOf(open);
    const from = svgs.front.getAttribute('viewBox').split(' ').map(Number);
    const set = (box) => {
      for (const v of VIEWS) svgs[v].setAttribute('viewBox', box.join(' '));
      place();
    };
    cancelAnimationFrame(frame);
    if (!animate || calm()) {
      set(to);
      return;
    }
    const began = performance.now();
    const step = (time) => {
      const u = Math.max(0, Math.min(1, (time - began) / 450));
      const ease = 1 - (1 - u) ** 3;
      set(from.map((x, i) => x + (to[i] - x) * ease));
      if (u < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }
  function go(group) {
    if (group && trainedGroups && !trainedGroups.includes(group)) return;
    const from = open;
    open = group;
    hot = null;
    draw();
    zoom(true);
    onOpen(open);
    // Keep keyboard and screen reader users where they were: on the new title, or back on the tag they opened.
    const target = open ? title : tags.find((t) => t.id === from)?.node;
    target?.focus({ preventScroll: true });
    light(null);
    if (container.getBoundingClientRect().top < 0) container.scrollIntoView({ block: 'start' });
  }

  // ---------- pointer, tap and keyboard ----------
  /** The tag a touch belongs to: the tag or muscle itself, or the nearest tag close by. */
  function idAt(event) {
    const direct = event.target.closest('.tag,.mrow');
    if (direct) return direct.dataset.id;
    const muscle = event.target.dataset?.m;
    const id = muscle && (open ? muscle : MUSCLES[muscle][1]);
    if (id && ids().includes(id)) return id;
    if (!event.clientX && !event.clientY) return null;
    const near = tags
      .map((t) => {
        const r = t.node.getBoundingClientRect();
        return [
          Math.hypot(r.x + r.width / 2 - event.clientX, r.y + r.height / 2 - event.clientY),
          t.id,
        ];
      })
      .sort((a, b) => a[0] - b[0])[0];
    return near && near[0] <= NEAR ? near[1] : null;
  }
  fig.addEventListener('click', (event) => {
    const id = idAt(event);
    if (!open) {
      if (id) go(id);
      return;
    }
    const muscle = event.target.dataset?.m;
    if (id) light(id === hot && event.pointerType === 'touch' ? null : id);
    else if (muscle && MUSCLES[muscle][1] !== open) go(MUSCLES[muscle][1]);
    else light(null);
  });
  listBox.addEventListener('click', (event) => {
    const id = idAt(event);
    if (open && id) light(id === hot ? null : id);
  });
  fig.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'mouse') return;
    const muscle = event.target.dataset?.m;
    const id =
      event.target.closest('.tag')?.dataset.id ||
      (muscle && (open ? muscle : MUSCLES[muscle][1])) ||
      null;
    if (id !== hot) light(id);
  });
  fig.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') light(null);
  });
  // On a phone the finger going down shows the name, lifting it opens the part, scrolling lets go.
  fig.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' && !open) light(idAt(event));
  });
  fig.addEventListener('pointercancel', () => light(null));
  fig.addEventListener('focusin', (event) => {
    const id = event.target.closest('.tag')?.dataset.id;
    if (id && id !== hot && event.target.matches(':focus-visible')) light(id);
  });
  container.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) go(null);
  });

  draw();
  zoom(false);
  new ResizeObserver(() => measure()).observe(fig);
  if (!isDone) {
    setTimeout(() => {
      if (!fig.isConnected) return;
      isDone = true;
      paint();
      drawTags(true);
    }, 700);
  }
}
