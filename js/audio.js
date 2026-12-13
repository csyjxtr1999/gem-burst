// Синтезированные звуки на WebAudio — без файлов, работает офлайн
let ctx = null, master = null, enabled = true, noiseBuf = null;
const lastPlayed = {};

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  wake();
}

// Работающий AudioContext держит звуковой тракт телефона включённым, даже когда ничего не играет.
// Через несколько секунд тишины усыпляем его; будит любое касание (unlock) или новый звук.
let sleepTimer = 0;
function wake() {
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => { if (ctx.state === 'running') ctx.suspend(); }, 4000);
}

export function setEnabled(v) { enabled = v; }

function throttle(key, ms) {
  const now = performance.now();
  if (lastPlayed[key] && now - lastPlayed[key] < ms) return true;
  lastPlayed[key] = now;
  return false;
}

function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
  if (!ctx || !enabled) return;
  wake();
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

function noise(dur, vol = 0.3, f1 = 1000, f2 = null, type = 'lowpass', delay = 0) {
  if (!ctx || !enabled) return;
  wake();
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type;
  f.frequency.setValueAtTime(f1, t);
  if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t); s.stop(t + dur + 0.05);
}

export const sfx = {
  click() { tone(760, 0.06, 'triangle', 0.15); },
  swap() { tone(420, 0.09, 'triangle', 0.14, 760); },
  invalid() { tone(240, 0.09, 'square', 0.07, 170); tone(200, 0.12, 'square', 0.07, 130, 0.08); },
  pop(i = 0) {
    if (throttle('pop', 40)) return;
    const f = 520 * Math.pow(1.122, Math.min(i, 14));
    tone(f, 0.13, 'sine', 0.22, f * 1.6); tone(f * 2, 0.07, 'triangle', 0.06);
  },
  create() { tone(660, 0.1, 'triangle', 0.2, 990); tone(990, 0.16, 'triangle', 0.15, 1480, 0.07); },
  rocket() { if (throttle('rocket', 60)) return; noise(0.4, 0.22, 3500, 300, 'bandpass'); tone(1100, 0.32, 'sawtooth', 0.04, 180); },
  bomb() { if (throttle('bomb', 70)) return; noise(0.7, 0.55, 900, 50, 'lowpass'); tone(130, 0.45, 'sine', 0.45, 35); },
  zap() { if (throttle('zap', 80)) return; for (let i = 0; i < 6; i++) tone(1300 + Math.random() * 900, 0.05, 'square', 0.05, 400, i * 0.035); noise(0.35, 0.14, 6000, 1800, 'highpass'); },
  prop() { if (throttle('prop', 60)) return; tone(260, 0.35, 'sawtooth', 0.05, 950); noise(0.3, 0.06, 2000, 4000, 'bandpass'); },
  crate() { if (throttle('crate', 50)) return; noise(0.14, 0.32, 1600, 350, 'bandpass'); tone(190, 0.09, 'square', 0.07, 110); },
  ice() { if (throttle('ice', 50)) return; tone(2200, 0.08, 'sine', 0.08, 3200); noise(0.12, 0.12, 7000, 3000, 'highpass'); },
  combo(n) { [0, 4, 7, 12].slice(0, Math.min(4, n)).forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.18, 'triangle', 0.16, null, i * 0.06)); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.3, 'triangle', 0.24, null, i * 0.11)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.2, null, i * 0.2)); },
  star(i) { tone(880 * Math.pow(1.26, i), 0.35, 'triangle', 0.25); tone(1760 * Math.pow(1.26, i), 0.2, 'sine', 0.08, null, 0.05); },
  coin() { tone(1320, 0.07, 'square', 0.07); tone(1760, 0.12, 'square', 0.07, null, 0.06); },
  land() { if (throttle('land', 90)) return; tone(150, 0.05, 'sine', 0.06, 90); },
  slime() { if (throttle('slime', 60)) return; tone(260, 0.16, 'sine', 0.16, 90); noise(0.12, 0.12, 700, 250, 'lowpass'); },
  chain() { if (throttle('chain', 50)) return; tone(1500, 0.06, 'square', 0.05, 2400); tone(900, 0.1, 'triangle', 0.1, 500, 0.03); noise(0.1, 0.1, 5000, 2500, 'highpass'); },
  key() { [988, 1319, 1976].forEach((f, i) => tone(f, 0.22, 'triangle', 0.18, null, i * 0.07)); },
  arrow() { noise(0.3, 0.2, 1200, 5000, 'bandpass'); tone(700, 0.25, 'sine', 0.06, 1400); },
  comet() { noise(0.55, 0.25, 5000, 400, 'bandpass'); tone(1400, 0.5, 'sawtooth', 0.04, 120); },
  fanfare() { [523, 523, 523, 698, 880, 784, 1047].forEach((f, i) => tone(f, i > 3 ? 0.4 : 0.16, 'triangle', 0.22, null, [0, 0.14, 0.28, 0.42, 0.6, 0.78, 0.96][i])); },
};

export function vibrate(ms) {
  if (enabled && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }
}
