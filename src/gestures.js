// Turns hand landmarks into spell events. Pure logic, no browser APIs.
import { classify, findCircle, pathLength } from './strokes.js';

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

export const STROKE_SPELLS = {
  circle: 'patronus', tick: 'leviosa', caret: 'incendio', bolt: 'avada', slash: 'expelliarmus',
};

/** screen: 21 points in pixels. world: 21 points in metres (true 3D shape). */
export function describeHand(screen, world) {
  // 1 = finger dead straight, about 0.4 = folded into the palm.
  const s = FINGERS.map(([m, p, d, t]) => d3(world[m], world[t]) /
    (d3(world[m], world[p]) + d3(world[p], world[d]) + d3(world[d], world[t])));
  const [index, ...rest] = s;
  const avg = s.reduce((a, b) => a + b) / 4;
  const palm = {
    x: (screen[0].x + screen[5].x + screen[17].x) / 3,
    y: (screen[0].y + screen[5].y + screen[17].y) / 3,
  };
  const size = Math.max(d2(screen[0], screen[9]), d2(screen[5], screen[17]) * 1.2);
  const palm3 = d3(world[0], world[9]);
  const thumbGap = d3(world[4], world[8]) / palm3;
  const fingers = { x: screen[12].x - screen[0].x, y: screen[12].y - screen[0].y };

  let pose = 'other';
  if (index > 0.86 && rest.every(v => v < 0.8) && avg < 0.8) pose = 'point';
  else if (s.every(v => v > 0.87) && avg > 0.91) pose = fingers.y < -0.8 * size ? 'open' : 'flat';
  else if (s.every(v => v < 0.72) && thumbGap < 0.6) pose = 'fist';
  else if (s.every(v => v > 0.5 && v < 0.95) && avg < 0.89 && thumbGap > 0.5) pose = 'claw';
  return { pose, tip: screen[8], palm, size, fingers, straightness: s, thumbGap };
}

/**
 * Feed it hands every camera frame; it returns events:
 *   {type:'cast', spell, x, y, dir?}          one-off spells
 *   {type:'hold', spell, x, y, size}          repeated while a pose is held
 *   {type:'fire', x, y, dx, dy}               kamehameha release
 *   {type:'fizzle', x, y}                     a stroke nothing matched
 */
export class GestureEngine {
  constructor() {
    this.trail = [];
    this.lit = false;
    this.cooldown = 0;
    this.pointSeen = -9;
    this.stillFor = 0;
    this.lumosReady = true;
    this.held = { pose: null, since: 0, seen: -9 };
    this.kame = null;
    this.t = 0;
  }

  update(hands, t, unit) {
    const out = [], dt = Math.min(0.1, t - this.t);
    this.t = t;
    this.unit = unit;
    if (this.#kamehameha(hands, t, dt, out)) {
      this.trail = [];
      this.held.pose = null;
      return out;
    }
    const wand = this.#pickWand(hands);
    this.#wand(wand, t, dt, out);
    this.#poses(wand ? [] : hands, t, out);
    return out;
  }

