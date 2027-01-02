/**
 * Every exercise as a wrapper around one kind of body (see bodies.js). Nothing here runs until that exercise is asked for.
 *   body   the kind of body            cam    camera [around, above] in degrees
 *   grip   how the hands are held, gripR and gripL for one side      timing  how it sways and what follows late
 *   move   (start pose) => key poses, or a ready motion { time, at }
 *   tools  (T, skeleton, ms) => things that move along               scene   (T) => things that stand still
 */
import { BAR, GRIP, mat, plank, pullbar, rack, stool } from './bodies.js';
import { alive, full, hold, rep, steps } from './motion.js';
import { footAt } from './skeleton.js';

const { sin, cos, max, min, PI } = Math;
const RAD = PI / 180;
const STILL = [0, 0, 0, 0];

// ---------- cameras ----------
const SIDE = [30, 9];
const REAR = [-42, 9];
const DOWN = [28, 17];

// ---------- places and tools ----------
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const grips = (j) => mid(j.arm.R.G, j.arm.L.G);
const both = (j) => [j.arm.R, j.arm.L];
const chair = (T, dx = 0) => {
  T.box([dx - 17, 34, -17], [dx + 17, 38.5, 17], 'prop2');
  for (const [x, z] of [
    [-15, -15],
    [-15, 13],
    [13, -15],
    [13, 13],
  ])
    T.box([dx + x, 0, z], [dx + x + 2.5, 34, z + 2.5]);
  T.box([dx - 19, 34, -16], [dx - 16.5, 84, 16]);
};
const table = (T, x, z, top, w = 44, d = 60) => {
  T.box([x, top - 3, z], [x + w, top, z + d], 'prop2');
  for (const [a, b] of [
    [2, 2],
    [w - 5, 2],
    [2, d - 5],
    [w - 5, d - 5],
  ])
    T.box([x + a, 0, z + b], [x + a + 3, top - 3, z + b + 3]);
};
const wallAhead = (x) => (T) => T.box([x, 0, -62], [x + 4, 168, 34], 'wall');
const wallBeside = (T) => T.box([-60, 0, -40], [74, 160, -37], 'wall');
const wallRail = (T, y, from, to) => {
  T.rod([from, y, -31], [to, y, -31], 1.3);
  for (const x of [from + 10, to - 10]) T.rod([x, y, -31], [x, y - 2, -37], 1);
};
const column = (T, x) => T.box([x, 0, -7], [x + 8, 172, 7]);
const uprights = (T, x, h) => {
  for (const z of [-41, 41]) T.box([x, 0, z - 2], [x + 4, h, z + 2]);
};
const barbell = (half, plate) => (T, j) => T.bar(grips(j), half, plate);
const dumbbells = (T, j) => {
  for (const { G, hand } of both(j)) T.dumbbell(G, hand.t, 7);
};
const machine = (T) => {
  T.box([-20, 48, -16], [-13, 104, 16], 'prop2', -8);
  T.box([-15, 40, -16], [24, 46, 16], 'prop2');
  T.box([-10, 0, -10], [14, 40, 10]);
  for (const z of [-21, 21]) {
    T.rod([-6, 46, z], [13, 46, z], 1.2);
    T.rod([4, 46, z], [4, 36, z * 0.4], 1.2);
  }
};
/** The roller of a leg machine, in front of (1) or behind (-1) the ankles. */
const roller = (side) => (T, j) => {
  const [a, b] = [j.leg.R, j.leg.L].map(({ A, K, foot }) =>
    A.map((v, i) => v + side * foot.f[i] * 6.6 + ((K[i] - v) / 36) * 5),
  );
  T.rod([a[0], a[1], 17], [b[0], b[1], -17], 3.3, 'iron2');
  T.rod([a[0], a[1], 19], [30, 46, 19], 1.3);
  T.rod([a[0], a[1], 16], [a[0], a[1], 20], 1.6);
};

// ---------- shared moves ----------
/** Lying on the back, knees leaning k (-1 to 1) to one side with the feet staying down and the shoulders flat. */
const knees = (s, k) => ({
  ...s,
  p: [0, 10.4, 0],
  r: [-90, 0, 0, k * 17],
  sp: [2, 0, -k * 15],
  hd: [3, 0, -k * 5],
  l: undefined,
  lR: [37, 0, 4.4 + k, 0, 3, k * 24],
  lL: [37, 0, -4.4 + k, 0, 3, k * 24],
  pk: [k * 0.62, k * 0.62],
  a: [-34, 2.7, 63],
  ep: [0, 1, 0],
});
const ARMS_OUT = { shape: 'flat', hand: [0, 0, 1], thumb: [1, 0, 0] };
const TOP = {
  p: [-9, 124, 0],
  r: [-5, 0, 0, 0],
  sp: [-6, 0, 0],
  hd: [4, 0, 0],
  sh: [-2, -2],
  g: [-20, 57, 5, 42, 4],
};
const pullup = (s) => [
  [s, 260, 500],
  [{ ...s, p: [-3, 87, 0], sh: [-1, -1], g: [-16, 19, 5, 38, 4] }, 1000],
  [{ ...s, ...TOP }, 2300, 260],
];

const JAB = {
  p: [5, 72.8, -0.5],
  r: [4, 40, -1, 0],
  sp: [7, 0, 9],
  hd: [-6, 0, -40],
  aL: [66, 121, -4],
  tL: [-75],
  aR: [18, 120, 6],
  lR: [-15, 0, 9, 22, 44],
};
const CROSS = {
  p: [8, 72.6, -2.5],
  r: [7, -6, 1, 0],
  sp: [8, 0, -26],
  hd: [-6, 0, 26],
  aR: [67, 121, -1],
  tR: [-75],
  aL: [23, 121, -9],
  lR: [-14, 0, 9, 42, 8],
  lL: [13, 0, -7, 0, -4],
};
const JAB_BACK = { p: [4, 73, -0.5], r: [4, 30, 0, 0], sp: [7, 0, -2], aL: [34, 120, -5] };
const CROSS_BACK = {
  p: [3, 73, 0],
  r: [4, 20, 0, 0],
  sp: [7, 0, -10],
  aR: [26, 119, 4],
  lR: [-15, 0, 9, 24, 34],
};

/** Footwork in the fighting stance: list of steps, with small loose hands. */
const boxing = (s, T, list, more) =>
  steps(T, list, {
    heel: { R: 15 },
    yaw: 5,
    lean: 2,
    soft: 2.6,
    lift: 2.6,
    peel: 12,
    land: 3,
    gaze: 0,
    drop: 1.4,
    bob: 0.5,
    pose: (ms) => {
      const k = sin((ms / 760) * 2 * PI);
      return { ...s, cR: [15 + k * 0.8, -24 + k, 9], cL: [20 - k * 0.8, -22 - k * 0.9, 8] };
    },
    ...more,
  });
/** Writes steps by how far each foot goes: (start, length, foot, dx, dz, turn). */
const walker =
  (R, L) =>
  (t0, len, foot, dx, dz, dyaw = 0) => {
    const s = foot === 'R' ? R : L;
    s[0] += dx;
    s[1] += dz;
    s[2] += dyaw;
    return [t0, t0 + len, foot, ...s];
  };

// ---------- balls ----------
const share = (t, a, b) => min(1, max(0, (t - a) / (b - a)));
/** Through the air from a to b, up by h. */
const arc = (a, b, u, h) => [
  a[0] + (b[0] - a[0]) * u,
  a[1] + (b[1] - a[1]) * u + 4 * h * u * (1 - u),
  a[2] + (b[2] - a[2]) * u,
];
const TOSS = 1900;
const tossing = (sit) => {
  const s = { ...sit, e: undefined, aR: [27, 68, 15], aL: [27, 68, -15], ep: [-0.4, -1, 0.15] };
  const k = (more, time) => [{ ...s, ...more }, time];
  return [
    k({ aL: [27, 71, -15] }, 230),
    k({ aR: [26, 75, 12], aL: [27, 71, -15], hd: [6, 0, 6] }, 330),
    k({ aR: [27, 71, 15], aL: [27, 72.5, -14], hd: [6, 0, -6] }, 130),
    k({ aR: [27, 71, 15], aL: [27, 67, -15], hd: [6, 0, -7] }, 260),
    k({ aR: [27, 71, 15] }, 230),
    k({ aL: [26, 75, -12], aR: [27, 71, 15], hd: [6, 0, -6] }, 330),
    k({ aL: [27, 71, -15], aR: [27, 72.5, 14], hd: [6, 0, 6] }, 130),
    k({ aL: [27, 71, -15], aR: [27, 67, 15], hd: [6, 0, 7] }, 260),
  ];
};

