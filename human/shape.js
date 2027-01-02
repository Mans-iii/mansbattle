/** The body's surface: soft tubes over the skeleton, with hands and feet that are modelled once and then only placed. */
import { add, sub, dot, cross, mul, unit, mix, flat, turn, LEN } from './skeleton.js';

const { sin, cos, max, min, abs, sign, PI } = Math;
const RAD = PI / 180;

// ---------- the painted sheet: where each part finds its colour ----------
export const SHEET = {
  w: 1024,
  h: 512,
  cells: { leg: [0, 0, 256, 440], arm: [256, 0, 256, 440], trunk: [512, 0, 512, 440] },
  flat: ['skin', 'glute', 'prop', 'prop2', 'iron', 'iron2', 'leaf', 'wall', 'nail'],
};
const swatch = (name) => [(SHEET.flat.indexOf(name) * 64 + 32) / SHEET.w, 480 / SHEET.h];
const cell = (part) => {
  const [x, y, w, h] = SHEET.cells[part];
  return (u, v) => [(x + 1 + u * (w - 2)) / SHEET.w, (y + 1 + v * (h - 2)) / SHEET.h];
};

// ---------- mesh ----------
const ROUND = {};
/** Points around a ring; box under 1 makes it squarer. */
const around = (N, box) =>
  (ROUND[`${N},${box}`] ||= Array.from({ length: N + 1 }, (_, i) => {
    const e = (k) => sign(k) * abs(k) ** box;
    return [e(cos((i / N) * 2 * PI)), e(sin((i / N) * 2 * PI))];
  }));

export class Mesh {
  constructor(points, corners) {
    this.geo = new Float32Array(points * 6); // place and direction
    this.uv = new Float32Array(points * 2);
    this.idx = new Uint16Array(corners);
    this.n = 0; // points used
    this.c = 0; // corners used
    this.built = false; // once built, only the places change
  }

  clear() {
    this.n = 0;
    this.c = 0;
  }

  point(p, n, uv) {
    this.geo.set([p[0], p[1], p[2], n[0], n[1], n[2]], this.n * 6);
    if (!this.built) this.uv.set(uv, this.n * 2);
    return this.n++;
  }

  faces(list) {
    if (!this.built) this.idx.set(list, this.c);
    this.c += list.length;
  }