  #pickWand(hands) {
    const c = hands.filter(h => h.pose === 'point');
    const last = this.trail[this.trail.length - 1];
    if (c.length > 1 && last) c.sort((a, b) => d2(a.tip, last) - d2(b.tip, last));
    return c[0];
  }

  #finish(out, t) {
    const pts = this.trail, end = pts[pts.length - 1];
    this.trail = [];
    if (!end) return;
    const shape = classify(pts, this.unit);
    if (shape) this.#cast(shape, end, t, out);
    // A straight move is just someone repositioning, not a failed spell.
    else if (pathLength(pts) > Math.max(0.5 * this.unit, 1.5 * d2(pts[0], end))) out.push({ type: 'fizzle', x: end.x, y: end.y });
  }

  #cast(shape, at, t, out) {
    out.push({ type: 'cast', spell: STROKE_SPELLS[shape.name], x: at.x, y: at.y, dir: shape.dir });
    this.trail = [];
    this.cooldown = t + 1;
    this.lumosReady = false;
  }

  #wand(hand, t, dt, out) {
    if (!hand) {
      // Tracking flickers during fast moves, so wait before ending a stroke.
      if (t - this.pointSeen > 0.22) {
        if (this.trail.length) this.#finish(out, t);
        this.stillFor = 0;
        this.lumosReady = true;
      }
      return;
    }
    this.pointSeen = t;
    if (t < this.cooldown) { this.trail = []; this.stillFor = 0; return; }

    const p = { x: hand.tip.x, y: hand.tip.y, t };
    this.trail.push(p);
    while (this.trail.length && t - this.trail[0].t > 5) this.trail.shift();

    const recent = this.trail.filter(q => t - q.t <= 0.3);
    const settled = t - this.trail[0].t >= 0.28 && recent.every(q => d2(q, p) < 0.025 * this.unit);
    if (settled) {
      if (pathLength(this.trail) > 0.22 * this.unit) this.#finish(out, t);
      else this.trail = this.trail.slice(-12);
      this.stillFor += dt;
      if (this.stillFor > 0.7 && this.lumosReady && !this.lit && t >= this.cooldown) {
        this.lit = true;
        this.lumosReady = false;
        out.push({ type: 'cast', spell: 'lumos', x: p.x, y: p.y });
      }
      return;
    }
    this.stillFor = 0;
    // Circles fire the moment they close; everything else waits for a pause.
    const circle = findCircle(this.trail, this.unit);
    if (circle) this.#cast(circle, p, t, out);
  }

  #poses(hands, t, out) {
    const h = hands.find(a => a.pose === this.held.pose) ||
      hands.find(a => ['open', 'claw', 'fist'].includes(a.pose));
    const held = this.held;
    if (!h) {
      if (t - held.seen > 0.25) held.pose = null;
      return;
    }
    if (h.pose !== held.pose) {
      if (held.pose && t - held.seen < 0.25) return;
      held.pose = h.pose;
      held.since = t;
    }
    held.seen = t;
    const age = t - held.since;
    if (h.pose === 'fist' && this.lit && age > 0.3) {
      this.lit = false;
      out.push({ type: 'cast', spell: 'nox', x: h.palm.x, y: h.palm.y });
    }
    const hold = { type: 'hold', x: h.palm.x, y: h.palm.y, size: h.size };
    if (h.pose === 'open' && age > 0.45) out.push({ ...hold, spell: 'protego' });
    if (h.pose === 'claw' && age > 0.6) out.push({ ...hold, spell: 'rasengan' });
  }

  #kamehameha(hands, t, dt, out) {
    const usable = hands.filter(h => h.pose !== 'point' && h.pose !== 'fist');
    let k = this.kame;
    const pair = usable.length >= 2 ? usable.slice(0, 2) : null;
    const size = pair && Math.max(pair[0].size, pair[1].size);
    const near = pair && d2(pair[0].palm, pair[1].palm) < 1.9 * size;

    if (near) {
      const x = (pair[0].palm.x + pair[1].palm.x) / 2, y = (pair[0].palm.y + pair[1].palm.y) / 2;
      const fx = pair[0].fingers.x + pair[1].fingers.x, fy = pair[0].fingers.y + pair[1].fingers.y;
      if (!k) k = this.kame = { since: t, charge: 0, base: size, done: false };
      Object.assign(k, { seen: t, x, y, size, fx, fy });
    } else if (!k) return false;

    // Touching hands often hide one another: one visible hand keeps the charge.
    if (!near && usable.length === 1 && d2(usable[0].palm, k) < 2 * k.size) k.seen = t;
    if (k.done) {
      if (t - k.seen > 0.5) this.kame = null;
      return true;
    }
    const lost = t - k.seen;
    if (t - k.since < 0.35) {
      if (lost > 0.2) { this.kame = null; return false; }
      return true;
    }
    k.charge += dt;
    k.base += (Math.min(k.size, k.base * 1.1) - k.base) * dt * 0.8;
    const thrust = k.size > 1.3 * k.base;
    const parted = lost > 0.3;
    if (k.charge > 0.9 && (thrust || parted || k.charge > 3.2)) {
      k.done = true;
      const l = Math.hypot(k.fx, k.fy) || 1;
      out.push({ type: 'fire', spell: 'kamehameha', x: k.x, y: k.y, dx: k.fx / l, dy: k.fy / l, size: k.size });
    } else if (parted) {
      this.kame = null;
      return false;
    } else {
      out.push({ type: 'hold', spell: 'kamehameha', x: k.x, y: k.y, size: k.size });
    }
    return true;
  }
}
