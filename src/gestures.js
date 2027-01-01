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
  // The little finger often sticks out a bit, so only the middle two must fold.
  if (index > 0.83 && rest[0] < 0.8 && rest[1] < 0.8 && index - (rest[0] + rest[1]) / 2 > 0.15) pose = 'point';
  else if (s.every(v => v > 0.87) && avg > 0.91) pose = fingers.y < -0.8 * size ? 'open' : 'flat';
  else if (s.every(v => v < 0.72) && thumbGap < 0.6) pose = 'fist';
  else if (s.every(v => v > 0.5 && v < 0.93) && avg < 0.86 && thumbGap > 0.55 && fingers.y < 0.3 * size) pose = 'claw';
  // Good enough to carry on a drawing already begun, when tracking wobbles.
  const loosePoint = pose !== 'open' && pose !== 'fist' && index > 0.7 && index > rest[0] + 0.05;
  // The trigger hand: generous, since a fist seen side-on rarely looks perfect.
  const fisted = pose !== 'point' && avg < 0.68 && s.every(v => v < 0.82);
  return { pose, loosePoint, fisted, tip: screen[8], palm, size, fingers, straightness: s, thumbGap };
}

const STILL = 0.035;      // how far a resting hand may tremble, as a share of the screen
const READY_AFTER = 0.3; // seconds of stillness before a drawing counts
const LUMOS_AFTER = 1.3;
const HOLD = { open: ['protego', 0.8], claw: ['rasengan', 1], fist: ['nox', 0.45] };
// Once a held spell is running, a sloppier version of the pose keeps it going.
const KEEPS = { open: ['open', 'flat'], claw: ['claw', 'other'], fist: ['fist'] };

/**
 * Feed it hands every camera frame; it returns events:
 *   {type:'cast', spell, x, y, dir?}          one-off spells
 *   {type:'hold', spell, x, y, size}          repeated while a pose is held
 *   {type:'fire', x, y, dx, dy}               kamehameha release
 *   {type:'ready', x, y}                      the wand is armed: a drawing now counts
 *   {type:'fizzle', x, y}                     a drawing nothing matched
 *
 * With `needFist` on, spells only work while the other hand makes a fist:
 * closing it starts a drawing, opening it (or pausing) finishes one. With it off,
 * resting the finger for a moment starts a drawing instead. Kamehameha uses both
 * hands, so it needs no fist.
 *
 * For display: `phase` is 'idle' | 'steady' | 'ready' | 'drawing', `trail` is the
 * drawing so far, `fist` is the trigger hand if there is one, and `charging` is {spell, x, y, progress} while a pose builds up.
 */
export class GestureEngine {
  constructor({ needFist = true } = {}) {
    this.needFist = needFist;
    this.fist = null;
    this.fistSeen = -9;
    this.fistSince = 0;
    this.phase = 'idle';
    this.recent = [];
    this.trail = [];
    this.charging = null;
    this.lit = false;
    this.cooldown = 0;
    this.pointSeen = -9;
    this.readySince = 0;
    this.pausedSince = null;
    this.lumosReady = true;
    this.held = null;
    this.kame = null;
    this.t = 0;
    this.gap = 1 / 30;
  }

  #grace(secs) { return Math.max(secs, 2.6 * this.gap); }

  update(hands, t, unit) {
    const out = [], dt = Math.min(0.15, t - this.t);
    // On a slow computer one lost frame is a long time, so waits stretch to fit.
    this.gap += (Math.min(0.4, t - this.t) - this.gap) * 0.1;
    this.t = t;
    this.unit = unit;
    this.charging = null;
    if (this.#kamehameha(hands, t, dt, out)) {
      this.#reset();
      this.held = null;
      return out;
    }
    const wand = this.#pickWand(hands);
    this.#trigger(hands, wand, t, out);
    this.#wand(wand, t, out);
    if (wand || this.phase !== 'idle') this.held = null;
    else this.#poses(hands, t, out);
    return out;
  }

