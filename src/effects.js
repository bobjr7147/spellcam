// Everything that gets drawn over the camera picture.
import { stag } from './stag.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const sprites = new Map();
function sprite(rgb) {
  let c = sprites.get(rgb);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d'), f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, `rgba(${rgb},1)`); f.addColorStop(0.18, `rgba(${rgb},.62)`);
    f.addColorStop(0.45, `rgba(${rgb},.18)`); f.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = f; g.fillRect(0, 0, 128, 128);
    sprites.set(rgb, c);
  }
  return c;
}

const WHITE = '255,255,255', SILVER = '170,210,255', GOLD = '255,214,130', RED = '255,60,50',
  GREEN = '60,255,110', FIRE = '255,130,40', EMBER = '255,70,20', BLUE = '70,160,255', WARM = '255,240,205';

export class Effects {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.parts = [];
    this.live = [];
    this.dark = 0;
    this.shake = 0;
    this.flash = null;
    this.t = 0;
    this.wand = { x: 0, y: 0 };
    this.floor = 0; // top edge of the spellbook: big effects stay above it
  }

  resize(w, h, ratio) {
    this.w = w; this.h = h; this.ratio = ratio;
    this.u = Math.min(w, h);
    this.cv.width = w * ratio; this.cv.height = h * ratio;
  }

  // ---- building blocks
  glow(x, y, r, rgb, a = 1) {
    if (a <= 0 || r <= 0) return;
    this.ctx.globalAlpha = Math.min(1, a);
    this.ctx.drawImage(sprite(rgb), x - r, y - r, r * 2, r * 2);
    this.ctx.globalAlpha = 1;
  }

  spark(x, y, rgb, o = {}) {
    if (this.parts.length > 1400) return;
    const life = o.life ?? rand(0.4, 1);
    this.parts.push({ x, y, rgb, vx: 0, vy: 0, r: 8, drag: 1, gy: 0, a: 1, grow: 0, ...o, life, max: life });
  }

  burst(x, y, rgb, n, speed, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), v = speed * Math.sqrt(Math.random());
      this.spark(x, y, rgb, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.5, r: rand(3, 12), ...o });
    }
  }

  // Emission that doesn't depend on frame rate.
  every(e, key, rate, dt, fn) {
    e[key] = Math.min((e[key] || 0) + rate * dt, 30);
    while (e[key] >= 1) { e[key]--; fn(); }
  }

  bolt(x0, y0, x1, y1, rgb, width, rough) {
    const g = this.ctx, n = 16, len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    g.beginPath(); g.moveTo(x0, y0);
    for (let i = 1; i <= n; i++) {
      const k = i / n, o = i === n ? 0 : rand(-rough, rough);
      g.lineTo(x0 + (x1 - x0) * k + nx * o, y0 + (y1 - y0) * k + ny * o);
    }
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const [w, c, a] of [[5, rgb, .16], [2.4, rgb, .45], [1, rgb, .9], [.4, WHITE, 1]]) {
      g.strokeStyle = `rgba(${c},${a})`; g.lineWidth = width * w; g.stroke();
    }
  }

  ring(x, y, r, rgb, width, a) {
    if (a <= 0) return;
    const g = this.ctx;
    g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU);
    g.strokeStyle = `rgba(${rgb},${a * .3})`; g.lineWidth = width * 4; g.stroke();
    g.strokeStyle = `rgba(${rgb},${a})`; g.lineWidth = width; g.stroke();
  }

  get(name) { return this.live.find(e => e.name === name && !e.over); }
  add(e) { e.t = 0; this.live.push(e); return e; }
  kick(shake, flash) { if (!calm) { this.shake = Math.max(this.shake, shake); this.flash = flash && { rgb: flash, a: .35 }; } }

  // ---- starting spells
  cast(spell, x, y, o = {}) {
    if (spell === 'nox') {
      const l = this.get('lumos');
      if (l) { l.over = true; this.burst(l.x, l.y, WARM, 24, 120); }
      return;
    }
    if (spell === 'lumos' && this.get('lumos')) return;
    if (spell === 'patronus' || spell === 'leviosa') this.live = this.live.filter(e => e.name !== spell);
    this.add({ name: spell, x, y, x0: x, y0: y, ...SPELLS[spell].start?.(this, x, y, o) });
  }

  /** Called every frame a pose is held; the effect ends when calls stop. */
  hold(spell, x, y, size) {
    let e = this.get(spell);
    if (!e || e.released) e = this.add({ name: spell, x, y, size, power: 0 });
    e.tx = x; e.ty = y; e.size += (size - e.size) * .2; e.seen = this.t;
  }

  fire(x, y, dx, size) {
    const c = this.get('kamehameha');
    if (c) c.over = true;
    const dir = Math.abs(dx) > .5 ? Math.sign(dx) : x < this.w / 2 ? 1 : -1;
    this.add({ name: 'beam', x, y, dir, size });
    this.burst(x, y, BLUE, 80, 900);
    this.kick(16, '150,205,255');
  }

  fizzle(x, y) { this.burst(x, y, '190,180,165', 18, 130, { gy: 260 }); }

  // ---- per frame
  frame(dt, trail, cues) {
    const g = this.ctx;
    this.t += dt;
    for (const e of this.live) {
      e.t += dt;
      if (e.seen !== undefined) {
        e.x += (e.tx - e.x) * (1 - Math.exp(-dt * 18)); e.y += (e.ty - e.y) * (1 - Math.exp(-dt * 18));
        e.power = clamp(e.power + dt / 1.1);
        if (!e.released && this.t - e.seen > .3) { e.released = this.t; SPELLS[e.name].release?.(this, e); }
        if (e.released && this.t - e.released > .5) e.over = true;
        e.fade = e.released ? 1 - (this.t - e.released) / .5 : 1;
      } else if (e.t > (SPELLS[e.name].life ?? Infinity)) e.over = true;
    }
    this.live = this.live.filter(e => !e.over);

    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.w, this.h);
    const want = Math.max(0, ...this.live.map(e => SPELLS[e.name].dark?.(e) ?? 0));
    this.dark += (want - this.dark) * (1 - Math.exp(-dt * 4));
    if (this.dark > .01) this.#darkness();

    if (this.shake > .3) {
      g.translate(rand(-1, 1) * this.shake, rand(-1, 1) * this.shake);
      this.shake *= Math.exp(-dt * 5);
    }
    g.globalCompositeOperation = 'lighter';
    for (const e of this.live) SPELLS[e.name].draw(this, e, dt);
    if (cues) this.#cues(cues);
    this.#trail(trail);
    this.#particles(dt);
    if (this.flash) {
      g.fillStyle = `rgba(${this.flash.rgb},${this.flash.a})`;
      g.fillRect(-50, -50, this.w + 100, this.h + 100);
      this.flash.a -= dt * .9;
      if (this.flash.a <= 0) this.flash = null;
    }
  }

  #darkness() {
    const g = this.ctx, l = this.get('lumos');
    g.fillStyle = `rgba(4,8,20,${this.dark})`;
    g.fillRect(0, 0, this.w, this.h);
    if (l) { // the wand light reveals the room around it
      const r = this.u * .62, f = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, r);
      f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(.35, 'rgba(0,0,0,.8)'); f.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = f; g.fillRect(l.x - r, l.y - r, r * 2, r * 2);
      g.globalCompositeOperation = 'source-over';
    }
  }

  // Shows what the app has noticed: the trigger fist, a ready wand, a pose building up.
  #cues(c) {
    const g = this.ctx;
    if (c.needFist && c.fist) this.ring(c.fist.palm.x, c.fist.palm.y, c.fist.size * .75, GOLD, 2, .6);
    if (c.phase === 'ready' && c.anchor) {
      this.glow(c.anchor.x, c.anchor.y, 34 + Math.sin(this.t * 8) * 4, GOLD, .9);
      this.ring(c.anchor.x, c.anchor.y, 20, GOLD, 2, .7);
    }
    if (c.charging) {
      const { x, y, progress } = c.charging, r = this.u * .1;
      this.ring(x, y, r, WHITE, 2, .25);
      g.beginPath(); g.arc(x, y, r, -TAU / 4, -TAU / 4 + TAU * clamp(progress));
      g.strokeStyle = `rgba(${GOLD},.95)`; g.lineWidth = 5; g.lineCap = 'round'; g.stroke();
    }
  }

  #trail(pts) {
    const g = this.ctx, now = pts.length ? pts[pts.length - 1].t : 0;
    g.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = clamp(1 - (now - pts[i].t) / 2.2);
      for (const [w, k] of [[12, .18], [3.5, .9]]) {
        g.strokeStyle = `rgba(${GOLD},${a * k})`; g.lineWidth = w;
        g.beginPath(); g.moveTo(pts[i - 1].x, pts[i - 1].y); g.lineTo(pts[i].x, pts[i].y); g.stroke();
      }
    }
    const p = pts[pts.length - 1];
    if (p) {
      this.glow(p.x, p.y, 26, GOLD, .9);
      if (Math.random() < .5) this.spark(p.x, p.y, GOLD, { vx: rand(-25, 25), vy: rand(-25, 25), gy: 60, r: rand(3, 7) });
    }
  }

  #particles(dt) {
    let n = 0;
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      const f = Math.exp(-p.drag * dt);
      p.vx *= f; p.vy = p.vy * f + p.gy * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.grow * dt;
      this.glow(p.x, p.y, p.r, p.rgb, p.a * Math.min(1, p.life / p.max * 1.6));
      this.parts[n++] = p;
    }
    this.parts.length = n;
  }
}

