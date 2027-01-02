/**
 * Joints. Turns a pose (a few numbers) into bones, hands and feet.
 * Space: x = the way they face, y = up from the floor, z = their right (the near side). 1 unit is about 1.2 cm.
 *
 * Pose:
 *   p  hips [x, y, z]            r  hips [lean forward, turn right, tip right, roll about the spine]
 *   sp upper body over hips [bend forward, tip right, turn right]     hd head over chest, same three
 *   sh shoulders [up, forward]   w  wrist bend toward the palm
 *   arms, one of:  a a point in the room [x, y, z] | c wrist from the neck [forward, up, out] | e [flex, out, rotate out, elbow]
 *   legs, one of:  l foot on a surface [x, sole height, z, heel up, toes out, roll] | g free ankle [x, y, z, foot pitch, toes out] | h [flex, out, rotate, knee, ankle]
 *   pk knees pushed to [right leg, left leg]     ep elbow direction [forward, up, out]     tR tL extra forearm turn, palm up
 * aR / aL and so on set one side; a sets both, mirrored.
 *
 * Grip (how a hand is held, for the whole exercise):
 *   shape  relax | flat | bar | fist | cup
 *   roll   forearm turn in degrees, palm up, from thumb-up; or
 *   thumb  where the thumb side points [forward, up, out], which keeps a hand still on a bar, a wall or the floor
 *   hand   where the fingers point [forward, up, out], when it is not along the forearm
 *   wrist  true when a means the wrist and not the middle of the bar
 */