  #reset() {
    this.phase = 'idle';
    this.recent = [];
    this.trail = [];
    this.pausedSince = null;
  }

  // Is casting allowed right now?
  get on() { return !this.needFist || !!this.fist; }

  #trigger(hands, wand, t, out) {
    const f = hands.find(h => h !== wand && h.fisted);
    if (f) {
      if (!this.fist) {
        this.fistSince = t;
        this.#reset(); // whatever the finger did before the fist doesn't count
      }
      this.fist = f;
      this.fistSeen = t;
    } else if (this.fist && t - this.fistSeen > this.#grace(0.3)) {
      this.fist = null;
      if (this.needFist && this.phase === 'drawing') {
        this.#finish(this.trail.filter(p => p.t <= this.fistSeen + 0.05), t, out);
      }
      if (this.needFist) { this.#reset(); this.lumosReady = true; }
    }
  }

  // Once a drawing is definitely over, a gentler slash counts too. Before that, a
  // slow sideways line might be the top of a Z.
  #classifyFinal(pts) {
    return this.#classify(pts, 0.5);
  }

  // Without the fist there is nothing to rule out ordinary movement, so be strict.
  #classify(pts, slashSpeed) {
    return classify(pts, this.unit, this.needFist ? { slashSpeed } : { slashSpeed: 1.1, slashReach: 0.42 });
  }

  #finish(pts, t, out) {
    const end = pts[pts.length - 1], shape = this.#classifyFinal(pts);
    if (shape) this.#cast(shape, end, t, out);
    else if (pathLength(pts) > 0.3 * this.unit) out.push({ type: 'fizzle', x: end.x, y: end.y });
  }

  #pickWand(hands) {
    const last = this.recent[this.recent.length - 1];
    const near = (a, b) => d2(a.tip, last) - d2(b.tip, last);
    const sure = hands.filter(h => h.pose === 'point');
    if (last) sure.sort(near);
    if (sure.length || this.phase !== 'drawing') return sure[0];
    return hands.filter(h => h.loosePoint && !h.fisted && d2(h.tip, last) < 0.35 * this.unit).sort(near)[0];
  }

  #cast(shape, at, t, out) {
    out.push({ type: 'cast', spell: STROKE_SPELLS[shape.name], x: at.x, y: at.y, dir: shape.dir });
    this.#reset();
    this.cooldown = t + 1;
    this.lumosReady = false;
  }

  #wand(hand, t, out) {
    if (!hand) {
      // Tracking flickers during fast moves, so wait before giving up.
      if (this.phase !== 'idle' && t - this.pointSeen > this.#grace(0.35)) {
        const end = this.trail[this.trail.length - 1];
        const shape = this.phase === 'drawing' && this.#classifyFinal(this.trail);
        if (shape) this.#cast(shape, end, t, out);
        this.#reset();
      }
      if (t - this.pointSeen > 0.35) this.lumosReady = true;
      return;
    }
    this.pointSeen = t;
    if (t < this.cooldown || !(this.on || hand.armed)) return;

    const p = { x: hand.tip.x, y: hand.tip.y, t };
    this.recent.push(p);
    while (t - this.recent[0].t > Math.max(0.37, 1.5 * this.gap)) this.recent.shift();
    const c = { x: 0, y: 0 };
    for (const q of this.recent) { c.x += q.x / this.recent.length; c.y += q.y / this.recent.length; }
    const still = t - this.recent[0].t >= READY_AFTER - 0.05 && this.recent.length > 1 &&
      this.recent.every(q => d2(q, c) < STILL * this.unit);

    if (this.phase === 'idle') this.phase = 'steady';
    if (this.phase === 'steady' && (still || hand.armed || (this.needFist && t - this.fistSince < 0.4))) {
      this.phase = 'ready';
      this.readySince = t;
      this.anchor = still ? c : p;
      out.push({ type: 'ready', x: p.x, y: p.y });
    }
    if (this.phase === 'ready') {
      // Follow slow drift; a real move away from the resting spot begins the drawing.
      if (still) this.anchor = c;
      if (d2(p, this.anchor) > 1.6 * STILL * this.unit) {
        this.phase = 'drawing';
        this.trail = [{ ...this.anchor, t: this.recent[Math.max(0, this.recent.length - 2)].t }, p];
      } else if (!this.lit && this.lumosReady && t - this.readySince > LUMOS_AFTER) {
        this.lit = true;
        this.lumosReady = false;
        out.push({ type: 'cast', spell: 'lumos', x: p.x, y: p.y });
      }
      return;
    }
    if (this.phase !== 'drawing') return;

    this.trail.push(p);
    if (t - this.trail[0].t > 6) { // nobody takes this long: start over
      this.#reset();
      return;
    }
    // Circles go off the moment they close, if they are most of what was drawn.
    const circle = findCircle(this.trail, this.unit);
    if (circle) { this.#cast(circle, p, t, out); return; }

    if (!still) { this.pausedSince = null; return; }
    this.pausedSince ??= t;
    const shape = this.#classify(this.trail, 0.95);
    if (shape) { this.#cast(shape, p, t, out); return; }
    // Not a shape yet. They may just be hesitating at a corner, so give them time.
    if (t - this.pausedSince > 0.6) {
      const late = this.#classifyFinal(this.trail);
      if (late) { this.#cast(late, p, t, out); return; }
      const straight = pathLength(this.trail) < 1.5 * d2(this.trail[0], p);
      if (!straight && pathLength(this.trail) > 0.4 * this.unit) out.push({ type: 'fizzle', x: p.x, y: p.y });
      this.#reset();
    }
  }

  #poses(hands, t, out) {
    let held = this.held;
    if (held && !this.on) held = this.held = null;
    if (held) {
      const keep = held.active ? KEEPS[held.pose] : [held.pose];
      const h = hands.filter(a => keep.includes(a.pose) && d2(a.palm, held.at) < 2 * a.size)
        .sort((a, b) => d2(a.palm, held.at) - d2(b.palm, held.at))[0];
      if (h) {
        // Waving a hand about is not holding a pose: moving restarts the wait.
        if (!held.active && d2(h.palm, held.from) > 0.6 * h.size) { held.from = h.palm; held.since = t; }
        held.seen = t; held.at = h.palm; held.size = h.size;
      } else if (t - held.seen > this.#grace(0.3)) held = this.held = null;
      else return;
    }
    if (!held) {
      if (!this.on) return;
      // With the fist trigger, Nox is a second fist.
      const h = hands.find(a => HOLD[a.pose] && (a.pose === 'fist' ? this.lit : true) &&
        (!this.needFist || hands.some(b => b !== a && b.fisted)));
      if (!h) return;
      held = this.held = { pose: h.pose, since: t, seen: t, at: h.palm, from: h.palm, size: h.size, active: false };
    }
    const [spell, wait] = HOLD[held.pose], { x, y } = held.at, age = t - held.since;
    if (!held.active) {
      if (age < wait) {
        if (age > 0.2) this.charging = { spell, x, y, progress: (age - 0.2) / (wait - 0.2) };
        return;
      }
      held.active = true;
      if (spell === 'nox' && this.lit) {
        this.lit = false;
        out.push({ type: 'cast', spell, x, y });
      }
    }
    if (spell !== 'nox') out.push({ type: 'hold', spell, x, y, size: held.size });
  }

  #kamehameha(hands, t, dt, out) {
    const usable = hands.filter(h => h.pose !== 'point' && !h.fisted);
    let k = this.kame;
    const pair = usable.length >= 2 ? usable.slice(0, 2) : null;
    const size = pair && Math.max(pair[0].size, pair[1].size);
    const near = pair && d2(pair[0].palm, pair[1].palm) < (k ? 2 : 1.5) * size &&
      Math.min(pair[0].size, pair[1].size) > 0.5 * size;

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
    if (t - k.since < 0.6) {
      if (lost > this.#grace(0.2)) { this.kame = null; return false; }
      if (t - k.since > 0.2) this.charging = { spell: 'kamehameha', x: k.x, y: k.y, progress: (t - k.since - 0.2) / 0.4 };
      return true;
    }
    k.charge += dt;
    k.base += (Math.min(k.size, k.base * 1.1) - k.base) * dt * 0.8;
    const thrust = k.size > 1.3 * k.base;
    const parted = lost > this.#grace(0.3);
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
