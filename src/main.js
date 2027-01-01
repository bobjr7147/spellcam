import { GestureEngine, describeHand } from './gestures.js';
import { Effects } from './effects.js';
import { play, sound, unlock } from './audio.js';

const $ = id => document.getElementById(id);
const video = $('video'), stage = $('stage');
const fx = new Effects(stage), engine = new GestureEngine();
const clock = () => performance.now() / 1000;

// Icons: the stroke to draw (dot marks the start) or the hand shape to hold.
const palm = '<path d="M16 42c-5-5-8-11-9-16 3-1 5 1 8 6V13q2-3 4 0v11V9q2-3 4 0v15V11q2-3 4 0v14V16q2-3 4 0v16c0 6-2 8-4 11z"/>';
const BOOK = [
  ['patronus', 'Expecto Patronum', 'Draw a circle', '<path d="M24 9a15 15 0 1 1-9 3"/><circle class="dot" cx="24" cy="9" r="4"/>'],
  ['lumos', 'Lumos', 'Point and hold still', '<path d="M18 42V31c-4-3-5-7-2-10l4 2V10q3-4 6 0v12h7q4 1 3 7l-3 13z"/><path d="M23 4V1M14 7l-2-2M32 7l2-2"/>'],
  ['nox', 'Nox', 'Make the other hand a fist too', '<path d="M15 42V33c-5-5-5-14 0-17h17q5 1 4 9c0 5-1 7-4 10v7zM21 16v8M27 16v8M15 27h9"/>'],
  ['leviosa', 'Wingardium Leviosa', 'Draw a tick: swish, flick', '<path d="M8 24l10 15L41 9"/><circle class="dot" cx="8" cy="24" r="4"/>'],
  ['expelliarmus', 'Expelliarmus', 'Slash sideways, fast', '<path d="M7 24h33M32 16l8 8-8 8"/><circle class="dot" cx="7" cy="24" r="4"/>'],
  ['incendio', 'Incendio', 'Draw a peak, like a flame', '<path d="M8 39L24 9l16 30"/><circle class="dot" cx="8" cy="39" r="4"/>'],
  ['protego', 'Protego', 'Hold up an open palm', palm],
  ['avada', 'Avada Kedavra', 'Draw a Z', '<path d="M10 10h28L10 38h28"/><circle class="dot" cx="10" cy="10" r="4"/>'],
  ['rasengan', 'Rasengan', 'Hold an invisible ball', '<circle cx="24" cy="18" r="11"/><path d="M17 20c2-8 12-8 13-2M31 15c-2 9-12 8-13 3M7 20c0 13 7 19 17 19s17-6 17-19"/>'],
  ['kamehameha', 'Kamehameha', 'Cup both hands, then thrust', '<circle class="dot" cx="24" cy="24" r="6"/><path d="M15 10C6 16 6 32 15 38M33 10c9 6 9 22 0 28M24 11V6M24 42v-5"/>'],
];
const NAMES = Object.fromEntries(BOOK.map(b => [b[0], b[1]]));
const HOLDS = { protego: 3, rasengan: 3, kamehameha: 1.8 };

let needFist = true;
try { needFist = localStorage.getItem('needFist') !== 'no'; } catch { /* storage blocked */ }
engine.needFist = needFist;

let mode = null, tracker = null, lastFrame = -1, mouseHand = null, demo = null, spokenTimer;
const holding = {}; // spell -> when it was last held, so it is announced once

function announce(spell, cue = spell) {
  const el = $('spoken');
  el.textContent = NAMES[spell] + (cue === 'beam' ? '!' : '');
  el.classList.add('show');
  clearTimeout(spokenTimer);
  spokenTimer = setTimeout(() => el.classList.remove('show'), 1800);
  const card = document.querySelector(`[data-spell=${spell}]`);
  card.classList.add('cast');
  setTimeout(() => card.classList.remove('cast'), 1200);
  play(cue);
}

