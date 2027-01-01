// Measures recognition on messy, human-like input: node test/simulate.mjs
import { pathToFileURL } from 'node:url';
import { GestureEngine } from '../src/gestures.js';

const U = 700;
export function makeRng(seed) {
  let s = seed;
  const u = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return { u, r: (a, b) => a + u() * (b - a), n: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.2832 * u()) };
}
const hand = (pose, x, y) => ({ pose, loosePoint: pose === 'loose', fisted: pose === 'fist', tip: { x, y }, palm: { x, y: y + 90 }, size: 90, fingers: { x: 0, y: -150 } });

const arc = Array.from({ length: 33 }, (_, i) => [.5 + .5 * Math.sin(i / 32 * 6.2832), .5 - .5 * Math.cos(i / 32 * 6.2832)]);
export const SHAPES = {
  patronus: [arc, arc.map(([x, y]) => [1 - x, y])],
  leviosa: [[[0, .5], [.35, 1], [1, 0]], [[0, 0], [.45, 1], [1, 0]]],
  incendio: [[[0, 1], [.5, 0], [1, 1]]],
  avada: [[[0, 0], [1, 0], [0, 1], [1, 1]]],
  expelliarmus: [[[0, .5], [1, .5]], [[1, .5], [0, .5]]],
};

// A person's version: tilted, squashed, rounded corners, uneven speed, tremor, dropouts.
export function attempt(spell, g, needFist) {
  const src = SHAPES[spell][Math.floor(g.u() * SHAPES[spell].length)], slash = spell === 'expelliarmus';
  const w = slash ? g.r(230, 560) : g.r(150, 330), h = slash ? g.r(-180, 180) : w * g.r(.7, 1.35);
  const rot = g.n() * .12, ox = g.r(450, 800), oy = g.r(280, 430);
  const at = ([x, y]) => {
    const a = (x - .5) * w, b = slash ? (x - .5) * h * w / 560 : (y - .5) * h;
    return [ox + a * Math.cos(rot) - b * Math.sin(rot), oy + a * Math.sin(rot) + b * Math.cos(rot)];
  };
  let p = src.map(at).map(([x, y]) => slash ? [x, y] : [x + g.n() * w * .05, y + g.n() * w * .05]);
  const dense = [];
  for (let i = 1; i < p.length; i++) {
    const n = Math.max(2, Math.round(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 4));
    for (let k = 0; k < n; k++) dense.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / n]);
  }
  dense.push(p.at(-1));
  const R = Math.round(g.r(1, 7));
  const round = dense.map((_, i) => {
    const s = dense.slice(Math.max(0, i - R), i + R + 1);
    return [s.reduce((a, q) => a + q[0], 0) / s.length, s.reduce((a, q) => a + q[1], 0) / s.length];
  });
  const secs = slash ? g.r(.22, .7) : g.r(.7, 2.2), fps = g.r(14, 30), shake = g.r(1, 5);
  const hesitate = !slash && g.u() < .25 ? g.r(.35, .8) : -1; // stops for a moment mid-shape
  const path = [];
  let on = 0, off = 1e9; // frames between which the other hand is a fist
  const from = [round[0][0] + g.r(-200, 200), round[0][1] + g.r(50, 250)];
  for (let t = 0; t < .5; t += 1 / fps) path.push([from[0] + (round[0][0] - from[0]) * t * 2, from[1] + (round[0][1] - from[1]) * t * 2]);
  for (let t = 0; t < g.r(.4, .8); t += 1 / fps) path.push(round[0]);
  on = path.length - Math.round(g.r(0, .5) * fps);
  let paused = false;
  for (let t = 0; t <= secs; t += 1 / fps) {
    const k = t / secs, e = k * k * (3 - 2 * k), q = round[Math.min(round.length - 1, Math.round(e * (round.length - 1)))];
    if (k > hesitate && hesitate > 0 && !paused) { paused = true; for (let i = 0; i < .4 * fps; i++) path.push(q); }
    path.push(q);
  }
  if (g.u() < .5) off = path.length + Math.round(g.r(0, .3) * fps); // half open the fist, half just stop
  for (let t = 0; t < .8; t += 1 / fps) path.push(round.at(-1));
  return run(path.map(([x, y], i) => {
    const q = g.u(), f = [];
    if (q > .05) f.push(hand(q < .17 ? 'loose' : 'point', x + g.n() * shake, y + g.n() * shake));
    if (needFist && g.u() > .1) f.push(hand(i >= on && i < off ? 'fist' : 'other', 150, 500));
    return f;
  }), fps, needFist);
}

function run(frames, fps, needFist) {
  const e = new GestureEngine({ needFist }), got = [];
  let t = 1;
  for (const f of [...frames, ...Array(Math.round(fps))]) got.push(...e.update(f || [], t += 1 / fps, U));
  return got.filter(x => x.type === 'cast' && x.spell !== 'lumos').map(x => x.spell);
}

// Talking with your hands while a finger happens to be out: drifts, stops, curves.
export function wander(secs, g, needFist) {
  const fps = 25, f = [];
  let x = 600, y = 350, vx = 0, vy = 0, tx = 600, ty = 350, next = 0, out = true, fist = false;
  for (let i = 0; i < secs * fps; i++) {
    if (i >= next) {
      tx = g.r(350, 900); ty = g.r(150, 550); next = i + g.r(.25, 1.6) * fps;
      out = g.u() < .75; fist = g.u() < .1; // the other hand closes now and then
    }
    vx += ((tx - x) * 45 - vx * 10) / fps; vy += ((ty - y) * 45 - vy * 10) / fps;
    x += vx / fps; y += vy / fps;
    f.push([hand(out ? 'point' : 'other', x + g.n() * 3, y + g.n() * 3), hand(fist ? 'fist' : 'other', 150, 500)]);
  }
  return run(f, fps, needFist);
}

export function measure(needFist, n = 300) {
  const res = {}, g = makeRng(77);
  for (const s of Object.keys(SHAPES)) {
    const r = { right: 0, missed: 0, wrong: 0 };
    for (let i = 0; i < n; i++) {
      const got = attempt(s, g, needFist);
      if (!got.length) r.missed++; else if (got.every(x => x === s)) r.right++; else r.wrong++;
    }
    for (const k in r) r[k] = Math.round(r[k] / n * 100);
    res[s] = r;
  }
  const w = wander(1800, g, needFist), by = {};
  for (const s of w) by[s] = (by[s] || 0) + 1;
  return { spells: res, falsePerMinute: +(w.length / 30).toFixed(2), falseBy: by };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const needFist of [true, false]) {
    const m = measure(needFist);
    console.log(needFist ? '\nFist trigger' : '\nHold-still trigger');
    console.table(m.spells);
    console.log('accidental spells per minute of hand waving:', m.falsePerMinute, m.falseBy);
  }
}
