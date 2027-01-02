/** The picture: one shared WebGL stage that every figure on the page is drawn on, in the colours of the app. */
import { SHEET } from './shape.js';

const { sin, cos, abs, sign, PI } = Math;
const RAD = PI / 180;

// ---------- muscles, painted on each unrolled part: around 0 front, .25 outside, .5 back, .75 inside; along 0 to 1 ----------
const oval = (name, u, v, w, h, lean = 0) => ({ name, u, v, w, h, lean });
const poly = (name, ...ps) => ({ name, ps });
const MUSCLES = {
  leg: [
    oval('quads', 0.015, 0.25, 0.058, 0.185),
    oval('quads', 0.145, 0.27, 0.058, 0.175),
    oval('quads', -0.115, 0.335, 0.05, 0.115, -0.02),
    oval(null, -0.235, 0.15, 0.05, 0.12),
    oval('hams', 0.425, 0.28, 0.062, 0.18),
    oval('hams', 0.565, 0.28, 0.062, 0.18),
    oval(null, 0.285, 0.26, 0.055, 0.19),
    oval('calves', 0.42, 0.665, 0.07, 0.125),
    oval('calves', 0.58, 0.68, 0.07, 0.135),
    oval(null, 0.09, 0.7, 0.05, 0.14),
    oval(null, 0.255, 0.7, 0.05, 0.15),
  ],
  arm: [
    oval('fdelt', 0.045, 0.155, 0.085, 0.125, -0.02),
    oval('sdelt', 0.235, 0.16, 0.085, 0.14),
    oval('rdelt', 0.425, 0.155, 0.085, 0.125, 0.02),
    oval('biceps', 0, 0.37, 0.1, 0.115),
    oval('triceps', 0.43, 0.37, 0.085, 0.12),
    oval('triceps', 0.6, 0.38, 0.07, 0.12),
    oval(null, 0.21, 0.375, 0.05, 0.08),
    oval('forearm', 0.1, 0.67, 0.09, 0.15),
    oval('forearm', 0.33, 0.67, 0.09, 0.15),
    oval('forearm', 0.57, 0.67, 0.09, 0.15),
    oval('forearm', 0.83, 0.66, 0.1, 0.14),
  ],
  trunk: [1, -1].flatMap((side) =>
    [
      poly(
        'chest',
        [0.012, 0.8],
        [0.012, 0.69],
        [0.07, 0.655],
        [0.14, 0.68],
        [0.185, 0.75],
        [0.17, 0.81],
        [0.09, 0.815],
      ),
      poly(
        'upchest',
        [0.012, 0.815],
        [0.09, 0.83],
        [0.165, 0.825],
        [0.17, 0.875],
        [0.09, 0.91],
        [0.012, 0.885],
      ),
      ...[
        [0.565, 0.64],
        [0.475, 0.55],
        [0.385, 0.46],
        [0.2, 0.37],
      ].map(([a, b]) => poly('abs', [0.009, a], [0.062, a + 0.004], [0.066, b], [0.009, b])),
      poly(
        'oblique',
        [0.085, 0.62],
        [0.15, 0.645],
        [0.2, 0.6],
        [0.215, 0.42],
        [0.2, 0.28],
        [0.11, 0.2],
        [0.082, 0.36],
      ),
      poly(
        'lats',
        [0.235, 0.72],
        [0.36, 0.7],
        [0.45, 0.62],
        [0.478, 0.44],
        [0.4, 0.4],
        [0.29, 0.47],
        [0.235, 0.58],
      ),
      poly(
        'mid',
        [0.31, 0.83],
        [0.4, 0.845],
        [0.455, 0.76],
        [0.47, 0.665],
        [0.37, 0.715],
        [0.29, 0.74],
      ),
      poly(
        'traps',
        [0.492, 1.02],
        [0.4, 0.99],
        [0.33, 0.92],
        [0.41, 0.865],
        [0.468, 0.76],
        [0.492, 0.58],
      ),
      poly(
        'lower',
        [0.49, 0.56],
        [0.483, 0.45],
        [0.42, 0.385],
        [0.38, 0.27],
        [0.44, 0.21],
        [0.49, 0.18],
      ),
      poly('sglute', [0.24, 0.27], [0.34, 0.27], [0.4, 0.2], [0.33, 0.14], [0.24, 0.16]),
    ].map((q) => ({ ...q, ps: q.ps.map(([u, v]) => [u * side, v]) })),
  ),
};

