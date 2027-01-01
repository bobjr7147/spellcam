import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureEngine } from '../src/gestures.js';
import { measure } from './simulate.mjs';

const U = 700;
let FPS = 30;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

const hand = (pose, x, y, o = {}) =>
  ({ pose, fisted: pose === 'fist', tip: { x, y }, palm: { x, y }, size: 90, fingers: { x: 0, y: -150 }, ...o });

// Move a pointing hand along a polyline with pauses either side, with jitter.
function draw(points, secs, { jitter = 6, rest = 0.5, drop = 0, needFist = true, fist = needFist } = {}) {
  const e = new GestureEngine({ needFist }), got = [];
  let t = 1;
  const step = (x, y) => {
    const h = rnd() + 0.5 < drop ? [] : [hand('point', x + rnd() * jitter, y + rnd() * jitter)];
    if (fist) h.push(hand('fist', 100, 600));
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
  for (let i = 0; i < 1.1 * FPS; i++) step(...points.at(-1));
  return got.filter(g => g.type !== 'hold' && g.type !== 'ready').map(g => g.spell || g.type);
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
      for (const secs of spell === 'expelliarmus' ? [.25, .4] : [.8, 1.6]) for (const needFist of [true, false])
        assert.deepEqual(draw(s, secs, { jitter, drop, needFist }), [spell], JSON.stringify({ s: s.slice(0, 4), jitter, drop, secs }));
  });
}
test('a circle still works on a slow computer', () => {
  for (const fps of [5, 8, 12, 60]) {
    FPS = fps;
    try { for (const s of shapes.patronus) assert.deepEqual(draw(s, fps < 8 ? 3 : 1.6, { drop: fps < 8 ? 0.1 : 0 }), ['patronus'], `${fps} fps`); } finally { FPS = 30; }
  }
});
test('expelliarmus accepts gentle, tilted, bowed, short and swing-back slashes', () => {
  const bow = Array.from({ length: 21 }, (_, i) => [350 + i * 16, 350 - 60 * Math.sin(i / 20 * Math.PI)]);
  for (const [s, secs] of [[[[350, 350], [690, 380]], .8], [[[350, 300], [600, 480]], .4], [[[650, 420], [390, 260]], .35],
    [bow, .45], [[[400, 350], [610, 340]], .4], [[[350, 350], [690, 340], [420, 350]], .7]])
    for (const jitter of [0, 6, 12]) assert.deepEqual(draw(s, secs, { jitter }), ['expelliarmus'], JSON.stringify([s.slice(0, 3), secs, jitter]));
});
test('slowly drifting sideways casts nothing', () =>
  assert.deepEqual(draw([[300, 350], [700, 340]], 1.6), []));
test('a scribble fizzles', () =>
  assert.deepEqual(draw([[300, 300], [600, 320], [320, 340], [610, 360], [330, 380], [620, 400]], 1.5), ['fizzle']));

test('drawing without the fist casts nothing', () => {
  for (const list of Object.values(shapes)) for (const s of list) assert.deepEqual(draw(s, 1, { fist: false }), []);
});
function play(frames, needFist = true) {
  const e = new GestureEngine({ needFist }), got = [];
  let t = 1;
  for (const [secs, hands] of frames)
    for (let i = 0; i < secs * FPS; i++) got.push(...e.update(typeof hands === 'function' ? hands(i / FPS) : hands, t += 1 / FPS, U));
  return got.filter(g => g.type !== 'ready');
}
const trigger = hand('fist', 100, 600);
test('lumos on still point, nox on two fists', () => {
  const g = play([[1.8, [trigger, hand('point', 400, 300)]], [.5, [hand('other', 400, 300)]], [1, [trigger, hand('fist', 400, 300)]]]);
  assert.deepEqual(g.map(x => x.spell), ['lumos', 'nox']);
});
test('without the fist trigger, one fist is nox', () => {
  const g = play([[1.8, [hand('point', 400, 300)]], [1.2, [hand('fist', 400, 300)]]], false);
  assert.deepEqual(g.map(x => x.spell), ['lumos', 'nox']);
});
test('held spells need the fist and a deliberate hold', () => {
  for (const [pose, spell] of [['open', 'protego'], ['claw', 'rasengan']]) {
    const g = play([[2, [trigger, hand(pose, 400, 300)]]]);
    assert.ok(g.length > 20 && g.every(x => x.spell === spell));
    assert.equal(play([[2, [hand(pose, 400, 300)]]]).length, 0);
    assert.equal(play([[.6, [trigger, hand(pose, 400, 300)]]]).length, 0);
  }
});
test('messy drawing is recognised and hand waving is ignored', () => {
  const m = measure(true);
  for (const [spell, r] of Object.entries(m.spells)) assert.ok(r.right >= 90 && r.wrong <= 3, spell + JSON.stringify(r));
  // What remains is mostly sideways moves made while the other hand is a fist,
  // which is the Expelliarmus gesture itself.
  assert.ok(m.falsePerMinute < 2, String(m.falsePerMinute));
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