const RAD = Math.PI / 180;
const { sin, cos, max, min, abs, hypot, sqrt } = Math;
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const unit = (a) => {
  const n = hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const mix = (a, b, u) => add(mul(a, 1 - u), b, u);
/** The part of v at right angles to n. */
export const flat = (v, n) => unit(add(v, n, -dot(v, n)));
/** Turns a toward b, and b away from a. */
export const turn = (a, b, deg) => {
  const c = cos(deg * RAD);
  const s = sin(deg * RAD);
  return [add(mul(a, c), b, s), add(mul(b, c), a, -s)];
};

export const LEN = {
  thigh: 36,
  shin: 36,
  arm: 25.5,
  fore: 23,
  low: 22,
  high: 25,
  hip: 8.2,
  shoulder: 16.4,
  ankle: 6.8,
  ball: 11,
};
/** The middle of what each hand shape holds: [along the hand, out from the palm]. */
const HOLD = { relax: [5, 0], flat: [5, 0], fist: [5.5, 1.4], bar: [6.8, 2.6], cup: [7, 5.8] };

/** A frame {f forward, u up, s right} leaned, tipped and turned about itself. */
function tilt({ f, u, s }, lean, tip, twist) {
  [u, f] = turn(u, f, lean);
  [u, s] = turn(u, s, tip);
  [f, s] = turn(f, s, twist);
  return { f, u, s };
}

/** Two bones from a toward b, bending toward pole. */
function reach(a, b, l1, l2, pole) {
  const v = sub(b, a);
  const far = l1 + l2;
  const e = unit(v);
  let d = hypot(...v);
  if (d > far * 0.96)
    d = min(far * 0.998, far * (0.96 + 0.038 * (1 - Math.exp(-(d / far - 0.96) / 0.038)))); // straightens softly, never snaps
  d = max(d, abs(l1 - l2) + 6);
  const x = (d * d + l1 * l1 - l2 * l2) / (2 * d);
  const out = flat(pole, e);
  return { mid: add(add(a, e, x), out, sqrt(max(0, l1 * l1 - x * x))), end: add(a, e, d), out };
}

/** The ankle, the foot and the toes of a foot on a surface. It rolls over the ball, or the heel; the toes stay down. */
export function footAt([x, y, z, heel = 0, yaw = 0, roll = 0], overBall) {
  const front = heel > 0 || overBall;
  const arm = front ? LEN.ball : -4;
  let f = [cos(yaw * RAD), 0, sin(yaw * RAD)];
  let u = [0, 1, 0];
  let s = [-f[2], 0, f[0]];
  const pivot = add([x, y, z], f, arm);
  [u, s] = turn(u, s, roll);
  const level = { f, u, s };
  [u, f] = turn(u, f, heel);
  const foot = { f, u, s };
  return { ...foot, ankle: add(add(pivot, f, -arm), u, LEN.ankle), toe: front ? level : foot };
}

/** Hand directions: d along the fingers, t toward the thumb, n out of the palm; twist is how far the forearm turned. */
function handOf(fore, front, k, grip, roll, bend) {
  const n0 = mul(cross(front, fore), k);
  const room = (v) => [v[0], v[1], v[2] * k];
  let d = grip.hand ? unit(add(room(grip.hand), fore, 0.12)) : fore;
  const t = grip.thumb
    ? flat(room(grip.thumb), d)
    : flat(add(mul(front, cos(roll * RAD)), n0, -sin(roll * RAD)), d);
  let n = mul(cross(t, d), k);
  if (bend) [d, n] = turn(d, n, bend);
  const seen = flat(t, fore);
  return { d, t, n, twist: Math.atan2(-dot(seen, n0), dot(seen, front)) };
}

function armOf(p, n, k, chest, neck, grip) {
  const out = mul(chest.s, k);
  const at = (o) => add(add(add(neck, chest.f, o[0]), chest.u, o[1]), out, o[2]);
  const [lift, fwd] = p.sh || [0, 0];
  const root = at([fwd, -5.4 + lift, LEN.shoulder - abs(fwd) * 0.25]);
  // Raising the arm lifts the collar bone with it.
  const socket = (way) => {
    const rise = max(0, dot(way, chest.u) + 0.25) * 5;
    return add(add(root, chest.u, rise), out, -rise * 0.35);
  };
  const roll = (grip.roll || 0) + (p[`t${n}`]?.[0] || 0);
  const finish = (S, E, W, plane) => {
    const fore = unit(sub(W, E));
    const front = cross(plane, fore); // the thumb side of a hand that has not turned; it never vanishes
    const hand = handOf(fore, front, k, grip, roll, p.w?.[0]);
    const [along, off] = HOLD[grip.shape];
    return { S, E, W, plane, front, hand, G: add(add(W, hand.d, along), hand.n, off) };
  };
  const e = p[`e${n}`];
  if (e) {
    const [A, B] = [e[1] * RAD, e[0] * RAD];
    const rot = (v) => {
      // out, then forward
      const [a, b, c] = [dot(v, chest.f), dot(v, chest.u), dot(v, out)];
      const b1 = b * cos(A) + c * sin(A);
      return add(
        add(mul(chest.f, a * cos(B) - b1 * sin(B)), chest.u, b1 * cos(B) + a * sin(B)),
        out,
        c * cos(A) - b * sin(A),
      );
    };
    const up = rot(mul(chest.u, -1));
    const bend = rot(add(mul(chest.f, cos(e[2] * RAD)), out, sin(e[2] * RAD)));
    const S = socket(up);
    const E = add(S, up, LEN.arm);
    return finish(
      S,
      E,
      add(E, add(mul(up, cos(e[3] * RAD)), bend, sin(e[3] * RAD)), LEN.fore),
      unit(cross(up, bend)),
    );
  }
  const pole = p[`ep${n}`] || p.ep || [-0.55, -0.7, 0.45];
  const way = add(add(mul(chest.f, pole[0]), chest.u, pole[1]), out, pole[2]);
  const goal = p[`a${n}`] || at(p[`c${n}`]);
  const holds = p[`a${n}`] && grip.shape === 'bar' && !grip.wrist;
  let to = goal;
  for (let i = holds ? 3 : 0; ; i--) {
    // the bar sits in the fingers, so find the wrist that puts it there
    const S = socket(unit(sub(to, root)));
    const q = reach(S, to, LEN.arm, LEN.fore, way);
    const arm = finish(S, q.mid, q.end, unit(cross(unit(sub(q.mid, S)), mul(q.out, -1))));
    if (!i) return arm;
    to = add(to, sub(goal, arm.G));
  }
}

function legOf(p, n, k, hips, overBall) {
  const side = mul(hips.s, k);
  const U = add(p.p, side, LEN.hip);
  const h = p[`h${n}`];
  if (h) {
    let u = mul(hips.u, -1);
    let { f } = hips;
    let s = side;
    [f, s] = turn(f, s, h[2]);
    [u, s] = turn(u, s, h[1]);
    const [thigh, knee] = turn(u, f, h[0]);
    const K = add(U, thigh, LEN.thigh);
    const [front, shin] = [
      add(mul(knee, cos(h[3] * RAD)), thigh, sin(h[3] * RAD)),
      add(mul(thigh, cos(h[3] * RAD)), knee, -sin(h[3] * RAD)),
    ];
    const [ff, fu] = turn(front, mul(shin, -1), h[4]);
    const foot = { f: ff, u: fu, s: cross(ff, fu) };
    return { U, K, A: add(K, shin, LEN.shin), front: knee, foot: { ...foot, toe: foot } };
  }
  const g = p[`g${n}`];
  const l = p[`l${n}`];
  const yaw = (g || l)[4] * k;
  const foot = g
    ? footAt([0, 0, 0, g[3], yaw])
    : footAt([l[0], l[1], l[2], l[3], yaw, l[5]], overBall);
  if (g) foot.toe = foot;
  const push = (p.pk || [0, 0])[k > 0 ? 0 : 1];
  const way = add(
    add(hips.f, [cos(yaw * RAD), 0, sin(yaw * RAD)], g ? 0 : 0.9),
    hips.s,
    push + 0.06 * k,
  );
  const q = reach(U, g ? g.slice(0, 3) : foot.ankle, LEN.thigh, LEN.shin, way);
  return { U, K: q.mid, A: q.end, front: q.out, foot };
}

/** The whole skeleton for one pose. hands: { R: grip, L: grip }. */
export function solve(p, hands, overBall) {
  const [lean, yaw, tip, roll = 0] = p.r;
  const hips = tilt(
    {
      f: [cos(yaw * RAD), 0, sin(yaw * RAD)],
      u: [0, 1, 0],
      s: [-sin(yaw * RAD), 0, cos(yaw * RAD)],
    },
    lean,
    tip,
    roll,
  );
  const chest = tilt(hips, ...p.sp);
  const face = tilt(chest, ...p.hd);
  const waist = add(p.p, hips.u, LEN.low);
  const neck = add(waist, chest.u, LEN.high);
  const head = add(add(neck, unit(add(chest.u, face.u)), 8), face.u, 9.5);
  return {
    p: p.p,
    hips,
    chest,
    face,
    waist,
    neck,
    head,
    arm: { R: armOf(p, 'R', 1, chest, neck, hands.R), L: armOf(p, 'L', -1, chest, neck, hands.L) },
    leg: { R: legOf(p, 'R', 1, hips, overBall), L: legOf(p, 'L', -1, hips, overBall) },
  };
}