function handle(ev) {
  const { type, spell, x, y } = ev;
  if (type === 'ready') { play('ready'); return; }
  if (type === 'fizzle') { fx.fizzle(x, y); play('fizzle'); return; }
  if (type === 'hold') {
    if (!(clock() - holding[spell] < .6)) announce(spell);
    holding[spell] = clock();
    fx.hold(spell, x, y, ev.size);
  } else if (type === 'fire') {
    fx.fire(x, y, ev.dx, ev.size);
    announce('kamehameha', 'beam');
  } else {
    fx.cast(spell, x, y, { dir: ev.dir });
    announce(spell);
  }
}

// ---- camera and tracking
async function loadTracker() {
  const { FilesetResolver, HandLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs');
  const base = new URL('../vendor/mediapipe/', import.meta.url).href;
  const files = await FilesetResolver.forVisionTasks(base + 'wasm');
  const make = delegate => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + 'hand_landmarker.task', delegate },
    runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .5, minTrackingConfidence: .4, minHandPresenceConfidence: .4,
  });
  try { return await make('GPU'); } catch { return make('CPU'); }
}

const CAMERA_ERRORS = {
  NotAllowedError: 'The camera is blocked. Allow it for this page in your browser’s address bar, then try again.',
  NotFoundError: 'No camera was found. Plug one in, or use the mouse instead.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
};
async function startCamera() {
  const b = $('start');
  $('error').hidden = true;
  b.disabled = true;
  b.textContent = 'Starting…';
  let stream;
  try {
    if (!navigator.mediaDevices) throw new Error('The camera only works over https or on localhost. Open the page that way.');
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } }, audio: false,
    });
    video.srcObject = stream;
    await video.play();
    tracker ??= await loadTracker();
    begin('camera');
  } catch (err) {
    console.error(err);
    stream?.getTracks().forEach(t => t.stop());
    video.srcObject = null;
    $('error').textContent = CAMERA_ERRORS[err.name] ||
      (stream ? 'Hand tracking could not load. Reload the page to try again.' : err.message);
    $('error').hidden = false;
  }
  b.disabled = false;
  b.textContent = 'Turn on camera';
}

function begin(m) {
  mode = m;
  document.body.classList.remove('intro');
  document.body.classList.toggle('mouse', m === 'mouse');
  showTip();
}

function showTip() {
  $('tip').textContent = mode === 'mouse' ? 'Press and drag to draw. Click a spell to see it.'
    : needFist ? 'Make a fist with one hand to switch magic on. Cast with the other, then open the fist.'
      : 'Hold your finger still until it glows, draw, then stop.';
  $('trigger').hidden = mode === 'mouse';
  $('trigger').textContent = needFist ? 'Trigger: fist' : 'Trigger: hold still';
  document.querySelector('[data-spell=nox] span').textContent = needFist ? 'Make both hands fists' : 'Make a fist';
}

// What the app can see right now, so a spell that won't start explains itself.
function statusText(hands, t) {
  if (t - noHandsSince > 1.5) return 'Hold your hands up where the camera can see them';
  if (!hands.length || t < engine.cooldown) return '';
  if (engine.charging) return `${NAMES[engine.charging.spell]}: keep holding`;
  if (engine.phase === 'drawing') return 'Drawing';
  if (engine.phase === 'ready') return 'Ready: draw a shape';
  if (!engine.on) return 'Make a fist with your other hand to cast';
  if (engine.phase === 'steady') return 'Hold your finger still';
  return needFist ? 'Fist seen: now point, or hold a pose' : 'Point with one finger, or hold a pose';
}

let statusNext = '', statusSince = 0;
function showStatus(msg, t) { // wait for it to settle, so it doesn't flicker
  if (msg !== statusNext) { statusNext = msg; statusSince = t; }
  if (t - statusSince > .15 && $('status').textContent !== msg) $('status').textContent = msg;
}

