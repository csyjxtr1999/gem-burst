import { COLS, ROWS, generateLevel, setCalibration, hasCalibration } from './levels.js';
import { sfx, unlock, setEnabled, vibrate } from './audio.js';
import { initSky } from './sky.js';
import { COLORS, RAINBOW, PIECES, IMG, imgSrc, loadImages, makeGemSprite, drawSpecial, drawCrate, drawIce, canvasIcon, roundRectPath } from './gfx.js';

const $ = s => document.querySelector(s);
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pickR = a => a[Math.floor(Math.random() * a.length)];
const shuffleArr = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const DIRS4 = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/* ================= Сохранение ================= */
const SAVE_KEY = 'gemburst-save-v1';
const DEFAULT_SAVE = {
  level: 1, coins: 300, stars: {}, sound: true,
  tools: { hammer: 3, row: 2, col: 2, shuffle: 2 },
  pre: { rocket: 2, bomb: 2, light: 1 },
};
function loadSave() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch (e) { /* empty */ }
  return {
    ...DEFAULT_SAVE, ...s,
    tools: { ...DEFAULT_SAVE.tools, ...(s.tools || {}) },
    pre: { ...DEFAULT_SAVE.pre, ...(s.pre || {}) },
    stars: { ...(s.stars || {}) },
  };
}
const save = loadSave();
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* quota */ } };
setEnabled(save.sound);

/* ================= Калибровка уровней за пределами таблицы ================= */
const CALIB_KEY = 'gemburst-calib-v1';
let calibCache = {};
try { calibCache = JSON.parse(localStorage.getItem(CALIB_KEY)) || {}; } catch (e) { /* empty */ }
for (const k in calibCache) setCalibration(+k, calibCache[k]);
let calibWorker = null;
const calibWaiters = new Map();
function releaseWaiters(n) {
  const ws = calibWaiters.get(n);
  if (ws) { calibWaiters.delete(n); ws.forEach(f => f()); }
}
function getCalibWorker() {
  if (calibWorker !== null) return calibWorker;
  try {
    calibWorker = new Worker(new URL('./calib-worker.js', import.meta.url), { type: 'module' });
    calibWorker.onmessage = e => {
      const { n, moves, scale } = e.data;
      setCalibration(n, { moves, scale });
      calibCache[n] = { moves, scale };
      for (const k in calibCache) if (+k < save.level - 30) delete calibCache[k];
      try { localStorage.setItem(CALIB_KEY, JSON.stringify(calibCache)); } catch (err) { /* quota */ }
      releaseWaiters(n);
    };
    calibWorker.onerror = () => { calibWorker = false; [...calibWaiters.keys()].forEach(releaseWaiters); };
  } catch (e) { calibWorker = false; }
  return calibWorker;
}
// Промис завершается, когда уровень откалиброван (или калибровка невозможна — тогда используется формула)
function ensureCalibrated(n) {
  if (hasCalibration(n)) return Promise.resolve();
  const w = getCalibWorker();
  if (!w) return Promise.resolve();
  return new Promise(res => {
    if (!calibWaiters.has(n)) { calibWaiters.set(n, []); w.postMessage({ n }); }
    calibWaiters.get(n).push(res);
  });
}
const prefetchLevels = () => { ensureCalibrated(save.level); ensureCalibrated(save.level + 1); };

const TOOL_PRICE = { hammer: 150, row: 200, col: 200, shuffle: 100 };
const PRE_PRICE = { rocket: 120, bomb: 150, light: 250 };
const EXTRA_MOVES_PRICE = 150;

/* ================= Твины / таймеры ================= */
const ease = {
  linear: k => k,
  inQuad: k => k * k,
  outQuad: k => k * (2 - k),
  inOutQuad: k => (k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k),
  outBack: k => { const s = 1.9; k -= 1; return k * k * ((s + 1) * k + s) + 1; },
};
const tweens = [], timers = [];
function tween(obj, to, dur, fn = ease.outQuad) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    if (tw.obj !== obj) continue;
    for (const k in to) delete tw.to[k];
    if (!Object.keys(tw.to).length) { tweens.splice(i, 1); tw.res(); }
  }
  return new Promise(res => {
    const from = {};
    for (const k in to) from[k] = obj[k];
    tweens.push({ obj, from, to: { ...to }, dur: Math.max(dur, 0.001), t: 0, fn, res });
  });
}
const wait = sec => new Promise(res => timers.push({ t: sec, res }));
function updateTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.dur), e = tw.fn(k);
    for (const p in tw.to) tw.obj[p] = tw.from[p] + (tw.to[p] - tw.from[p]) * e;
    if (k >= 1) { tweens.splice(i, 1); tw.res(); }
  }
  for (let i = timers.length - 1; i >= 0; i--) {
    timers[i].t -= dt;
    if (timers[i].t <= 0) { const r = timers[i].res; timers.splice(i, 1); r(); }
  }
}

/* ================= Canvas ================= */
const canvas = $('#board');
const ctx = canvas.getContext('2d');
let TS = 44, DPR = 1, sprites = [];

function resize() {
  const wrap = $('#boardWrap');
  const rect = wrap.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  DPR = Math.min(window.devicePixelRatio || 1, 3);
  const pad = 4;
  TS = Math.max(20, Math.floor(Math.min((rect.width - pad * 2) / COLS, (rect.height - pad * 2) / ROWS)));
  const w = TS * COLS, h = TS * ROWS;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.round(w * DPR);
  canvas.height = Math.round(h * DPR);
  sprites = COLORS.map((_, i) => makeGemSprite(i, Math.round(TS * DPR)));
}
window.addEventListener('resize', () => { if (state !== 'menu') resize(); });

/* ================= Иконки для UI ================= */
const icons = {};
function buildIcons() {
  icons.gem = PIECES.map(imgSrc);
  icons.ice = canvasIcon(96, (c, s) => drawIce(c, 4, 4, s - 8, 2));
  icons.crate = imgSrc('package');
  icons.rocket = imgSrc('rocket');
  icons.bomb = imgSrc('bomb');
  icons.light = canvasIcon(128, (c, s) => { c.translate(s / 2, s / 2); drawSpecial(c, { special: 'light', color: 0, id: 0 }, s, 0.3, []); });
}

/* ================= Состояние игры ================= */
let state = 'menu';           // menu | play
let level = null, grid = [], moves = 0, score = 0, goals = [];
let busy = true, selected = null, activeTool = null;
let idleTime = 0, hintMove = null, hudDirty = true;
let tileId = 0;
const dying = [], particles = [], fx = [];
let shake = 0, flash = 0, time = 0;

function newTile(color, special = null) {
  return { id: ++tileId, color, special, x: 0, y: 0, scale: 1, alpha: 1, sx: 1, sy: 1, activated: false, flash: 0 };
}
const inB = (r, c) => r >= 0 && c >= 0 && r < ROWS && c < COLS;
const cellAt = (r, c) => (inB(r, c) ? grid[r][c] : null);
const swappable = (r, c) => { const cl = cellAt(r, c); return !!(cl && cl.p && !cl.crate && cl.tile); };
const randColor = () => Math.floor(Math.random() * level.colors);
function colorAt(r, c) {
  if (!inB(r, c)) return -1;
  const t = grid[r][c].tile;
  return t && t.special !== 'light' && !t.activated ? t.color : -1;
}