  /** rings: [centre, front, side, front width, back width, side width, along]. */
  tube(rings, uvAt, N = 22, box = 1) {
    const { geo } = this;
    const base = this.n;
    const M = rings.length;
    const dirs = around(N, box);
    let q = base * 6;
    for (const [c, f, s, a, b, w] of rings)
      for (const [x, y] of dirs) {
        const k = x * (x > 0 ? a : b);
        const z = y * w;
        geo[q] = c[0] + f[0] * k + s[0] * z;
        geo[q + 1] = c[1] + f[1] * k + s[1] * z;
        geo[q + 2] = c[2] + f[2] * k + s[2] * z;
        q += 6;
      }
    const row = (N + 1) * 6;
    for (let r = 0; r < M; r++) {
      const c = rings[r][0];
      const start = base * 6 + r * row;
      const up = r < M - 1 ? row : 0;
      const down = r ? row : 0;
      for (let i = 0; i <= N; i++) {
        const o = start + i * 6;
        const e = start + ((i + 1) % N) * 6;
        const g = start + ((i - 1 + N) % N) * 6;
        const [ax, ay, az] = [geo[e] - geo[g], geo[e + 1] - geo[g + 1], geo[e + 2] - geo[g + 2]];
        const [bx, by, bz] = [
          geo[o + up] - geo[o - down],
          geo[o + up + 1] - geo[o - down + 1],
          geo[o + up + 2] - geo[o - down + 2],
        ];
        let [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        let l = Math.sqrt(x * x + y * y + z * z) || 1;
        if (x * (geo[o] - c[0]) + y * (geo[o + 1] - c[1]) + z * (geo[o + 2] - c[2]) < 0) l = -l;
        geo[o + 3] = x / l;
        geo[o + 4] = y / l;
        geo[o + 5] = z / l;
      }
    }
    if (!this.built) {
      let u = base * 2;
      let k = this.c;
      for (const ring of rings)
        for (let i = 0; i <= N; i++) {
          const [a, b] = uvAt(i / N, ring[6]);
          this.uv[u++] = a;
          this.uv[u++] = b;
        }
      for (let r = 0; r < M - 1; r++)
        for (let i = 0; i < N; i++) {
          const a = base + r * (N + 1) + i;
          const b = a + N + 1;
          for (const v of [a, b, a + 1, a + 1, b, b + 1]) this.idx[k++] = v;
        }
    }
    this.n += M * (N + 1);
    this.c += (M - 1) * N * 6;
  }

  /** An egg shape. r is one size or [front, up, side]. */
  egg(c, r, name, F = { f: [1, 0, 0], u: [0, 1, 0], s: [0, 0, 1] }, N = 16, rows = 10) {
    const uv = swatch(name);
    const [a, b, w] = Array.isArray(r) ? r : [r, r, r];
    this.tube(
      Array.from({ length: rows + 1 }, (_, i) => {
        const t = -PI / 2 + (i / rows) * PI;
        const k = max(0.02, cos(t));
        return [add(c, F.u, sin(t) * b), F.f, F.s, k * a, k * a, k * w, 0];
      }),
      () => uv,
      N,
    );
  }

  /** Places a finished part: o is where it sits, a b c are its own three directions in the room. */
  place(part, o, a, b, c) {
    const { geo } = this;
    const from = part.geo;
    const base = this.n;
    for (let i = 0, q = base * 6; i < part.n * 6; i += 6, q += 6) {
      const [x, y, z, u, v, w] = [
        from[i],
        from[i + 1],
        from[i + 2],
        from[i + 3],
        from[i + 4],
        from[i + 5],
      ];
      for (let k = 0; k < 3; k++) {
        geo[q + k] = o[k] + a[k] * x + b[k] * y + c[k] * z;
        geo[q + 3 + k] = a[k] * u + b[k] * v + c[k] * w;
      }
    }
    if (!this.built) {
      this.uv.set(part.uv.subarray(0, part.n * 2), base * 2);
      for (let i = 0; i < part.c; i++) this.idx[this.c + i] = part.idx[i] + base;
    }
    this.n += part.n;
    this.c += part.c;
  }
}

/** Things to train with and to stand on. */
export class Things extends Mesh {
  /** A box from corner to corner; lean turns it about its middle. */
  box(lo, hi, name = 'prop', lean = 0) {
    const c = mix(lo, hi, 0.5);
    const h = mul(sub(hi, lo), 0.5);
    const uv = swatch(name);
    const [u, f] = turn([0, 1, 0], [1, 0, 0], lean);
    const ax = [f, u, [0, 0, 1]];
    for (let i = 0; i < 3; i++)
      for (const s of [1, -1]) {
        const [a, b] = [(i + 1) % 3, (i + 2) % 3];
        const o = add(c, ax[i], s * h[i]);
        const n = name === 'wall' ? [0, 0, 0] : mul(ax[i], s); // no direction means no shading
        const q = [
          [1, 1],
          [1, -1],
          [-1, -1],
          [-1, 1],
        ].map(([x, y]) => this.point(add(add(o, ax[a], x * h[a]), ax[b], y * h[b]), n, uv));
        this.faces([q[0], q[1], q[2], q[0], q[2], q[3]]);
      }
  }

  rod(a, b, r, name = 'iron', N = 14) {
    const d = unit(sub(b, a));
    const f = flat(abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d);
    const s = cross(d, f);
    const uv = swatch(name);
    this.tube(
      [
        [a, 0.01],
        [a, r],
        [add(a, d, 0.05), r],
        [add(b, d, -0.05), r],
        [b, r],
        [b, 0.01],
      ].map(([c, w]) => [c, f, s, w, w, w, 0]),
      () => uv,
      N,
    );
  }

