/** The kinds of body an exercise can start from. Each brings its start pose, its usual grip, its timing and its place. */
import { footAt } from './skeleton.js';

const { sin, cos, PI } = Math;
const NONE = [0, 0, 0];

// ---------- ways to hold (see skeleton.js) ----------
export const GRIP = {
  relax: { shape: 'relax', roll: -18 },
  fist: { shape: 'fist', roll: -12 },
  over: { shape: 'bar', thumb: [0, 0, -1] }, // thumbs toward each other, knuckles up
  under: { shape: 'bar', thumb: [0, 0, 1] }, // palms up
  handle: { shape: 'bar', thumb: [0, 1, 0] }, // thumbs up
  side: { shape: 'bar', thumb: [1, 0, 0] }, // thumbs forward, palms in
  floor: { shape: 'flat', hand: [1, 0, 0], thumb: [0, 0, -1] },
  wall: { shape: 'flat', hand: [0.04, 1, 0], thumb: [0, 0, -1] },
  palmUp: { shape: 'cup', hand: [1, 0.1, 0], thumb: [0, 0, 1] },
};

// ---------- start poses ----------
const STAND = {
  p: [2, 77.3, 0],
  r: [0, 0, 0, 0],
  sp: NONE,
  hd: NONE,
  sh: [0, 0],
  l: [0, 0, 9, 0, 9],
  e: [6, 7, 0, 14],
};
const SIT = {
  ...STAND,
  p: [0, 48, 0],
  r: [-2, 0, 0, 0],
  sp: [2, 0, 0],
  l: [35, 0, 10, 0, 10],
  e: [4, 7, 0, 14],
};
const LIE = {
  p: [0, 10, 0],
  r: [-90, 0, 0, 0],
  sp: [2, 0, 0],
  hd: [3, 0, 0],
  sh: [0, 0],
  l: [37, 0, 9, 0, 6],
  a: [-2, 2.7, 26],
  ep: [0.45, -0.2, 1],
};
const FIGHT = { sp: [7, 0, -4], hd: [-6, 0, -18], sh: [1.5, 2], ep: [0.05, -1, 0.35] };

export const BAR = 182; // how high the pull-up bar is
const HANG = {
  p: [-3, 85, 0],
  r: [2, 0, 0, 0],
  sp: [-2, 0, 0],
  hd: [-6, 0, 0],
  sh: [4, 0],
  a: [0, BAR, 24],
  g: [-17, 17, 5, 38, 4],
  ep: [0.15, -0.8, 0.6],
};

export const mat = (T) => T.box([-72, -1.5, -34], [56, 0, 34], 'wall');
export const stool = (T) => {
  T.box([-15, 34, -16], [15, 38.5, 16], 'prop2');
  for (const [x, z] of [
    [-13, -14],
    [-13, 12],
    [11, -14],
    [11, 12],
  ])
    T.box([x, 0, z], [x + 2.5, 34, z + 2.5]);
};
export const rack = (T) => {
  for (const z of [-46, 46]) T.box([-2, 0, z - 2], [2, BAR + 5, z + 2]);
};
export const pullbar = (T) => T.rod([0, BAR, -48], [0, BAR, 48], 1.2);

/** A straight body from the foot at x to the shoulders, leaning by angle. */
export const plank = (x, angle, heel, more) => {
  const l = [x, 0, 8, heel, 4];
  const { ankle } = footAt(l);
  const a = (angle * PI) / 180;
  return {
    ...STAND,
    p: [ankle[0] + 70.4 * sin(a), ankle[1] + 70.4 * cos(a), 0],
    r: [angle, 0, 0, 0],
    l,
    ...more,
    e: undefined,
  };
};

export const BODIES = {
  stand: { start: STAND, grip: GRIP.relax },
  sit: { start: SIT, grip: GRIP.relax, scene: stool },
  lie: { start: LIE, grip: GRIP.floor, scene: mat, timing: { calm: 0.12 } },
  hang: { start: HANG, grip: GRIP.over, tools: pullbar, scene: rack },
  plank: {
    start: { ...STAND, e: undefined },
    grip: GRIP.floor,
    timing: { calm: 0.15, lag: { sp: 0, hd: 60 } },
  },
  kneel: {
    start: { ...STAND, p: [-3, 42, 0], l: undefined },
    grip: GRIP.relax,
    timing: { calm: 0.5 },
  },
  /** Hands up, one foot in front, ready to punch. */
  guard: {
    start: {
      ...FIGHT,
      p: [1, 73.5, 0],
      r: [2, 32, 0, 0],
      lR: [-15, 0, 9, 15, 46],
      lL: [13, 0, -7, 0, -8],
      aR: [15, 119, 6],
      aL: [22, 119, -5],
      pk: [0, 0],
    },
    grip: GRIP.fist,
    timing: { calm: 0.6, lag: { sp: 25, hd: 40, aL: 45, aR: 45, lR: -10, tL: 45, tR: 45 } },
  },
  /** The same stance with the hands low and loose, for footwork. */
  stance: {
    start: {
      ...FIGHT,
      ep: [-0.5, -0.75, 0.35],
      hd: [-3, 0, -18],
      sp: [6, 0, -4],
      cR: [15, -24, 9],
      cL: [20, -22, 8],
    },
    grip: GRIP.fist,
  },
};