/** The app's colours as they look at this place on the page. */
export function lookOf(el) {
  const probe = document.createElement('i');
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  el.append(probe);
  const get = (v) => {
    probe.style.color = v;
    dot.fillStyle = getComputedStyle(probe).color;
    dot.fillRect(0, 0, 1, 1);
    return `rgb(${[...dot.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',')})`;
  };
  const blend = (a, b, k) => get(`color-mix(in oklab,var(--${a}) ${k}%,var(--${b}))`);
  const all = {
    skin: blend('skin', 'none', 72),
    nail: blend('skin', 'none', 25),
    none: blend('none', 'edge', 86),
    work: get('var(--mid)'),
    help: blend('m0', 'mid', 55),
    prop: get('var(--line)'),
    prop2: blend('line', 'edge', 58),
    iron: get('var(--edge)'),
    iron2: blend('edge', 'line', 55),
    leaf: blend('moved', 'none', 55),
    wall: blend('line', 'field', 42),
    shade: blend('line', 'field', 62),
  };
  probe.remove();
  const numbers = (c) => c.match(/\d+/g).map(Number);
  return {
    ...all,
    id: Object.values(all).join(''),
    dark: numbers(all.skin).reduce((a, b) => a + b) < 380,
    shade: numbers(all.shade).map((v) => v / 255),
  };
}

function paint(muscles, look) {
  const cv = document.createElement('canvas');
  cv.width = SHEET.w;
  cv.height = SHEET.h;
  const c = cv.getContext('2d');
  c.fillStyle = look.skin;
  c.fillRect(0, 0, SHEET.w, SHEET.h);
  c.lineJoin = 'round';
  c.lineWidth = 5;
  const tone = (name) =>
    name && name === muscles[0] ? look.work : muscles.includes(name) ? look.help : look.none;
  for (const [part, [x, y, w, h]] of Object.entries(SHEET.cells)) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    for (const off of [-1, 0, 1])
      for (const q of MUSCLES[part]) {
        c.fillStyle = tone(q.name);
        c.beginPath();
        if (q.ps) {
          const mid = [0, 1].map((i) => q.ps.reduce((s, p) => s + p[i] / q.ps.length, 0));
          for (const p of q.ps) {
            const [u, v] = p.map((n, i) => n + (mid[i] - n) * 0.1);
            c.lineTo(x + (off + u) * w, y + (1 - (v + 0.19) / 1.29) * h);
          }
          c.closePath();
          c.strokeStyle = c.fillStyle;
          c.stroke();
        } else
          for (let i = 0; i <= 40; i++) {
            const e = (k) => sign(k) * abs(k) ** 0.8;
            const [a, b] = [e(cos((i / 20) * PI)), e(sin((i / 20) * PI))];
            c.lineTo(
              x + (off + q.u + a * q.w * (1 - 0.18 * b * b) + q.lean * b) * w,
              y + (q.v + b * q.h) * h,
            );
          }
        c.fill();
      }
    c.restore();
  }
  SHEET.flat.forEach((name, i) => {
    c.fillStyle = name === 'glute' ? tone(name) : look[name];
    c.fillRect(i * 64, 448, 64, 64);
  });
  return cv;
}

// ---------- drawing ----------
const VERTEX = `attribute vec3 p,n;attribute vec2 t;uniform vec3 X,Y,Z;uniform vec2 o,k;uniform mediump float g;varying vec3 N;varying vec2 T;
void main(){vec3 q=mix(p,vec3(p.x+p.y*.1,0.,p.z-p.y*.16),g);
gl_Position=vec4((dot(q,X)-o.x)*k.x,(dot(q,Y)-o.y)*k.y,-dot(q,Z)/600.+g*.02,1.);N=vec3(dot(n,X),dot(n,Y),dot(n,Z));T=t;}`;
const FRAGMENT = `precision mediump float;varying vec3 N;varying vec2 T;uniform sampler2D m;uniform float g,d;uniform vec3 s;
void main(){if(dot(N,N)<.01){gl_FragColor=vec4(mix(texture2D(m,T).rgb,s,g),1.);return;}
vec3 n=normalize(N);if(n.z<0.)n=-n;float l=dot(n,normalize(vec3(-.45,.75,.6)));
float k=mix(d>.5?.66:.74,d>.5?1.22:1.045,smoothstep(-.55,.95,l));k*=1.-.16*pow(1.-n.z,3.);gl_FragColor=vec4(mix(texture2D(m,T).rgb*k,s,g),1.);}`;