/* ================= Поиск совпадений ================= */
function findGroups() {
  const parent = new Map();
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = x => { if (!parent.has(x)) parent.set(x, x); };
  const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const runs = [], squares = [];

  for (let r = 0; r < ROWS; r++) {
    let c = 0;
    while (c < COLS) {
      const col = colorAt(r, c);
      if (col < 0) { c++; continue; }
      let e = c + 1;
      while (e < COLS && colorAt(r, e) === col) e++;
      if (e - c >= 3) { const cells = []; for (let k = c; k < e; k++) cells.push(r * COLS + k); runs.push({ dir: 'h', cells, len: e - c }); }
      c = e;
    }
  }
  for (let c = 0; c < COLS; c++) {
    let r = 0;
    while (r < ROWS) {
      const col = colorAt(r, c);
      if (col < 0) { r++; continue; }
      let e = r + 1;
      while (e < ROWS && colorAt(e, c) === col) e++;
      if (e - r >= 3) { const cells = []; for (let k = r; k < e; k++) cells.push(k * COLS + c); runs.push({ dir: 'v', cells, len: e - r }); }
      r = e;
    }
  }
  for (const run of runs) { add(run.cells[0]); for (const x of run.cells) union(run.cells[0], x); }
  for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) {
    const col = colorAt(r, c);
    if (col >= 0 && colorAt(r, c + 1) === col && colorAt(r + 1, c) === col && colorAt(r + 1, c + 1) === col) {
      const cs = [r * COLS + c, r * COLS + c + 1, (r + 1) * COLS + c, (r + 1) * COLS + c + 1];
      squares.push(cs);
      for (const x of cs) union(cs[0], x);
    }
  }
  const groups = new Map();
  for (const x of parent.keys()) {
    const root = find(x);
    if (!groups.has(root)) groups.set(root, { cells: new Set(), runs: [], square: false });
    groups.get(root).cells.add(x);
  }
  for (const run of runs) groups.get(find(run.cells[0])).runs.push(run);
  for (const sq of squares) groups.get(find(sq[0])).square = true;
  return [...groups.values()];
}

function decideSpecial(g) {
  const maxLen = g.runs.reduce((m, r) => Math.max(m, r.len), 0);
  if (maxLen >= 5) return 'light';
  const hasH = g.runs.some(r => r.dir === 'h'), hasV = g.runs.some(r => r.dir === 'v');
  if (hasH && hasV) return 'bomb';
  if (maxLen === 4) return g.runs.find(r => r.len === 4).dir === 'h' ? 'rocketH' : 'rocketV';
  if (g.square) return 'prop';
  return null;
}

function tileById(id) { return grid[Math.floor(id / COLS)][id % COLS].tile; }

function pickSpawnPos(g, sp, swapIds) {
  const ok = id => { const t = tileById(id); return t && !t.special; };
  if (swapIds) for (const id of swapIds) if (g.cells.has(id) && ok(id)) return id;
  if (sp === 'bomb') {
    const cnt = new Map();
    for (const run of g.runs) for (const x of run.cells) cnt.set(x, (cnt.get(x) || 0) + 1);
    for (const [x, n] of cnt) if (n >= 2 && ok(x)) return x;
  }
  const longest = g.runs.slice().sort((a, b) => b.len - a.len)[0];
  if (longest) { const mid = longest.cells[Math.floor(longest.len / 2)]; if (ok(mid)) return mid; }
  for (const id of g.cells) if (ok(id)) return id;
  return [...g.cells][0];
}

function hasMatchAround(r, c) {
  const col = colorAt(r, c);
  if (col < 0) return false;
  let n = 1;
  for (let k = c - 1; colorAt(r, k) === col; k--) n++;
  for (let k = c + 1; colorAt(r, k) === col; k++) n++;
  if (n >= 3) return true;
  n = 1;
  for (let k = r - 1; colorAt(k, c) === col; k--) n++;
  for (let k = r + 1; colorAt(k, c) === col; k++) n++;
  if (n >= 3) return true;
  for (const [dr, dc] of [[0, 0], [0, -1], [-1, 0], [-1, -1]]) {
    const rr = r + dr, cc = c + dc;
    if (colorAt(rr, cc) === col && colorAt(rr, cc + 1) === col && colorAt(rr + 1, cc) === col && colorAt(rr + 1, cc + 1) === col) return true;
  }
  return false;
}

function findMove() {
  let specialMove = null;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const r2 = r + dr, c2 = c + dc;
      if (!swappable(r, c) || !swappable(r2, c2)) continue;
      const a = grid[r][c].tile, b = grid[r2][c2].tile;
      if (a.special || b.special) { specialMove = specialMove || { r1: r, c1: c, r2, c2 }; continue; }
      grid[r][c].tile = b; grid[r2][c2].tile = a;
      const ok = hasMatchAround(r, c) || hasMatchAround(r2, c2);
      grid[r][c].tile = a; grid[r2][c2].tile = b;
      if (ok) return { r1: r, c1: c, r2, c2 };
    }
  }
  return specialMove;
}

function createsMatchAt(r, c, col) {
  if (colorAt(r, c - 1) === col && colorAt(r, c - 2) === col) return true;
  if (colorAt(r - 1, c) === col && colorAt(r - 2, c) === col) return true;
  if (colorAt(r - 1, c) === col && colorAt(r, c - 1) === col && colorAt(r - 1, c - 1) === col) return true;
  return false;
}

function fillBoard() {
  for (let attempt = 0; attempt < 200; attempt++) {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const cell = grid[r][c];
      cell.tile = null;
      if (!cell.p || cell.crate) continue;
      let col, tries = 0;
      do { col = randColor(); tries++; } while (tries < 30 && createsMatchAt(r, c, col));
      const t = newTile(col); t.x = c; t.y = r;
      cell.tile = t;
    }
    if (!findGroups().length && findMove()) return;
  }
}

/* ================= Эффекты ================= */
function burst(x, y, color, n = 8, speed = 5, kind = null) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, v = rand(speed * 0.4, speed);
    particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: rand(0.35, 0.75), max: 0.75,
      color, size: rand(0.05, 0.13), g: 14, rot: Math.random() * TAU, vr: rand(-10, 10),
      kind: kind || (Math.random() < 0.35 ? 'star' : 'dot'),
    });
  }
}
function floatText(text, x, y, color = '#fff', size = 0.5) { fx.push({ type: 'text', text, x, y, t: 0, life: 0.9, color, size }); }

function updateFx(dt) {
  shake = Math.max(0, shake - dt * 40);
  flash = Math.max(0, flash - dt * 2.5);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t = (f.t || 0) + dt;
    if (f.type === 'rocket') {
      f.x += f.dx * f.speed * dt; f.y += f.dy * f.speed * dt;
      if (Math.random() < 0.9) particles.push({ x: f.x - f.dx * 0.3, y: f.y - f.dy * 0.3, vx: rand(-1, 1) - f.dx * 2, vy: rand(-1, 1) - f.dy * 2, life: 0.35, max: 0.35, color: pickR(['#fff3a0', '#ffb000', '#ff5a00']), size: rand(0.08, 0.16), g: 0, rot: 0, vr: 0, kind: 'dot' });
      if (f.x < -2 || f.x > COLS + 2 || f.y < -2 || f.y > ROWS + 2) fx.splice(i, 1);
    } else if (f.type === 'prop') {
      if (f.track) f.track();
      if (f.dead) fx.splice(i, 1);
    } else if (f.t >= f.life) fx.splice(i, 1);
  }
}

function drawStarShape(c, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const rr = i % 2 ? r * 0.45 : r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  c.closePath();
}