function readHands() {
  const r = tracker.detectForVideo(video, performance.now());
  // Same crop and mirroring the browser applies to the video element.
  const s = Math.max(fx.w / video.videoWidth, fx.h / video.videoHeight);
  const ox = (fx.w - video.videoWidth * s) / 2, oy = (fx.h - video.videoHeight * s) / 2;
  return r.landmarks.map((l, i) => describeHand(
    l.map(p => ({ x: fx.w - (p.x * video.videoWidth * s + ox), y: p.y * video.videoHeight * s + oy })),
    r.worldLandmarks[i]));
}

// ---- main loop
let prev = clock(), noHandsSince = clock();
function tick() {
  const t = clock(), dt = Math.min(.05, t - prev);
  prev = t;
  let hands = null;
  if (mode === 'mouse') hands = mouseHand ? [mouseHand] : [];
  else if (mode === 'camera' && video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    hands = readHands();
  }
  if (hands) {
    const wand = hands.find(h => h.pose === 'point');
    if (wand) fx.wand = wand.tip;
    else if (hands[0]) fx.wand = hands[0].tip;
    if (hands.length) noHandsSince = t;
    if (!demo) for (const ev of engine.update(hands, t, fx.u)) handle(ev);
    if (mode === 'camera') {
      showStatus(statusText(hands, t), t);
    }
  }
  if (demo) { // a hold spell started from the spellbook
    const { spell, until, x, y } = demo, size = fx.u * .16;
    if (t < until) handle({ type: 'hold', spell, x, y, size });
    else {
      if (spell === 'kamehameha') handle({ type: 'fire', x, y, dx: 1, size });
      demo = null;
    }
  }
  fx.frame(dt, engine.trail, mode === 'camera' && !demo ? engine : null);
  requestAnimationFrame(tick);
}

function castFromBook(spell) {
  unlock();
  demo = null;
  if (HOLDS[spell]) {
    demo = { spell, until: clock() + HOLDS[spell], x: fx.w * (spell === 'kamehameha' ? .25 : .5), y: fx.h * .42 };
    return;
  }
  if (mode === 'mouse' || clock() - noHandsSince > .5) fx.wand = { x: fx.w * .5, y: fx.h * .5 };
  engine.lit = spell === 'lumos' || (spell !== 'nox' && engine.lit);
  const edge = ['patronus', 'avada', 'expelliarmus'].includes(spell);
  handle({ type: 'cast', spell, x: edge ? fx.w * .2 : fx.wand.x, y: edge ? fx.h * .4 : fx.wand.y, dir: 1 });
}

// ---- controls
for (const [id, name, how, icon] of BOOK) {
  const b = document.createElement('button');
  b.className = 'card';
  b.dataset.spell = id;
  b.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${icon}</svg><b>${name}</b><span>${how}</span>`;
  b.onclick = () => castFromBook(id);
  $('cards').append(b);
}
$('start').onclick = () => { unlock(); startCamera(); };
$('nocam').onclick = () => { unlock(); begin('mouse'); };
$('sound').onclick = () => {
  sound.on = !sound.on;
  $('sound').textContent = sound.on ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', sound.on);
};
$('trigger').onclick = () => {
  engine.needFist = needFist = !needFist;
  try { localStorage.setItem('needFist', needFist ? 'yes' : 'no'); } catch { /* storage blocked */ }
  showTip();
};
$('toggle').onclick = () => {
  const closed = $('book').classList.toggle('closed');
  $('toggle').textContent = closed ? 'Show spells' : 'Hide spells';
  $('toggle').setAttribute('aria-expanded', !closed);
};
const mouseAt = e => { mouseHand = { pose: 'point', armed: true, tip: { x: e.clientX, y: e.clientY } }; };
stage.onpointerdown = e => { if (mode === 'mouse') { stage.setPointerCapture(e.pointerId); mouseAt(e); } };
stage.onpointermove = e => { if (mouseHand) mouseAt(e); };
stage.onpointerup = stage.onpointercancel = () => { mouseHand = null; };

const fit = () => {
  fx.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 1.5));
  fx.floor = innerHeight - $('book').offsetHeight;
};
addEventListener('resize', fit);
new ResizeObserver(() => { fx.floor = innerHeight - $('book').offsetHeight; }).observe($('book'));
fit();
tick();
