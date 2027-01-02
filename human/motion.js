/** Timing: turns a few key poses, or a list of steps, into smooth, living movement. */
const { sin, cos, max, min, abs, PI } = Math;
const RAD = PI / 180;
const smooth = (u) => {
  const k = min(1, max(0, u));
  return k * k * k * (k * (6 * k - 15) + 10);
};
const ARMS = ['a', 'c', 'e'];
const LEGS = ['l', 'g', 'h'];
const SIZE = { l: 6, g: 5, h: 5 };

/** Fills in both sides from the short names, so every number can flow. */
export function full(p) {
  const o = Object.fromEntries(Object.entries(p).filter(([, v]) => v));
  for (const group of [ARMS, LEGS])
    for (const k of group) {
      if (p[k]) {
        const room = k === 'a' || k === 'l' || k === 'g';
        for (const [n, s] of [
          ['R', 1],
          ['L', -1],
        ])
          if (!group.some((q) => p[q + n]))
            o[k + n] = room ? p[k].map((v, i) => (i === 2 ? v * s : v)) : p[k];
        delete o[k];
      }
      if (SIZE[k])
        for (const q of [`${k}R`, `${k}L`]) if (o[q]) o[q] = [...o[q], 0, 0, 0].slice(0, SIZE[k]);
    }
  return o;
}

/** One smooth curve through all the keys. It slows only where the move really turns or rests. */
function curve(ts, vs, T) {
  const n = ts.length;
  const gap = ts.map((t, i) => (i + 1 < n ? ts[i + 1] : ts[0] + T) - t);
  const rise = vs.map((v, i) => (vs[(i + 1) % n] - v) / gap[i]);
  const slope = vs.map((_, i) => {
    const q = (i - 1 + n) % n;
    const [a, b] = [rise[q], rise[i]];
    if (a * b <= 0) return 0;
    const [w1, w2] = [2 * gap[i] + gap[q], gap[i] + 2 * gap[q]];
    return (w1 + w2) / (w1 / a + w2 / b);
  });
  return (ms) => {
    let t = ((ms % T) + T) % T;
    if (t < ts[0]) t += T;
    let i = n - 1;
    while (i > 0 && ts[i] > t) i--;
    const h = gap[i];
    const u = (t - ts[i]) / h;
    const k = (i + 1) % n;
    return (
      vs[i] * (1 + 2 * u) * (1 - u) ** 2 +
      h * slope[i] * u * (1 - u) ** 2 +
      vs[k] * u * u * (3 - 2 * u) +
      h * slope[k] * u * u * (u - 1)
    );
  };
}

// The hips start a move; the back, the arms and the head follow a moment later.
const LAG = { sp: 60, sh: -60, hd: 130, eR: 70, eL: 85, cR: 40, cL: 55 };
const REST = { ep: [-0.55, -0.7, 0.45], sh: [0, 0], pk: [0, 0], w: [0], tR: [0], tL: [0] };

/** Keys: [pose, ms to the next key, ms of rest at this one]. calm is how much they sway, 0 to 1. */
export function keys(list, { calm = 1, lag } = {}) {
  const T = list.reduce((s, k) => s + k[1] + (k[2] || 0), 0);
  const ts = [];
  const ps = [];
  let t = 0;
  for (const [pose, go, rest = 0] of list) {
    const p = full(pose);
    ts.push(t);
    ps.push(p);
    if (rest) {
      t += rest;
      ts.push(t);
      ps.push(p);
    }
    t += go;
  }
  const late = { ...LAG, ...lag };
  const run = [...new Set(ps.flatMap(Object.keys))].map((k) => {
    const all = ps.map((p) => p[k] || REST[k]);
    if (all.includes(undefined)) throw new Error(`${k} is missing in a key`);
    // A number that never changes needs no curve.
    return [
      k,
      late[k] || 0,
      all[0].map((v, i) =>
        all.every((q) => q[i] === v)
          ? () => v
          : curve(
              ts,
              all.map((q) => q[i]),
              T,
            ),
      ),
    ];
  });
  return {
    time: T,
    at: (ms) =>
      alive(
        Object.fromEntries(run.map(([k, wait, fs]) => [k, fs.map((f) => f(ms - wait))])),
        ms,
        calm,
      ),
  };
}

/** Breath, tiny balance shifts and a head that is never quite still. */
export function alive(o, ms, k) {
  const s = (period, off = 0) => sin((ms / period) * 2 * PI + off);
  const b = s(4020);
  o.p = [
    o.p[0] + k * (0.5 * s(5300) + 0.25 * s(2900, 1)),
    o.p[1] + k * 0.12 * b,
    o.p[2] + k * (0.55 * s(6700, 2) + 0.2 * s(3700)),
  ];
  o.sp = [o.sp[0] - 0.9 * b, o.sp[1] + k * 0.5 * s(7300, 1), o.sp[2] + k * 0.6 * s(8900)];
  o.hd = [
    o.hd[0] + 0.8 * b + 0.7 * s(6100, 1),
    o.hd[1] + 0.8 * s(9700),
    o.hd[2] + 1.3 * s(11300, 2),
  ];
  o.sh = [(o.sh?.[0] || 0) + 0.45 * b, o.sh?.[1] || 0];
  return o;
}

