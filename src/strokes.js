// Recognises the shape a wand tip has drawn. Pure functions, no browser APIs.
// Points are {x, y, t}: screen pixels (y down) and seconds.

const N = 32;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function pathLength(p) {
  let d = 0;
  for (let i = 1; i < p.length; i++) d += dist(p[i - 1], p[i]);
  return d;
}

export function bounds(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of p) {
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
    y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function resample(p, n = N) {
  const step = pathLength(p) / (n - 1);
  const out = [{ x: p[0].x, y: p[0].y }];
  let acc = 0, prev = p[0];
  for (let i = 1; i < p.length; i++) {
    let d = dist(prev, p[i]);
    while (d > 0 && acc + d >= step && out.length < n) {
      const k = (step - acc) / d;
      prev = { x: prev.x + (p[i].x - prev.x) * k, y: prev.y + (p[i].y - prev.y) * k };
      out.push(prev);
      d = dist(prev, p[i]);
      acc = 0;
    }
    acc += d;
    prev = p[i];
  }
  while (out.length < n) out.push({ x: prev.x, y: prev.y });
  return out;
}

// Stretch to a unit box, so a tall narrow Z and a short wide Z look alike.
function normalise(p) {
  const r = resample(p), b = bounds(r);
  const q = r.map(a => ({ x: (a.x - b.x0) / (b.w || 1), y: (a.y - b.y0) / (b.h || 1) }));
  const cx = q.reduce((s, a) => s + a.x, 0) / N, cy = q.reduce((s, a) => s + a.y, 0) / N;
  return q.map(a => ({ x: a.x - cx, y: a.y - cy }));
}

const TEMPLATES = [];
function template(name, pts, { mirror = true } = {}) {
  const p = pts.map(([x, y]) => ({ x, y }));
  TEMPLATES.push({ name, pts: normalise(p) });
  if (mirror) TEMPLATES.push({ name, pts: normalise(p.map(a => ({ x: 1 - a.x, y: a.y }))) });
}
template('tick', [[0, .5], [.35, 1], [1, 0]]);
template('tick', [[0, 0], [.5, 1], [1, 0]]);
template('caret', [[0, 1], [.5, 0], [1, 1]]);
template('bolt', [[0, 0], [1, 0], [0, 1], [1, 1]]);
template('bolt', [[.6, 0], [0, .55], [1, .45], [.4, 1]]);
// Unfinished circles are not spells. Listing them stops a pause halfway round
// from being taken for the nearest angular shape.
for (const sweep of [250, 290]) {
  for (let from = 0; from < 360; from += 30) {
    template('arc', Array.from({ length: 24 }, (_, i) => {
      const a = (from + sweep * i / 23) * Math.PI / 180;
      return [.5 + .5 * Math.cos(a), .5 + .5 * Math.sin(a)];
    }));
  }
}

function matchTemplate(p) {
  const b = bounds(p);
  if (Math.min(b.w, b.h) < 0.25 * Math.max(b.w, b.h)) return null;
  const q = normalise(p);
  const scores = {};
  for (const t of TEMPLATES) {
    let s = 0;
    for (let i = 0; i < N; i++) s += dist(q[i], t.pts[i]);
    scores[t.name] = Math.min(scores[t.name] ?? Infinity, s / N);
  }
  const [first, second] = Object.entries(scores).sort((a, b) => a[1] - b[1]);
  const best = { name: first[0], score: first[1], margin: second[1] - first[1] };
  return best;
}

/** Does the end of this stroke close a circle? `unit` is the shorter screen side. */
export function findCircle(pts, unit) {
  if (pts.length < 6 || pathLength(pts) < 0.35 * unit) return null;
  const p = resample(pts, 64), end = p[p.length - 1];
  // Allow a short lead-in, but the circle has to be most of what was drawn.
  for (let s = Math.floor(p.length * 0.3); s >= 0; s--) {
    const q = p.slice(s), b = bounds(q), size = Math.max(b.w, b.h);
    if (size < 0.12 * unit || dist(q[0], end) > 0.28 * size) continue;
    if (Math.min(b.w, b.h) < 0.55 * size) continue;
    const c = { x: q.reduce((a, r) => a + r.x, 0) / q.length, y: q.reduce((a, r) => a + r.y, 0) / q.length };
    const radii = q.map(r => dist(r, c)), mean = radii.reduce((a, r) => a + r, 0) / q.length;
    const dev = Math.sqrt(radii.reduce((a, r) => a + (r - mean) ** 2, 0) / q.length) / mean;
    let turn = 0;
    for (let i = 1; i < q.length; i++) {
      let d = Math.atan2(q[i].y - c.y, q[i].x - c.x) - Math.atan2(q[i - 1].y - c.y, q[i - 1].x - c.x);
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      turn += d;
    }
    if (dev < 0.24 && Math.abs(turn) > 5.3) return { name: 'circle', centre: c, radius: mean };
  }
  return null;
}

// Light average that leaves the end points where they are.
const smooth = p => p.map((q, i) => i === 0 || i === p.length - 1 ? q : {
  x: (p[i - 1].x + 2 * q.x + p[i + 1].x) / 4, y: (p[i - 1].y + 2 * q.y + p[i + 1].y) / 4, t: q.t,
});

// A sideways slash. Real ones tilt, bow and swing back, so this asks whether the
// stroke was mostly sideways and flat rather than perfectly straight.
function findSlash(p, unit, minSpeed, minReach) {
  const a = p[0], b = bounds(p), len = pathLength(p);
  const far = p.reduce((m, q) => dist(q, a) > dist(m, a) ? q : m, a);
  const dx = Math.abs(far.x - a.x), dy = Math.abs(far.y - a.y), reach = dist(a, far);
  const straight = reach / len > 0.9 && dx > 1.3 * dy;
  const flat = b.h < 0.3 * b.w && len < 2.4 * b.w;
  if (reach < minReach * unit || !(straight || flat)) return null;
  if (reach / Math.max(far.t - a.t, 0.01) < minSpeed * unit) return null;
  return { name: 'slash', dir: Math.sign(far.x - a.x) };
}

/**
 * Classify a finished stroke: circle, tick, caret, bolt, slash, or null.
 * `slashSpeed` is the slowest slash to accept, in screens per second,
 * and `slashReach` the shortest.
 */
export function classify(pts, unit, { slashSpeed = 0.95, slashReach = 0.24 } = {}) {
  if (pts.length < 4) return null;
  // Drop the time spent resting at either end: it skews both speed and shape.
  const rest = 0.03 * unit;
  let first = 0, last = pts.length - 1;
  while (last > 3 && dist(pts[last - 1], pts[pts.length - 1]) < rest) last--;
  while (first < last - 3 && dist(pts[first + 1], pts[0]) < rest) first++;
  const p = smooth(pts.slice(first, last + 1));
  const len = pathLength(p);
  if (len < 0.22 * unit) return null;

  const slash = findSlash(p, unit, slashSpeed, slashReach);
  if (slash) return slash;
  if (dist(p[0], p[p.length - 1]) / len > 0.92) return null; // just a straight move
  const circle = findCircle(p, unit);
  if (circle) return circle;

  // Also try without the very start, in case of a false start.
  let best = null;
  for (const [trim, cost] of [[0, 0], [.12, .02], [.25, .04]]) {
    const part = p.slice(Math.floor(p.length * trim));
    if (part.length < 4) break;
    const m = matchTemplate(part);
    if (m && m.margin > 0.03 && (!best || m.score + cost < best.score)) best = { name: m.name, score: m.score + cost };
  }
  return best && best.name !== 'arc' && best.score < 0.17 ? best : null;
}