function feather(g, len) {
  const f = g.createLinearGradient(0, -len / 2, 0, len / 2);
  f.addColorStop(0, '#fffdf6'); f.addColorStop(1, '#cfc4ae');
  g.fillStyle = f;
  g.beginPath(); g.moveTo(0, -len / 2);
  g.bezierCurveTo(len * .2, -len * .3, len * .17, len * .15, 0, len * .34);
  g.bezierCurveTo(-len * .15, len * .15, -len * .17, -len * .3, 0, -len / 2);
  g.fill();
  g.strokeStyle = 'rgba(120,105,80,.35)'; g.lineWidth = 1;
  for (let i = -8; i < 7; i++) {
    const y = i * len * .042, w = len * .125 * Math.cos(i / 10);
    g.beginPath(); g.moveTo(-w, y - len * .06); g.lineTo(0, y); g.lineTo(w, y - len * .06); g.stroke();
  }
  g.strokeStyle = '#8d7c5c'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -len * .44); g.quadraticCurveTo(len * .02, 0, 0, len / 2); g.stroke();
}

const SPELLS = {
  lumos: {
    dark: () => .72,
    draw(fx, e, dt) {
      const k = 1 - Math.exp(-dt * 20);
      e.x += (fx.wand.x - e.x) * k; e.y += (fx.wand.y - e.y) * k;
      const s = clamp(e.t * 3) * (1 + Math.sin(e.t * 9) * .03);
      fx.glow(e.x, e.y, fx.u * .5 * s, WARM, .3);
      fx.glow(e.x, e.y, fx.u * .16 * s, WARM, .9);
      fx.glow(e.x, e.y, fx.u * .06 * s, WHITE, 1);
      fx.every(e, 'n', 14, dt, () => fx.spark(e.x, e.y, WARM, { vx: rand(-60, 60), vy: rand(-60, 60), r: rand(2, 6) }));
    },
  },

  patronus: {
    life: 6.2,
    dark: e => e.t < 5.2 ? .66 : 0,
    start(fx, x, y) {
      fx.burst(x, y, SILVER, 90, 420, { life: 1.6, drag: 1.6 });
      return { dir: x < fx.w / 2 ? 1 : -1 };
    },
    draw(fx, e, dt) {
      const g = fx.ctx, out = clamp(e.t / 1.3), ease = 1 - (1 - out) ** 3;
      const size = Math.min(fx.u * .95, fx.floor) * (.12 + .88 * ease), fade = clamp((6 - e.t) * 1.4) * clamp(e.t * 4);
      // Bursts from the wand, then crosses the room and out past the edge.
      const run = Math.max(0, e.t - .35), span = e.dir > 0 ? fx.w - e.x0 + size : e.x0 + size;
      const x = e.x0 + e.dir * span * clamp(run / 5.2) ** 1.25;
      const ground = fx.floor > size * 1.4 ? fx.floor * .55 : fx.floor - size * .47;
      const phase = e.t * 7.5, y = e.y0 + (ground - e.y0) * ease - Math.abs(Math.sin(phase / 2)) * size * .05;
      const im = stag(phase), h = size * im.height / im.width;
      g.save();
      g.translate(x, y); g.scale(e.dir, 1);
      fx.glow(0, 0, size * .8, SILVER, .34 * fade);
      g.globalAlpha = .8 * fade;
      g.shadowColor = `rgb(${SILVER})`; g.shadowBlur = size * .05 * fx.ratio;
      g.drawImage(im, -size / 2, -h / 2, size, h);
      g.restore(); g.globalAlpha = 1;
      if (fade < .5) return;
      fx.every(e, 'm', 70, dt, () => fx.spark(x - e.dir * rand(-.2, .5) * size, y + rand(-.16, .42) * size, SILVER,
        { vx: -e.dir * rand(20, 130), vy: rand(-30, 20), r: rand(12, 46), grow: 24, a: .2, life: rand(.7, 1.7) }));
      fx.every(e, 's', 55, dt, () => fx.spark(x - e.dir * rand(-.45, .45) * size, y + rand(-.45, .4) * size, WHITE,
        { vx: -e.dir * rand(0, 90), vy: rand(-20, 50), r: rand(2, 6), life: rand(.5, 1.4) }));
    },
  },

  leviosa: {
    life: 9,
    start: (fx, x, y) => { fx.burst(x, y, GOLD, 40, 260); return { fx: clamp(x, 80, fx.w - 80), fy: fx.h + 80 }; },
    draw(fx, e, dt) {
      const g = fx.ctx, len = fx.u * .3, leaving = e.t > 7.6;
      const ty = leaving ? fx.h + len : fx.wand.y - len * .6, k = 1 - Math.exp(-dt * (leaving ? 1.4 : 1.8));
      e.fx += (fx.wand.x + Math.sin(e.t * 1.3) * 40 - e.fx) * k;
      e.fy += (ty + Math.sin(e.t * 2.1) * 14 - e.fy) * k;
      g.save();
      fx.glow(e.fx, e.fy, len * .9, GOLD, .28);
      g.globalCompositeOperation = 'source-over';
      g.translate(e.fx, e.fy); g.rotate(.5 + Math.sin(e.t * 1.7) * .3);
      feather(g, len);
      g.restore();
      fx.every(e, 'n', 26, dt, () => fx.spark(e.fx + rand(-.3, .3) * len, e.fy + rand(0, .5) * len, GOLD,
        { vy: rand(10, 70), vx: rand(-15, 15), r: rand(2, 7), life: rand(.5, 1.3) }));
    },
  },

  expelliarmus: {
    life: 1.1,
    dark: () => .25,
    start: (fx, x, y, o) => { fx.kick(9, null); return { dir: o.dir || (x < fx.w / 2 ? 1 : -1) }; },
    draw(fx, e) {
      const len = fx.w * 1.1, head = clamp(e.t / .22), tail = clamp((e.t - .4) / .4);
      const X = k => e.x0 + e.dir * len * k, Y = k => e.y0 - k * fx.h * .08;
      if (tail < 1) fx.bolt(X(tail), Y(tail), X(head), Y(head), RED, 7 * (1 - tail * .6), fx.u * .03);
      fx.glow(X(head), Y(head), fx.u * .22, RED, 1 - tail);
      fx.glow(e.x0, e.y0, fx.u * .2, RED, 1 - e.t * 1.6);
      fx.ring(e.x0, e.y0, e.t * fx.u * .7, RED, 3, .7 - e.t);
      if (e.t < .4) for (let i = 0; i < 5; i++) {
        const k = rand(0, head);
        fx.spark(X(k), Y(k), RED, { vx: rand(-90, 90), vy: rand(-160, 160), gy: 200, r: rand(3, 9) });
      }
    },
  },

  incendio: {
    life: 4,
    dark: () => .3,
    draw(fx, e, dt) {
      const { x, y } = fx.wand, on = clamp((3.3 - e.t) * 3), u = fx.u;
      fx.glow(x, y - u * .15, u * .5, FIRE, .32 * on);
      fx.glow(x, y, u * .08, '255,220,150', on);
      if (e.t < 3.3) fx.every(e, 'n', 170, dt, () => {
        const a = -Math.PI / 2 + rand(-.3, .3), v = u * rand(.5, 1.25);
        fx.spark(x + rand(-6, 6), y, Math.random() < .55 ? FIRE : EMBER,
          { vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 1.2, gy: -u * .3, r: u * rand(.035, .07), grow: u * .12, a: .3, life: rand(.4, .95) });
      });
      if (e.t < 3.3) fx.every(e, 's', 30, dt, () => fx.spark(x, y, GOLD,
        { vx: rand(-.3, .3) * u, vy: -u * rand(.5, 1.5), gy: u * .3, r: rand(2, 5), life: rand(.8, 1.6) }));
    },
  },

  avada: {
    life: 1.7,
    dark: () => .6,
    start(fx, x, y) {
      const dir = x < fx.w / 2 ? 1 : -1;
      fx.kick(14, GREEN);
      return { x1: dir > 0 ? fx.w + 40 : -40, y1: fx.h * rand(.25, .6) };
    },
    draw(fx, e) {
      const k = clamp((1.5 - e.t) / .6), head = clamp(e.t / .16);
      const hx = e.x0 + (e.x1 - e.x0) * head, hy = e.y0 + (e.y1 - e.y0) * head;
      fx.glow(e.x0, e.y0, fx.u * .6, GREEN, .5 * k);
      fx.glow(e.x0, e.y0, fx.u * .13, WHITE, k);
      if (k <= 0) return;
      fx.bolt(e.x0, e.y0, hx, hy, GREEN, 9 * k, fx.u * .05);
      fx.bolt(e.x0, e.y0, hx, hy, GREEN, 3 * k, fx.u * .11);
      const q = Math.random();
      fx.spark(e.x0 + (hx - e.x0) * q, e.y0 + (hy - e.y0) * q, GREEN, { vx: rand(-150, 150), vy: rand(-150, 150), r: rand(4, 14) });
    },
  },

  protego: {
    draw(fx, e, dt) {
      const g = fx.ctx, grow = 1 - (1 - clamp(e.t / .35)) ** 3, a = e.fade;
      const r = Math.max(e.size * 2.5, fx.u * .3) * grow * (e.released ? 1 + (1 - a) * .3 : 1);
      const f = g.createRadialGradient(e.x, e.y, r * .2, e.x, e.y, r);
      f.addColorStop(0, 'rgba(120,190,255,.03)'); f.addColorStop(.75, `rgba(110,180,255,${.13 * a})`);
      f.addColorStop(.97, `rgba(190,225,255,${.5 * a})`); f.addColorStop(1, 'rgba(190,225,255,0)');
      g.fillStyle = f; g.beginPath(); g.arc(e.x, e.y, r, 0, TAU); g.fill();
      fx.ring(e.x, e.y, r * .97, '190,225,255', 2, .8 * a);
      for (let i = 0; i < 3; i++) { // ripples spreading over the surface
        const k = (e.t * .45 + i / 3) % 1;
        fx.ring(e.x, e.y, r * k, '150,205,255', 1.5, .4 * a * (1 - k));
      }
      for (let i = 0; i < 6; i++) {
        const s = e.t * (i % 2 ? .7 : -.5) + i * 1.05;
        g.beginPath(); g.ellipse(e.x, e.y, r * .95, r * (.25 + .11 * i), i * .52, s, s + 1.1);
        g.strokeStyle = `rgba(200,230,255,${.28 * a})`; g.lineWidth = 2; g.stroke();
      }
      fx.every(e, 'n', 18, dt, () => {
        const q = rand(0, TAU);
        fx.spark(e.x + Math.cos(q) * r, e.y + Math.sin(q) * r, SILVER, { vy: -30, r: rand(3, 8) });
      });
    },
  },

  rasengan: {
    dark: () => .3,
    release(fx, e) {
      fx.burst(e.x, e.y - e.size * .55, BLUE, 90, 800);
      fx.kick(8, null);
    },
    draw(fx, e, dt) {
      const g = fx.ctx, p = e.power * (e.released ? e.fade : 1), r = e.size * (.25 + .6 * p);
      const x = e.x + rand(-1, 1) * p * 2, y = e.y - e.size * .55 + rand(-1, 1) * p * 2;
      fx.glow(x, y, r * 3.2, BLUE, .5 * p);
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, `rgba(240,250,255,${.95 * p})`); f.addColorStop(.4, `rgba(130,200,255,${.6 * p})`);
      f.addColorStop(.9, `rgba(50,130,255,${.4 * p})`); f.addColorStop(1, `rgba(180,225,255,${.85 * p})`);
      g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      g.lineCap = 'round';
      for (let i = 0; i < 16; i++) { // chakra streams on tilted orbits
        const s = e.t * (9 + i % 5 * 2) * (i % 2 ? 1 : -1) + i * 2.4;
        g.beginPath(); g.ellipse(x, y, r * (.5 + i % 4 * .16), r * (.15 + i % 5 * .17), i * .8 + e.t * 1.5, s, s + 1.9);
        g.strokeStyle = `rgba(225,243,255,${(.3 + i % 3 * .2) * p})`; g.lineWidth = 1 + i % 3; g.stroke();
      }
      if (!e.released) fx.every(e, 'n', 70, dt, () => {
        const q = rand(0, TAU), d = r * rand(1.8, 3.4); // drawn in with a spiral
        fx.spark(x + Math.cos(q) * d, y + Math.sin(q) * d, BLUE, {
          vx: -Math.cos(q) * d * 2.4 - Math.sin(q) * d * 2.4, vy: -Math.sin(q) * d * 2.4 + Math.cos(q) * d * 2.4,
          drag: .5, r: rand(3, 8), life: .38,
        });
      });
    },
  },

  kamehameha: { // charging
    dark: e => .25 + .35 * e.power,
    draw(fx, e, dt) {
      const p = e.power * e.fade, r = e.size * (.15 + .45 * p) * (1 + Math.sin(e.t * 30) * .05);
      fx.glow(e.x, e.y, r * 5, BLUE, .6 * p);
      fx.glow(e.x, e.y, r * 2.2, '160,215,255', p);
      fx.glow(e.x, e.y, r * 1.3, WHITE, p);
      const g = fx.ctx;
      for (let i = 0; i < 9; i++) {
        const a = i * .7 + e.t * .8, l = r * (2.5 + 1.6 * Math.sin(e.t * 7 + i * 2));
        const f = g.createLinearGradient(e.x, e.y, e.x + Math.cos(a) * l, e.y + Math.sin(a) * l);
        f.addColorStop(0, `rgba(200,235,255,${.55 * p})`); f.addColorStop(1, 'rgba(80,170,255,0)');
        g.strokeStyle = f; g.lineWidth = 3;
        g.beginPath(); g.moveTo(e.x, e.y); g.lineTo(e.x + Math.cos(a) * l, e.y + Math.sin(a) * l); g.stroke();
      }
      if (!e.released) fx.every(e, 'n', 90, dt, () => {
        const q = rand(0, TAU), d = fx.u * rand(.2, .5);
        fx.spark(e.x + Math.cos(q) * d, e.y + Math.sin(q) * d, BLUE,
          { vx: -Math.cos(q) * d * 2, vy: -Math.sin(q) * d * 2, drag: 0, r: rand(3, 9), life: .48 });
      });
    },
  },

  beam: {
    life: 2.9,
    dark: () => .55,
    draw(fx, e, dt) {
      const g = fx.ctx, k = clamp(e.t / .12) * clamp((2.8 - e.t) / .5);
      const head = e.x + e.dir * fx.w * 1.2 * clamp(e.t / .3);
      const w = Math.max(e.size * .75, fx.u * .1) * k * (1 + Math.sin(e.t * 45) * .05);
      for (const [s, c, a] of [[3, BLUE, .16], [1.9, BLUE, .32], [1.15, '150,215,255', .7], [.6, WHITE, 1]]) {
        const h = w * s, f = g.createLinearGradient(0, e.y - h, 0, e.y + h);
        f.addColorStop(0, `rgba(${c},0)`); f.addColorStop(.35, `rgba(${c},${a})`);
        f.addColorStop(.65, `rgba(${c},${a})`); f.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = f;
        g.beginPath(); g.moveTo(e.x, e.y);
        g.quadraticCurveTo(e.x + e.dir * w * 1.5, e.y - h, e.x + e.dir * w * 3, e.y - h);
        g.lineTo(head, e.y - h); g.lineTo(head, e.y + h); g.lineTo(e.x + e.dir * w * 3, e.y + h);
        g.quadraticCurveTo(e.x + e.dir * w * 1.5, e.y + h, e.x, e.y);
        g.fill();
      }
      fx.glow(e.x, e.y, w * 3.2, '150,215,255', .9 * k);
      fx.glow(e.x, e.y, w * 1.6, WHITE, k);
      if (k > .4) {
        if (!calm) fx.shake = Math.max(fx.shake, 4);
        fx.every(e, 'n', 120, dt, () => fx.spark(e.x + e.dir * rand(0, fx.w), e.y + rand(-1, 1) * w, '150,215,255',
          { vx: e.dir * rand(500, 1300), vy: rand(-90, 90), drag: .5, r: rand(3, 11), life: rand(.2, .6) }));
      }
    },
  },
};