function drawFx() {
  const c = ctx;
  for (const p of particles) {
    const a = Math.max(0, p.life / p.max);
    c.globalAlpha = Math.min(1, a * 1.5);
    c.fillStyle = p.color;
    const s = p.size * TS * (0.5 + a * 0.5);
    if (p.kind === 'star') {
      c.save(); c.translate(p.x * TS, p.y * TS); c.rotate(p.rot); drawStarShape(c, s * 1.4); c.fill(); c.restore();
    } else if (p.kind === 'shard') {
      c.save(); c.translate(p.x * TS, p.y * TS); c.rotate(p.rot); c.fillRect(-s, -s * 0.4, s * 2, s * 0.8); c.restore();
    } else {
      c.beginPath(); c.arc(p.x * TS, p.y * TS, s, 0, TAU); c.fill();
    }
  }
  c.globalAlpha = 1;
  for (const f of fx) {
    if (f.type === 'rocket') {
      c.save(); c.translate(f.x * TS, f.y * TS); c.rotate(Math.atan2(f.dy, f.dx));
      const S = TS;
      c.fillStyle = 'rgba(255,200,60,0.55)';
      c.beginPath(); c.ellipse(-S * 0.5, 0, S * 0.45, S * 0.16, 0, 0, TAU); c.fill();
      if (IMG.rocket) { c.rotate(Math.PI / 4); c.drawImage(IMG.rocket, -S * 0.45, -S * 0.45, S * 0.9, S * 0.9); }
      else {
        roundRectPath(c, -S * 0.28, -S * 0.13, S * 0.5, S * 0.26, S * 0.12);
        c.fillStyle = f.color; c.fill(); c.lineWidth = S * 0.04; c.strokeStyle = '#fff'; c.stroke();
      }
      c.restore();
    } else if (f.type === 'ring') {
      const k = f.t / f.life;
      c.globalAlpha = 1 - k;
      c.lineWidth = TS * 0.35 * (1 - k) + 2;
      c.strokeStyle = f.color;
      c.beginPath(); c.arc(f.x * TS, f.y * TS, f.maxR * TS * ease.outQuad(k), 0, TAU); c.stroke();
      c.fillStyle = 'rgba(255,255,220,' + (0.6 * (1 - k)) + ')';
      c.beginPath(); c.arc(f.x * TS, f.y * TS, f.maxR * TS * 0.7 * ease.outQuad(Math.min(1, k * 2)), 0, TAU); c.fill();
      c.globalAlpha = 1;
    } else if (f.type === 'bolt') {
      const k = f.t / f.life;
      const pts = [];
      const segs = 7;
      const dx = f.x2 - f.x1, dy = f.y2 - f.y1, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      for (let i = 0; i <= segs; i++) {
        const tt = i / segs, off = (i === 0 || i === segs) ? 0 : rand(-0.35, 0.35);
        pts.push([(f.x1 + dx * tt + nx * off) * TS, (f.y1 + dy * tt + ny * off) * TS]);
      }
      c.globalAlpha = 1 - k;
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (const [w, col] of [[TS * 0.22, f.color], [TS * 0.07, '#fff']]) {
        c.lineWidth = w; c.strokeStyle = col;
        c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      }
      c.globalAlpha = 1;
    } else if (f.type === 'prop') {
      c.save(); c.translate(f.x * TS, (f.y - f.h) * TS);
      const s = 1 + f.h * 0.5;
      c.scale(s, s);
      drawSpecial(c, { special: f.carry && f.carry !== 'prop' ? f.carry : 'prop', color: f.color, id: 0 }, TS, time, sprites);
      if (f.carry && f.carry !== 'prop') {
        c.rotate(time * 14);
        c.fillStyle = 'rgba(255,255,255,0.8)';
        for (let i = 0; i < 3; i++) { c.rotate(TAU / 3); c.beginPath(); c.ellipse(0, -TS * 0.3, TS * 0.06, TS * 0.18, 0, 0, TAU); c.fill(); }
      }
      c.restore();
    } else if (f.type === 'text') {
      const k = f.t / f.life;
      c.save();
      c.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      c.translate(f.x * TS, (f.y - k * 0.8) * TS);
      const sc = k < 0.15 ? ease.outBack(k / 0.15) : 1;
      c.scale(sc, sc);
      c.font = `900 ${Math.round(TS * f.size)}px Nunito, system-ui, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = TS * 0.1; c.strokeStyle = 'rgba(40,0,60,0.8)'; c.strokeText(f.text, 0, 0);
      c.fillStyle = f.color; c.fillText(f.text, 0, 0);
      c.restore();
    }
  }
}

/* ================= Рендер ================= */
function render() {
  const c = ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  const ox = shake ? rand(-shake, shake) * DPR * 0.5 : 0;
  const oy = shake ? rand(-shake, shake) * DPR * 0.5 : 0;
  c.setTransform(DPR, 0, 0, DPR, ox, oy);

  // клетки
  for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) {
    const cell = grid[r][cc];
    if (!cell.p) continue;
    roundRectPath(c, cc * TS + 1.5, r * TS + 1.5, TS - 3, TS - 3, TS * 0.18);
    c.fillStyle = (r + cc) % 2 ? 'rgba(190,160,255,0.16)' : 'rgba(190,160,255,0.27)';
    c.fill();
    if (cell.ice) drawIce(c, cc * TS, r * TS, TS, cell.ice);
  }

  // выделение
  if (selected) {
    const pulse = 0.6 + 0.4 * Math.sin(time * 8);
    roundRectPath(c, selected.c * TS + 2, selected.r * TS + 2, TS - 4, TS - 4, TS * 0.2);
    c.lineWidth = 3; c.strokeStyle = `rgba(255,255,255,${pulse})`; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.15)'; c.fill();
  }

  // фишки
  let hintA = null, hintB = null;
  if (hintMove) { hintA = grid[hintMove.r1][hintMove.c1].tile; hintB = grid[hintMove.r2][hintMove.c2].tile; }
  for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) {
    const t = grid[r][cc].tile;
    if (!t) continue;
    let hx = 0, hy = 0;
    if (t === hintA || t === hintB) {
      const d = Math.sin(time * 14) * 0.08 * (Math.sin(time * 2.5) > 0 ? 1 : 0);
      const o = t === hintA ? 1 : -1;
      hx = (hintMove.c2 - hintMove.c1) * d * o; hy = (hintMove.r2 - hintMove.r1) * d * o;
    }
    drawTile(t, hx, hy, selected && selected.r === r && selected.c === cc);
  }
  for (const t of dying) drawTile(t, 0, 0, false);

  // ящики
  for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) {
    const cell = grid[r][cc];
    if (cell.p && cell.crate) drawCrate(c, cc * TS, r * TS, TS, cell.crate);
  }

  // подсветка клетки для инструмента
  if (activeTool && activeTool !== 'shuffle') {
    c.fillStyle = `rgba(255,214,10,${0.08 + 0.06 * Math.sin(time * 6)})`;
    c.fillRect(0, 0, COLS * TS, ROWS * TS);
  }

  drawFx();

  if (flash > 0) {
    c.fillStyle = `rgba(255,255,255,${flash * 0.6})`;
    c.fillRect(-10, -10, COLS * TS + 20, ROWS * TS + 20);
  }
}

function drawTile(t, hx, hy, isSel) {
  const c = ctx;
  if (t.alpha <= 0.01 || t.scale <= 0.01) return;
  const px = (t.x + 0.5 + hx) * TS, py = (t.y + 0.5 + hy) * TS;
  c.save();
  c.translate(px, py);
  let s = t.scale;
  if (isSel) s *= 1.08 + 0.04 * Math.sin(time * 10);
  c.scale(s * t.sx, s * t.sy);
  c.globalAlpha = t.alpha;
  if (t.special) drawSpecial(c, t, TS, time, sprites);
  else c.drawImage(sprites[t.color], -TS / 2, -TS / 2, TS, TS);
  if (t.flash > 0) {
    c.globalAlpha = t.flash * 0.8;
    c.fillStyle = '#fff';
    c.beginPath(); c.arc(0, 0, TS * 0.42, 0, TAU); c.fill();
  }
  c.restore();
}

/* ================= Повреждения / удаление ================= */
function addScore(n, x, y, show = true) {
  score += n;
  hudDirty = true;
  if (show && x != null) floatText('+' + n, x, y, '#fff', 0.42);
}

function collectGoal(t) {
  if (t.color < 0 || t.special === 'light') return;
  for (const g of goals) {
    if (g.type === 'collect' && g.color === t.color && g.left > 0) { g.left--; bumpGoal(g); }
  }
}

function goalOf(type) { return goals.find(g => g.type === type); }

function damageIce(r, c) {
  const cell = grid[r][c];
  if (!cell.ice) return;
  cell.ice--;
  sfx.ice();
  burst(c + 0.5, r + 0.5, '#d8f6ff', 6, 4, 'shard');
  if (!cell.ice) { const g = goalOf('ice'); if (g && g.left > 0) { g.left--; bumpGoal(g); } }
  hudDirty = true;
}

function damageCrate(r, c) {
  const cell = grid[r][c];
  if (!cell.crate) return;
  cell.crate--;
  sfx.crate();
  burst(c + 0.5, r + 0.5, '#d18a3f', 8, 5, 'shard');
  if (!cell.crate) {
    const g = goalOf('crate'); if (g && g.left > 0) { g.left--; bumpGoal(g); }
    addScore(60, c + 0.5, r + 0.5);
  }
  hudDirty = true;
}

function dieTile(t, big = false) {
  dying.push(t);
  const col = COLORS[t.color];
  burst(t.x + 0.5, t.y + 0.5, col ? col.base : '#fff', big ? 14 : 7, big ? 7 : 4.5);
  if (col && Math.random() < 0.5) burst(t.x + 0.5, t.y + 0.5, '#fff', 2, 3, 'star');
  tween(t, big ? { scale: 1.7, alpha: 0 } : { scale: 0, alpha: 0.3 }, big ? 0.25 : 0.2, ease.inQuad).then(() => {
    const i = dying.indexOf(t); if (i >= 0) dying.splice(i, 1);
  });
}

function removeTile(r, c) {
  const cell = grid[r][c];
  const t = cell.tile;
  if (!t) return;
  cell.tile = null;
  collectGoal(t);
  dieTile(t);
  addScore(20, null, null, false);
}

// Удар по клетке. Бонусы не удаляются сразу, а ставятся в очередь активации
function hitCell(r, c, queue) {
  if (!inB(r, c)) return;
  const cell = grid[r][c];
  if (!cell.p) return;
  if (cell.crate) { damageCrate(r, c); return; }
  const t = cell.tile;
  if (t) {
    if (t.special) {
      if (!t.activated) { t.activated = true; t.flash = 1; queue.push({ r, c, tile: t }); }
      return;
    }
    removeTile(r, c);
  }
  damageIce(r, c);
}

async function clearCells(set, keep, queue) {
  const crateHits = new Set();
  for (const id of set) {
    const r = Math.floor(id / COLS), c = id % COLS;
    for (const [dr, dc] of DIRS4) {
      const rr = r + dr, cc = c + dc;
      if (inB(rr, cc) && grid[rr][cc].crate) crateHits.add(rr * COLS + cc);
    }
    if (keep.has(id)) { damageIce(r, c); continue; }
    hitCell(r, c, queue);
  }
  for (const id of crateHits) damageCrate(Math.floor(id / COLS), id % COLS);
  await runSpecials(queue);
}

async function runSpecials(queue) {
  let guard = 0;
  while (queue.length && guard++ < 200) {
    const gen = queue.splice(0);
    await Promise.all(gen.map(s => activate(s, queue)));
  }
}

function takeOff(s) {
  const { r, c, tile } = s;
  if (grid[r][c].tile === tile) grid[r][c].tile = null;
  tile.activated = true;
  collectGoal(tile);
  dieTile(tile, true);
  damageIce(r, c);
}

async function activate(s, queue) {
  const { r, c, tile } = s;
  takeOff(s);
  addScore(60, c + 0.5, r + 0.5);
  switch (tile.special) {
    case 'rocketH': await fireRocket(r, c, 'h', tile.color, queue); break;
    case 'rocketV': await fireRocket(r, c, 'v', tile.color, queue); break;
    case 'bomb': await explode(r, c, 2, tile.color, queue); break;
    case 'prop': await flyProp(r, c, tile.color, queue); break;
    case 'light': await lightning(r, c, mostCommonColor(), queue); break;
  }
}

/* ================= Бонусы ================= */
const ROCKET_SPEED = 26;
async function fireRocket(r, c, dir, color, queue) {
  if (!inB(r, c)) return;
  sfx.rocket(); vibrate(15);
  shake = Math.max(shake, 4);
  const col = (COLORS[color] || COLORS[0]).base;
  const mk = (dx, dy) => fx.push({ type: 'rocket', x: c + 0.5, y: r + 0.5, dx, dy, speed: ROCKET_SPEED, color: col });
  if (dir === 'h') { mk(-1, 0); mk(1, 0); } else { mk(0, -1); mk(0, 1); }
  const maxD = Math.max(COLS, ROWS);
  let elapsed = 0;
  for (let d = 1; d <= maxD; d++) {
    const target = d / ROCKET_SPEED;
    if (target > elapsed) { await wait(target - elapsed); elapsed = target; }
    if (dir === 'h') { hitCell(r, c - d, queue); hitCell(r, c + d, queue); }
    else { hitCell(r - d, c, queue); hitCell(r + d, c, queue); }
  }
}

async function explode(r, c, R, color, queue) {
  sfx.bomb(); vibrate(R > 2 ? 80 : 40);
  shake = Math.max(shake, 7 + R * 2);
  flash = Math.max(flash, 0.3 + R * 0.05);
  const col = (COLORS[color] || COLORS[2]).base;
  fx.push({ type: 'ring', x: c + 0.5, y: r + 0.5, t: 0, life: 0.45, maxR: R + 0.8, color: col });
  burst(c + 0.5, r + 0.5, '#ffd60a', 14 + R * 4, 8 + R * 2);
  burst(c + 0.5, r + 0.5, col, 10, 7);
  await wait(0.06);
  for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
    if (Math.abs(dr) + Math.abs(dc) <= R + (R > 2 ? 1 : 0)) hitCell(r + dr, c + dc, queue);
  }
  await wait(0.16);
}

function pickPropTarget(r0, c0, reserved) {
  const iceG = goalOf('ice'), crateG = goalOf('crate');
  const needColors = new Set(goals.filter(g => g.type === 'collect' && g.left > 0).map(g => g.color));
  let best = [], bestScore = -1;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const cell = grid[r][c];
    if (!cell.p) continue;
    if (Math.abs(r - r0) + Math.abs(c - c0) <= 1) continue;
    if (reserved.has(r * COLS + c)) continue;
    let s = -1;
    if (cell.crate) s = crateG && crateG.left > 0 ? 5 : 2;
    else if (cell.ice) s = iceG && iceG.left > 0 ? 4 + cell.ice : 1.5;
    else if (cell.tile && !cell.tile.activated) s = (needColors.has(cell.tile.color) && !cell.tile.special) ? 3 : (cell.tile.special ? 0.5 : 1);
    if (s < 0) continue;
    if (s > bestScore) { bestScore = s; best = [{ r, c }]; } else if (s === bestScore) best.push({ r, c });
  }
  return best.length ? pickR(best) : null;
}
const propReserved = new Set();

async function flyProp(r, c, color, queue, carry = null) {
  sfx.prop();
  for (const [dr, dc] of DIRS4) hitCell(r + dr, c + dc, queue);
  const target = pickPropTarget(r, c, propReserved);
  if (!target) return;
  const tid = target.r * COLS + target.c;
  propReserved.add(tid);
  const p = { type: 'prop', x: c + 0.5, y: r + 0.5, h: 0, color, carry, dead: false };
  const o = { k: 0 }, sx = p.x, sy = p.y, tx = target.c + 0.5, ty = target.r + 0.5;
  p.track = () => { p.x = sx + (tx - sx) * o.k; p.y = sy + (ty - sy) * o.k; p.h = Math.sin(o.k * Math.PI) * 0.9; };
  fx.push(p);
  const dist = Math.hypot(tx - sx, ty - sy);
  await tween(o, { k: 1 }, 0.35 + dist * 0.045, ease.inOutQuad);
  p.dead = true;
  propReserved.delete(tid);
  if (carry === 'bomb') await explode(target.r, target.c, 2, color, queue);
  else if (carry === 'rocketH' || carry === 'rocketV') { hitCell(target.r, target.c, queue); await fireRocket(target.r, target.c, carry === 'rocketH' ? 'h' : 'v', color, queue); }
  else { hitCell(target.r, target.c, queue); burst(tx, ty, '#fff', 8, 5, 'star'); }
}

function mostCommonColor() {
  const cnt = Array(6).fill(0);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = grid[r][c].tile;
    if (t && !t.special && !t.activated) cnt[t.color]++;
  }
  let best = 0;
  for (let i = 1; i < cnt.length; i++) if (cnt[i] > cnt[best]) best = i;
  return best;
}

async function lightning(r, c, color, queue, transform = null) {
  sfx.zap(); vibrate(30);
  flash = Math.max(flash, 0.25);
  const targets = [];
  for (let rr = 0; rr < ROWS; rr++) for (let cc = 0; cc < COLS; cc++) {
    const t = grid[rr][cc].tile;
    if (t && !t.activated && t.color === color && t.special !== 'light') targets.push({ r: rr, c: cc, t });
  }
  targets.sort((a, b) => Math.hypot(a.r - r, a.c - c) - Math.hypot(b.r - r, b.c - c));
  const boltCol = (COLORS[color] || COLORS[2]).base;
  for (const tg of targets) {
    fx.push({ type: 'bolt', x1: c + 0.5, y1: r + 0.5, x2: tg.c + 0.5, y2: tg.r + 0.5, t: 0, life: 0.4, color: boltCol });
    tg.t.flash = 1;
    tween(tg.t, { flash: 0 }, 0.5);
    if (transform) {
      tg.t.special = transform === 'rocket' ? (Math.random() < 0.5 ? 'rocketH' : 'rocketV') : transform;
      tg.t.scale = 0.4;
      tween(tg.t, { scale: 1 }, 0.25, ease.outBack);
    }
    if (targets.length < 25) sfx.pop(3);
    await wait(transform ? 0.05 : 0.035);
  }
  await wait(transform ? 0.35 : 0.2);
  for (const tg of targets) if (grid[tg.r][tg.c].tile === tg.t) hitCell(tg.r, tg.c, queue);
}

async function clearAll(r, c, queue) {
  sfx.zap(); sfx.bomb(); vibrate([40, 30, 80]);
  flash = 0.7; shake = 16;
  fx.push({ type: 'ring', x: c + 0.5, y: r + 0.5, t: 0, life: 0.7, maxR: 9, color: '#fff' });
  const maxd = Math.max(ROWS, COLS);
  for (let d = 0; d <= maxd; d++) {
    for (let rr = 0; rr < ROWS; rr++) for (let cc = 0; cc < COLS; cc++) {
      if (Math.max(Math.abs(rr - r), Math.abs(cc - c)) !== d) continue;
      if (Math.random() < 0.25) fx.push({ type: 'bolt', x1: c + 0.5, y1: r + 0.5, x2: cc + 0.5, y2: rr + 0.5, t: 0, life: 0.35, color: pickR(RAINBOW) });
      hitCell(rr, cc, queue);
    }
    await wait(0.05);
  }
}

// Комбинации при обмене бонусов
async function comboSwap(ta, ra, ca, tb, rb, cb) {
  const queue = [];
  const sa = ta.special, sb = tb.special;
  const isR = s => s === 'rocketH' || s === 'rocketV';
  if (sa === 'light' || sb === 'light') {
    const [L, Lr, Lc, O, Or, Oc] = sa === 'light' ? [ta, ra, ca, tb, rb, cb] : [tb, rb, cb, ta, ra, ca];
    takeOff({ r: Lr, c: Lc, tile: L });
    if (O.special === 'light') {
      takeOff({ r: Or, c: Oc, tile: O });
      showBanner('МЕГА!', true);
      await clearAll(Lr, Lc, queue);
    } else if (O.special) {
      showBanner(O.special === 'bomb' ? 'Бомбопад!' : O.special === 'prop' ? 'Вертолёты!' : 'Ракетный дождь!', true);
      await lightning(Lr, Lc, O.color, queue, isR(O.special) ? 'rocket' : O.special);
    } else {
      await lightning(Lr, Lc, O.color, queue);
    }
    addScore(300, Lc + 0.5, Lr + 0.5);
  } else if (sa && sb) {
    takeOff({ r: ra, c: ca, tile: ta });
    takeOff({ r: rb, c: cb, tile: tb });
    const color = ta.color;
    if (isR(sa) && isR(sb)) {
      showBanner('Крест!', true);
      await Promise.all([fireRocket(ra, ca, 'h', color, queue), fireRocket(ra, ca, 'v', color, queue)]);
    } else if ((isR(sa) && sb === 'bomb') || (sa === 'bomb' && isR(sb))) {
      showBanner('Мега-ракеты!', true);
      const ps = [];
      for (let d = -1; d <= 1; d++) { ps.push(fireRocket(ra + d, ca, 'h', color, queue)); ps.push(fireRocket(ra, ca + d, 'v', color, queue)); }
      await Promise.all(ps);
    } else if (sa === 'bomb' && sb === 'bomb') {
      showBanner('БАБАХ!', true);
      await explode(ra, ca, 4, color, queue);
    } else if (sa === 'prop' && sb === 'prop') {
      showBanner('Эскадрилья!', true);
      await Promise.all([flyProp(ra, ca, color, queue), flyProp(ra, ca, color, queue), flyProp(ra, ca, color, queue)]);
    } else {
      const other = sa === 'prop' ? sb : sa;
      await flyProp(ra, ca, color, queue, other);
    }
    addScore(200, ca + 0.5, ra + 0.5);
  } else {
    const [S, Sr, Sc] = sa ? [ta, ra, ca] : [tb, rb, cb];
    S.activated = true;
    queue.push({ r: Sr, c: Sc, tile: S });
  }
  await runSpecials(queue);
}

/* ================= Гравитация ================= */
function verticalBlocked(r, c) {
  let rr = r - 1;
  while (rr >= 0 && !grid[rr][c].p) rr--;
  if (rr < 0) return false;
  const a = grid[rr][c];
  if (a.crate) return true;
  if (a.tile) return false;
  return verticalBlocked(rr, c);
}

function applyGravity() {
  const moved = new Set();
  const spawnCount = Array(COLS).fill(0);
  const open = (r, c) => grid[r][c].p && !grid[r][c].crate;
  let changed = true, guard = 0;
  while (changed && guard++ < 500) {
    changed = false;
    let v = true;
    while (v) {
      v = false;
      for (let r = ROWS - 1; r >= 0; r--) for (let c = 0; c < COLS; c++) {
        const cell = grid[r][c];
        if (!open(r, c) || cell.tile) continue;
        let rr = r - 1;
        while (rr >= 0 && !grid[rr][c].p) rr--;
        if (rr < 0) {
          const t = newTile(randColor());
          t.x = c; t.y = -1 - spawnCount[c]++;
          cell.tile = t; moved.add(t); v = true;
          continue;
        }
        const above = grid[rr][c];
        if (!above.crate && above.tile) { cell.tile = above.tile; above.tile = null; moved.add(cell.tile); v = true; }
      }
    }
    outer:
    for (let r = ROWS - 1; r >= 1; r--) for (let c = 0; c < COLS; c++) {
      const cell = grid[r][c];
      if (!open(r, c) || cell.tile || !verticalBlocked(r, c)) continue;
      for (const dc of (Math.random() < 0.5 ? [-1, 1] : [1, -1])) {
        const sc = c + dc;
        if (sc < 0 || sc >= COLS) continue;
        const src = grid[r - 1][sc];
        if (!src.p || src.crate || !src.tile) continue;
        cell.tile = src.tile; src.tile = null; moved.add(cell.tile); changed = true;
        break outer;
      }
    }
  }
  const list = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = grid[r][c].tile;
    if (t && moved.has(t)) { t.tx = c; t.ty = r; list.push(t); }
  }
  return list;
}

async function settle() {
  const list = applyGravity();
  if (!list.length) return;
  await Promise.all(list.map(t => {
    const dist = Math.hypot(t.x - t.tx, t.y - t.ty);
    const dur = 0.07 + Math.sqrt(dist) * 0.1;
    return tween(t, { x: t.tx, y: t.ty }, dur, ease.inQuad).then(() => {
      t.sx = 1.12; t.sy = 0.86;
      tween(t, { sx: 1, sy: 1 }, 0.18, ease.outBack);
    });
  }));
}

/* ================= Разрешение хода ================= */
const COMBO_WORDS = [null, null, 'Хорошо!', 'Отлично!', 'Супер!', 'Восторг!', 'Невероятно!'];

async function resolve(swapIds = null) {
  let cascade = 0;
  for (let guard = 0; guard < 60; guard++) {
    const groups = findGroups();
    if (!groups.length) break;
    cascade++;
    const clear = new Set(), creations = [];
    for (const g of groups) {
      const sp = decideSpecial(g);
      const first = tileById([...g.cells][0]);
      const color = first ? first.color : 0;
      g.cells.forEach(x => clear.add(x));
      let cx = 0, cy = 0;
      g.cells.forEach(x => { cx += x % COLS; cy += Math.floor(x / COLS); });
      cx = cx / g.cells.size + 0.5; cy = cy / g.cells.size + 0.5;
      const gain = g.cells.size * 20 * Math.min(cascade, 8) + (sp ? 50 : 0);
      addScore(gain - g.cells.size * 20, null, null, false);
      floatText('+' + gain, cx, cy, (COLORS[color] || COLORS[0]).light, 0.45);
      if (sp) {
        const pos = pickSpawnPos(g, sp, swapIds);
        creations.push({ pos, sp, color, cells: g.cells });
      }
    }
    sfx.pop(cascade - 1);
    if (cascade >= 2) {
      const w = COMBO_WORDS[Math.min(cascade, COMBO_WORDS.length - 1)];
      if (w && cascade >= 3) { showBanner(w); sfx.combo(cascade - 1); }
    }
    // слияние фишек в бонус
    if (creations.length) {
      const ps = [];
      for (const cr of creations) {
        const pr = Math.floor(cr.pos / COLS), pc = cr.pos % COLS;
        for (const id of cr.cells) {
          if (id === cr.pos) continue;
          const t = tileById(id);
          if (t && !t.special) ps.push(tween(t, { x: pc, y: pr }, 0.13, ease.inQuad));
        }
      }
      await Promise.all(ps);
    }
    const keep = new Set(creations.map(c => c.pos));
    await clearCells(clear, keep, []);
    for (const cr of creations) {
      const r = Math.floor(cr.pos / COLS), c = cr.pos % COLS;
      const cell = grid[r][c];
      if (cell.crate) continue;
      let t = cell.tile;
      if (!t || t.activated) { t = newTile(cr.color); t.x = c; t.y = r; cell.tile = t; }
      t.special = cr.sp;
      t.activated = false;
      if (cr.sp === 'light') t.color = -1;
      t.scale = 0.3; t.flash = 1;
      tween(t, { scale: 1 }, 0.3, ease.outBack);
      tween(t, { flash: 0 }, 0.4);
      burst(c + 0.5, r + 0.5, '#fff', 10, 5, 'star');
    }
    if (creations.length) { sfx.create(); vibrate(20); }
    await settle();
    swapIds = null;
  }
}

/* ================= Ходы игрока ================= */
async function turn(fn) {
  if (busy || state !== 'play') return;
  busy = true;
  clearHint();
  try {
    const counted = await fn();
    if (counted !== false) await afterTurn();
    else busy = false;
  } catch (e) {
    console.error(e);
    busy = false;
  }
}

function useMove() { moves = Math.max(0, moves - 1); hudDirty = true; }

function trySwap(r1, c1, r2, c2) {
  if (!swappable(r1, c1) || !swappable(r2, c2)) return;
  return turn(async () => {
    const A = grid[r1][c1], B = grid[r2][c2];
    const ta = A.tile, tb = B.tile;
    A.tile = tb; B.tile = ta;
    sfx.swap();
    await Promise.all([tween(ta, { x: c2, y: r2 }, 0.15, ease.inOutQuad), tween(tb, { x: c1, y: r1 }, 0.15, ease.inOutQuad)]);
    if (ta.special || tb.special) {
      useMove();
      await comboSwap(ta, r2, c2, tb, r1, c1);
      await settle();
      await resolve();
      return true;
    }
    if (!findGroups().length) {
      A.tile = ta; B.tile = tb;
      sfx.invalid(); vibrate(10);
      await Promise.all([tween(ta, { x: c1, y: r1 }, 0.15, ease.inOutQuad), tween(tb, { x: c2, y: r2 }, 0.15, ease.inOutQuad)]);
      return false;
    }
    useMove();
    await resolve([r2 * COLS + c2, r1 * COLS + c1]);
    return true;
  });
}

function tapSpecial(r, c) {
  return turn(async () => {
    const t = grid[r][c].tile;
    useMove();
    t.activated = true;
    await runSpecials([{ r, c, tile: t }]);
    await settle();
    await resolve();
  });
}

async function afterTurn() {
  hudDirty = true;
  if (!goalsDone() && !findMove()) await shuffleBoard();
  if (goalsDone()) { await winSequence(); return; }
  if (moves <= 0) { busy = true; await wait(0.4); showLose(); return; }
  busy = false;
  idleTime = 0;
  persist();
}

const goalsDone = () => goals.every(g => g.left <= 0);

async function shuffleBoard(silent = false) {
  if (!silent) showToast('Перемешиваем!');
  const cells = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (swappable(r, c)) cells.push([r, c]);
  const ts = cells.map(([r, c]) => grid[r][c].tile);
  let ok = false;
  for (let attempt = 0; attempt < 150 && !ok; attempt++) {
    shuffleArr(ts);
    cells.forEach(([r, c], i) => { grid[r][c].tile = ts[i]; });
    ok = !findGroups().length && findMove();
  }
  if (!ok) {
    for (let attempt = 0; attempt < 100 && !ok; attempt++) {
      for (const [r, c] of cells) {
        const t = grid[r][c].tile;
        if (t.special) continue;
        let col, tries = 0;
        do { col = randColor(); tries++; } while (tries < 30 && createsMatchAt(r, c, col));
        t.color = col;
      }
      ok = !findGroups().length && findMove();
    }
  }
  sfx.swap();
  await Promise.all(cells.map(([r, c]) => tween(grid[r][c].tile, { x: c, y: r }, 0.4, ease.inOutQuad)));
}

/* ================= Инструменты ================= */
function useTool(r, c) {
  const tool = activeTool;
  const cell = cellAt(r, c);
  if (!cell || !cell.p) return;
  if (tool === 'hammer' && !cell.tile && !cell.crate && !cell.ice) return;
  setTool(null);
  save.tools[tool]--;
  updateTools();
  turn(async () => {
    const queue = [];
    if (tool === 'hammer') {
      sfx.crate(); vibrate(30); shake = 6;
      burst(c + 0.5, r + 0.5, '#ffd60a', 12, 6, 'star');
      fx.push({ type: 'ring', x: c + 0.5, y: r + 0.5, t: 0, life: 0.3, maxR: 0.9, color: '#fff' });
      hitCell(r, c, queue);
    } else if (tool === 'row') {
      hitCell(r, c, queue);
      await fireRocket(r, c, 'h', 2, queue);
    } else if (tool === 'col') {
      hitCell(r, c, queue);
      await fireRocket(r, c, 'v', 0, queue);
    }
    await runSpecials(queue);
    await settle();
    await resolve();
  });
}

function setTool(t) {
  activeTool = t;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
  if (t) showToast('Выберите клетку');
}

function onToolButton(tool) {
  unlock();
  if (state !== 'play') return;
  if (activeTool === tool) { setTool(null); return; }
  if (busy) return;
  if (save.tools[tool] <= 0) { offerBuyTool(tool); return; }
  sfx.click();
  if (tool === 'shuffle') {
    setTool(null);
    save.tools.shuffle--;
    updateTools();
    turn(async () => { await shuffleBoard(true); });
    return;
  }
  selected = null;
  setTool(tool);
}

const TOOL_NAMES = { hammer: 'Молот', row: 'Стрела', col: 'Пушка', shuffle: 'Микс' };
const TOOL_DESC = { hammer: 'Разбивает любую клетку', row: 'Очищает весь ряд', col: 'Очищает весь столбец', shuffle: 'Перемешивает поле' };
const TOOL_IMG = { hammer: 'hammer', row: 'bow', col: 'firecracker', shuffle: 'shuffle' };

function offerBuyTool(tool) {
  const price = TOOL_PRICE[tool];
  openModal(`
    <div class="ribbon">${TOOL_NAMES[tool]}</div>
    <img class="hero-ico" src="${imgSrc(TOOL_IMG[tool])}" alt="">
    <p>${TOOL_DESC[tool]}</p>
    <div class="reward">3 шт. за <img src="${imgSrc('coin')}" alt="">${price}</div>
    <p class="muted">У вас: ${save.coins} монет</p>
    <button class="bigbtn gold" id="buyBtn" ${save.coins < price ? 'disabled' : ''}>Купить</button>
    <button class="linkbtn" id="closeBtn">Не сейчас</button>`);
  $('#buyBtn').onclick = () => {
    if (save.coins < price) return;
    save.coins -= price; save.tools[tool] += 3; persist();
    sfx.coin(); updateTools(); closeModal();
  };
  $('#closeBtn').onclick = closeModal;
}

function updateTools() {
  document.querySelectorAll('.tool').forEach(b => {
    const n = save.tools[b.dataset.tool];
    const cnt = b.querySelector('.cnt');
    cnt.textContent = n > 0 ? n : '+';
    cnt.classList.toggle('plus', n <= 0);
  });
}

/* ================= Победа / поражение ================= */
async function winSequence() {
  busy = true;
  setTool(null);
  await wait(0.3);
  showBanner('Цель выполнена!', true);
  sfx.win();
  await wait(1.1);
  // оставшиеся ходы превращаются в ракеты
  let guard = 0;
  while (moves > 0 && guard++ < 60) {
    const cand = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const t = grid[r][c].tile; if (t && !t.special) cand.push(t); }
    if (!cand.length) break;
    moves--; hudDirty = true;
    const t = pickR(cand);
    t.special = Math.random() < 0.5 ? 'rocketH' : 'rocketV';
    t.scale = 0.3; tween(t, { scale: 1 }, 0.25, ease.outBack);
    burst(t.x + 0.5, t.y + 0.5, '#fff', 8, 4, 'star');
    addScore(100, t.x + 0.5, t.y + 0.5);
    sfx.create();
    await wait(0.1);
  }
  for (let round = 0; round < 8; round++) {
    const queue = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const t = grid[r][c].tile;
      if (t && t.special && !t.activated) { t.activated = true; queue.push({ r, c, tile: t }); }
    }
    if (!queue.length) break;
    await runSpecials(queue);
    await settle();
    await resolve();
  }
  await wait(0.4);
  const stars = score >= level.t3 ? 3 : score >= level.t2 ? 2 : 1;
  const reward = 20 + stars * 15;
  const n = level.n;
  save.stars[n] = Math.max(save.stars[n] || 0, stars);
  if (save.level === n) save.level = n + 1;
  save.coins += reward;
  if (n % 5 === 0) { const k = pickR(['hammer', 'row', 'col', 'shuffle']); save.tools[k]++; }
  persist();
  showWin(stars, reward, n % 5 === 0);
}

function showWin(stars, reward, gift) {
  openModal(`
    <div class="stars"><img src="${imgSrc('star')}" alt=""><img src="${imgSrc('star')}" alt=""><img src="${imgSrc('star')}" alt=""></div>
    <div class="ribbon pink">Уровень пройден!</div>
    <p>Счёт: <b>${score}</b></p>
    <div class="reward big"><img src="${imgSrc('coin')}" alt="">+${reward}</div>
    ${gift ? `<p class="gift"><img src="${imgSrc('gift')}" alt=""> Подарок за 5 уровней: +1 инструмент</p>` : ''}
    <button class="bigbtn" id="nextBtn">Дальше ▶</button>
    <button class="linkbtn" id="mapBtn">На карту</button>`);
  $('#modalCard').classList.add('win');
  const spans = document.querySelectorAll('.stars img');
  for (let i = 0; i < stars; i++) setTimeout(() => { spans[i].classList.add('lit'); sfx.star(i); vibrate(20); }, 350 + i * 380);
  $('#nextBtn').onclick = () => { closeModal(); openIntro(save.level); };
  $('#mapBtn').onclick = () => { closeModal(); showMenu(); };
}

function goalsHTML(gs) {
  return gs.filter(g => g.left > 0 || g.left === undefined).map(g => `<div class="goal"><img src="${goalIcon(g)}" alt=""><span>${g.left ?? g.count}</span></div>`).join('');
}

function showLose() {
  sfx.lose();
  const canBuy = save.coins >= EXTRA_MOVES_PRICE;
  openModal(`
    <div class="ribbon">Ходы закончились</div>
    <p>Осталось собрать:</p>
    <div class="intro-goals">${goalsHTML(goals)}</div>
    <button class="bigbtn gold" id="moreBtn" ${canBuy ? '' : 'disabled'}>+5 ходов · <img class="inl" src="${imgSrc('coin')}" alt="">${EXTRA_MOVES_PRICE}</button>
    <button class="bigbtn alt" id="retryBtn">Заново</button>
    <button class="linkbtn" id="mapBtn">На карту</button>`);
  $('#moreBtn').onclick = () => {
    if (save.coins < EXTRA_MOVES_PRICE) return;
    save.coins -= EXTRA_MOVES_PRICE; moves += 5; persist();
    sfx.coin(); closeModal(); hudDirty = true; busy = false; idleTime = 0;
  };
  $('#retryBtn').onclick = () => { closeModal(); openIntro(level.n); };
  $('#mapBtn').onclick = () => { closeModal(); showMenu(); };
}

/* ================= HUD ================= */
function goalIcon(g) {
  if (g.type === 'collect') return icons.gem[g.color];
  return g.type === 'ice' ? icons.ice : icons.crate;
}

function renderGoals() {
  $('#goals').innerHTML = goals.map((g, i) => `<div class="goal" data-i="${i}"><img src="${goalIcon(g)}" alt=""><span></span></div>`).join('');
}

const bumpQueue = new Set();
function bumpGoal(g) { bumpQueue.add(goals.indexOf(g)); hudDirty = true; }

let shownScore = 0;
function updateHUD() {
  if (!level) return;
  $('#hLevel').textContent = level.n;
  $('#hMoves').textContent = moves;
  $('.hud-moves').classList.toggle('low', moves <= 5 && moves > 0 && state === 'play');
  const max = level.t3 * 1.08;
  $('#barFill').style.width = Math.min(100, score / max * 100) + '%';
  [level.t1, level.t2, level.t3].forEach((t, i) => {
    const m = $('#mark' + (i + 1));
    m.style.left = (t / max * 100) + '%';
    m.classList.toggle('on', score >= t);
  });
  document.querySelectorAll('#goals .goal').forEach(el => {
    const g = goals[+el.dataset.i];
    const span = el.querySelector('span');
    const txt = g.left > 0 ? String(g.left) : '✔';
    if (span.textContent !== txt) span.textContent = txt;
    el.classList.toggle('done', g.left <= 0);
    if (bumpQueue.has(+el.dataset.i)) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  });
  bumpQueue.clear();
}

function tickScore() {
  if (shownScore !== score) {
    shownScore += Math.ceil((score - shownScore) * 0.2);
    if (Math.abs(score - shownScore) < 2) shownScore = score;
    $('#hScore').textContent = shownScore;
  }
}

let bannerTimer = 0;
function showBanner(text, gold = false) {
  const b = $('#banner');
  b.textContent = text;
  b.classList.remove('show', 'gold');
  void b.offsetWidth;
  b.classList.add('show');
  if (gold) b.classList.add('gold');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.remove('show'), 1200);
}

let toastTimer = 0;
function showToast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1400);
}

/* ================= Подсказка ================= */
function clearHint() { hintMove = null; idleTime = 0; }
function updateHint(dt) {
  if (busy || activeTool || !$('#modal').classList.contains('hidden')) { idleTime = 0; return; }
  idleTime += dt;
  if (idleTime > 5 && !hintMove) hintMove = findMove();
}

/* ================= Ввод ================= */
let drag = null;
function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  return { r: Math.floor((e.clientY - rect.top) / TS), c: Math.floor((e.clientX - rect.left) / TS) };
}
canvas.addEventListener('pointerdown', e => {
  unlock();
  e.preventDefault();
  if (state !== 'play') return;
  const { r, c } = cellFromEvent(e);
  if (!inB(r, c)) return;
  drag = { r, c, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
canvas.addEventListener('pointermove', e => {
  if (!drag || drag.moved || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) < TS * 0.32) return;
  drag.moved = true;
  if (busy || activeTool) return;
  let dr = 0, dc = 0;
  if (Math.abs(dx) > Math.abs(dy)) dc = Math.sign(dx); else dr = Math.sign(dy);
  selected = null;
  trySwap(drag.r, drag.c, drag.r + dr, drag.c + dc);
});
const endDrag = e => {
  if (!drag || drag.id !== e.pointerId) return;
  if (!drag.moved && e.type === 'pointerup') onTap(drag.r, drag.c);
  drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('contextmenu', e => e.preventDefault());

function onTap(r, c) {
  if (busy) return;
  clearHint();
  if (activeTool) { useTool(r, c); return; }
  if (!swappable(r, c)) { selected = null; return; }
  const t = grid[r][c].tile;
  if (selected) {
    const { r: sr, c: sc } = selected;
    if (sr === r && sc === c) { selected = null; return; }
    if (Math.abs(sr - r) + Math.abs(sc - c) === 1) { selected = null; trySwap(sr, sc, r, c); return; }
  }
  if (t.special) { selected = null; tapSpecial(r, c); return; }
  selected = { r, c };
  sfx.click();
}

document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => onToolButton(b.dataset.tool)));
document.addEventListener('gesturestart', e => e.preventDefault());

/* ================= Экраны ================= */
function openModal(html) {
  $('#modalCard').className = 'card';
  $('#modalCard').innerHTML = html;
  $('#modal').classList.remove('hidden');
}
function closeModal() { $('#modal').classList.add('hidden'); }

function showMenu() {
  state = 'menu';
  document.body.classList.remove('in-game');
  closeModal();
  $('#game').classList.add('hidden');
  $('#menu').classList.remove('hidden');
  $('#mCoins').textContent = save.coins;
  $('#mStars').textContent = Object.values(save.stars).reduce((a, b) => a + b, 0);
  $('#playLvl').textContent = 'Уровень ' + save.level;
  updateSoundBtn();
  renderMap();
  prefetchLevels();
}

function renderMap() {
  const map = $('#map');
  const cur = save.level;
  const from = Math.max(1, cur - 15), to = cur + 10;
  let html = '<div class="path">';
  for (let n = to; n >= from; n--) {
    const cls = n < cur ? 'done' : n === cur ? 'current' : 'locked';
    const st = save.stars[n] || 0;
    const x = Math.round(Math.sin(n * 0.8) * 90);
    html += `<button class="node ${cls}" data-n="${n}" style="--x:${x}px"><span>${n}</span>${n < cur ? `<div class="nstars">${[0, 1, 2].map(i => `<img src="${imgSrc('star')}" class="${i < st ? '' : 'off'}" alt="">`).join('')}</div>` : ''}</button>`;
  }
  html += '</div>';
  map.innerHTML = html;
  map.querySelectorAll('.node').forEach(b => {
    const n = +b.dataset.n;
    b.onclick = () => { unlock(); if (n <= cur) openIntro(n); else { sfx.invalid(); showToast('Сначала пройдите уровень ' + cur); } };
  });
  const center = () => {
    const c = map.querySelector('.current');
    if (c) map.scrollTop += c.getBoundingClientRect().top - map.getBoundingClientRect().top - map.clientHeight / 2 + c.offsetHeight / 2;
  };
  requestAnimationFrame(center);
  setTimeout(center, 350);
  if (document.fonts) document.fonts.ready.then(center);
}

async function openIntro(n) {
  unlock();
  sfx.click();
  if (!hasCalibration(n)) {
    openModal(`<div class="ribbon">Уровень ${n}</div><p class="loading">Готовим уровень…</p>`);
    await Promise.race([ensureCalibrated(n), new Promise(r => setTimeout(r, 8000))]);
  }
  prefetchLevels();
  const lv = generateLevel(n);
  const chosen = { rocket: false, bomb: false, light: false };
  const goalChips = lv.goals.map(g => `<div class="goal"><img src="${goalIcon(g)}" alt=""><span>${g.count}</span></div>`).join('');
  openModal(`
    <div class="ribbon">Уровень ${n}</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    <h3>Цели</h3>
    <div class="intro-goals">${goalChips}</div>
    <p class="muted">Ходов: <b>${lv.moves}</b></p>
    <h3>Стартовые бонусы</h3>
    <div class="pre">
      ${['rocket', 'bomb', 'light'].map(k => `<button class="prebtn ${save.pre[k] > 0 ? '' : 'empty'}" data-k="${k}"><img src="${icons[k]}" alt=""><span class="cnt">${save.pre[k] > 0 ? save.pre[k] : '+'}</span></button>`).join('')}
    </div>
    <button class="bigbtn" id="goBtn">Играть!</button>
    <button class="linkbtn" id="closeBtn">Назад</button>`);
  document.querySelectorAll('.prebtn').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.k;
      if (save.pre[k] <= 0 && !chosen[k]) {
        if (save.coins >= PRE_PRICE[k]) {
          save.coins -= PRE_PRICE[k]; save.pre[k]++; persist(); sfx.coin();
          b.classList.remove('empty'); b.querySelector('.cnt').textContent = save.pre[k];
          $('#mCoins').textContent = save.coins;
        } else { sfx.invalid(); showToast('Не хватает монет'); return; }
      }
      chosen[k] = !chosen[k];
      b.classList.toggle('on', chosen[k]);
      sfx.click();
    };
  });
  $('#goBtn').onclick = () => {
    for (const k in chosen) if (chosen[k]) save.pre[k]--;
    persist();
    closeModal();
    startLevel(n, chosen);
  };
  $('#closeBtn').onclick = $('#xBtn').onclick = () => { closeModal(); if (state !== 'play') showMenu(); };
}

async function startLevel(n, chosen = {}) {
  level = generateLevel(n);
  moves = level.moves;
  score = 0; shownScore = 0;
  goals = level.goals.map(g => ({ ...g, left: g.count }));
  grid = [];
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    for (let c = 0; c < COLS; c++) row.push({ p: level.mask[r][c], ice: level.ice[r][c], crate: level.crates[r][c], tile: null });
    grid.push(row);
  }
  fillBoard();
  dying.length = 0; particles.length = 0; fx.length = 0;
  selected = null; hintMove = null; activeTool = null; setTool(null);
  state = 'play';
  busy = true;
  document.body.classList.add('in-game');
  $('#menu').classList.add('hidden');
  $('#game').classList.remove('hidden');
  $('#hScore').textContent = '0';
  renderGoals();
  updateTools();
  resize();
  hudDirty = true;

  // эффектное появление
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = grid[r][c].tile;
    if (!t) continue;
    t.y = r - ROWS - 1; t.scale = 1;
    tween(t, { y: r }, 0.45 + r * 0.03 + Math.random() * 0.1, ease.outQuad);
  }
  showBanner('Уровень ' + n);
  await wait(0.9);

  const placeSpecial = sp => {
    const cand = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const t = grid[r][c].tile; if (t && !t.special) cand.push(t); }
    if (!cand.length) return;
    const t = pickR(cand);
    t.special = sp;
    if (sp === 'light') t.color = -1;
    t.scale = 0.2; t.flash = 1;
    tween(t, { scale: 1 }, 0.35, ease.outBack); tween(t, { flash: 0 }, 0.5);
    burst(t.x + 0.5, t.y + 0.5, '#fff', 12, 5, 'star');
    sfx.create();
  };
  if (chosen.rocket) { placeSpecial(Math.random() < 0.5 ? 'rocketH' : 'rocketV'); await wait(0.25); }
  if (chosen.bomb) { placeSpecial('bomb'); await wait(0.25); }
  if (chosen.light) { placeSpecial('light'); await wait(0.25); }
  busy = false;
  idleTime = 0;
}

function showPause() {
  sfx.click();
  openModal(`
    <div class="ribbon">Пауза</div>
    <div class="intro-goals">${goalsHTML(goals)}</div>
    <div class="menu-list">
      <button class="bigbtn" id="resumeBtn">Продолжить</button>
      <button class="bigbtn alt" id="restartBtn">Заново</button>
      <button class="bigbtn gold" id="sndBtn">${save.sound ? 'Звук: включён' : 'Звук: выключен'}</button>
    </div>
    <button class="linkbtn" id="mapBtn">Выйти на карту</button>`);
  $('#resumeBtn').onclick = closeModal;
  $('#restartBtn').onclick = () => { closeModal(); openIntro(level.n); };
  $('#sndBtn').onclick = () => { toggleSound(); $('#sndBtn').textContent = save.sound ? 'Звук: включён' : 'Звук: выключен'; };
  $('#mapBtn').onclick = () => { closeModal(); showMenu(); };
}

function toggleSound() {
  save.sound = !save.sound;
  setEnabled(save.sound);
  persist();
  updateSoundBtn();
  unlock(); sfx.click();
}
function updateSoundBtn() { $('#soundBtn').classList.toggle('off', !save.sound); }

$('#pauseBtn').onclick = () => { if (state === 'play') showPause(); };
$('#soundBtn').onclick = toggleSound;
$('#playBtn').onclick = () => openIntro(save.level);
$('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') unlock(); });

/* ================= Главный цикл ================= */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  updateTweens(dt);
  if (state === 'play') {
    updateFx(dt);
    updateHint(dt);
    render();
    if (hudDirty) { updateHUD(); hudDirty = false; }
    tickScore();
  }
  requestAnimationFrame(frame);
}

await loadImages([...PIECES, 'rocket', 'bomb', 'heli', 'bolt', 'package', 'coin', 'star']);
initSky(document.getElementById('sky'));
buildIcons();
showMenu();
document.body.classList.add('ready');
requestAnimationFrame(frame);

// для отладки в консоли
window.__game = { get grid() { return grid; }, get goals() { return goals; }, save, startLevel, findMove };

/* ================= PWA ================= */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW', err)));
}