let gl; // undefined until the first picture, and again if the phone takes the graphics memory back
let at; // where the shader's inputs are
let stored; // mesh -> its buffers
let sheets; // painted sheets, by muscles and colours

/** Gets the graphics ready. Throws where they are not available. */
export function start() {
  if (gl) return;
  const cv = document.createElement('canvas');
  const g = cv.getContext('webgl', {
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
  });
  if (!g) throw new Error('No WebGL');
  cv.addEventListener('webglcontextlost', () => {
    gl = undefined;
  });
  const prog = g.createProgram();
  for (const [type, code] of [
    [g.VERTEX_SHADER, VERTEX],
    [g.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const s = g.createShader(type);
    g.shaderSource(s, code);
    g.compileShader(s);
    g.attachShader(prog, s);
  }
  ['p', 'n', 't'].forEach((name, i) => {
    g.bindAttribLocation(prog, i, name);
    g.enableVertexAttribArray(i);
  });
  g.linkProgram(prog);
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(prog));
  g.useProgram(prog);
  g.enable(g.DEPTH_TEST);
  at = Object.fromEntries(
    ['X', 'Y', 'Z', 'o', 'k', 'g', 'd', 's'].map((n) => [n, g.getUniformLocation(prog, n)]),
  );
  stored = new WeakMap();
  sheets = new Map();
  gl = g;
}

function useSheet(muscles, look) {
  const key = `${muscles}|${look.id}`;
  if (sheets.has(key)) {
    gl.bindTexture(gl.TEXTURE_2D, sheets.get(key));
    return;
  }
  const sheet = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, sheet);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, paint(muscles, look));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  sheets.set(key, sheet);
}

/** Sends a mesh to the graphics chip. how: 'still' once, 'moves' places every time, 'changes' everything every time. */
function send(mesh, how) {
  let b = stored.get(mesh);
  const first = !b;
  if (first)
    stored.set(
      mesh,
      (b = { geo: gl.createBuffer(), uv: gl.createBuffer(), idx: gl.createBuffer() }),
    );
  if (first || how !== 'still') {
    gl.bindBuffer(gl.ARRAY_BUFFER, b.geo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.geo.subarray(0, mesh.n * 6), gl.DYNAMIC_DRAW);
  }
  if (first || how === 'changes') {
    gl.bindBuffer(gl.ARRAY_BUFFER, b.uv);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uv.subarray(0, mesh.n * 2), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx.subarray(0, mesh.c), gl.DYNAMIC_DRAW);
  }
}

function draw(mesh, shadow) {
  if (!mesh.c) return;
  const b = stored.get(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.geo);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.uv);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx);
  gl.uniform1f(at.g, shadow ? 1 : 0);
  gl.drawElements(gl.TRIANGLES, mesh.c, gl.UNSIGNED_SHORT, 0);
}

/** The camera's right, up and toward-you directions. */
export const camera = ([yaw, pitch]) => {
  const [c, s, C, S] = [cos(yaw * RAD), sin(yaw * RAD), cos(pitch * RAD), sin(pitch * RAD)];
  return [
    [c, 0, -s],
    [-S * s, C, -S * c],
    [C * s, S, C * c],
  ];
};

/** Draws one moment of an exercise into a 2D canvas. */
export function show(exercise, muscles, ms, canvas, look) {
  start();
  const { body, tools, scene } = exercise.meshes(ms);
  const { width: w, height: h } = canvas;
  const [x, y, high] = exercise.frame; // measured for a 4:3 picture
  const tall = exercise.low ? high * Math.min(1, (4 / 3) * (h / w)) : high;
  const stage = gl.canvas;
  if (stage.width !== w || stage.height !== h) {
    stage.width = w;
    stage.height = h;
  }
  gl.viewport(0, 0, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  useSheet(muscles, look);
  exercise.view.forEach((v, i) => gl.uniform3fv(at['XYZ'[i]], v));
  gl.uniform2f(at.o, x, y);
  gl.uniform2f(at.k, (2 / tall) * (h / w), 2 / tall);
  gl.uniform1f(at.d, look.dark ? 1 : 0);
  gl.uniform3fv(at.s, look.shade);
  send(body, 'moves');
  send(tools, 'changes');
  send(scene, 'still');
  draw(body, true);
  draw(tools, true);
  for (const mesh of [body, tools, scene]) draw(mesh);
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, w, h);
  c.drawImage(stage, 0, 0);
}