export const EXERCISES = {
  // ---------- recover ----------
  'pelvic-tilt': {
    body: 'lie',
    cam: DOWN,
    move: (s) =>
      rep(
        { ...s, p: [0, 11.3, 0], r: [-84, 0, 0, 0], sp: [-9, 0, 0] },
        { p: [-0.6, 10.6, 0], r: [-100, 0, 0, 0], sp: [13, 0, 0] },
        1500,
        1500,
        400,
        900,
      ),
  },
  pendulum: {
    body: 'stand',
    cam: [36, 9],
    gripL: GRIP.floor,
    timing: { lag: { eR: 210 } },
    move: (s) => {
      const a = {
        ...s,
        p: [-12, 72.5, 1],
        r: [48, 0, 1, 0],
        sp: [9, 0, 2],
        hd: [-12, 0, 0],
        lR: [-18, 0, 10, 0, 10],
        lL: [6, 0, -9, 0, 6],
        e: undefined,
        aL: [41, 63.4, -18],
        eR: [38, 4, 0, 5],
      };
      return [
        [a, 1150],
        [{ ...a, p: [-9, 72, 1], r: [49, 0, 1, 0], sp: [9, 0, -2], eR: [80, 4, 0, 11] }, 1150],
      ];
    },
    scene: (T) => table(T, 33, -50, 61, 40, 48),
  },
  'knee-rolls': {
    body: 'lie',
    cam: [64, 24],
    grip: ARMS_OUT,
    timing: { calm: 0.1, lag: { sp: 0, lR: 70, lL: 70 } },
    move: (s) => [
      [knees(s, 0), 1500, 150],
      [knees(s, 1), 1500, 350],
      [knees(s, 0), 1500, 150],
      [knees(s, -1), 1500, 350],
    ],
  },
  'table-slide': {
    body: 'sit',
    cam: [34, 12],
    grip: GRIP.floor,
    move: (s) =>
      rep(
        { ...s, e: undefined, a: [29, 61.8, 8] },
        {
          p: [1, 48, 0],
          r: [16, 0, 0, 0],
          sp: [14, 0, 0],
          hd: [-8, 0, 0],
          sh: [0, 3],
          a: [58, 61.8, 8],
        },
        1900,
        1900,
      ),
    tools: (T, j) => {
      const x = grips(j)[0];
      T.box([x - 8, 58, -17], [x + 11, 59.4, 17], 'iron2');
    },
    scene: (T) => {
      chair(T);
      table(T, 22, -34, 58, 62, 68);
    },
  },
  bridge: {
    body: 'lie',
    cam: DOWN,
    timing: { lag: { sp: 0, hd: 0 } },
    move: (s) =>
      rep(
        s,
        { p: [-5, 31.5, 0], r: [-121, 0, 0, 0], sp: [7, 0, 0], hd: [24, 0, 0] },
        1300,
        2000,
        350,
        700,
      ),
  },
  'forearm-rotation': {
    body: 'sit',
    cam: [74, 11],
    gripL: { shape: 'relax', hand: [1, -0.05, 0.1], thumb: [0, 0, -1] },
    move: (s) =>
      rep(
        { ...s, e: undefined, eR: [18, 74, 4, 90], aL: [27, 59.5, -11], sp: [2, 2, 0] },
        { eR: [18, 74, 76, 90], hd: [0, 0, 8] },
        1900,
        2100,
        300,
        300,
      ),
    scene: (T) => {
      stool(T);
      table(T, -14, 27, 76, 40, 36);
      T.rod([-5, 78, 41], [20, 78, 41], 3.4, 'iron2');
    },
  },
  'wall-slide': {
    body: 'stand',
    cam: [-24, 8],
    grip: { shape: 'flat', hand: [0.04, 1, 0], thumb: [-1, 0, 0] },
    move: (s) =>
      rep(
        { ...s, e: undefined, a: [26.4, 110, 12] },
        { p: [4, 77.6, 0], a: [26.4, 144, 14], sp: [-3, 0, 0], hd: [-7, 0, 0] },
        1800,
        2100,
      ),
    tools: (T, j) => {
      for (const { G } of both(j))
        T.box([30.8, G[1] - 7, G[2] - 5], [32, G[1] + 9, G[2] + 5], 'iron2');
    },
    scene: wallAhead(32),
  },
  'stick-hinge': {
    body: 'stand',
    cam: SIDE,
    grip: GRIP.over,
    move: (s) =>
      rep(
        { ...s, e: [9, 3, 0, 8] },
        { p: [-14, 73, 0], r: [52, 0, 0, 0], sp: [2, 0, 0], hd: [-14, 0, 0], e: [47, 3, 0, 8] },
        1800,
        1500,
      ),
    tools: (T, j) => {
      const g = grips(j);
      T.rod([g[0], g[1], -42], [g[0], g[1], 42], 1.2);
    },
  },
  'light-hinge': {
    body: 'stand',
    cam: SIDE,
    grip: { shape: 'cup', thumb: [1, 0, 0] },
    move: (s) =>
      rep(
        { ...s, e: [16, -8, 0, 10] },
        { p: [-15, 72.5, 0], r: [58, 0, 0, 0], sp: [2, 0, 0], hd: [-16, 0, 0], e: [58, -8, 0, 8] },
        1800,
        1500,
      ),
    tools: (T, j) => {
      const g = grips(j);
      T.rod([g[0], g[1] - 11, g[2]], [g[0], g[1] + 7, g[2]], 3.9, 'iron2');
      T.rod([g[0], g[1] + 7, g[2]], [g[0], g[1] + 10.5, g[2]], 1.7);
    },
  },

  // ---------- pull ----------
  'blade-squeeze': {
    body: 'sit',
    cam: [-52, 10],
    move: (s) =>
      rep(
        { ...s, sh: [0.5, 3.5], sp: [6, 0, 0], e: [4, 6, 0, 16] },
        { sh: [-1.5, -6.5], sp: [-3, 0, 0], e: [-13, 12, 18, 20], hd: [2, 0, 0] },
        1100,
        1300,
        300,
        1100,
      ),
  },
  'band-row': {
    body: 'sit',
    cam: [32, 9],
    grip: GRIP.handle,
    timing: { lag: { sh: -110 } },
    move: (s) =>
      rep(
        { ...s, e: undefined, a: [50, 84, 8], sh: [0, 4] },
        { a: [22, 77, 14], sh: [-1, -5], sp: [-3, 0, 0], ep: [-1, -0.35, 0.2] },
        1100,
        1800,
        200,
        450,
      ),
    tools: (T, j) =>
      both(j).forEach(({ G }, i) => {
        T.rope([G, [92, 85, i ? -2 : 2]], 1);
        T.rod([G[0], G[1] - 5, G[2]], [G[0], G[1] + 5, G[2]], 1.3);
      }),
    scene: (T) => {
      stool(T);
      T.box([92, 0, -3], [97, 132, 3]);
    },
  },
  pulldown: {
    body: 'sit',
    cam: REAR,
    grip: GRIP.over,
    timing: { lag: { sh: -150 } },
    move: (s) =>
      rep(
        { ...s, e: undefined, a: [9, 141, 25], sh: [5, 0], ep: [0.1, -0.8, 0.6] },
        { a: [13, 100, 26], sh: [-2, -3], r: [-9, 0, 0, 0], sp: [-5, 0, 0], hd: [4, 0, 0] },
        1200,
        2100,
        250,
        300,
      ),
    tools: (T, j) => {
      const g = grips(j);
      T.rod([g[0], g[1], -40], [g[0], g[1], 40], 1.3);
      T.rope([g, [12, 168, 0]]);
    },
    scene: (T) => {
      stool(T);
      T.box([42, 0, -6], [50, 172, 6]);
      T.box([8, 168, -4], [50, 172, 4]);
    },
  },
  'dead-hang': {
    body: 'hang',
    cam: [34, 7],
    move: (s) => {
      const a = { ...s, a: [0, BAR, 20], g: undefined };
      return [
        [{ ...a, p: [-1, 83, 0], sh: [2.5, 0], l: [3, 21, 8, 4, 6] }, 1900],
        [{ ...a, p: [0.8, 84, 0.6], sh: [-1.5, 0], l: [3, 21, 8, 0, 6] }, 1900],
      ];
    },
    scene: (T) => {
      rack(T);
      T.box([-10, 0, -20], [24, 21, 20], 'prop2');
    },
  },
  'assisted-pullup': {
    body: 'hang',
    cam: REAR,
    move: (s) => [
      [{ ...s, g: [-37, 51, 9, 60, 0] }, 260, 350],
      [{ ...s, p: [-3, 87, 0], sh: [-1, 0], g: [-37, 53, 9, 60, 0] }, 1100],
      [{ ...s, ...TOP, g: [-42, 89, 9, 60, 0] }, 2200, 300],
    ],
    tools: (T, j) => {
      pullbar(T);
      const y = min(j.leg.R.K[1], j.leg.L.K[1]) - 6;
      T.box([-31, y - 4, -17], [9, y, 17], 'prop2');
      T.box([9, y - 5, -3], [40, y - 1, 3]);
    },
    scene: (T) => {
      rack(T);
      T.box([38, 0, -5], [45, 172, 5]);
    },
  },
  'lowering-pullup': {
    body: 'hang',
    cam: REAR,
    move: (s) => {
      const k = (more, gR, gL = gR.map((v, i) => (i === 2 ? -v : v))) => ({
        ...s,
        ...more,
        g: undefined,
        gR,
        gL,
      });
      const box = [2, 56.8, -8, 0, 6];
      return [
        [k({ ...TOP, p: [-6, 123, 0] }, [2, 56.8, 8, 0, 6]), 500, 500],
        [k(TOP, [-16, 59, 6, 34, 4]), 3200],
        [k({}, [-19, 18, 6, 42, 4]), 700, 250],
        [k({ p: [-3, 89, -2] }, [-19, 22, 6, 42, 4], [0, 60, -8, 10, 6]), 450],
        [k({ p: [-2, 95, -3] }, [-17, 29, 6, 36, 4], box), 900],
        [k({ ...TOP, p: [-5, 119, -2] }, [-6, 60, 8, 14, 5], box), 450],
      ];
    },
    scene: (T) => {
      rack(T);
      T.box([-6, 0, -19], [25, 50, 19], 'prop2');
    },
  },
  'bar-pullup': { body: 'hang', cam: REAR, move: pullup },
  'tree-pullup': {
    body: 'hang',
    cam: REAR,
    move: pullup,
    tools: (T) => {
      T.rod([1, BAR + 1, -52], [0, BAR, 0], 1.7, 'prop2');
      T.rod([0, BAR, 0], [-1, BAR + 1, 50], 2.1, 'prop2');
    },
    scene: (T) => {
      T.rod([-1, BAR + 1, 48], [-4, BAR - 6, 74], 4, 'prop2');
      T.rod([-4, -1, 82], [-5, 120, 80], 10, 'prop2', 18);
      T.rod([-5, 118, 80], [-4, 214, 76], 9, 'prop2', 18);
      for (const [x, y, z, r] of [
        [-6, 216, 66, 25],
        [8, 206, 92, 19],
        [-2, 198, -50, 13],
        [6, 208, -32, 10],
        [-12, 210, 36, 14],
      ])
        T.ball([x, y, z], r, 'leaf');
    },
  },

  // ---------- press ----------
  'elbow-bend': {
    body: 'sit',
    cam: [38, 9],
    grip: { shape: 'relax', roll: 60 },
    scene: chair,
    move: (s) => rep({ ...s, e: [3, 6, 0, 10] }, { e: [8, 6, 0, 138] }, 1500, 1700),
  },
  'wall-pushup': {
    body: 'plank',
    cam: [-22, 8],
    grip: GRIP.wall,
    timing: { calm: 0.4 },
    move: () =>
      rep(
        plank(-40, 14, 4, { a: [34.4, 106, 16] }),
        plank(-40, 27, 13, { a: [34.4, 106, 16], ep: [-0.6, -0.8, 0.3] }),
        1700,
        1200,
      ),
    scene: wallAhead(37),
  },
  'table-pushup': {
    body: 'plank',
    cam: [30, 11],
    move: () =>
      rep(
        plank(0, 38, 32, { a: [84, 62.3, 17], hd: [-6, 0, 0] }),
        plank(0, 54, 48, { a: [84, 62.3, 17], hd: [-8, 0, 0], sh: [0, -4], ep: [-0.8, 0, 0.55] }),
        1800,
        1200,
      ),
    scene: (T) => table(T, 78, -32, 60, 42, 64),
  },
  'floor-pushup': {
    body: 'plank',
    cam: [30, 13],
    move: () =>
      rep(
        plank(0, 71, 66, { a: [113, 2.4, 18], hd: [-9, 0, 0], sh: [0, 1] }),
        plank(0, 86, 78, { a: [113, 2.4, 18], hd: [-12, 0, 0], sh: [0, -4], ep: [-0.8, 0.1, 0.6] }),
        1900,
        1200,
      ),
  },
  'dumbbell-floor-press': {
    body: 'lie',
    cam: [32, 17],
    grip: GRIP.over,
    tools: dumbbells,
    move: (s) =>
      rep(
        { ...s, a: [-41, 62, 14], ep: [0, -0.4, 1] },
        { a: [-30, 36, 31], ep: [-0.6, -0.55, 0.9], sh: [0, -3] },
        1900,
        1300,
      ),
  },
  'bench-press': {
    body: 'lie',
    cam: [34, 14],
    grip: GRIP.over,
    tools: barbell(62, 16),
    move: (s) =>
      rep(
        { ...s, p: [0, 47, 0], l: [28, 0, 17, 0, 14], a: [-41, 97.5, 26], ep: [0, -0.4, 1] },
        { a: [-32, 61, 26], ep: [-0.6, -0.55, 0.9], sh: [0, -3] },
        2100,
        1300,
      ),
    scene: (T) => {
      T.box([-66, 32, -11], [16, 37, 11], 'prop2');
      for (const x of [-58, 6]) T.box([x, 0, -9], [x + 4, 32, 9]);
      uprights(T, -60, 92);
    },
  },

  // ---------- legs ----------
  'heel-slide': {
    body: 'lie',
    cam: DOWN,
    move: (s) =>
      rep(
        { ...s, l: undefined, lR: [36, 0, 9, 0, 6], lL: [36, 0, -9, 0, 6] },
        { lR: [64, 0, 9, -14, 6] },
        1900,
        1900,
        300,
        300,
      ),
  },
  'sit-to-stand': {
    body: 'stand',
    cam: [34, 9],
    scene: (T) => chair(T, -27),
    move: (stand) => {
      const s = { ...stand, l: [6, 0, 10, 0, 10] };
      return [
        [{ ...s, p: [-28, 48, 0], r: [-2, 0, 0, 0], sp: [2, 0, 0], e: [18, 6, 0, 52] }, 700, 550],
        [
          {
            ...s,
            p: [-25, 48.5, 0],
            r: [36, 0, 0, 0],
            sp: [8, 0, 0],
            hd: [-20, 0, 0],
            e: [62, 6, 0, 34],
          },
          420,
        ],
        [
          {
            ...s,
            p: [-11, 57, 0],
            r: [36, 0, 0, 0],
            sp: [5, 0, 0],
            hd: [-18, 0, 0],
            e: [60, 6, 0, 26],
          },
          900,
        ],
        [{ ...s, p: [7, 77.2, 0] }, 1100, 500],
        [
          {
            ...s,
            p: [-12, 59, 0],
            r: [38, 0, 0, 0],
            sp: [6, 0, 0],
            hd: [-18, 0, 0],
            e: [56, 6, 0, 28],
          },
          750,
        ],
        [
          {
            ...s,
            p: [-26, 48.5, 0],
            r: [30, 0, 0, 0],
            sp: [6, 0, 0],
            hd: [-14, 0, 0],
            e: [40, 6, 0, 40],
          },
          650,
        ],
      ];
    },
  },
  'step-up': {
    body: 'stand',
    cam: [34, 10],
    gripL: GRIP.side,
    timing: { calm: 0.4 },
    move: (s) => {
      const k = (p, r, lR, lL, x) => ({
        ...s,
        p,
        r,
        l: undefined,
        lR,
        lL,
        e: undefined,
        eR: [6 - (p[0] - 2) * 0.2, 7, 0, 18],
        aL: [x, 88, -31],
      });
      const [R0, L0, R1, L1] = [
        [0, 0, 9, 0, 8],
        [0, 0, -9, 0, 8],
        [28, 17, 9, 0, 8],
        [28, 17, -9, 0, 8],
      ];
      return [
        [k([2, 77.3, 0], STILL, R0, L0, 20), 420, 350],
        [k([1, 77, -5], [2, 0, 1, 0], [12, 23, 9, 8, 8], L0, 21), 430],
        [k([5, 77, -3], [5, 0, 0, 0], R1, L0, 26), 520],
        [k([19, 83, 5], [11, 0, -1, 0], R1, [2, 3, -9, 40, 8], 36), 520],
        [k([27, 92, 5], [4, 0, -1, 0], R1, [19, 25, -9, 18, 8], 42), 420],
        [k([30, 94.3, 0], STILL, R1, L1, 44), 560, 400],
        [k([24, 92, 5], [5, 0, -1, 0], R1, [12, 23, -9, 4, 8], 40), 620],
        [k([10, 79.5, 0], [7, 0, 0, 0], [28, 17, 9, 8, 8], [0, 0, -9, 10, 8], 30), 520],
        [k([3, 77, -4], [3, 0, 1, 0], [13, 23, 9, 10, 8], L0, 22), 480],
      ];
    },
    scene: (T) => {
      wallBeside(T);
      T.box([18, 0, -26], [54, 17, 26], 'prop2');
      wallRail(T, 88, -44, 70);
    },
  },
  'leg-press': {
    body: 'sit',
    cam: [28, 12],
    grip: { shape: 'bar', thumb: [0.17, 1, 0] },
    timing: { calm: 0 },
    move: (s) =>
      rep(
        {
          ...s,
          p: [0, 31, 0],
          r: [-46, 0, 0, 0],
          sp: [6, 0, 0],
          hd: [16, 0, 0],
          l: undefined,
          e: undefined,
          a: [7.2, 30, 22],
          ep: [-0.7, -0.5, 0.5],
          g: [59, 62, 9, -62, 6],
        },
        { g: [35, 51, 10, -62, 6] },
        1800,
        1400,
      ),
    tools: (T, j) => {
      const a = mid(j.leg.R.A, j.leg.L.A);
      T.box([a[0] + 3.5, a[1] - 12, -24], [a[0] + 9.5, a[1] + 26, 24], 'iron2', 28);
      T.rod([a[0] + 6, a[1] + 7, 0], [a[0] + 27, a[1] + 18, 0], 2);
      T.bar([a[0] + 27, a[1] + 18, 0], 32, 13);
    },
    scene: (T) => {
      T.box([-46, 26, -15], [-39, 82, 15], 'prop2', -44);
      T.box([-20, 15, -15], [15, 21, 15], 'prop2');
      T.box([-16, 0, -11], [6, 15, 11]);
      for (const z of [-34, 34]) T.rod([8, 6, z], [94, 52, z], 1.8);
      for (const z of [-22, 22]) T.rod([5, 17, z], [8.4, 37, z], 1.2);
    },
  },
  'goblet-squat': {
    body: 'stand',
    cam: [40, 9],
    grip: { shape: 'cup', thumb: [-1, 0.3, 0.25] },
    move: (s) =>
      rep(
        { ...s, l: [0, 0, 13, 0, 24], e: undefined, c: [15, -17, 6.4], ep: [0, -1, 0.35] },
        { p: [-15, 38, 0], r: [30, 0, 0, 0], sp: [-2, 0, 0], hd: [-16, 0, 0] },
        1900,
        1400,
        300,
        200,
      ),
    tools: (T, j) => {
      const g = grips(j);
      T.dumbbell([g[0], g[1] - 7, g[2]], [0.1, 1, 0], 9);
    },
  },
  'romanian-deadlift': {
    body: 'stand',
    cam: SIDE,
    grip: { shape: 'bar', thumb: [0.35, 0, -1] },
    tools: dumbbells,
    move: (s) =>
      rep(
        { ...s, e: [7, 6, 0, 8] },
        { p: [-16, 73, 0], r: [64, 0, 0, 0], sp: [1, 0, 0], hd: [-18, 0, 0], e: [62, 5, 0, 8] },
        2000,
        1500,
      ),
  },
  deadlift: {
    body: 'stand',
    cam: SIDE,
    grip: GRIP.over,
    tools: barbell(58, 16),
    move: (stand) => {
      const s = { ...stand, e: undefined, sp: [1, 0, 0], hd: [-12, 0, 0] };
      return [
        [{ ...s, p: [-16, 59, 0], r: [46, 0, 0, 0], a: [13, 37, 19] }, 620, 350],
        [{ ...s, p: [-10, 68, 0], r: [37, 0, 0, 0], a: [13, 50, 19] }, 620],
        [
          {
            ...s,
            p: [3, 77.3, 0],
            r: [-2, 0, 0, 0],
            sp: [0, 0, 0],
            hd: [0, 0, 0],
            a: [12, 64.5, 19],
          },
          850,
          420,
        ],
        [{ ...s, p: [-10, 69.5, 0], r: [36, 0, 0, 0], a: [13, 50, 19] }, 850],
      ];
    },
    scene: (T) => {
      for (const z of [-60, 44]) T.box([-2, 0, z], [28, 20.5, z + 16], 'prop2');
    },
  },

  // ---------- muscle ----------
  'side-knee-hold': {
    body: 'lie',
    cam: [64, 24],
    grip: ARMS_OUT,
    timing: { calm: 0.1, lag: { sp: 0, lR: 70, lL: 70 } },
    move: (s) => hold(knees(s, 0), knees(s, 0.95), { sp: [2, 0, -13] }),
  },
  'side-leg-hold': {
    body: 'stand',
    cam: [-58, 9],
    grip: { shape: 'bar', hand: [1, -0.5, 0], thumb: [0, 0, -1] },
    timing: { calm: 0.6 },
    move: (s) =>
      hold(
        {
          ...s,
          e: undefined,
          a: [23.5, 82, 12],
          l: undefined,
          lL: [0, 0, -7, 0, 6],
          hR: [0, 2, 0, 3, 0],
          p: [2, 77.3, -2],
        },
        { hR: [-4, 27, 0, 3, 4], p: [2, 77.2, -7], r: [0, 0, -2, 0] },
        { hR: [-4, 28.5, 0, 3, 4] },
      ),
    scene: (T) => {
      T.rod([23.5, 82, -18], [23.5, 82, 18], 1.5, 'prop2');
      T.box([22, 56, -16], [24.5, 62, 16]);
      T.box([22, 36, -17], [54, 40, 17], 'prop2');
      for (const [x, z] of [
        [22, -18],
        [22, 15.5],
        [51, -17],
        [51, 14.5],
      ])
        T.box([x, 0, z], [x + 2.5, x < 30 ? 81 : 36, z + 2.5]);
    },
  },
  'leg-extension': {
    body: 'sit',
    cam: [34, 10],
    grip: GRIP.side,
    timing: { calm: 0.1 },
    tools: roller(1),
    scene: machine,
    move: (s) =>
      rep(
        {
          ...s,
          p: [0, 56, 0],
          r: [-8, 0, 0, 0],
          l: undefined,
          h: [81, 4, 0, 86, 4],
          e: undefined,
          a: [3, 46, 21],
        },
        { h: [83, 4, 0, 12, 8] },
        1300,
        2000,
        250,
        450,
      ),
  },
  'leg-curl': {
    body: 'sit',
    cam: [34, 10],
    grip: GRIP.side,
    timing: { calm: 0.1 },
    tools: roller(-1),
    scene: machine,
    move: (s) =>
      rep(
        {
          ...s,
          p: [0, 56, 0],
          r: [-8, 0, 0, 0],
          l: undefined,
          h: [83, 4, 0, 12, 8],
          e: undefined,
          a: [3, 46, 21],
        },
        { h: [81, 4, 0, 98, 8] },
        1300,
        2000,
        250,
        400,
      ),
  },
  'cable-pushdown': {
    body: 'stand',
    cam: [34, 8],
    grip: GRIP.over,
    move: (s) =>
      rep(
        { ...s, r: [6, 0, 0, 0], p: [-1, 77, 0], e: [4, 5, -16, 108] },
        { e: [1, 5, -12, 14] },
        1100,
        1900,
        200,
        350,
      ),
    tools: (T, j) => {
      const g = grips(j);
      T.rod([g[0], g[1], -17], [g[0], g[1], 17], 1.2);
      T.rope([g, [27, 166, 0]]);
    },
    scene: (T) => {
      column(T, 48);
      T.box([24, 166, -3], [50, 171, 3]);
    },
  },
  'face-pull': {
    body: 'stand',
    cam: [34, 8],
    grip: GRIP.handle,
    timing: { lag: { sh: -110 } },
    move: (s) =>
      rep(
        { ...s, e: undefined, a: [50, 114, 5], sh: [0, 4] },
        {
          a: [22, 121, 10],
          sh: [-1, -5],
          p: [0.5, 77.2, 0],
          sp: [-3, 0, 0],
          ep: [-0.75, -0.6, 0.8],
        },
        1200,
        1900,
        200,
        400,
      ),
    tools: (T, j) => {
      const g = grips(j);
      const k = [g[0] + 17, 115, 0];
      for (const { G } of both(j)) {
        T.rope([k, [G[0], G[1] + 1, G[2]]], 1.1);
        T.rod([G[0], G[1] - 4.5, G[2]], [G[0], G[1] + 3, G[2]], 1.2, 'iron2');
      }
      T.rope([k, [84, 114, 0]]);
    },
    scene: (T) => column(T, 84),
  },
  'barbell-curl': {
    body: 'stand',
    cam: [38, 8],
    grip: GRIP.under,
    tools: barbell(44, 9),
    move: (s) =>
      rep(
        { ...s, l: [0, 0, 11, 0, 10], e: [6, 4, 4, 12] },
        { e: [13, 4, 4, 130], p: [1.4, 77.2, 0] },
        1400,
        2100,
        200,
        250,
      ),
  },
  'wrist-curl': {
    body: 'sit',
    cam: [36, 12],
    grip: { ...GRIP.under, wrist: true },
    tools: barbell(30, 7),
    move: (s) =>
      rep(
        {
          ...s,
          r: [18, 0, 0, 0],
          sp: [18, 0, 0],
          hd: [4, 0, 0],
          e: undefined,
          a: [39, 57, 10],
          ep: [-0.6, -0.9, 0.2],
          w: [-38],
        },
        { w: [44] },
        1100,
        1500,
        200,
        250,
      ),
  },
  'lateral-raise': {
    body: 'sit',
    cam: [58, 9],
    grip: GRIP.side,
    tools: dumbbells,
    move: (s) => rep({ ...s, e: [7, 9, 0, 14] }, { e: [17, 78, 0, 13] }, 1500, 2200, 250, 200),
  },
  'hip-thrust': {
    body: 'lie',
    cam: [30, 13],
    grip: GRIP.over,
    timing: { calm: 0, lag: { sp: 0 } },
    move: (s) =>
      rep(
        {
          ...s,
          p: [-6, 20, 0],
          r: [-59, 0, 0, 0],
          hd: [10, 0, 0],
          l: [35, 0, 11, 0, 9],
          a: [5.4, 34, 23],
        },
        { p: [1.5, 41.5, 0], r: [-90, 0, 0, 0], hd: [24, 0, 0], a: [5.3, 55.5, 23] },
        1200,
        2100,
        250,
        700,
      ),
    tools: (T, j) => {
      const c = [j.p[0] + 4 + (41 - j.p[1]) * 0.35, j.p[1] + 14, 0];
      T.bar(c, 62, 16);
      T.rod([c[0], c[1], -14], [c[0], c[1], 14], 3.2, 'iron2');
    },
    scene: (T) => {
      T.box([-64, 28, -32], [-39, 33.5, 32], 'prop2');
      for (const z of [-28, 24]) T.box([-58, 0, z], [-45, 28, z + 4]);
    },
  },
  'calf-raise': {
    body: 'stand',
    cam: [28, 9],
    overBall: true,
    grip: GRIP.handle,
    timing: { calm: 0.15 },
    move: (s) => {
      const k = (heel) => {
        const l = [-11, 14, 8, heel, 6];
        const { ankle } = footAt(l, true);
        return {
          ...s,
          l,
          p: [ankle[0] + 2, ankle[1] + 70.6, 0],
          e: undefined,
          c: [15, -9, 18],
          ep: [0.3, -1, 0.4],
        };
      };
      return rep(k(-17), k(33), 1200, 2000, 250, 500);
    },
    tools: (T, j) => {
      for (const { S, G } of both(j)) {
        T.box([S[0] - 7, S[1] + 7.4, S[2] - 5], [S[0] + 8, S[1] + 12, S[2] + 5], 'iron2');
        T.box([S[0] + 8, S[1] + 8, S[2] - 2], [44, S[1] + 11.5, S[2] + 2]);
        T.rod([G[0], G[1] - 4.5, G[2]], [G[0], S[1] + 9, G[2]], 1.2);
      }
    },
    scene: (T) => {
      T.box([-4, 0, -26], [22, 14, 26], 'prop2');
      T.box([42, 0, -20], [49, 168, 20]);
    },
  },
  'cable-crunch': {
    body: 'kneel',
    cam: [32, 10],
    grip: { shape: 'bar' },
    timing: { lag: { sp: 0, hd: 60 } },
    move: (s) =>
      rep(
        {
          ...s,
          r: [5, 0, 0, 0],
          sp: [3, 0, 0],
          hd: [6, 0, 0],
          l: [-52, 0, 9, 70, 0],
          e: undefined,
          c: [10, 4, 9],
          ep: [0.5, -0.9, 0.35],
        },
        { p: [-5, 41.6, 0], r: [9, 0, 0, 0], sp: [32, 0, 0], hd: [12, 0, 0], sh: [0, 2] },
        1500,
        1900,
        250,
        350,
      ),
    tools: (T, j) => {
      const g = grips(j);
      const k = [g[0] + 6, g[1] + 13, 0];
      for (const { G } of both(j)) T.rope([G, k], 1.1);
      T.rope([k, [36, 166, 0]]);
    },
    scene: (T) => {
      column(T, 64);
      T.box([33, 166, -3], [66, 171, 3]);
      T.box([-50, -1.5, -20], [14, 0, 20], 'wall');
    },
  },
  'barbell-shrug': {
    body: 'stand',
    cam: [-46, 8],
    grip: GRIP.over,
    timing: { lag: { sh: 0 } },
    tools: barbell(56, 14),
    move: (s) =>
      rep(
        { ...s, e: [7, 5, 0, 6], sh: [-1.5, 0] },
        { sh: [8.5, -0.5], hd: [-2, 0, 0] },
        900,
        1500,
        300,
        500,
      ),
  },
  'barbell-row': {
    body: 'stand',
    cam: SIDE,
    grip: GRIP.over,
    timing: { lag: { sh: -110 } },
    tools: barbell(52, 12),
    move: (s) =>
      rep(
        {
          ...s,
          p: [-15, 71, 0],
          r: [54, 0, 0, 0],
          sp: [2, 0, 0],
          hd: [-18, 0, 0],
          sh: [0, 3],
          e: undefined,
          a: [23, 40, 19],
        },
        { a: [9, 64, 20], sh: [0, -5], ep: [-0.9, 0, 0.4], r: [52, 0, 0, 0] },
        1100,
        1900,
        200,
        350,
      ),
  },
  'incline-bench': {
    body: 'lie',
    cam: [36, 11],
    grip: GRIP.over,
    tools: barbell(62, 16),
    move: (s) =>
      rep(
        {
          ...s,
          p: [0, 46, 0],
          r: [-58, 0, 0, 0],
          l: [29, 0, 17, 0, 14],
          a: [-25, 120, 26],
          ep: [0, -0.4, 1],
        },
        { a: [-16, 83, 26], ep: [-0.7, -0.5, 0.8], sh: [0, -3] },
        2100,
        1300,
      ),
    scene: (T) => {
      T.box([-59, 47, -11], [-1, 52, 11], 'prop2', 32);
      T.box([-8, 31, -12], [17, 36, 12], 'prop2');
      for (const x of [-48, 8]) T.box([x, 0, -7], [x + 4, x < 0 ? 62 : 31, 7]);
      uprights(T, -58, 112);
    },
  },
  'shoulder-press': {
    body: 'stand',
    cam: [46, 7],
    grip: GRIP.over,
    tools: barbell(54, 11),
    move: (s) =>
      rep(
        {
          ...s,
          l: [0, 0, 11, 0, 10],
          e: undefined,
          a: [15, 124, 22],
          ep: [0.35, -0.9, 0.35],
          hd: [-6, 0, 0],
          sp: [-3, 0, 0],
        },
        { a: [4, 173, 23], hd: [2, 0, 0], sh: [3, 0], sp: [-1, 0, 0] },
        1300,
        1900,
        250,
        300,
      ),
  },

  // ---------- footwork ----------
  'side-step': {
    body: 'stand',
    cam: [66, 8],
    move: () => {
      const s = walker([0, 9, 8], [0, -9, -8]);
      return steps(
        4400,
        [
          s(150, 620, 'R', 0, 26),
          s(900, 600, 'L', 0, 26),
          s(2350, 620, 'L', 0, -26),
          s(3100, 600, 'R', 0, -26),
        ],
        {
          soft: 1.5,
          peel: 14,
          land: 2,
          pose: () => ({ sp: [2, 0, 0], hd: [0, 0, 0], sh: [0, 0], e: [8, 11, 0, 24] }),
        },
      );
    },
    scene: (T) => T.box([-32, 0, -58], [-28, 160, 84], 'wall'),
  },
  'one-leg-stand': {
    body: 'stand',
    cam: [-32, 8],
    grip: GRIP.wall,
    timing: { calm: 1.3 },
    scene: wallAhead(34),
    move: (s) =>
      hold(
        {
          ...s,
          l: undefined,
          lL: [0, 0, -9, 0, 7],
          lR: [0, 0, 9, 0, 7],
          e: undefined,
          a: [31.4, 101, 11],
        },
        { p: [2, 77.4, -7.5], r: [0, 0, -1.5, 0], sp: [0, 2, 0], lR: [-4, 14, 8, 22, 7] },
        { p: [2.6, 77.4, -6.3], lR: [-4.6, 15, 9, 23, 7], sp: [0, 0.5, 0] },
      ),
  },
  'heel-toe-walk': {
    body: 'stand',
    cam: [38, 9],
    move: () =>
      steps(
        2600,
        [
          [150, 1050, 'R', 41.5, 1.6, 3],
          [1450, 2350, 'L', 62, -1.6, -3],
        ],
        {
          travel: [41, 0],
          lift: 6,
          peel: 30,
          land: 14,
          blend: 60,
          high: 77.4,
          bob: 0.4,
          drop: 1.6,
          pose: (ms) => {
            const s = sin((ms / 2600) * 2 * PI);
            return {
              sp: [1, 0, 0],
              hd: [6, 0, 0],
              sh: [0, 0],
              eR: [6 - 9 * s, 13, 0, 18],
              eL: [6 + 9 * s, 13, 0, 18],
            };
          },
        },
      ),
    tools: (T, j, ms) => {
      for (let i = -3; i < 4; i++) {
        const x = i * 20.5 - (((ms / 2600) * 41) % 20.5);
        T.box([x, -0.6, -1], [x + 12, 0.1, 1], 'prop2');
      }
    },
    scene: (T) => T.box([-70, 0, -40], [78, 160, -37], 'wall'),
  },
  'stance-step': {
    body: 'stance',
    cam: [26, 9],
    move: (b) => {
      const s = walker([-15, 9, 46], [13, -7, 8]);
      return boxing(b, 4000, [
        s(150, 330, 'L', 15, 0),
        s(400, 340, 'R', 15, 0),
        s(1050, 330, 'L', 13, 0),
        s(1300, 340, 'R', 13, 0),
        s(2100, 330, 'R', -14, 0),
        s(2350, 340, 'L', -14, 0),
        s(3000, 330, 'R', -14, 0),
        s(3250, 340, 'L', -14, 0),
      ]);
    },
  },
  'pivot-step': {
    body: 'stance',
    cam: [30, 13],
    move: (b) => {
      const front = [13, -7];
      const back = (d) => {
        const q = -d * RAD;
        const [x, z] = [-28, 16];
        return [front[0] + x * cos(q) + z * sin(q), front[1] - x * sin(q) + z * cos(q), 46 + d];
      };
      return boxing(
        b,
        4400,
        [
          [250, 900, 'L', ...front, 48],
          [420, 1050, 'R', ...back(40)],
          [2450, 3100, 'L', ...front, 8],
          [2620, 3250, 'R', ...back(0)],
        ],
        { lift: 2, peel: 16, gaze: undefined, blend: 55 },
      );
    },
  },
  'footwork-round': {
    body: 'stance',
    cam: [28, 11],
    move: (b) => {
      const s = walker([-15, 9, 46], [13, -7, 8]);
      return boxing(
        b,
        7600,
        [
          s(120, 300, 'L', 14, 0),
          s(340, 320, 'R', 14, 0),
          s(900, 280, 'L', 12, 2),
          s(1100, 300, 'R', 12, 2), // in
          s(1800, 300, 'R', 0, 18),
          s(2030, 330, 'L', 0, 17),
          s(2560, 300, 'R', 2, 13, -10),
          s(2790, 330, 'L', 0, 12, -10), // round to one side
          s(3600, 300, 'R', -15, 0),
          s(3820, 320, 'L', -15, 0),
          s(4350, 300, 'R', -13, -2),
          s(4570, 320, 'L', -13, -2), // out
          s(5300, 300, 'L', 0, -17, 5),
          s(5520, 330, 'R', 0, -18, 5),
          s(6080, 300, 'L', 2, -14, 5),
          s(6310, 330, 'R', 0, -13, 5), // and back
        ],
        { bob: 0.9, gaze: undefined },
      );
    },
  },
  skipping: {
    body: 'stand',
    cam: [50, 8],
    grip: { shape: 'bar', roll: 40 },
    move: () => {
      const T = 620;
      return {
        time: T,
        at: (ms) => {
          const u = (((ms % T) + T) % T) / T;
          const air = u < 0.42 ? sin((u / 0.42) * PI) : 0;
          const dip = u >= 0.42 ? sin(((u - 0.42) / 0.58) * PI) : 0;
          const w = (ms / T) * 2 * PI;
          const y = air * 5.4;
          return alive(
            full({
              p: [3, 75.6 + y - dip * 3.4, 0],
              r: [3 + dip * 1.5, 0, 0, 0],
              sp: [2 + dip, 0, 0],
              hd: [0, 0, 0],
              sh: [air * 0.8, 0],
              l: [0, y, 6, 20 + air * 20 - dip * 9, 5],
              e: [-6 + dip * 2, 16, 52, 52 + 3 * sin(w)],
              w: [10 * cos(w)],
            }),
            ms,
            0.25,
          );
        },
      };
    },
    tools: (T, j, ms) => {
      const a = (ms / 620) * 2 * PI - 0.42 * PI;
      const [R, L] = both(j).map(({ G, hand }) => {
        const end = G.map((v, i) => v + hand.t[i] * 6);
        T.rod(
          G.map((v, i) => v - hand.t[i] * 4.5),
          end,
          1.2,
          'iron',
          10,
        );
        return end;
      });
      const line = [R];
      for (let i = 1; i < 26; i++) {
        const u = i / 26;
        const r = 92 * sin(PI * u) ** 0.62;
        const k = a - sin(PI * u) * 0.12;
        line.push([
          (R[0] + L[0]) / 2 - r * sin(k),
          max(0.6, R[1] + (L[1] - R[1]) * u - r * cos(k)),
          R[2] + (L[2] - R[2]) * u + 4 * cos(PI * u),
        ]);
      }
      T.rope([...line, L], 0.75);
    },
  },

  // ---------- hands ----------
  'hand-to-hand': {
    body: 'sit',
    cam: [60, 11],
    grip: GRIP.palmUp,
    timing: { lag: { hd: 60 } },
    move: tossing,
    tools: (T, j, ms) => {
      const t = ms % TOSS;
      const [a, b] = both(j).map((q) => q.G);
      T.ball(
        t < 230
          ? a
          : t < 690
            ? arc([34, 77, 12], [34, 76, -14], share(t, 230, 690), 9)
            : t < 1180
              ? b
              : t < 1640
                ? arc([34, 77, -12], [34, 76, 14], share(t, 1180, 1640), 9)
                : a,
        4.4,
      );
    },
  },
  'drop-catch': {
    body: 'sit',
    cam: [52, 11],
    grip: { shape: 'cup', hand: [1, -0.1, 0], thumb: [0, 0, -1] },
    timing: { lag: { hd: 40 } },
    move: (sit) => {
      const s = { ...sit, e: undefined, aR: [25, 68, 26], aL: [25, 68, -26], r: [6, 0, 0, 0] };
      const half = (n, z) =>
        [
          [70, 160, 250],
          [73, 260],
          [64, 420],
          [68, 180],
          [65.5, 330],
        ].map(([y, ...t]) => [
          { ...s, hd: [14, 0, n === 'R' ? 12 : -12], [`a${n}`]: [25, y, z] },
          ...t,
        ]);
      return [...half('R', 26), ...half('L', -26)];
    },
    tools: (T, j, ms) => {
      const t = ms % 1600;
      const { G } = j.arm[ms % 3200 < 1600 ? 'R' : 'L'];
      const u = (t - 410) / 340;
      const top = 62;
      const y = u < 1 ? top - (top - 4.6) * u * u : 4.6 + (top - 5 - 4.6) * (1 - (2 - u) ** 2);
      T.ball(t > 410 && t < 1090 ? [G[0], min(y, G[1]), G[2]] : G, 4.6);
    },
  },
  'wall-toss': {
    body: 'stand',
    cam: [26, 9],
    gripR: { shape: 'cup', roll: 80 },
    gripL: { shape: 'relax', roll: 40 },
    timing: { lag: { eR: 0, eL: 60 } },
    move: (stand) => {
      const s = {
        ...stand,
        p: [1, 75.4, -1],
        r: [8, 0, 0, 0],
        sp: [6, 0, 0],
        l: undefined,
        lR: [-9, 0, 9, 0, 10],
        lL: [7, 0, -9, 0, 8],
        e: undefined,
        eL: [26, 6, 0, 62],
      };
      return [
        [{ ...s, p: [-5, 74.4, 1], eR: [-22, 6, 0, 18], sp: [8, 0, 8] }, 420],
        [{ ...s, eR: [40, 6, 0, 40], sp: [5, 0, -6] }, 260],
        [{ ...s, eR: [48, 6, 0, 52] }, 420],
        [{ ...s, p: [0, 75, 0], eR: [36, 6, 0, 58] }, 330],
        [{ ...s, p: [-1, 74.6, 0], eR: [24, 6, 0, 50] }, 520],
      ];
    },
    tools: (T, j, ms) => {
      const t = ms % 1950;
      const hit = [84, 104, 10];
      T.ball(
        t < 420 || t > 1430
          ? j.arm.R.G
          : t < 900
            ? arc([38, 96, 15], hit, share(t, 420, 900), 6)
            : arc(hit, [34, 90, 15], share(t, 900, 1430), 5),
        4.6,
      );
    },
    scene: (T) => T.box([89, 0, -46], [93, 160, 46], 'wall'),
  },
  'two-ball': {
    body: 'sit',
    cam: [60, 11],
    grip: GRIP.palmUp,
    timing: { lag: { hd: 60 } },
    move: (s) =>
      tossing(s).map(([p, t], i) => [
        {
          ...p,
          aL: i < 2 ? [26, 68 + 5 * i, -14] : p.aL,
          aR: i > 3 && i < 6 ? [26, 68 + 5 * (i - 4), 14] : p.aR,
        },
        t,
      ]),
    tools: (T, j, ms) => {
      const odd = ms % TOSS >= TOSS / 2;
      const t = ms % (TOSS / 2);
      const [a, b] = both(j).map((q) => q.G);
      const path = (from, to, z, t0, t1, h) =>
        t < t0 ? from : t < t1 ? arc([34, 77, z], [34, 75, -z], share(t, t0, t1), h) : to;
      T.ball(odd ? path(b, a, -13, 120, 690, 15) : path(a, b, 13, 120, 690, 15), 4.2);
      T.ball(odd ? path(a, b, 13, 430, 850, 6) : path(b, a, -13, 430, 850, 6), 4.2, 'iron2');
    },
  },
  'slow-jab': {
    body: 'guard',
    cam: [36, 7],
    timing: { lag: { aL: 110, tL: 110 } },
    move: (s) => [
      [s, 900, 350],
      [
        {
          ...s,
          p: [3.5, 73.2, 0],
          r: [3, 37, -1, 0],
          sp: [7, 0, 5],
          hd: [-6, 0, -34],
          aL: [62, 119, -4],
          tL: [-70],
        },
        1000,
        150,
      ],
    ],
  },
  'jab-cross': {
    body: 'guard',
    cam: [36, 7],
    move: (s) => [
      [s, 310, 750],
      [{ ...s, ...JAB }, 250, 30],
      [{ ...s, ...JAB_BACK }, 270],
      [{ ...s, ...CROSS }, 300, 40],
      [{ ...s, ...CROSS_BACK }, 330],
    ],
  },
  'light-bag': {
    body: 'guard',
    cam: [32, 8],
    move: (s) => [
      [s, 310, 500],
      [{ ...s, ...JAB }, 250, 20],
      [{ ...s, ...JAB_BACK, p: [3, 73, 0], aL: [32, 120, -5] }, 300],
      [{ ...s, p: [-1, 73.6, 1] }, 420, 200],
      [{ ...s, ...JAB }, 250, 20],
      [{ ...s, ...JAB_BACK }, 270],
      [{ ...s, ...CROSS }, 300, 30],
      [{ ...s, ...CROSS_BACK }, 360],
    ],
    tools: (T, j, ms) => {
      for (const { G, W, hand } of both(j)) {
        T.egg(G, [5.6, 7, 6.3], 'iron2', { f: hand.n, u: hand.d, s: hand.t });
        T.rod(
          W.map((v, i) => v - hand.d[i] * 2.5),
          W.map((v, i) => v + hand.d[i] * 2),
          3.7,
          'iron2',
          16,
        );
      }
      const push = max(0, max(j.arm.R.G[0], j.arm.L.G[0]) - 64) * 0.7 + 0.9 * sin(ms / 420);
      const at = (d) => [90 + push * (d / 60), 178 - d, -2];
      T.rope([at(0), at(28)], 1);
      T.rod(at(28), at(116), 13, 'prop2', 26);
      T.rod(at(42), at(46), 13.3, 'prop', 26);
    },
  },

  // ---------- stretches ----------
  'seated-turn': {
    body: 'sit',
    cam: [58, 10],
    grip: { shape: 'relax', roll: -65 },
    timing: { lag: { sp: 90, hd: 190 } },
    move: (sit) => {
      const s = (d) => ({
        ...sit,
        r: [-1, d * 5, 0, 0],
        sp: [1, 0, d * 34],
        hd: [0, 0, d * 20],
        e: undefined,
        cR: [15, -30, -3],
        cL: [18, -26, -3],
        ep: [-0.1, -0.7, 0.9],
      });
      return [
        [s(0), 1400, 100],
        [s(1), 1500, 500],
        [s(0), 1400, 100],
        [s(-1), 1500, 500],
      ];
    },
  },
  'knee-hug': {
    body: 'lie',
    cam: [30, 17],
    grip: { shape: 'cup', hand: [0.35, 0.35, -0.9], thumb: [0, 1, 0] },
    move: (lie) => {
      const s = { ...lie, l: undefined, lL: [38, 0, -9, 0, 6], a: undefined, ep: [-1, -1, 0] };
      return hold(
        { ...s, hR: [64, 3, 0, 112, -26], aR: [-6, 22, 21], aL: [-6, 22, -19] },
        { hR: [112, 5, 0, 112, -28], aR: [0, 31, 18], aL: [0, 30, 0] },
        { hR: [117, 5, 0, 114, -28], aR: [-3, 32, 18], aL: [-3, 31, 0] },
      );
    },
  },
  'butterfly-sit': {
    body: 'sit',
    cam: [58, 15],
    grip: { shape: 'cup', hand: [0.7, -0.6, -0.2], thumb: [0.3, 0.3, -1] },
    timing: { calm: 0.4 },
    move: (sit) => {
      const s = {
        ...sit,
        p: [0, 16, 0],
        r: [2, 0, 0, 0],
        l: undefined,
        g: [27, 6, 5, 4, 30],
        e: undefined,
        a: [22, 16, 9],
        ep: [-0.2, -0.5, 0.9],
      };
      return [
        [{ ...s, pk: [3.2, -3.2] }, 2100],
        [{ ...s, r: [4, 0, 0, 0], sp: [0, 0, 0], pk: [5.2, -5.2] }, 2100],
      ];
    },
    scene: (T) => T.box([-17, 0, -18], [14, 6, 18], 'prop2'),
  },
  'half-kneel-stretch': {
    body: 'kneel',
    cam: [30, 10],
    gripL: GRIP.side,
    move: (s) =>
      hold(
        {
          ...s,
          p: [0, 42.5, 1],
          lR: [-49, 0, 9, 72, 0],
          lL: [35, 0, -10, 0, 4],
          e: undefined,
          eR: [6, 8, 0, 22],
          aL: [10, 42, -31],
        },
        { p: [14, 40, 1], r: [-6, 0, 0, 0], sp: [4, 0, 0], aL: [24, 42, -31] },
        { p: [15.5, 39.6, 1] },
      ),
    scene: (T) => {
      T.box([-60, 0, -40], [66, 140, -37], 'wall');
      wallRail(T, 42, -44, 58);
      T.box([-14, -1, 0], [14, 1.2, 19], 'iron2');
    },
  },
  'supported-squat': {
    body: 'stand',
    cam: [34, 9],
    grip: { shape: 'flat', hand: [1, 0.15, 0], thumb: [0, 1, 0] },
    move: (s) =>
      hold(
        { ...s, l: [0, 0, 12, 0, 20], e: undefined, a: [32, 88, 6.5] },
        { p: [-17, 39, 0], r: [22, 0, 0, 0], sp: [2, 0, 0], hd: [-12, 0, 0] },
        { p: [-17.5, 37.6, 0] },
      ),
    scene: (T) => T.box([36, 0, -4], [44, 166, 4], 'prop2'),
  },
};