/**
 * Real steps. list: [start, end, foot, x, z, yaw], times in ms. Each foot peels off, swings and lands; the hips
 * move over the foot that stays, before the other one lifts.
 */
export function steps(T, list, o) {
  const feet = { R: list.filter((s) => s[2] === 'R'), L: list.filter((s) => s[2] === 'L') };
  const [dx, dz] = o.travel || [0, 0];
  const foot = (n, ms) => {
    const c = Math.floor(ms / T);
    const t = ms - c * T;
    const mine = feet[n];
    const spot = (q, back) => [q[3] - back * dx, q[4] - back * dz, q[5]];
    let i = mine.length - 1;
    while (i >= 0 && mine[i][0] > t) i--;
    const now = i < 0 ? spot(mine.at(-1), 1) : spot(mine[i], 0);
    const old = i < 0 ? now : i ? spot(mine[i - 1], 0) : spot(mine.at(-1), 1);
    const u = i < 0 ? 1 : min(1, (t - mine[i][0]) / (mine[i][1] - mine[i][0]));
    const s = smooth(u);
    const v = old.map((a, k) => a + (now[k] - a) * s);
    const air = u < 1;
    const peel = air
      ? (o.peel ?? 26) * sin(PI * min(1, u * 1.45)) -
        (o.land ?? 8) * sin(PI * max(0, (u - 0.55) / 0.45))
      : 0;
    return {
      x: v[0] + c * dx,
      z: v[1] + c * dz,
      yaw: v[2],
      y: air ? (o.lift ?? 5) * sin(PI * u ** 0.85) ** 1.3 : 0,
      pitch: (o.heel?.[n] || 0) + peel,
      w: air ? 1 - 0.8 * sin(PI * u) ** 0.6 : 1,
    };
  };
  const load = (ms) => {
    const [a, b] = [foot('R', ms), foot('L', ms)];
    const s = a.w + b.w;
    return [
      (a.x * a.w + b.x * b.w) / s,
      (a.z * a.w + b.z * b.w) / s,
      (a.yaw + b.yaw) / 2,
      max(abs(a.x - b.x), abs(a.z - b.z)),
    ];
  };
  const mid = (ms) => {
    const sum = [0, 0, 0, 0];
    let k = 0;
    for (let i = -5; i <= 5; i++) {
      const w = 1 + cos((i / 6) * PI);
      k += w;
      load(ms + i * (o.blend ?? 42)).forEach((v, q) => {
        sum[q] += v * w;
      });
    }
    return sum.map((v) => v / k);
  };
  return {
    time: T,
    at: (ms) => {
      const [R, L] = [foot('R', ms), foot('L', ms)];
      const m = mid(ms);
      const [next, was] = [mid(ms + 70), mid(ms - 70)];
      const [vx, vz] = [(next[0] - was[0]) / 0.14, (next[1] - was[1]) / 0.14];
      const a = m[2] * RAD;
      const drift = ms / T;
      const ahead = (vx * cos(a) + vz * sin(a)) / 60;
      const aside = (vz * cos(a) - vx * sin(a)) / 60;
      const put = (v, yaw) => [v.x - drift * dx, v.y, v.z - drift * dz, v.pitch, yaw, 0];
      const base = o.pose(ms);
      const turnBy = m[2] + (o.yaw || 0);
      const tipBy = (L.w - R.w) * (o.drop ?? 2.2);
      const y =
        (o.high ?? 76.5) - m[3] ** 2 / 190 - (o.soft || 0) + ((o.bob ?? 0.7) * (R.y + L.y)) / 5;
      const q = full({
        ...base,
        p: [m[0] - drift * dx, y, m[1] - drift * dz],
        r: [(o.lean || 0) + ahead * 2.2, turnBy, tipBy + aside * 1.6, 0],
      });
      q.sp = [
        base.sp[0] - ahead,
        base.sp[1] - tipBy * 1.1 - aside,
        base.sp[2] + mid(ms - 110)[2] - m[2],
      ];
      q.hd = [
        base.hd[0],
        base.hd[1],
        base.hd[2] - (o.gaze === undefined ? 0 : turnBy + q.sp[2] - o.gaze),
      ];
      q.lR = put(R, R.yaw);
      q.lL = put(L, -L.yaw);
      return alive(q, ms, 0.5);
    },
  };
}

/** There and back. */
export const rep = (a, b, there = 1300, back = 1700, rest = 260, top = 260) => [
  [a, there, rest],
  [{ ...a, ...b }, back, top],
];
/** Get there, stay and breathe, come back. */
export const hold = (a, b, more = {}, stay = 4200) => {
  const c = { ...a, ...b };
  return [
    [a, 1300, 500],
    [c, stay / 2, 0],
    [{ ...c, ...more }, stay / 2, 0],
    [c, 1300, 0],
  ];
};
