import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureEngine } from '../src/gestures.js';

const U = 700;
let FPS = 30;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

const hand = (pose, x, y, o = {}) =>
  ({ pose, tip: { x, y }, palm: { x, y }, size: 90, fingers: { x: 0, y: -150 }, ...o });

// Move a pointing hand along a polyline with pauses either side, with jitter.
function draw(points, secs, { jitter = 6, rest = 0.5, drop = 0 } = {}) {
  const e = new GestureEngine(), got = [];
  let t = 1;
  const step = (x, y) => {
    const h = rnd() + 0.5 < drop ? [] : [hand('point', x + rnd() * jitter, y + rnd() * jitter)];
    got.push(...e.update(h, t += 1 / FPS, U));
  };
  const len = [0];
  for (let i = 1; i < points.length; i++)
    len.push(len[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const total = len.at(-1);
  for (let i = 0; i < rest * FPS; i++) step(...points[0]);
  for (let f = 0; f <= secs * FPS; f++) {
    const d = total * f / (secs * FPS);
    let i = 1;
    while (i < len.length - 1 && len[i] < d) i++;
    const k = (d - len[i - 1]) / (len[i] - len[i - 1]);
    step(points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k);
  }
  for (let i = 0; i < 0.5 * FPS; i++) step(...points.at(-1));
  return got.filter(g => g.type !== 'hold').map(g => g.spell || g.type);
}
const ring = (dir, start, sx = 1) => Array.from({ length: 41 }, (_, i) => {
  const a = start + dir * i / 40 * Math.PI * 2;
  return [500 + Math.cos(a) * 130 * sx, 350 + Math.sin(a) * 130];
});
const shapes = {
  patronus: [ring(1, 0), ring(-1, 2), ring(1, -1.5, .75)],
  leviosa: [[[400, 350], [460, 440], [640, 240]], [[400, 250], [500, 450], [600, 250]], [[640, 350], [580, 440], [400, 240]]],
  incendio: [[[400, 450], [500, 250], [600, 450]], [[620, 450], [500, 220], [400, 440]]],
  avada: [[[400, 250], [600, 250], [400, 450], [600, 450]], [[420, 260], [600, 240], [430, 420], [590, 440]], [[520, 200], [420, 340], [580, 320], [480, 480]]],
  expelliarmus: [[[300, 350], [700, 340]], [[700, 350], [350, 380]]],
};
for (const [spell, list] of Object.entries(shapes)) {
  test(spell, () => {
    for (const s of list) for (const jitter of [0, 6, 14]) for (const drop of [0, 0.15])
      for (const secs of spell === 'expelliarmus' ? [.25, .4] : [.8, 1.6])
        assert.deepEqual(draw(s, secs, { jitter, drop }), [spell], JSON.stringify({ s: s.slice(0, 4), jitter, drop, secs }));
  });
}
test('a circle still works on a slow computer', () => {
  for (const fps of [6, 8, 12, 60]) {
    FPS = fps;
    try { for (const s of shapes.patronus) assert.deepEqual(draw(s, 1.6), ['patronus'], `${fps} fps`); } finally { FPS = 30; }
  }
});
test('slowly drifting sideways casts nothing', () =>
  assert.deepEqual(draw([[300, 350], [700, 340]], 1.6), []));
test('a scribble fizzles', () =>
  assert.deepEqual(draw([[300, 300], [600, 320], [320, 340], [610, 360], [330, 380], [620, 400]], 1.5), ['fizzle']));

function play(frames) {
  const e = new GestureEngine(), got = [];
  let t = 1;
  for (const [secs, hands] of frames)
    for (let i = 0; i < secs * FPS; i++) got.push(...e.update(typeof hands === 'function' ? hands(i / FPS) : hands, t += 1 / FPS, U));
  return got;
}
test('lumos on still point, nox on fist', () => {
  const g = play([[1.5, [hand('point', 400, 300)]], [.8, [hand('fist', 400, 300)]]]);
  assert.deepEqual(g.map(x => x.spell), ['lumos', 'nox']);
});
test('open palm holds protego, claw holds rasengan', () => {
  assert.ok(play([[1, [hand('open', 400, 300)]]]).every(g => g.spell === 'protego'));
  assert.ok(play([[1, [hand('claw', 400, 300)]]]).filter(g => g.spell === 'rasengan').length > 5);
});
const two = (size, gap) => [hand('claw', 450, 300, { size }), hand('open', 450 + gap, 300, { size })];
test('kamehameha charges then fires once on thrust', () => {
  const g = play([[1.6, two(90, 90)], [.6, t => two(90 + t * 150, 110)]]);
  assert.ok(g.some(x => x.type === 'hold' && x.spell === 'kamehameha'));
  assert.equal(g.filter(x => x.type === 'fire').length, 1);
  assert.ok(g.every(x => x.spell === 'kamehameha'));
});
test('kamehameha survives one hand hiding the other, fires on parting', () => {
  const g = play([[.7, two(90, 90)], [.6, [hand('claw', 480, 300)]], [.4, two(90, 90)], [.6, two(90, 500)]]);
  assert.equal(g.filter(x => x.type === 'fire').length, 1);
});
test('hands brushing past each other do not fire', () =>
  assert.equal(play([[.5, two(90, 90)], [1, two(90, 500)]]).filter(x => x.type === 'fire').length, 0));