/** The picture frame of each exercise, measured once: [across, up, height]. */
export const FRAMES = {
  'pelvic-tilt': [-7.8, 36.8, 112],
  pendulum: [14.9, 56.7, 133.7],
  'knee-rolls': [-14.4, 27.6, 115.7],
  'table-slide': [27.1, 56.5, 141.2],
  bridge: [-8.2, 36.8, 112],
  'forearm-rotation': [-11.8, 55.8, 143.6],
  'wall-slide': [12, 77.6, 178],
  'stick-hinge': [6.2, 72.4, 168.6],
  'light-hinge': [6.8, 72.4, 168.6],
  'blade-squeeze': [5.9, 58.5, 138.9],
  'band-row': [29.3, 58.2, 140.2],
  pulldown: [10.9, 81.1, 184.5],
  'dead-hang': [1, 90.8, 203.8],
  'assisted-pullup': [-5.3, 94.1, 212.3],
  'lowering-pullup': [0, 94.1, 212.2],
  'bar-pullup': [0, 94.1, 212.4],
  'tree-pullup': [-0.5, 94.1, 212.4],
  'elbow-bend': [15.4, 57.8, 140.6],
  'wall-pushup': [-1.7, 70.4, 166.4],
  'table-pushup': [52.1, 53.5, 142.7],
  'floor-pushup': [69.7, 30.1, 115.1],
  'dumbbell-floor-press': [-7, 33.3, 112],
  'bench-press': [-15.6, 58.7, 149.4],
  'heel-slide': [-0.4, 36.6, 112],
  'sit-to-stand': [8, 72, 168.5],
  'step-up': [21.9, 77.7, 185.2],
  'leg-press': [18.3, 48.9, 133.8],
  'goblet-squat': [2.2, 72.5, 168.4],
  'romanian-deadlift': [7, 72.4, 168.6],
  deadlift: [11.1, 72.4, 168.9],
  'side-knee-hold': [-14.5, 27.6, 115.6],
  'side-leg-hold': [7.2, 73.8, 168.2],
  'leg-extension': [24, 61.9, 147.9],
  'leg-curl': [24, 61.9, 147.9],
  'cable-pushdown': [10.3, 78.6, 179.7],
  'face-pull': [25.1, 72.9, 168.9],
  'barbell-curl': [20.7, 72.9, 168.7],
  'wrist-curl': [21.5, 49.4, 127.4],
  'lateral-raise': [3.9, 57.3, 142],
  'hip-thrust': [-6.7, 36, 112],
  'calf-raise': [11, 82.2, 187.5],
  'cable-crunch': [-5.3, 77.4, 178.1],
  'barbell-shrug': [6.4, 73.5, 168.2],
  'barbell-row': [13, 57.7, 135.4],
  'incline-bench': [-9.3, 68.6, 165.5],
  'shoulder-press': [6.6, 90.8, 203.5],
  'side-step': [-6.5, 71.5, 163.5],
  'one-leg-stand': [9.2, 73.7, 169.7],
  'heel-toe-walk': [-2.7, 70.9, 169.4],
  'stance-step': [13.3, 67.1, 162.2],
  'pivot-step': [0, 67.4, 161.1],
  'footwork-round': [5, 65.2, 164.2],
  skipping: [9.6, 81.8, 186],
  'hand-to-hand': [7.9, 55.9, 143],
  'drop-catch': [10.2, 54.5, 139.2],
  'wall-toss': [20.4, 70.5, 164.8],
  'two-ball': [7.9, 55.9, 143],
  'slow-jab': [19.7, 70.8, 164],
  'jab-cross': [21.8, 70.6, 164.3],
  'light-bag': [38.3, 82, 187.9],
  'seated-turn': [7.5, 56.7, 142.6],
  'knee-hug': [-6.9, 37.8, 112],
  'butterfly-sit': [8.9, 37.7, 112.3],
  'half-kneel-stretch': [5.8, 54.3, 135.5],
  'supported-squat': [6.1, 72.4, 168.5],
};
