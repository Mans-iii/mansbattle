/** The door to the moving figures: exercise(id) hands back a ready exercise, figure(move) puts one on the page. */
import { BODIES } from './bodies.js';
import { EXERCISES, FRAMES } from './exercises.js';
import { keys } from './motion.js';
import { solve } from './skeleton.js';
import { Mesh, Things, drawBody } from './shape.js';
import { camera, lookOf, show, start } from './stage.js';

const person = new Mesh(14000, 80000); // one body, moved into every pose
const tools = new Things(4000, 24000);

/** One exercise: a kind of body, wrapped with its own grip, timing, tools and place. */
class Exercise {
  constructor(
    id,
    { body, grip = BODIES[body].grip, gripR = grip, gripL = grip, timing, cam, move, ...own },
  ) {
    const base = BODIES[body];
    const moves = move(base.start);
    Object.assign(this, { tools: base.tools, scene: base.scene }, own, { body: base });
    this.motion = Array.isArray(moves) ? keys(moves, { ...base.timing, ...timing }) : moves;
    this.hands = { R: gripR, L: gripL };
    this.view = camera(cam);
    this.frame = FRAMES[id];
    this.low = body === 'lie' || body === 'plank'; // room above, so a wide picture may come closer
    this.place = new Things(3000, 18000);
    this.scene?.(this.place);
  }

  skeleton(ms) {
    return solve(this.motion.at(ms), this.hands, this.overBall);
  }

  meshes(ms) {
    const j = this.skeleton(ms);
    drawBody(person, j, this.hands, Math.sin(ms / 640));
    tools.clear();
    this.tools?.(tools, j, ms);
    return { body: person, tools, scene: this.place };
  }
}

const ready = new Map();
/** Built the first time it is asked for, then kept. */
export function exercise(id) {
  if (!ready.has(id)) ready.set(id, new Exercise(id, EXERCISES[id]));
  return ready.get(id);
}

/** A moving person in a <canvas>. Tap to pause. Stands still for people who turned motion off. failed() runs if it cannot be drawn. */
export function figure({ id, name, muscles }, failed) {
  start();
  const now = exercise(id);
  const cv = document.createElement('canvas');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let on = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let look; // unset means: draw again, in fresh colours
  let ms = 0;
  let last = 0;
  let seen = false;
  let near = false; // on the visible part of the page
  const fresh = () => {
    look = undefined;
  };
  const size = new ResizeObserver(() => {
    const w = Math.round(cv.clientWidth * Math.min(devicePixelRatio, 2.5));
    if (w && w !== cv.width) {
      cv.width = w;
      cv.height = Math.round((w * cv.clientHeight) / cv.clientWidth);
      fresh();
    }
  });
  const view = new IntersectionObserver((list) => {
    near = list.at(-1).isIntersecting;
  });
  const step = (time) => {
    if (seen && !cv.isConnected) {
      size.disconnect();
      view.disconnect();
      dark.removeEventListener('change', fresh);
      return;
    }
    seen = cv.isConnected;
    if (on && near && last) ms += Math.min(60, time - last);
    last = time;
    if (seen && near && (on || !look)) {
      try {
        look ||= lookOf(cv.parentNode);
        show(now, muscles, ms, cv, look);
      } catch {
        failed?.();
        return;
      }
    }
    requestAnimationFrame(step);
  };
  cv.className = 'human';
  cv.width = 720;
  cv.height = 540;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', `A figure showing ${name.toLowerCase()}. Tap to pause.`);
  cv.addEventListener('click', () => {
    on = !on;
  });
  dark.addEventListener('change', fresh);
  size.observe(cv);
  view.observe(cv);
  requestAnimationFrame(step);
  return cv;
}
