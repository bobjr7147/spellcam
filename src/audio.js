// Spell sounds, synthesised on the fly so there are no audio files.
let ac, out, noiseBuf;
export const sound = { on: true };

export function unlock() {
  if (!ac) {
    try { ac = new AudioContext(); } catch { return; }
    out = ac.createDynamicsCompressor();
    const v = ac.createGain(); v.gain.value = .5;
    out.connect(v).connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  ac.resume();
}

function env(at, dur, vol, attack) {
  const g = ac.createGain();
  g.gain.setValueAtTime(.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(.0001, at + dur);
  g.connect(out);
  return g;
}
function tone(f0, f1, dur, vol = .2, { type = 'sine', delay = 0, attack = .02 } = {}) {
  const t = ac.currentTime + delay, o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(env(t, dur, vol, attack)); o.start(t); o.stop(t + dur);
}
function noise(f0, f1, dur, vol = .3, { q = 1, delay = 0, attack = .03 } = {}) {
  const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter();
  s.buffer = noiseBuf; s.loop = true;
  f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  s.connect(f).connect(env(t, dur, vol, attack)); s.start(t); s.stop(t + dur);
}
const chime = (notes, gap, dur, vol) => notes.forEach((n, i) => tone(n, n, dur, vol, { delay: i * gap }));

const SOUNDS = {
  lumos: () => chime([880, 1319, 1760], .06, 1, .1),
  nox: () => tone(700, 160, .4, .15),
  patronus: () => { chime([294, 440, 587, 740, 880, 1175], .14, 3.4, .1); noise(400, 2600, 3, .12, { attack: 1 }); },
  leviosa: () => chime([523, 659, 784, 1047, 1319], .1, 1.1, .09),
  expelliarmus: () => { noise(3200, 300, .5, .7); tone(900, 90, .45, .22, { type: 'sawtooth' }); },
  incendio: () => { noise(260, 700, 3.3, .8, { q: .6, attack: .25 }); },
  avada: () => { noise(5000, 200, 1.1, .7); tone(140, 42, 1.4, .4, { type: 'sawtooth' }); },
  protego: () => { tone(220, 440, .9, .18); tone(331, 660, .9, .1); },
  rasengan: () => { noise(500, 2400, 1.6, .4, { q: 4, attack: .5 }); tone(180, 520, 1.5, .1, { type: 'triangle', attack: .5 }); },
  kamehameha: () => { tone(90, 420, 3, .16, { type: 'sawtooth', attack: 1 }); noise(300, 1800, 3, .2, { q: 3, attack: 1 }); },
  beam: () => { noise(1400, 260, 2.8, 1, { q: .5 }); tone(75, 48, 2.7, .5, { type: 'sawtooth' }); },
  ready: () => tone(1250, 1500, .12, .06),
  fizzle: () => noise(900, 300, .25, .15),
};
export function play(name) {
  if (sound.on && ac) SOUNDS[name]?.();
}