  ball(c, r, name = 'iron') {
    this.egg(c, r, name);
  }

  rope(points, r = 0.7) {
    for (let i = 1; i < points.length; i++) this.rod(points[i - 1], points[i], r, 'iron2', 6);
  }

  bar(c, half = 46, plate = 13, name = 'iron') {
    const at = (k) => [c[0], c[1], c[2] + k];
    this.rod(at(-half), at(half), 1.1);
    for (const s of [-1, 1]) {
      this.rod(at(s * (half - 8)), at(s * (half - 4)), plate, name, 26);
      this.rod(at(s * (half - 4)), at(s * (half - 1.5)), plate * 0.6, 'iron2', 22);
    }
  }

  dumbbell(c, axis, half = 8) {
    const d = unit(axis);
    this.rod(add(c, d, -half), add(c, d, half), 1.1, 'iron2');
    for (const s of [-1, 1])
      this.rod(add(c, d, s * (half - 4)), add(c, d, s * (half + 1)), 4.6, 'iron', 16);
  }
}

// ---------- hands. Own space: x along the fingers, y toward the thumb, z out of the palm; the wrist is at 0 ----------
/** [half width, half thickness, shift to the thumb] along the palm. */
const PALM = [
  [-1.4, 2.7, 2.1, 0],
  [0.6, 2.8, 1.95, 0],
  [2.4, 3.35, 1.8, 0.1],
  [4.6, 3.75, 1.6, 0.05],
  [6.4, 3.8, 1.35, 0],
  [7.5, 3.5, 1.05, 0],
  [8.2, 2.7, 0.6, 0.1],
  [8.4, 1.6, 0.15, 0.1],
];
/** Index, middle, ring, little: the knuckle, three bones, half width, how far it fans out. */
const FINGERS = [
  { at: [7.3, 2.75, -0.15], bones: [3.2, 1.9, 1.5], r: 0.93, fan: 5 },
  { at: [7.8, 0.92, -0.25], bones: [3.6, 2.2, 1.6], r: 0.96, fan: 1.5 },
  { at: [7.4, -0.9, -0.2], bones: [3.3, 2.05, 1.6], r: 0.91, fan: -2.5 },
  { at: [6.6, -2.6, -0.05], bones: [2.5, 1.45, 1.4], r: 0.8, fan: -8 },
];
/** For each way to hold: the bend of the three finger joints, how much more each next finger bends, the fan, the thumb's joints. */
const HANDS = {
  relax: {
    bend: [17, 24, 14],
    more: 5,
    fan: 1,
    thumb: [
      [1, 1.9, 0.7],
      [4.1, 3.9, 1.5],
      [6.5, 4.7, 2.1],
      [8.5, 4.9, 2.6],
    ],
  },
  flat: {
    bend: [3, 4, 2],
    more: 0,
    fan: 1.7,
    thumb: [
      [1, 1.9, 0.4],
      [3.6, 4.5, 0.4],
      [5.5, 6.3, 0.4],
      [7, 7.6, 0.4],
    ],
  },
  bar: {
    bend: [48, 76, 62],
    more: 3,
    fan: 0.3,
    thumb: [
      [1, 1.9, 0.9],
      [3.8, 3.7, 2.2],
      [4.7, 3.2, 4.6],
      [6.6, 2.1, 5.5],
    ],
  },
  fist: {
    bend: [78, 100, 68],
    more: 2,
    fan: 0,
    thumb: [
      [1, 1.9, 0.9],
      [4.1, 3.7, 2],
      [6, 3.1, 4.1],
      [7.5, 1.1, 4.7],
    ],
  },
  cup: {
    bend: [16, 30, 24],
    more: 1,
    fan: 2.6,
    thumb: [
      [1, 1.9, 0.9],
      [3.5, 4.4, 2.2],
      [5.3, 5.5, 4.1],
      [6.8, 5.3, 6],
    ],
  },
};

/** A finger or toe through its joints: rounded where it bends, with a soft tip and a nail. sizes: the half width at each joint. */
function digit(m, P, sizes, back, nail) {
  const rings = [];
  const end = P.length - 1;
  const dir = P.slice(1).map((p, i) => unit(sub(p, P[i])));
  const ring = (c, d, r) => {
    const f = flat(back, d);
    rings.push([c, f, cross(d, f), r, r, r, 0]);
  };
  ring(P[0], dir[0], sizes[0]);
  for (let i = 1; i < end; i++) {
    const w = sizes[i] * 0.85;
    const [A, B] = [add(P[i], dir[i - 1], -w), add(P[i], dir[i], w)];
    for (const u of [0, 0.5, 1])
      ring(
        add(add(mul(A, (1 - u) ** 2), P[i], 2 * u * (1 - u)), B, u * u),
        unit(mix(dir[i - 1], dir[i], u)),
        sizes[i] * (u === 0.5 ? 1.04 : 0.97),
      );
  }
  const r = sizes[end];
  const d = dir[end - 1];
  for (const a of [0, 35, 62, 85])
    ring(add(P[end], d, r * (sin(a * RAD) - 1)), d, r * max(0.05, cos(a * RAD)));
  const uv = swatch('skin');
  m.tube(rings, () => uv, 8);
  const f = flat(back, d);
  m.egg(
    add(add(P[end], d, -r * 0.95), f, r * 0.76),
    [r * 0.34, r * nail, r * 0.68],
    'nail',
    { f, u: d, s: cross(d, f) },
    8,
    4,
  );
}

const chain = (at, way, bones, bends, fan) => {
  // bends turn it toward z, fan toward y
  const points = [at];
  let a = 0;
  bones.forEach((l, i) => {
    a += bends[i] * RAD;
    points.push(
      add(points[i], [cos(a) * cos(fan * RAD) * way, cos(a) * sin(fan * RAD), sin(a)], l),
    );
  });
  return points;
};

function makeHand({ bend, more, fan, thumb }) {
  const m = new Mesh(1300, 7000);
  const uv = swatch('skin');
  m.tube(
    spread(PALM, 2).map(([x, w, t, y]) => [[x, y, 0], [0, 0, 1], [0, 1, 0], t, t, w, 0]),
    () => uv,
    18,
    0.8,
  );
  m.egg([0, 0, 0], [2.05, 2.1, 2.72], 'skin', { f: [0, 0, 1], u: [1, 0, 0], s: [0, 1, 0] }, 16, 8); // the wrist, so it can bend without a gap
  FINGERS.forEach((q, i) =>
    digit(
      m,
      chain(
        q.at,
        1,
        q.bones,
        bend.map((b) => b + more * i * (b > 5 ? 1 : 0)),
        q.fan * fan,
      ),
      [q.r * 1.04, q.r, q.r * 0.9, q.r * 0.8],
      [0, 0, -1],
      0.75,
    ),
  );
  const across = unit(sub(thumb[3], thumb[2]));
  digit(m, thumb, [1.75, 1.3, 1.08, 0.95], flat([-0.35, 0.7, 0.3], across), 0.85);
  return m;
}

// ---------- feet. Own space: x forward, y toward the big toe, z up from the sole; the ankle is above 0 ----------
/** [middle height, up, down, half width, shift to the big toe] along the foot. */
const FOOT = [
  [-5.5, 2.6, 0.3, 0.3, 0.3, 0],
  [-5, 2.7, 1.9, 2, 1.7, 0],
  [-3.4, 3.2, 3.3, 3.1, 2.7, 0],
  [-0.8, 3.8, 4, 3.6, 3, 0.05],
  [2, 3.9, 3.8, 3.1, 3, 0.15],
  [5, 3.3, 2.9, 2.5, 3.4, 0.25],
  [8, 2.5, 2.1, 2.3, 4, 0.2],
  [10.3, 1.9, 1.7, 1.8, 4.35, 0],
  [11.4, 1.6, 1.3, 1.5, 4, -0.1],
  [12, 1.5, 0.3, 0.4, 3, -0.1],
];
/** Big toe first: the knuckle, bones, half width, fan. */
const TOES = [
  { at: [10.1, 2.75], bones: [3.5, 2.7], r: 1.42, fan: -4 },
  { at: [10.9, 0.62], bones: [3, 1.7, 1.3], r: 0.92, fan: -1 },
  { at: [10.6, -0.95], bones: [2.7, 1.5, 1.2], r: 0.87, fan: 1 },
  { at: [10, -2.35], bones: [2.4, 1.3, 1.1], r: 0.82, fan: 3 },
  { at: [9.2, -3.55], bones: [2, 1.1, 1], r: 0.8, fan: 5 },
];
function makeFoot() {
  const m = new Mesh(900, 4800);
  const uv = swatch('skin');
  m.tube(
    spread(FOOT, 2).map(([x, z, up, down, w, y]) => [
      [x, y, z],
      [0, 0, 1],
      [0, 1, 0],
      up,
      down,
      w,
      0,
    ]),
    () => uv,
    18,
    0.9,
  );
  for (const [y, z] of [
    [1.6, 7.5],
    [-1.6, 6.7],
  ])
    m.egg([0, y, z], [2.1, 2.4, 1.55], 'skin', { f: [1, 0, 0], u: [0, 0, 1], s: [0, 1, 0] }, 14, 8);
  return m;
}
function makeToes() {
  const m = new Mesh(900, 4400);
  for (const { at, bones, r, fan } of TOES) {
    const bends = bones.length === 2 ? [-9, 7] : [-6, -20, 18]; // they rise a little, then press the floor
    const drop = chain([0, 0, 0], 1, bones, bends, 0).at(-1)[2];
    digit(
      m,
      chain([...at, r * 0.86 - drop], 1, bones, bends, fan),
      [
        r * 1.05,
        r,
        ...bones.slice(1).map((_, i) => r * (bones.length === 2 ? 0.92 : 0.94 - i * 0.04)),
      ],
      [0, 0, 1],
      0.6,
    );
  }
  return m;
}

const made = {};
const part = (name, make) => (made[name] ||= make());

// ---------- body: [place along, front, back, side] half widths ----------
const THIGH = [
  [-0.12, 5, 5, 5],
  [0, 9, 9, 8.6],
  [0.16, 9.9, 9.6, 9.2],
  [0.42, 9.4, 8.6, 8.4],
  [0.72, 7.6, 6.7, 6.9],
  [0.9, 6.4, 5.7, 6],
];
const SHIN = [
  [0.06, 5.9, 5.6, 5.8],
  [0.16, 5.2, 6.4, 5.7],
  [0.32, 4.6, 8, 6],
  [0.5, 4.2, 6.9, 5.3],
  [0.74, 3.5, 4.4, 3.9],
  [0.94, 3.2, 3.4, 2.9],
  [1.04, 2.6, 3, 2.5],
];
const UPPER = [
  [-0.3, 0.6, 0.6, 0.6],
  [-0.24, 4, 4, 4],
  [-0.08, 6.4, 6.4, 6.3],
  [0.1, 6.9, 6.7, 6.5],
  [0.3, 6, 6, 5.5],
  [0.52, 5.7, 5.7, 4.7],
  [0.78, 4.5, 4.7, 4.1],
  [0.92, 4, 4.3, 4.1],
];
const FORE = [
  [0.08, 4.2, 4.2, 4.3],
  [0.24, 4.6, 4.3, 4.7],
  [0.5, 3.9, 3.8, 4],
  [0.78, 3.1, 3.1, 2.8],
  [1, 2.75, 2.75, 2.15],
];
const TRUNK = [
  [-0.19, 1, 1, 1],
  [-0.16, 4.5, 4.5, 6],
  [-0.1, 7.4, 7.4, 10.4],
  [0, 8.8, 8.8, 13.2],
  [0.12, 8.7, 8.6, 13.4],
  [0.28, 8.1, 7.3, 11.9],
  [0.4, 8.1, 7.2, 11.6],
  [0.56, 9.3, 8.6, 13.2],
  [0.72, 10.8, 9.8, 15.2],
  [0.82, 10.4, 10, 15.4],
  [0.9, 8.3, 9.1, 13.8],
  [0.96, 6.3, 7.5, 10.2],
  [1.02, 5, 5.8, 6.8],
  [1.1, 4.4, 4.9, 5],
];
const HEAD = [
  [-10.8, 0.4, 0.2, 0.3, 4],
  [-10.2, 3.6, 1.6, 2.6, 4],
  [-7.5, 5.8, 4.4, 5, 2],
  [-3.5, 7.3, 6.6, 6.4, 1],
  [1, 7.9, 8.6, 7.1, 0.4],
  [5, 7.4, 8.7, 7, 0],
  [8.4, 5.4, 6.4, 5.2, -0.3],
  [10.4, 2.8, 3.2, 2.7, -0.4],
  [11, 0.3, 0.3, 0.3, -0.4],
];
const NECK = [
  [-3, 4.8, 5.6, 5.6],
  [2, 4.3, 5, 4.8],
  [7, 4.2, 4.9, 4.5],
  [13, 4.4, 5, 4.6],
];

/** Smooth in-between rows for a short table of sizes. */
function spread(rows, n) {
  const out = [];
  for (let i = 0; i < rows.length - 1; i++)
    for (let k = 0; k < n; k++) {
      const u = k / n;
      const q = [rows[max(0, i - 1)], rows[i], rows[i + 1], rows[min(rows.length - 1, i + 2)]];
      out.push(
        rows[i].map((_, c) => {
          const [a, b, d, e] = q.map((r) => r[c]);
          return c
            ? b + 0.5 * u * (d - a + u * (2 * a - 5 * b + 4 * d - e + u * (3 * (b - d) + e - a)))
            : b + (d - b) * u;
        }),
      );
    }
  out.push(rows.at(-1));
  return out;
}
const FINE = {
  thigh: spread(THIGH, 3),
  shin: spread(SHIN, 3),
  upper: spread(UPPER, 3),
  fore: spread(FORE, 3),
  trunk: spread(TRUNK, 3),
  head: spread(HEAD, 2),
};

/** One limb as one skin: the bend is rounded instead of folded. twist turns the lower end, as a forearm does. */
function limb(m, [a, b, c], side, k, upper, lower, uv, soft, twist = 0) {
  const [v1, v2] = [sub(b, a), sub(c, b)];
  const [d1, d2] = [unit(v1), unit(v2)];
  const [l1, l2] = [Math.hypot(...v1), Math.hypot(...v2)];
  const ring = ([t, front, back, wide], low) => {
    const s = low ? l1 + t * l2 : t * l1;
    const q = (s - l1) / soft;
    let at;
    let d;
    if (abs(q) < 1) {
      // near the joint the line is a smooth curve
      const u = (q + 1) / 2;
      at = add(
        add(mul(add(b, d1, -soft), (1 - u) ** 2), b, 2 * u * (1 - u)),
        add(b, d2, soft),
        u * u,
      );
      d = unit(mix(d1, d2, u));
    } else {
      at = low ? add(b, d2, s - l1) : add(a, d1, s);
      d = low ? d2 : d1;
    }
    let f = mul(unit(cross(d, side)), -k);
    let w = side;
    if (low && twist) {
      const e = min(1, max(0, (t - 0.15) / 0.8));
      [f, w] = turn(f, w, (twist / RAD) * e * e * (3 - 2 * e));
    }
    return [at, f, w, front, back, wide, 0.04 + (0.92 * ((low ? 1 + t : t) + 0.12)) / 2.16];
  };
  m.tube([...upper.map((r) => ring(r)), ...lower.map((r) => ring(r, true))], uv);
}

const UV = { leg: cell('leg'), arm: cell('arm'), trunk: cell('trunk') };
/** Draws the whole body for one skeleton. breath: -1 to 1. */
export function drawBody(m, j, hands, breath) {
  const { hips, chest, face, neck, head } = j;
  const skin = swatch('skin');
  m.clear();
  const spine = (t) => {
    // a smooth curve through the waist
    if (t < 0) return [add(j.p, hips.u, t * 47), hips];
    if (t > 1) return [add(neck, chest.u, (t - 1) * 47), chest];
    const k = min(1, max(0, (t - 0.12) / 0.62));
    const s = k * k * (3 - 2 * k);
    const u = unit(mix(hips.u, chest.u, s));
    const f = flat(mix(hips.f, chest.f, s), u);
    return [
      add(add(mul(j.p, (1 - t) ** 2), j.waist, 2 * t * (1 - t)), neck, t * t),
      { f, u, s: cross(f, u) },
    ];
  };
  m.tube(
    FINE.trunk.map(([t, a, b, w]) => {
      const [c, F] = spine(t);
      const k = breath * 0.022 * max(0, 1 - abs(t - 0.7) / 0.4);
      return [c, F.f, F.s, a * (1 + k), b, w * (1 + k / 2), 1 - (t + 0.19) / 1.29];
    }),
    UV.trunk,
    40,
    0.86,
  );
  const nu = unit(sub(head, neck));
  const nf = flat(chest.f, nu);
  m.tube(
    NECK.map(([d, a, b, w]) => [add(neck, nu, d), nf, cross(nf, nu), a, b, w, 0]),
    () => skin,
  );
  m.tube(
    FINE.head.map(([y, a, b, w, x]) => [
      add(add(head, face.u, y), face.f, x * 0.5),
      face.f,
      face.s,
      a,
      b,
      w,
      0,
    ]),
    () => skin,
    24,
  );
  for (const [n, k] of [
    ['R', 1],
    ['L', -1],
  ]) {
    const { U, K, A, front, foot } = j.leg[n];
    const line = unit(sub(A, U));
    limb(
      m,
      [U, K, A],
      mul(unit(cross(line, flat(front, line))), k),
      k,
      FINE.thigh,
      FINE.shin,
      UV.leg,
      7,
    );
    const thigh = unit(sub(K, U));
    const back = unit(add(mul(hips.f, -1), flat(front, thigh), -0.8)); // the bottom follows hip and thigh
    const up = flat(unit(add(hips.u, thigh, -0.8)), back);
    m.egg(
      add(add(U, back, 4.3), hips.s, -0.6 * k),
      [7.4, 9.4, 7.4],
      'glute',
      { f: back, u: up, s: cross(back, up) },
      20,
    );
    const sole = add(A, foot.u, -LEN.ankle);
    const { toe } = foot;
    m.place(part('foot', makeFoot), sole, foot.f, mul(foot.s, -k), foot.u);
    m.place(
      part('toes', makeToes),
      add(add(sole, foot.f, LEN.ball), toe.f, -LEN.ball),
      toe.f,
      mul(toe.s, -k),
      toe.u,
    ); // hinged at the ball
    const { S, E, W, plane, hand } = j.arm[n];
    limb(m, [S, E, W], mul(plane, k), k, FINE.upper, FINE.fore, UV.arm, 5, hand.twist);
    const { shape } = hands[n];
    m.place(
      part(shape, () => makeHand(HANDS[shape])),
      W,
      hand.d,
      hand.t,
      hand.n,
    );
  }
  m.built = true;
}
