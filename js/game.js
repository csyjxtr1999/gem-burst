import './scenery.js';
import { places, landscape, buyHome, readHome, art } from './places.js';
import { PRE_PRICE, CHEST_COINS, WEEKLY_COINS, buyStarter, awardWeek, awardLevel, abandonLevel } from './rewards.js';
import { EVENTS, EVENT_START, EVENT_STEP, eventAt, weekId, eventLevel, advanceEvent, rise, paintEvent } from './events.js';
import { LESSONS, TOOL_LEVELS, PRE_LEVELS } from './lessons.js';
import { PROJECTS, availableStars, buildNext, castleArt, drawTrail } from './kingdom.js';
import { Sim } from './sim.js';
import { bestHint } from './hints.js';
import { COLS, ROWS, INTRO, generateLevel, setCalibration, hasCalibration, buildBonus, worldOf, worldName, WORLD_SIZE, GEN_VERSION, KIND_SLIME, KIND_PAINT } from './levels.js';
import { sfx, unlock, setEnabled, vibrate } from './audio.js';
import { initSky } from './sky.js';
import { COLORS, RAINBOW, PIECES, IMG, imgSrc, loadImages, makeGemSprite, drawSpecial, drawCrate, drawIce, drawChain, drawKey, drawArrow, drawSlime, drawPaint, toolIcon, canvasIcon, roundRectPath } from './gfx.js';

const $ = s => document.querySelector(s);
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pickR = a => a[Math.floor(Math.random() * a.length)];
const shuffleArr = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const DIRS4 = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/* ================= Сохранение ================= */
const SAVE_KEY = 'gemburst-save-v1';
const DEFAULT_SAVE = {
  failedLevel: 0, lastWeek: -1, castle: 0, level: 1, coins: 300, stars: {}, starsTotal: null, sound: true,
  tools: { hammer: 3, row: 2, col: 2, shuffle: 2 },
  pre: { rocket: 2, bomb: 2, light: 1 },
  seen: {},                       // какие подсказки о новых препятствиях уже показаны
  daily: { day: '', streak: 0 },  // ежедневный подарок
  pendingBonus: 0,                // номер уровня, после которого ещё не сыграна «Золотая лихорадка»
  streak: 0, bestStreak: 0,       // серия побед с первой попытки
  quest: { day: '', type: '', color: 0, need: 0, have: 0, done: false },   // задание дня
};
const STARS_KEEP = 40;            // звёзды по уровням храним только для последних (карта показывает 15), сумму — отдельно
function loadSave() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch (e) { /* empty */ }
  if (!s || typeof s !== 'object') s = {};
  const out = {
    ...DEFAULT_SAVE, ...s,
    tools: { ...DEFAULT_SAVE.tools, ...(s.tools || {}) },
    pre: { ...DEFAULT_SAVE.pre, ...(s.pre || {}) },
    stars: { ...(s.stars || {}) },
    seen: { ...(s.seen || {}) },
    daily: { ...DEFAULT_SAVE.daily, ...(s.daily || {}) },
    quest: { ...DEFAULT_SAVE.quest, ...(s.quest || {}) },
  };
  out.streak = Math.max(0, Math.floor(+out.streak) || 0);
  out.bestStreak = Math.max(out.streak, Math.floor(+out.bestStreak) || 0);
  out.level = Math.max(1, Math.floor(+out.level) || 1);
  out.coins = Math.max(0, Math.floor(+out.coins) || 0);
  if (out.starsTotal == null) out.starsTotal = Object.values(out.stars).reduce((a, b) => a + (+b || 0), 0);
  out.castle = Math.min(PROJECTS.length, Math.max(0, Math.floor(+out.castle) || 0));
  out.home = readHome(s.home);
  return out;
}
let restoring = false;           // идёт восстановление по коду — текущее сохранение нельзя записывать поверх
const save = loadSave();
function persist() {
  if (restoring) return;
  for (const k in save.stars) if (+k < save.level - STARS_KEEP) delete save.stars[k];
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* quota */ }
}
const fmt = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e5 ? Math.round(n / 1e3) + 'k' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'k' : String(n));
setEnabled(save.sound);

/* ================= Калибровка уровней за пределами таблицы ================= */
const CALIB_KEY = 'gemburst-calib-v' + GEN_VERSION;
try { localStorage.removeItem('gemburst-calib-v1'); } catch (e) { /* empty */ }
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
  if (eventAt(n) || hasCalibration(n)) return Promise.resolve();
  const w = getCalibWorker();
  if (!w) return Promise.resolve();
  return new Promise(res => {
    if (!calibWaiters.has(n)) { calibWaiters.set(n, []); w.postMessage({ n }); }
    calibWaiters.get(n).push(res);
  });
}
const prefetchLevels = () => { ensureCalibrated(save.level); ensureCalibrated(save.level + 1); ensureCalibrated(save.level + 2); };

const TOOL_PRICE = { hammer: 150, row: 200, col: 200, shuffle: 100 };
const EXTRA_MOVES_PRICE = 150;

/* ================= Твины / таймеры ================= */
const ease = {
  linear: k => k,
  inQuad: k => k * k,
  outQuad: k => k * (2 - k),
  inOutQuad: k => (k < 0.5 ? 2 * k * k : -1 + (4 - 2 * k) * k),
  outBack: k => { const s = 1.9; k -= 1; return k * k * ((s + 1) * k + s) + 1; },
};
let skipping = false, pausePending = false, turns = 0;
const tweens = [], timers = [];
function tween(obj, to, dur, fn = ease.outQuad) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    if (tw.obj !== obj) continue;
    for (const k in to) delete tw.to[k];
    if (!Object.keys(tw.to).length) { tweens.splice(i, 1); tw.res(); }
  }
  if (skipping) { Object.assign(obj, to); return Promise.resolve(); }
  return new Promise(res => {
    const from = {};
    for (const k in to) from[k] = obj[k];
    tweens.push({ obj, from, to: { ...to }, dur: Math.max(dur, 0.001), t: 0, fn, res });
  });
}
const wait = sec => skipping ? Promise.resolve() : new Promise(res => timers.push({ t: sec, res }));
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
let redraw = true;   // поле нужно перерисовать вне очереди

function resize() {
  const wrap = $('#boardWrap');
  // размеры вёрстки, а не getBoundingClientRect: экран может быть в середине анимации появления (масштаб)
  const rect = { width: wrap.clientWidth, height: wrap.clientHeight };
  if (!rect.width || !rect.height) return;
  DPR = Math.min(window.devicePixelRatio || 1, 2);   // выше 2 разницы не видно, а пикселей на кадр вдвое больше
  redraw = true;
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
const toolImg = {};   // те же рисованные инструменты как картинки для анимаций на поле
function buildIcons() {
  icons.gem = PIECES.map(imgSrc);
  icons.ice = canvasIcon(96, (c, s) => drawIce(c, 4, 4, s - 8, 2));
  icons.crate = imgSrc('package');
  icons.chain = imgSrc('chains');
  icons.slime = canvasIcon(96, (c, s) => drawSlime(c, 0, 0, s));
  icons.paint = canvasIcon(96, (c, s) => drawPaint(c, 0, 0, s));
  icons.key = imgSrc('key');
  icons.coin = imgSrc('coin');
  icons.tool = {};
  for (const k of ['hammer', 'row', 'col', 'shuffle']) { icons.tool[k] = toolIcon(k); toolImg[k] = new Image(); toolImg[k].src = icons.tool[k]; }
  document.querySelectorAll('.tool').forEach(b => { b.querySelector('img').src = icons.tool[b.dataset.tool]; });
  icons.rocket = imgSrc('rocket');
  icons.bomb = imgSrc('bomb');
  icons.light = canvasIcon(128, (c, s) => { c.translate(s / 2, s / 2); drawSpecial(c, { special: 'light', color: 0, id: 0 }, s, 0.3, []); });
}

/* ================= Состояние игры ================= */
let state = 'menu';           // menu | play
let level = null, grid = [], moves = 0, score = 0, goals = [];
let busy = true, selected = null, activeTool = null;
let idleTime = 0, hintMove = null, hudDirty = true;
let lesson = null;
function showLesson(value) {
  lesson = value;
  $('#lesson').style.visibility = '';
  $('#lesson').textContent = lesson?.text || '';
  $('#lesson').classList.toggle('hidden', !lesson);
  if (lesson) hintMove = lesson.move;
}
function endLesson() {
  if (!lesson) return;
  // Не меняем размер канваса посреди первого обмена.
  lesson = null;
  $('#lesson').style.visibility = 'hidden';
  clearHint();
}
let tileId = 0;
const dying = [], particles = [], fx = [];
let shake = 0, flash = 0, time = 0;

function newTile(color, special = null) {
  return { id: ++tileId, color, special, key: false, x: 0, y: 0, scale: 1, alpha: 1, sx: 1, sy: 1, activated: false, flash: 0 };
}
function newKey() { const t = newTile(-1); t.key = true; return t; }
const inB = (r, c) => r >= 0 && c >= 0 && r < ROWS && c < COLS;
const cellAt = (r, c) => (inB(r, c) ? grid[r][c] : null);
const swappable = (r, c) => { const cl = cellAt(r, c); return !!(cl && cl.p && !cl.crate && !cl.chain && cl.tile); };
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
  const ok = id => { const t = tileById(id); return t && !t.special && !grid[Math.floor(id / COLS)][id % COLS].chain; };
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
    for (const [r, c] of level.keys) { const t = newKey(); t.x = c; t.y = r; grid[r][c].tile = t; }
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
      const trail = f.skin === 'arrow' ? ['#ffffff', '#fff3a0', '#bfe8ff'] : f.skin === 'comet' ? ['#fff3a0', '#ff8a3d', '#ff4f7b', '#9ad8ff'] : ['#fff3a0', '#ffb000', '#ff5a00'];
      const n = f.skin === 'comet' ? 2 : 1;
      for (let k = 0; k < n; k++) if (Math.random() < 0.9) particles.push({ x: f.x - f.dx * 0.3 + rand(-0.15, 0.15) * (n - 1), y: f.y - f.dy * 0.3, vx: rand(-1, 1) - f.dx * 2, vy: rand(-1, 1) - f.dy * 2, life: 0.35, max: 0.35, color: pickR(trail), size: rand(0.08, 0.16), g: 0, rot: Math.random() * TAU, vr: 0, kind: f.skin === 'arrow' ? 'star' : 'dot' });
      if (f.x < -3 || f.x > COLS + 3 || f.y < -3 || f.y > ROWS + 3) fx.splice(i, 1);
    } else if (f.type === 'prop') {
      if (f.track) f.track();
      if (f.dead) fx.splice(i, 1);
    } else if (f.dead || f.t >= f.life) fx.splice(i, 1);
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
    if (f.type === 'rocket' && f.skin === 'arrow') {
      c.save(); c.translate(f.x * TS, f.y * TS); c.rotate(Math.atan2(f.dy, f.dx));
      drawArrow(c, TS);
      c.restore();
    } else if (f.type === 'rocket' && f.skin === 'comet') {
      c.save(); c.translate(f.x * TS, f.y * TS);
      const S = TS * 1.7;
      if (toolImg.col && toolImg.col.complete) {
        // на картинке комета летит вниз, доворачиваем до направления полёта
        c.rotate(Math.atan2(f.dy, f.dx) - Math.PI / 2);
        c.drawImage(toolImg.col, -S * 0.5, -S * 0.715, S, S);
      } else {
        c.fillStyle = '#ff6a3d'; c.beginPath(); c.arc(0, 0, TS * 0.3, 0, TAU); c.fill();
      }
      c.restore();
    } else if (f.type === 'hammer') {
      c.save(); c.globalAlpha = f.alpha;
      c.translate((f.x + 0.72) * TS, (f.y + 0.72) * TS); c.rotate(f.rot);
      const S = TS * 1.5;
      // рисунок отражён: рукоять должна быть справа внизу, у точки вращения
      if (toolImg.hammer && toolImg.hammer.complete) { c.scale(-1, 1); c.drawImage(toolImg.hammer, -S * 0.341, -S * 0.844, S, S); }
      c.restore();
    } else if (f.type === 'rocket') {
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
      const d = hintActive() ? Math.sin(time * 14) * 0.08 : 0;
      const o = t === hintA ? 1 : -1;
      hx = (hintMove.c2 - hintMove.c1) * d * o; hy = (hintMove.r2 - hintMove.r1) * d * o;
    }
    drawTile(t, hx, hy, selected && selected.r === r && selected.c === cc);
  }
  for (const t of dying) drawTile(t, 0, 0, false);

  // ящики и цепи
  for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) {
    const cell = grid[r][cc];
    if (!cell.p) continue;
    if (cell.crate) {
      if (cell.k === KIND_SLIME) drawSlime(c, cc * TS, r * TS, TS, time, r * COLS + cc);
      else if (cell.k >= KIND_PAINT) drawPaint(c, cc * TS, r * TS, TS, sprites[cell.k - KIND_PAINT]);
      else drawCrate(c, cc * TS, r * TS, TS, cell.crate);
    }
    else if (cell.chain) drawChain(c, cc * TS, r * TS, TS);
  }

  if (level.mode) paintEvent(c, TS, level.mode.type, turns);
  if (lesson && !busy) {
    const { r1, c1, r2, c2 } = lesson.move;
    c.save();
    c.strokeStyle = '#ffed7d'; c.lineWidth = TS * .066;
    c.shadowColor = '#632704'; c.shadowBlur = 4;
    for (const [r,col] of [[r1,c1],[r2,c2]]) {
      roundRectPath(c, col*TS+2, r*TS+2, TS-4, TS-4, TS*.2); c.stroke();
    }
    c.translate((c1+c2+1)*TS/2, (r1+r2+1)*TS/2);
    c.rotate(Math.atan2(r2-r1, c2-c1));
    c.translate(TS*.04*Math.sin(time*5),0);
    c.beginPath(); c.moveTo(-TS*.17,0); c.lineTo(TS*.15,0);
    c.moveTo(0,-TS*.14); c.lineTo(TS*.15,0); c.lineTo(0,TS*.14);
    c.lineCap = c.lineJoin = 'round';
    c.lineWidth = TS*.14; c.strokeStyle = '#673079'; c.stroke();
    c.lineWidth = TS*.078; c.strokeStyle = '#fffbb0'; c.stroke(); c.restore();
  }

  // выходы для ключей: стрелки под нижними клетками
  const keyG = goalOf('key');
  if (keyG && keyG.left > 0) {
    const o = (Math.sin(time * 4) + 1) * TS * 0.03;
    c.fillStyle = '#ffd83d'; c.strokeStyle = 'rgba(90,40,0,0.8)'; c.lineWidth = TS * 0.035; c.lineJoin = 'round';
    for (let cc = 0; cc < COLS; cc++) {
      const r = exits[cc];
      if (r < 0) continue;
      const x = (cc + 0.5) * TS, y = (r + 1) * TS - TS * 0.12 + o;
      c.beginPath(); c.moveTo(x - TS * 0.17, y - TS * 0.07); c.lineTo(x + TS * 0.17, y - TS * 0.07); c.lineTo(x, y + TS * 0.08); c.closePath();
      c.stroke(); c.fill();
    }
  }

  // подсветка для инструмента: молот — вся доска, стрела — ряд под пальцем, комета — столбец
  if (activeTool && activeTool !== 'shuffle') {
    const a = 0.1 + 0.06 * Math.sin(time * 6);
    c.fillStyle = `rgba(255,214,10,${a})`;
    c.fillRect(0, 0, COLS * TS, ROWS * TS);
    if (toolHover && inB(toolHover.r, toolHover.c)) {
      c.fillStyle = `rgba(255,240,120,${0.28 + a})`;
      if (activeTool === 'row') c.fillRect(0, toolHover.r * TS, COLS * TS, TS);
      else if (activeTool === 'col') c.fillRect(toolHover.c * TS, 0, TS, ROWS * TS);
      else { roundRectPath(c, toolHover.c * TS + 2, toolHover.r * TS + 2, TS - 4, TS - 4, TS * 0.2); c.fill(); }
    }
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
  if (t.key) drawKey(c, TS, time, t.id);
  else if (t.special) drawSpecial(c, t, TS, time, sprites);
  else if (sprites[t.color]) c.drawImage(sprites[t.color], -TS / 2, -TS / 2, TS, TS);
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
  if (t.color >= 0 && t.special !== 'light') questAdd('collect', 1, t.color);
  if (level.bonus) { goals[0].left++; bumpGoal(goals[0]); if (Math.random() < 0.35) flyToGoal(icons.coin, t.x + 0.5, t.y + 0.5, goals[0]); return; }
  if (t.color < 0 || t.special === 'light') return;
  for (const g of goals) {
    if (g.type === 'collect' && g.color === t.color && g.left > 0) { g.left--; bumpGoal(g); flyToGoal(icons.gem[t.color], t.x + 0.5, t.y + 0.5, g); }
  }
}
function goalHit(type, r, c) {
  const g = goalOf(type);
  if (g && g.left > 0) { g.left--; bumpGoal(g); flyToGoal(goalIcon(g), c + 0.5, r + 0.5, g); }
}

function goalOf(type) { return goals.find(g => g.type === type); }

function damageIce(r, c) {
  const cell = grid[r][c];
  if (!cell.ice) return;
  cell.ice--;
  sfx.ice();
  burst(c + 0.5, r + 0.5, '#d8f6ff', 6, 4, 'shard');
  if (!cell.ice) goalHit('ice', r, c);
  hudDirty = true;
}

const crateType = cell => (cell.k === KIND_SLIME ? 'slime' : cell.k >= KIND_PAINT ? 'paint' : 'crate');
// colors — цвета совпадений рядом; null — удар бонусом или инструментом (ломает любой сундук)
function damageCrate(r, c, colors = null) {
  const cell = grid[r][c];
  if (!cell.crate) return;
  const type = crateType(cell);
  if (type === 'paint' && colors && !colors.has(cell.k - KIND_PAINT)) return;
  cell.crate--;
  if (type === 'slime') { sfx.slime(); burst(c + 0.5, r + 0.5, '#6fe04a', 10, 5); slimeHit = true; }
  else { sfx.crate(); burst(c + 0.5, r + 0.5, '#d18a3f', 8, 5, 'shard'); }
  if (!cell.crate) {
    if (type === 'paint') burst(c + 0.5, r + 0.5, (COLORS[cell.k - KIND_PAINT] || COLORS[0]).base, 8, 5);
    cell.k = 0;
    goalHit(type, r, c);
    addScore(60, c + 0.5, r + 0.5);
  }
  hudDirty = true;
}

// Слизь расползается: если два хода подряд не убрали ни одной, соседняя фишка превращается в слизь
let slimeHit = false, moveUsed = false, slimeQuiet = 0;
async function spreadSlime() {
  const g = goalOf('slime');
  if (!g || g.left <= 0) return;
  const cand = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (grid[r][c].k !== KIND_SLIME || !grid[r][c].crate) continue;
    for (const [dr, dc] of DIRS4) {
      const rr = r + dr, cc = c + dc, cl = cellAt(rr, cc);
      if (cl && cl.p && !cl.crate && !cl.chain && cl.tile && !cl.tile.key && !cl.tile.special) cand.push({ r: rr, c: cc, fr: r, fc: c });
    }
  }
  if (!cand.length) return;
  const t = pickR(cand), cell = grid[t.r][t.c], tile = cell.tile;
  sfx.slime(); vibrate(15);
  fx.push({ type: 'ring', x: t.fc + 0.5, y: t.fr + 0.5, t: 0, life: 0.3, maxR: 0.8, color: '#8ff05a' });
  await tween(tile, { scale: 0.2, alpha: 0.2 }, 0.18, ease.inQuad);
  cell.tile = null;
  cell.crate = 1; cell.k = KIND_SLIME;
  burst(t.c + 0.5, t.r + 0.5, '#6fe04a', 8, 4);
  g.left++; bumpGoal(g);
  hudDirty = true;
  await wait(0.12);
}

// Цепь рвётся от совпадения с этой фишкой или от любого бонуса; сама фишка остаётся
function damageChain(r, c) {
  const cell = grid[r][c];
  if (!cell.chain) return;
  cell.chain = 0;
  sfx.chain(); vibrate(12);
  burst(c + 0.5, r + 0.5, '#c9d1dc', 9, 5, 'shard');
  fx.push({ type: 'ring', x: c + 0.5, y: r + 0.5, t: 0, life: 0.25, maxR: 0.7, color: '#e8eef7' });
  if (cell.tile) { cell.tile.sx = 1.25; cell.tile.sy = 1.25; tween(cell.tile, { sx: 1, sy: 1 }, 0.25, ease.outBack); }
  goalHit('chain', r, c);
  addScore(40, c + 0.5, r + 0.5);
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
  if (cell.chain) { damageChain(r, c); return; }
  const t = cell.tile;
  if (t) {
    if (t.key) {   // ключ нельзя уничтожить
      t.sx = 1.15; t.sy = 1.15; tween(t, { sx: 1, sy: 1 }, 0.2, ease.outBack);
      damageIce(r, c);
      return;
    }
    if (t.special) {
      if (!t.activated) { t.activated = true; t.flash = 1; queue.push({ r, c, tile: t }); }
      return;
    }
    removeTile(r, c);
  }
  damageIce(r, c);
}

async function clearCells(set, keep, queue) {
  const crateHits = new Map();
  for (const id of set) {
    const r = Math.floor(id / COLS), c = id % COLS;
    const col = grid[r][c].tile ? grid[r][c].tile.color : -1;
    for (const [dr, dc] of DIRS4) {
      const rr = r + dr, cc = c + dc;
      if (!inB(rr, cc) || !grid[rr][cc].crate) continue;
      const k = rr * COLS + cc;
      if (!crateHits.has(k)) crateHits.set(k, new Set());
      crateHits.get(k).add(col);
    }
    if (keep.has(id)) { damageChain(r, c); damageIce(r, c); continue; }
    hitCell(r, c, queue);
  }
  for (const [id, cols] of crateHits) damageCrate(Math.floor(id / COLS), id % COLS, cols);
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
  const iceG = goalOf('ice'), chainG = goalOf('chain'), keyG = goalOf('key');
  const needColors = new Set(goals.filter(g => g.type === 'collect' && g.left > 0).map(g => g.color));
  // клетки прямо под ключами — убрать их значит опустить ключ
  const underKey = new Set();
  if (keyG && keyG.left > 0) for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS - 1; r++) {
    const t = grid[r][c].tile;
    if (!t || !t.key) continue;
    let k = r + 1; while (k < ROWS && !grid[k][c].p) k++;
    if (k < ROWS) underKey.add(k * COLS + c);
  }
  let best = [], bestScore = -1;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const cell = grid[r][c];
    if (!cell.p) continue;
    if (Math.abs(r - r0) + Math.abs(c - c0) <= 1) continue;
    if (reserved.has(r * COLS + c)) continue;
    let s = -1;
    if (cell.crate) { const cg = goalOf(crateType(cell)); s = cg && cg.left > 0 ? (cell.k === KIND_SLIME ? 5.5 : 5) : 2; }
    else if (cell.chain) s = chainG && chainG.left > 0 ? 5 : 2;
    else if (cell.tile && cell.tile.key) s = -1;
    else if (cell.ice) s = iceG && iceG.left > 0 ? 4 + cell.ice : 1.5;
    else if (cell.tile && !cell.tile.activated) s = (needColors.has(cell.tile.color) && !cell.tile.special) ? 3 : (cell.tile.special ? 0.5 : 1);
    if (s >= 0 && underKey.has(r * COLS + c)) s = Math.max(s, 4.5);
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
    if (t && !t.special && !t.activated && t.color >= 0) cnt[t.color]++;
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
      await lightning(Lr, Lc, O.color >= 0 ? O.color : mostCommonColor(), queue);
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

/* ================= Инструменты: стрела, комета, молот ================= */
// Стрела пролетает весь ряд слева направо
async function fireArrow(r, queue) {
  const SPEED = 24;
  sfx.arrow(); vibrate(15);
  fx.push({ type: 'rocket', skin: 'arrow', x: -0.6, y: r + 0.5, dx: 1, dy: 0, speed: SPEED });
  await wait(0.1 / SPEED);
  for (let c = 0; c < COLS; c++) { await wait(1 / SPEED); hitCell(r, c, queue); }
}
// Комета падает сверху и пробивает весь столбец
async function fireComet(c, queue) {
  const SPEED = 20;
  sfx.comet(); vibrate(20);
  fx.push({ type: 'rocket', skin: 'comet', x: c + 0.5, y: -1.2, dx: 0, dy: 1, speed: SPEED });
  await wait(0.7 / SPEED);
  for (let r = 0; r < ROWS; r++) { await wait(1 / SPEED); hitCell(r, c, queue); }
  shake = Math.max(shake, 9); flash = Math.max(flash, 0.25);
  sfx.bomb(); vibrate(40);
  fx.push({ type: 'ring', x: c + 0.5, y: ROWS - 0.3, t: 0, life: 0.4, maxR: 1.6, color: '#ff8a3d' });
  burst(c + 0.5, ROWS - 0.4, '#ffb000', 16, 8);
}
async function hammerStrike(r, c, queue) {
  const h = { type: 'hammer', x: c + 0.5, y: r + 0.5, rot: 1.0, alpha: 0, t: 0, life: 99 };
  fx.push(h);
  tween(h, { alpha: 1 }, 0.08);
  await tween(h, { rot: 1.25 }, 0.14, ease.outQuad);   // замах
  await tween(h, { rot: -0.12 }, 0.11, ease.inQuad);   // удар
  sfx.crate(); vibrate(30); shake = Math.max(shake, 6);
  burst(c + 0.5, r + 0.5, '#ffd60a', 12, 6, 'star');
  fx.push({ type: 'ring', x: c + 0.5, y: r + 0.5, t: 0, life: 0.3, maxR: 0.9, color: '#fff' });
  hitCell(r, c, queue);
  tween(h, { alpha: 0 }, 0.2).then(() => { h.dead = true; });
  await wait(0.1);
}

/* ================= Гравитация ================= */
function verticalBlocked(r, c) {
  let rr = r - 1;
  while (rr >= 0 && !grid[rr][c].p) rr--;
  if (rr < 0) return false;
  const a = grid[rr][c];
  if (a.crate || a.chain) return true;
  if (a.tile) return false;
  return verticalBlocked(rr, c);
}

function applyGravity() {
  if (level.mode?.type === 'gravity' && turns % 2) {
    return rise(grid, 'tile', (x,y) => Object.assign(newTile(randColor()), {x,y}))
      .map(({t,r,c}) => Object.assign(t, {tx:c,ty:r}));
  }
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
        if (!above.crate && !above.chain && above.tile) { cell.tile = above.tile; above.tile = null; moved.add(cell.tile); v = true; }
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
        if (!src.p || src.crate || src.chain || !src.tile) continue;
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

// Нижняя клетка каждого столбца — выход для ключей
let exits = [];
function computeExits() {
  exits = [];
  for (let c = 0; c < COLS; c++) { let r = ROWS - 1; while (r >= 0 && !grid[r][c].p) r--; exits.push(r); }
}
function collectKeys() {
  let any = false;
  for (let c = 0; c < COLS; c++) {
    const r = exits[c];
    if (r < 0) continue;
    const cell = grid[r][c], t = cell.tile;
    if (!t || !t.key || cell.chain) continue;
    cell.tile = null; any = true;
    dying.push(t);
    tween(t, { scale: 1.6, alpha: 0 }, 0.3, ease.outQuad).then(() => { const i = dying.indexOf(t); if (i >= 0) dying.splice(i, 1); });
    burst(c + 0.5, r + 0.5, '#ffd60a', 16, 6, 'star');
    fx.push({ type: 'ring', x: c + 0.5, y: r + 0.5, t: 0, life: 0.4, maxR: 1.2, color: '#ffe44d' });
    sfx.key(); vibrate(25);
    goalHit('key', r, c);
    addScore(150, c + 0.5, r + 0.5);
  }
  return any;
}

async function settle() {
  for (let guard = 0; guard < 12; guard++) {
    const list = applyGravity();
    if (list.length) {
      let landed = false;
      await Promise.all(list.map(t => {
        const dist = Math.hypot(t.x - t.tx, t.y - t.ty);
        const dur = 0.07 + Math.sqrt(dist) * 0.1;
        return tween(t, { x: t.tx, y: t.ty }, dur, ease.inQuad).then(() => {
          t.sx = 1.12; t.sy = 0.86;
          tween(t, { sx: 1, sy: 1 }, 0.18, ease.outBack);
          if (!landed) { landed = true; sfx.land(); }
        });
      }));
    }
    if (!collectKeys()) break;
    await wait(0.18);
  }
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
          // фишка в цепи переживает совпадение и остаётся в своей клетке, поэтому к бонусу не летит
          if (t && !t.special && !grid[Math.floor(id / COLS)][id % COLS].chain) ps.push(tween(t, { x: pc, y: pr }, 0.13, ease.inQuad));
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
    if (creations.length) { sfx.create(); vibrate(20); questAdd('special', creations.length); }
    await settle();
    swapIds = null;
  }
}

/* ================= Ходы игрока ================= */
async function turn(fn) {
  if (busy || state !== 'play') return;
  busy = true;
  clearHint();
  slimeHit = false; moveUsed = false;
  try {
    const counted = await fn();
    if (counted !== false) await afterTurn();
    else busy = false;
  } catch (e) {
    // что-то пошло не так посреди анимации: возвращаем фишки на места и доигрываем ход
    console.error(e);
    recoverBoard();
    try { await settle(); await resolve(); await afterTurn(); } catch (e2) { console.error(e2); recoverBoard(); busy = false; }
  }
}
function recoverBoard() {
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = grid[r][c].tile;
    if (t) { t.x = c; t.y = r; t.scale = 1; t.alpha = 1; t.sx = 1; t.sy = 1; t.flash = 0; t.activated = false; }
  }
  dying.length = 0; propReserved.clear();
}

function useMove() { endLesson(); moves = Math.max(0, moves - 1); moveUsed = true; hudDirty = true; }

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

async function moveEvent() {
  const type = level.mode.type;
  const changes = advanceEvent(type, grid, turns, 'tile');
  setHudTitle();
  if (!changes.length) return;
  await Promise.all(changes.map(async ({r,c,piece}) => {
    if (!piece) {
      burst(c+.5, r+.5, '#ffc85e', 14);
      sfx.crate();
      return;
    }
    if (type === 'portal' || c === 0) {
      await tween(piece, {scale:.08}, .13, ease.inQuad);
      piece.x = c; piece.y = r;
      burst(c+.5, r+.5, '#afffff', 6);
      await tween(piece, {scale:1}, .17, ease.outBack);
    } else await tween(piece, {x:c,y:r}, .3, ease.inOutQuad);
  }));
  await resolve();
}

async function afterTurn() {
  hudDirty = true;
  const used = moveUsed;
  moveUsed = false;
  if (used) {
    turns++;
    if (level.mode && !goalsDone()) await moveEvent();
  }
  if (level.bonus) {
    if (moves <= 0) { await bonusEnd(); return; }
    if (!findMove()) await shuffleBoard();
    busy = false; idleTime = 0;
    saveSession();
    return;
  }
  if (used && goalOf('slime')) {
    if (slimeHit) slimeQuiet = 0;
    else if (++slimeQuiet >= 2 && !goalsDone()) { slimeQuiet = 0; await spreadSlime(); }
  }
  if (!goalsDone() && !findMove()) await shuffleBoard();
  if (goalsDone()) { await winSequence(); return; }
  if (moves <= 0) { busy = true; saveSession(); await wait(0.4); showLose(); return; }
  if (moves === 5 && lastWarn !== level) { lastWarn = level; showBanner('Осталось 5 ходов!'); }
  busy = false;
  idleTime = 0;
  persist();
  saveSession();
}
let lastWarn = null;

const goalsDone = () => !level.bonus && goals.every(g => g.left <= 0);

async function shuffleBoard(silent = false) {
  if (!silent) showToast('Перемешиваем!');
  const cells = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (swappable(r, c) && !grid[r][c].tile.key) cells.push([r, c]);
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
  if (tool === 'hammer' && ((!cell.tile && !cell.crate && !cell.ice) || (cell.tile && cell.tile.key && !cell.ice && !cell.chain && !cell.crate))) { sfx.invalid(); return; }
  endLesson();
  setTool(null);
  save.tools[tool]--;
  persist();
  updateTools();
  turn(async () => {
    const queue = [];
    if (tool === 'hammer') await hammerStrike(r, c, queue);
    else if (tool === 'row') await fireArrow(r, queue);
    else if (tool === 'col') await fireComet(c, queue);
    await runSpecials(queue);
    await settle();
    await resolve();
  });
}

const TOOL_HINT = { hammer: 'Нажмите на клетку', row: 'Нажмите на ряд', col: 'Нажмите на столбец' };
let toolHover = null;
function setTool(t) {
  activeTool = t;
  toolHover = null;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
  if (t) showToast(TOOL_HINT[t] || 'Выберите клетку', 4000);
  else $('#toast').classList.remove('show');
}

function onToolButton(tool) {
  unlock();
  if (state !== 'play' || level.bonus || level.week != null || save.level < TOOL_LEVELS[tool]) return;
  if (activeTool === tool) { setTool(null); return; }
  if (busy) return;
  if (save.tools[tool] <= 0) { offerBuyTool(tool); return; }
  sfx.click();
  if (tool === 'shuffle') {
    setTool(null);
    endLesson();
    save.tools.shuffle--;
    persist();
    updateTools();
    turn(async () => { await shuffleBoard(true); });
    return;
  }
  selected = null;
  setTool(tool);
}

const TOOL_NAMES = { hammer: 'Молот', row: 'Стрела', col: 'Комета', shuffle: 'Микс' };
const TOOL_DESC = { hammer: 'Разбивает одну клетку', row: 'Пролетает весь ряд', col: 'Пробивает весь столбец', shuffle: 'Перемешивает фишки' };

function offerBuyTool(tool) {
  const price = TOOL_PRICE[tool];
  openModal(`
    <div class="ribbon">${TOOL_NAMES[tool]}</div>
    <img class="hero-ico" src="${icons.tool[tool]}" alt="">
    <p>${TOOL_DESC[tool]}</p>
    <div class="reward">3 шт. за <img src="${imgSrc('coin')}" alt="">${price}</div>
    <p class="muted">У вас: ${save.coins} монет</p>
    <button class="bigbtn gold" id="buyBtn" ${save.coins < price ? 'disabled' : ''}>Купить</button>
    <button class="linkbtn" id="closeBtn">Не сейчас</button>`);
  $('#buyBtn').onclick = () => {
    if (save.coins < price) return;
    save.coins -= price; save.tools[tool] += 3; persist();
    sfx.coin(); updateTools(); closeModal();
    showToast(`${TOOL_NAMES[tool]}: +3`);
  };
  $('#closeBtn').onclick = closeModal;
}

function updateTools() {
  document.querySelectorAll('.tool').forEach(b => {
    b.classList.toggle('hidden', save.level < TOOL_LEVELS[b.dataset.tool]);
    const n = save.tools[b.dataset.tool];
    const cnt = b.querySelector('.cnt');
    cnt.textContent = n > 0 ? n : '+';
    cnt.classList.toggle('plus', n <= 0);
  });
}

/* ================= Победа / поражение ================= */
const TOOL_KEYS = ['hammer', 'row', 'col', 'shuffle'];
const FESTIVAL_COINS = 500;

// Все оставшиеся бонусы на поле срабатывают по очереди
async function detonateAll() {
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
}

// Пропускаем только ожидание анимаций. Все попадания и награды считаются как обычно.
async function finale(run) {
  pausePending = false;
  $('#pauseBtn').disabled = true;
  const skip = $('#skipBtn');
  skip.classList.remove('hidden');
  skip.onclick = () => {
    skipping = true; setEnabled(false);
    skip.classList.add('hidden');
    updateTweens(Infinity);
  };
  try { await run(); }
  finally {
    if (skipping) {
      dying.length = particles.length = fx.length = 0;
      flash = shake = 0;
      $('#banner').classList.remove('show');
      $('#hScore').textContent = shownScore = score;
    }
    skipping = false; setEnabled(save.sound);
    skip.classList.add('hidden');
    $('#pauseBtn').disabled = false;
  }
}
async function winSequence() {
  busy = true;
  setTool(null);
  saveSession();   // если приложение закроют во время салюта — победа не потеряется
  await finale(async () => {
    await wait(0.3);
    showBanner('Цель выполнена!', true);
    sfx.win();
    await wait(1.1);
    // оставшиеся ходы превращаются в ракеты
    let guard = 0;
    while (moves > 0 && guard++ < 60) {
      const cand = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const cl = grid[r][c], t = cl.tile; if (t && !t.special && !t.key && !cl.chain) cand.push(t); }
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
    await detonateAll();
    await wait(0.4);
  });

  if (level.week != null) { finishWeekly(); return; }
  const n = level.n;
  const stars = score >= level.t3 ? 3 : score >= level.t2 ? 2 : 1;
  questAdd('win', 1);
  const {first, chest, reward} = awardLevel(save, level, stars);
  let gift = null;
  if (first) {
    if (n % 5 === 0) { gift = pickR(TOOL_KEYS); save.tools[gift]++; }
    if (level.royal) {
      // праздник: награда за мир и бонусная игра
      save.coins += FESTIVAL_COINS;
      for (const k of TOOL_KEYS) save.tools[k] += 2;
      for (const k in save.pre) save.pre[k] += 1;
      save.pendingBonus = n;
    }
  }
  persist();
  clearSession();
  prefetchLevels();
  showWin(stars, reward, gift, first && level.royal ? n : 0, chest);
}

function countUp(el, to, ms = 700) {
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = '+' + Math.round(to * ease.outQuad(k));
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function showWin(stars, reward, gift, festival, chest) {
  const tag = level.royal ? `<p class="tag royal"><img src="${imgSrc('crown')}" alt=""> Королевский · награда ×3</p>`
    : level.hard ? `<p class="tag hard"><img src="${imgSrc('fire')}" alt=""> Сложный уровень · награда ×2</p>` : '';
  openModal(`
    <div class="stars"><img src="${imgSrc('star')}" alt=""><img src="${imgSrc('star')}" alt=""><img src="${imgSrc('star')}" alt=""></div>
    <div class="ribbon pink">Уровень пройден!</div>
    <p>Счёт: <b>${score}</b></p>
    ${tag}
    <div class="reward big"><img src="${imgSrc('coin')}" alt=""><span id="rewardNum">+0</span></div>
    ${chest ? `<p class="gift"><img src="${icons.paint}" alt="">В том числе ${CHEST_COINS} из сундука</p>` : ''}
    ${gift ? `<p class="gift"><img src="${imgSrc('gift')}" alt=""> Подарок: <img src="${icons.tool[gift]}" alt=""> ${TOOL_NAMES[gift]} +1</p>` : ''}
    <button class="bigbtn" id="nextBtn">${festival ? 'Праздник! ▶' : 'Дальше ▶'}</button>
    ${festival ? '' : '<button class="linkbtn" id="mapBtn">На карту</button>'}`);
  $('#modalCard').classList.add('win');
  const spans = document.querySelectorAll('.stars img');
  for (let i = 0; i < stars; i++) setTimeout(() => { if (!spans[i].isConnected) return; spans[i].classList.add('lit'); sfx.star(i); vibrate(20); }, 350 + i * 380);
  setTimeout(() => { const el = $('#rewardNum'); if (el) { countUp(el, reward); sfx.coin(); } }, 300);
  confetti(stars === 3 ? 140 : 70);
  $('#nextBtn').onclick = () => { closeModal(); if (festival) showFestival(festival); else openIntro(save.level); };
  if (!festival) $('#mapBtn').onclick = () => { closeModal(); showMenu(); };
}

/* ---------- Праздник каждые 100 уровней ---------- */
function showFestival(n) {
  const w = worldOf(n);
  sfx.fanfare(); vibrate([30, 40, 30, 40, 80]);
  confetti(220);
  openModal(`
    <img class="hero-ico trophy" src="${imgSrc('trophy')}" alt="">
    <div class="ribbon pink">Мир пройден!</div>
    <p>«${worldName(w)}» позади —<br>это уже <b>${n}</b> уровней!</p>
    <p class="muted">Кубок № ${w + 1} в вашей коллекции</p>
    <div class="loot">
      <div class="reward"><img src="${imgSrc('coin')}" alt="">+${FESTIVAL_COINS}</div>
      <div class="reward">${TOOL_KEYS.map(k => `<img src="${icons.tool[k]}" alt="">`).join('')}+2</div>
      <div class="reward"><img src="${icons.rocket}" alt=""><img src="${icons.bomb}" alt=""><img src="${icons.light}" alt="">+1</div>
    </div>
    <p>А теперь — «Золотая лихорадка»!</p>
    <button class="bigbtn gold" id="bonusBtn">Играть бонус!</button>`);
  $('#modalCard').classList.add('win', 'festival');
  $('#bonusBtn').onclick = () => { closeModal(); showBonusIntro(n); };
}

function showBonusIntro(n) {
  openModal(`
    <div class="ribbon long">Золотая лихорадка</div>
    <img class="hero-ico" src="${imgSrc('moneybag')}" alt="">
    <p>${BONUS_TEXT}</p>
    <button class="bigbtn gold" id="goBtn">Начать!</button>`);
  $('#goBtn').onclick = () => { closeModal(); beginLevel(buildBonus(n)); };
}
const BONUS_TEXT = 'У вас 15 ходов. Каждая собранная фишка — монета. Проиграть нельзя!';
const BONUS_CAP = 800;

async function bonusEnd() {
  busy = true;
  saveSession();
  await finale(async () => {
    await wait(0.3);
    showBanner('Ходы закончились!', true);
    sfx.win();
    await wait(0.9);
    await detonateAll();
    await wait(0.4);
  });
  const won = Math.min(BONUS_CAP, goals[0].left);
  save.coins += won;
  save.pendingBonus = 0;
  persist();
  clearSession();
  confetti(160);
  openModal(`
    <div class="ribbon pink">Отличный улов!</div>
    <img class="hero-ico" src="${imgSrc('moneybag')}" alt="">
    <div class="reward big"><img src="${imgSrc('coin')}" alt=""><span id="rewardNum">+0</span></div>
    <button class="bigbtn" id="nextBtn">В новый мир ▶</button>`);
  countUp($('#rewardNum'), won, 1200); sfx.coin();
  $('#nextBtn').onclick = () => { closeModal(); showNewWorld(); };
}

function showNewWorld() {
  const w = worldOf(save.level);
  showMenu();
  sfx.fanfare();
  confetti(120);
  openModal(`
    <div class="ribbon">Мир ${w + 1}</div>
    <img class="hero-ico" src="${imgSrc('castle')}" alt="">
    <h3 class="world-title">${worldName(w)}</h3>
    <p class="muted">Впереди 100 новых уровней<br>и новый праздник на уровне ${(w + 1) * WORLD_SIZE}</p>
    <button class="bigbtn" id="goBtn">Вперёд!</button>`);
  $('#goBtn').onclick = closeModal;
}

function goalName(g) {
  if (g.type === 'collect') return ['Сердца','Мандарины','Звёзды','Клевер','Кристаллы','Виноград'][g.color];
  return TIPS[g.type]?.[0] || 'Монеты';
}
function goalsHTML(gs) {
  return gs.filter(g => g.type !== 'coin' && (g.left > 0 || g.left === undefined)).map(g => `<div class="goal"><img src="${goalIcon(g)}" alt="${goalName(g)}"><span>${g.left ?? g.count}</span></div>`).join('');
}

function showLose() {
  sfx.lose();
  if (level.week != null) {
    openModal(`<div class="ribbon long">Ходы закончились</div>
      <p>Осталось собрать</p><div class="intro-goals">${goalsHTML(goals)}</div>
      <p>Серия побед сохранена.</p>
      <button class="bigbtn" id="retryBtn">Попробовать ещё</button>
      <button class="linkbtn" id="mapBtn">На карту</button>`);
    $('#retryBtn').onclick = () => { clearSession(); showMenu(); showWeekly(); };
    $('#mapBtn').onclick = () => { clearSession(); showMenu(); };
    return;
  }
  const canBuy = save.coins >= EXTRA_MOVES_PRICE;
  openModal(`
    <div class="ribbon long">Ходы закончились</div>
    <p>Осталось собрать</p>
    <div class="intro-goals">${goalsHTML(goals)}</div>
    <button class="bigbtn gold" id="moreBtn" ${canBuy ? '' : 'disabled'}>+5 ходов · <img class="inl" src="${imgSrc('coin')}" alt="">${EXTRA_MOVES_PRICE}</button>
    <p class="muted">У вас: ${fmt(save.coins)} монет</p>
    <button class="bigbtn alt" id="retryBtn">Заново</button>
    <button class="linkbtn" id="mapBtn">На карту</button>`);
  $('#moreBtn').onclick = () => {
    if (save.coins < EXTRA_MOVES_PRICE) return;
    save.coins -= EXTRA_MOVES_PRICE; moves += 5; persist();
    sfx.coin(); closeModal(); hudDirty = true; busy = false; idleTime = 0;
    saveSession();
  };
  $('#retryBtn').onclick = () => { breakStreak(); closeModal(); clearSession(); openIntro(level.n); };
  $('#mapBtn').onclick = () => { breakStreak(); closeModal(); clearSession(); showMenu(); };
}
// Серия побед обрывается, если уровень не пройден с первой попытки
function atRisk() { return turns > 0 && level && !level.bonus && level.n === save.level && save.streak > 0; }
function breakStreak() {
  abandonLevel(save, level);
  persist();
}
// Подарок на старте уровня за серию побед
function streakGift() { return save.streak >= 10 ? ['rocket', 'bomb', 'light'] : save.streak >= 5 ? ['rocket', 'bomb'] : save.streak >= 3 ? ['rocket'] : []; }

/* ================= HUD ================= */
function goalIcon(g) {
  if (g.type === 'collect') return icons.gem[g.color];
  return icons[g.type];
}

function renderGoals() {
  $('#goals').innerHTML = goals.map((g, i) => `<div class="goal" data-i="${i}"><img src="${goalIcon(g)}" alt="${goalName(g)}"><span></span></div>`).join('');
}

const bumpQueue = new Set();
function bumpGoal(g) { bumpQueue.add(goals.indexOf(g)); hudDirty = true; }

// Собранная фишка летит к своей цели над полем
const flyLayer = $('#fly');
let flying = 0;
function flyToGoal(src, x, y, g) {
  if (skipping || flying >= 14 || !src || document.hidden || !flyLayer.animate) return;
  const el = document.querySelector(`#goals .goal[data-i="${goals.indexOf(g)}"] img`);
  if (!el) return;
  const b = canvas.getBoundingClientRect(), tr = el.getBoundingClientRect();
  const size = TS * 0.8;
  const sx = b.left + x * TS, sy = b.top + y * TS;
  const dx = tr.left + tr.width / 2 - sx, dy = tr.top + tr.height / 2 - sy;
  const im = document.createElement('img');
  im.src = src; im.className = 'flyer'; im.alt = '';
  im.style.cssText = `width:${size}px;height:${size}px;left:${sx - size / 2}px;top:${sy - size / 2}px`;
  flyLayer.appendChild(im);
  flying++;
  const a = im.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.25 + rand(-28, 28)}px, ${dy * 0.2 + rand(8, 30)}px) scale(1.25)`, opacity: 1, offset: 0.3 },
    { transform: `translate(${dx}px, ${dy}px) scale(${Math.max(0.35, tr.width / size * 0.8)})`, opacity: 0.85 },
  ], { duration: 480 + Math.random() * 180, easing: 'cubic-bezier(.45,0,.55,1)' });
  const done = () => { if (!im.isConnected) return; im.remove(); flying--; bumpGoal(g); };
  a.onfinish = done; a.oncancel = done;
}

let shownScore = 0;
function setHudTitle() {
  const badge = level.royal ? `<img src="${imgSrc('crown')}" alt="">` : level.hard ? `<img src="${imgSrc('fire')}" alt="">` : '';
  $('.hud-level').innerHTML = level.bonus ? `<img src="${imgSrc('moneybag')}" alt="">Золотая лихорадка` : `${badge}Уровень <b>${level.n}</b>`;
  if (level.mode) {
    const gravity = level.mode.type === 'gravity' ? (turns%2 ? ' ↑' : ' ↓') : '';
    const title = level.mode.type === 'gravity' ? 'Тяга' : level.mode.name;
    $('.hud-level').textContent = (level.n ? level.n + ' · ' : '') + title + gravity;
  }
  $('#game').classList.toggle('bonus', !!level.bonus || level.week != null);
  $('#game').classList.toggle('weekly', level.week != null);
}
function updateHUD() {
  if (!level) return;
  $('#hMoves').textContent = moves;
  $('#hMovesLabel').textContent = plural(moves, 'ход', 'хода', 'ходов');
  $('.hud-moves').classList.toggle('low', moves <= 5 && moves > 0 && state === 'play' && !level.bonus);
  const max = level.t3 * 1.08;
  $('#barFill').style.width = Math.min(100, score / max * 100) + '%';
  [level.t1, level.t2, level.t3].forEach((t, i) => {
    const m = $('#mark' + (i + 1));
    m.style.left = (t / max * 100) + '%';
    m.classList.toggle('on', score >= t);
  });
  document.querySelectorAll('#goals .goal').forEach(el => {
    const g = goals[+el.dataset.i];
    if (!g) return;
    const span = el.querySelector('span');
    const txt = g.type === 'coin' ? String(g.left) : g.left > 0 ? String(g.left) : '✔';
    if (span.textContent !== txt) span.textContent = txt;
    el.classList.toggle('done', g.type !== 'coin' && g.left <= 0);
    if (bumpQueue.has(+el.dataset.i)) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  });
  bumpQueue.clear();
}
function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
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
  if (skipping) return;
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
function showToast(text, ms = 1600) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- Конфетти поверх всего ---------- */
const confCv = $('#confetti'), confCtx = confCv.getContext('2d');
const conf = [];
let confW = 0, confH = 0;
function confetti(n = 100) {
  const d = Math.min(window.devicePixelRatio || 1, 2);
  confW = innerWidth; confH = innerHeight;
  if (confCv.width !== Math.round(confW * d)) { confCv.width = Math.round(confW * d); confCv.height = Math.round(confH * d); }
  confCtx.setTransform(d, 0, 0, d, 0, 0);
  for (let i = 0; i < n && conf.length < 400; i++) {
    conf.push({
      x: rand(0, confW), y: rand(-confH * 0.5, -10), vx: rand(-50, 50), vy: rand(140, 360),
      rot: rand(0, TAU), vr: rand(-8, 8), w: rand(6, 11), h: rand(9, 16), sway: rand(0, TAU),
      color: pickR(RAINBOW), round: Math.random() < 0.25,
    });
  }
}
function updateConfetti(dt) {
  if (!conf.length) return;
  confCtx.clearRect(0, 0, confW, confH);
  for (let i = conf.length - 1; i >= 0; i--) {
    const p = conf[i];
    p.sway += dt * 3;
    p.x += (p.vx + Math.sin(p.sway) * 40) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.y > confH + 20) { conf.splice(i, 1); continue; }
    confCtx.save();
    confCtx.translate(p.x, p.y); confCtx.rotate(p.rot); confCtx.scale(1, Math.cos(p.sway * 1.7));
    confCtx.fillStyle = p.color;
    if (p.round) { confCtx.beginPath(); confCtx.arc(0, 0, p.w / 2, 0, TAU); confCtx.fill(); }
    else confCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    confCtx.restore();
  }
  if (!conf.length) confCtx.clearRect(0, 0, confW, confH);
}

/* ================= Подсказка ================= */
function clearHint() { hintMove = null; idleTime = 0; }
function updateHint(dt) {
  if (busy || activeTool || !$('#modal').classList.contains('hidden')) { idleTime = 0; return; }
  if (lesson) { hintMove = lesson.move; return; }
  idleTime += dt;
  if (idleTime > 5 && !hintMove) {
    const board = Sim.fromBoard(level, grid, goals, exits);
    hintMove = bestHint(board) || findMove();
  }
}

/* ================= Ввод ================= */
let drag = null;
function cellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  return { r: Math.floor((e.clientY - rect.top) / TS), c: Math.floor((e.clientX - rect.left) / TS) };
}
canvas.addEventListener('pointerdown', e => {
  unlock();
  redraw = true;
  e.preventDefault();
  if (state !== 'play' || busy || pausePending || !$('#modal').classList.contains('hidden')) return;
  const { r, c } = cellFromEvent(e);
  if (!inB(r, c)) return;
  if (activeTool) toolHover = { r, c };
  drag = { r, c, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
canvas.addEventListener('pointermove', e => {
  if (drag) redraw = true;
  if (activeTool && drag && drag.id === e.pointerId) { toolHover = cellFromEvent(e); return; }   // инструмент: ведём подсветку за пальцем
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
  redraw = true;
  if (!drag || drag.id !== e.pointerId) return;
  if (activeTool) {
    const h = toolHover || drag;
    drag = null; toolHover = null;
    if (e.type === 'pointerup' && inB(h.r, h.c)) onTap(h.r, h.c);
    return;
  }
  if (!drag.moved && e.type === 'pointerup') onTap(drag.r, drag.c);
  drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('contextmenu', e => e.preventDefault());

function onTap(r, c) {
  if (busy || pausePending || !$('#modal').classList.contains('hidden')) return;
  clearHint();
  if (activeTool) { useTool(r, c); return; }
  if (!swappable(r, c)) { selected = null; return; }
  const t = grid[r][c].tile;
  if (selected) {
    const { r: sr, c: sc } = selected;
    if (sr === r && sc === c) { selected = null; return; }
    if (Math.abs(sr - r) + Math.abs(sc - c) === 1) { selected = null; trySwap(sr, sc, r, c); return; }
  }
  if (t.special) {
    if (lesson && level.n === 5 && lesson.cells.includes(r*COLS+c)) { selected = {r,c}; return; }
    selected = null; tapSpecial(r, c); return;
  }
  selected = { r, c };
  sfx.click();
}

document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => onToolButton(b.dataset.tool)));
document.addEventListener('gesturestart', e => e.preventDefault());

/* ================= Экраны ================= */
function openModal(html) {
  pausePending = false;
  drag = toolHover = null;
  $('#game').inert = $('#menu').inert = true;
  $('#modal').scrollTop = 0;
  $('#modalCard').className = 'card';
  $('#modalCard').innerHTML = html;
  $('#modal').classList.remove('hidden');
}
function closeModal() {
  $('#modal').classList.add('hidden');
  $('#game').inert = $('#menu').inert = false;
}

function applyTheme(w) {
  const id = state === 'menu' ? save.home.active : 'auto';
  const castle = id === 'castle' || (id === 'auto' && !w);
  $('.bgstack').classList.toggle('hidden', !castle);
  $('#scenery').innerHTML = castle ? '' : landscape(save.home,id,w);
}

function showPlaces(index = places.findIndex(p => p.id === save.home.active), fresh = '') {
  const home = save.home, p = places[index], w = worldOf(save.level);
  const bought = !p.cost || home.owned.includes(p.id);
  const current = home.active === p.id, balance = availableStars(save);
  const castle = p.id === 'castle' || (p.id === 'auto' && !w);
  const preview = castle ? `<div class="landscape castle-preview">${castleArt(save.castle,'preview')}</div>` :
    landscape(home,p.id,w,fresh);
  const cards = p.items.map(([id,label,cost]) => {
    const own = home.owned.includes(id);
    return `<button data-item="${id}" ${!own && (!bought || balance<cost) ? 'disabled' : ''}>
      <img src="${art(id)}" alt="">${label}<b>${own ? home.hidden.includes(id) ? 'Показать' : 'Убрать' : 'Купить ★ '+cost}</b></button>`;
  }).join('');
  openModal(`${preview}<div class="place-head">
    <button id="leavePlace" aria-label="Закрыть">✕</button><span>Свободно ★ ${fmt(balance)}</span>
    <div><button id="prevPlace" aria-label="Назад">‹</button><strong>${p.name}</strong><button id="nextPlace" aria-label="Вперёд">›</button></div>
    <small>${index+1} / ${places.length} · ${p.id==='auto' ? worldName(w) : !bought ? 'Предметы продаются отдельно' : 'Главный экран'}</small>
  </div><div class="place-foot">
    ${cards ? '<div class="place-items">'+cards+'</div>' : '<div>'+(p.id==='auto' ? 'Новый пейзаж каждые 100 уровней' : 'Здесь видны все улучшения замка')+'</div>'}
    <button id="choosePlace" ${!bought && balance<p.cost ? 'disabled' : ''}>${current ? 'На карту ✔' : bought ? 'На главный экран' : balance<p.cost ? 'Цена ★ '+p.cost+' · Не хватает '+(p.cost-balance) : 'Купить и выбрать ★ '+p.cost}</button>
  </div>`);
  $('#modalCard').className = 'gallery';
  $('#leavePlace').onclick = closeModal;
  $('#prevPlace').onclick = () => showPlaces((index+places.length-1)%places.length);
  $('#nextPlace').onclick = () => showPlaces((index+1)%places.length);
  function update(key) {
    persist(); renderCastle(); applyTheme(w);
    showPlaces(index,key);
    if (key) sfx.fanfare();
  }
  $('#choosePlace').onclick = () => {
    if (current) return closeModal();
    if (bought) home.active = p.id;
    else if (!buyHome(home,p.id,availableStars(save))) return;
    update(bought ? '' : p.id);
  };
  for (const btn of document.querySelectorAll('[data-item]')) btn.onclick = () => {
    const id = btn.dataset.item;
    if (home.owned.includes(id)) {
      if (home.hidden.includes(id)) home.hidden = home.hidden.filter(key => key !== id);
      else home.hidden.push(id);
    } else if (!buyHome(home,id,availableStars(save))) return;
    update(home.hidden.includes(id) ? '' : id);
  };
}
$('#placesBtn').onclick = () => showPlaces();

function eventTip(lv) {
  return `<div class="tip"><img src="${imgSrc(lv.mode.icon)}" alt=""><div><b>${lv.mode.name}</b>${lv.mode.rule}</div></div>`;
}

function showWeekly(restarting = false) {
  unlock();
  const week = weekId(), lv = eventLevel(0, week);
  const completed = save.lastWeek >= week;
  openModal(`<div class="ribbon long">Испытание недели</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    ${eventTip(lv)}
    <div class="intro-goals">${goalsHTML(lv.goals)}</div>
    <p>${lv.moves} ${plural(lv.moves,'ход','хода','ходов')} · Без инструментов</p>
    <p class="muted">Серия побед не меняется. Новое испытание каждый понедельник.</p>
    <div class="reward"><img src="${imgSrc('coin')}" alt="">${completed ? 'Награда получена ✔' : '+' + WEEKLY_COINS}</div>
    <button class="bigbtn" id="weekGo">${completed ? 'Тренировка' : restarting ? 'Начать заново' : 'Играть!'}</button>`);
  $('#xBtn').onclick = restarting ? showPause : closeModal;
  $('#weekGo').onclick = () => {
    if (week !== weekId()) return showWeekly(restarting);
    closeModal(); beginLevel(lv);
  };
}
$('#weeklyBtn').onclick = () => showWeekly();

function finishWeekly() {
  const reward = awardWeek(save, level.week);
  if (reward) persist();
  clearSession(); confetti(130); sfx.fanfare();
  openModal(`<div class="ribbon long">Испытание пройдено!</div>
    <img class="hero-ico" src="${imgSrc('trophy')}" alt="">
    <p>${level.mode.name} · ${score} очков</p>
    ${reward ? `<div class="reward"><img src="${imgSrc('coin')}" alt="">+${reward}</div>` : '<p>Тренировка завершена</p>'}
    <button class="bigbtn" id="mapBtn">На карту</button>`);
  $('#mapBtn').onclick = showMenu;
}

function renderCastle() {
  $('#castleArt').innerHTML = castleArt(save.castle, 'scene');
  const next = PROJECTS[save.castle];
  $('#castleCount').textContent = next ? '★ ' + fmt(availableStars(save)) : '✔';
  $('#castleBtn').classList.toggle('ready', !!next && availableStars(save) >= next[1]);
}

function showCastle() {
  unlock();
  const next = PROJECTS[save.castle], balance = availableStars(save);
  openModal(`<div class="ribbon">Мой замок</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    <div class="castle-view">${castleArt(save.castle,'view')}<span>${save.castle} / ${PROJECTS.length}</span></div>
    <h3>${next ? next[0] : 'Замок восстановлен!'}</h3>
    <p>Доступно ★ ${fmt(balance)} · Всего ★ ${fmt(save.starsTotal)}</p>
    ${next ? `<div class="pbar"><i style="width:${Math.min(100,balance/next[1]*100)}%"></i><span>${Math.min(balance,next[1])} / ${next[1]}</span></div>
      <button class="bigbtn gold" id="buildBtn" ${balance < next[1] ? 'disabled' : ''}>Построить за ★ ${next[1]}</button>
      <p class="muted">Проходите уровни и улучшайте результаты, чтобы получать звёзды.</p>` : '<button class="bigbtn" id="doneBtn">На карту</button>'}`);
  $('#xBtn').onclick = closeModal;
  if (!next) { $('#doneBtn').onclick = closeModal; return; }
  $('#buildBtn').onclick = () => {
    if (!buildNext(save)) return;
    persist(); renderCastle(); showCastle(); sfx.fanfare(); confetti(55);
  };
}
$('#castleBtn').onclick = showCastle;

function showMenu() {
  state = 'menu';
  document.body.classList.remove('in-game');
  closeModal();
  $('#game').classList.add('hidden');
  $('#menu').classList.remove('hidden');
  $('#mCoins').textContent = fmt(save.coins);
  $('#mStars').textContent = fmt(save.starsTotal);
  renderCastle();
  $('#weeklyBtn').classList.toggle('completed', save.lastWeek >= weekId());
  const w = worldOf(save.level);
  applyTheme(w);
  const inWorld = (save.level - 1) % WORLD_SIZE;
  $('#worldName').textContent = `Мир ${w + 1} · ${worldName(w)}`;
  $('#worldFill').style.width = Math.max(3, inWorld / WORLD_SIZE * 100) + '%';
  const left = WORLD_SIZE - inWorld;
  $('#worldLeft').textContent = save.pendingBonus ? 'Праздник!' : `До праздника ${left} ур.`;
  const next = Object.entries(INTRO).map(([k,n]) => [TIPS[k][0],n])
    .concat(EVENTS.map((e,i) => [e.name, EVENT_START+i*EVENT_STEP])).find(([,n]) => n >= save.level);
  if (!save.pendingBonus && next) $('#worldLeft').textContent += ' · ' + next[0] + ' на ' + next[1] + '-м';
  $('#worldCups').textContent = w;
  const pb = $('#playBtn');
  pb.classList.toggle('gold', !!save.pendingBonus);
  pb.textContent = save.pendingBonus ? 'Золотая лихорадка!' : 'Играть · Уровень ' + save.level;
  updateQuestLine();
  updateSoundBtn();
  renderMap();
  prefetchLevels();
  setTimeout(checkDaily, 700);
}

const trailObserver = new ResizeObserver(entries => {
  for (const {target} of entries) if (target.clientWidth) drawTrail(target);
});

function renderMap() {
  const map = $('#map');
  const cur = save.level;
  const from = Math.max(1, cur - 15), to = cur + 10;
  let html = '<div class="path">';
  for (let n = to; n >= from; n--) {
    const cls = n < cur ? 'done' : n === cur ? 'current' : 'locked';
    const st = save.stars[n] || 0;
    const x = Math.round(Math.sin(n * 0.8) * 84);
    const intro = Object.keys(INTRO).find(k => INTRO[k] === n);
    const mode = eventAt(n);
    const marker = mode ? imgSrc(mode.icon) : n % 10 === 0 ? icons.paint : intro && icons[intro];
    const label = mode ? mode.name : n % 10 === 0 ? 'Сундук' : intro && TIPS[intro][0];
    const kind = n % WORLD_SIZE === 0 ? 'royal' : (n % 10 === 0 && n >= 20 ? 'hard' : '');
    const len = String(n).length;
    html += `<button class="node ${cls} ${kind} ${len >= 5 ? 'd5' : len === 4 ? 'd4' : ''}" data-n="${n}" data-x="${x}" style="--x:${x}px"><span>${n}</span>${marker && n >= cur ? `<span class="marker ${x > 0 ? 'before' : ''}"><img src="${marker}" alt="">${label}</span>` : ''}${n < cur ? `<div class="nstars">${[0, 1, 2].map(i => `<img src="${imgSrc('star')}" class="${i < st ? '' : 'off'}" alt="">`).join('')}</div>` : ''}</button>`;
  }
  html += '</div>';
  map.innerHTML = html;
  const path = map.querySelector('.path');
  trailObserver.disconnect();
  trailObserver.observe(path);
  drawTrail(path);
  map.querySelectorAll('.node').forEach(b => {
    const n = +b.dataset.n;
    b.onclick = () => {
      unlock();
      if (save.pendingBonus) { showBonusIntro(save.pendingBonus); return; }
      if (n <= cur) openIntro(n); else {
        sfx.invalid();
        const type = Object.keys(INTRO).find(k => INTRO[k] === n);
        if (eventAt(n)) return showToast(eventAt(n).rule, 3600);
        showToast(n % 10 === 0 ? `За уровень ${n} — сундук с ${CHEST_COINS} монетами` :
          type ? TIPS[type].join(' · ') : 'Сначала пройдите уровень ' + cur, type ? 3800 : 2100);
      }
    };
  });
  const center = () => {
    const c = map.querySelector('.current');
    if (c) map.scrollTop += c.getBoundingClientRect().top - map.getBoundingClientRect().top - map.clientHeight / 2 + c.offsetHeight / 2;
  };
  requestAnimationFrame(center);
  setTimeout(center, 350);
  if (document.fonts) document.fonts.ready.then(center);
}

// Короткие объяснения: показываются, когда препятствие встречается впервые
const TIPS = {
  ice: ['Лёд', 'Собирайте фишки, которые стоят на льду, — лёд под ними треснет.'],
  crate: ['Ящики', 'Собирайте фишки рядом с ящиком, чтобы его сломать. Крепким ящикам нужно несколько ударов.'],
  chain: ['Цепи', 'Фишку в цепях нельзя двигать. Соберите ряд вместе с ней — и цепь разорвётся.'],
  key: ['Ключи', 'Опустите ключ до самой нижней клетки столбца, убирая фишки под ним.'],
  slime: ['Слизь', 'Собирайте фишки рядом со слизью, чтобы её убрать. Если два хода подряд её не трогать — она расползётся!'],
  paint: ['Цветные сундуки', 'Сундук открывается, только если рядом собрать фишки того цвета, что на метке. Бонусы ломают любой сундук.'],
};

let introToken = 0;
async function openIntro(n, restarting = false) {
  unlock();
  sfx.click();
  const token = ++introToken;
  if (!eventAt(n) && !hasCalibration(n)) {
    openModal(`<div class="ribbon">Уровень ${n}</div><p class="loading">Готовим уровень…</p>`);
    await Promise.race([ensureCalibrated(n), new Promise(r => setTimeout(r, 8000))]);
    if (token !== introToken) return;
  }
  prefetchLevels();
  const lv = campaignLevel(n);
  const chosen = { rocket: false, bomb: false, light: false };
  const enabledPre = Object.keys(PRE_LEVELS).filter(k => save.level >= PRE_LEVELS[k]);
  const newTool = Object.keys(TOOL_LEVELS).find(k => TOOL_LEVELS[k] === n && n === save.level && !save.seen['tool' + n]);
  const goalChips = goalsHTML(lv.goals);
  const tag = lv.royal ? `<p class="tag royal"><img src="${imgSrc('crown')}" alt=""> Королевский · впереди праздник!</p>`
    : lv.hard ? `<p class="tag hard"><img src="${imgSrc('fire')}" alt=""> Сложный уровень · награда ×2</p>` : '';
  const free = n === save.level && !(restarting && turns) ? streakGift() : [];
  const streakTag = free.length ? `<p class="tag streak"><img src="${imgSrc('fire')}" alt=""> Серия: ${save.streak} · подарок: ${free.map(k => `<img src="${icons[k]}" alt="">`).join('')}</p>` : '';
  const tips = lv.goals.filter(g => TIPS[g.type] && !save.seen[g.type]).map(g =>
    `<div class="tip"><img src="${goalIcon(g)}" alt="${goalName(g)}"><div><b>Новое: ${TIPS[g.type][0]}</b>${TIPS[g.type][1]}</div></div>`).join('');
  openModal(`
    <div class="ribbon">Уровень ${n}</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    ${tag}
    <h3>Цели</h3>
    <div class="intro-goals">${goalChips}</div>
    <p class="muted">Ходов: <b>${lv.moves}</b></p>
    ${streakTag}
    ${lv.mode ? eventTip(lv) : tips}
    ${restarting && atRisk() ? '<p class="warning">Новая попытка прервёт серию побед.</p>' : ''}
    ${newTool ? `<div class="tip"><img src="${icons.tool[newTool]}" alt=""><div><b>Открыт инструмент «${TOOL_NAMES[newTool]}»</b>${TOOL_DESC[newTool]}. Ход не тратится.</div></div>` : ''}
    ${enabledPre.length ? '<h3>Стартовые бонусы</h3>' : ''}
    <div class="pre">
      ${enabledPre.map(k => `<button class="prebtn ${save.pre[k] > 0 ? '' : 'empty'}" data-k="${k}" aria-label="${PRE_NAMES[k]}, в запасе ${save.pre[k]}" aria-pressed="false"><img src="${icons[k]}" alt=""><span class="cnt">${save.pre[k] > 0 ? save.pre[k] : '+'}</span></button>`).join('')}
    </div>
    <div id="buyPre" class="hidden"></div>
    <button class="bigbtn" id="goBtn">${restarting ? 'Начать заново' : 'Играть!'}</button>
    <button class="linkbtn" id="closeBtn">Назад</button>`);
  const offer = $('#buyPre'), go = $('#goBtn');
  const cancelOffer = () => {
    offer.replaceChildren();
    offer.classList.add('hidden');
    go.classList.remove('hidden');
  };
  document.querySelectorAll('.prebtn').forEach(b => {
    const k = b.dataset.k;
    const select = () => {
      chosen[k] = !chosen[k];
      b.classList.toggle('on', chosen[k]);
      b.setAttribute('aria-pressed', chosen[k]);
      sfx.click();
    };
    b.onclick = () => {
      cancelOffer();
      if (save.pre[k] > 0) return select();
      const price = PRE_PRICE[k];
      go.classList.add('hidden');
      offer.classList.remove('hidden');
      offer.innerHTML = `<p>${PRE_NAMES[k]} · 1 шт. за ${price} монет</p>
        <small>Баланс · ${fmt(save.coins)}</small>
        <button class="bigbtn gold" id="confirmPre" ${save.coins < price ? 'disabled' : ''}>Купить за ${price}</button>
        <button class="linkbtn" id="cancelPre">Отмена</button>`;
      $('#cancelPre').onclick = cancelOffer;
      $('#confirmPre').onclick = () => {
        if (!buyStarter(save, k)) return;
        persist(); sfx.coin();
        b.classList.remove('empty');
        b.querySelector('.cnt').textContent = 1;
        b.setAttribute('aria-label', PRE_NAMES[k] + ', в запасе 1');
        $('#mCoins').textContent = fmt(save.coins);
        cancelOffer(); select();
      };
    };
  });
  go.onclick = () => {
    if (restarting && turns) breakStreak();
    if (newTool) save.seen['tool' + n] = 1;
    for (const k in chosen) if (chosen[k]) save.pre[k]--;
    for (const g of lv.goals) if (TIPS[g.type]) save.seen[g.type] = 1;
    persist();
    closeModal();
    beginLevel(lv, { ...chosen, free });
  };
  $('#closeBtn').onclick = $('#xBtn').onclick = () => { if (restarting) return showPause(); closeModal(); if (state !== 'play') showMenu(); else if (busy && (goalsDone() || moves <= 0)) { clearSession(); showMenu(); } };
}

const campaignLevel = n => eventAt(n) ? eventLevel(n) : generateLevel(n);
const startLevel = (n, chosen = {}) => beginLevel(campaignLevel(n), chosen);

// Запускает уровень. snap — сохранённое состояние незаконченного уровня (тогда поле восстанавливается как было)
async function beginLevel(lv, chosen = {}, snap = null) {
  level = lv;
  moves = snap ? snap.moves : level.moves;
  score = snap ? snap.score : 0; shownScore = score;
  goals = snap ? snap.goals.map(g => ({ ...g })) : level.goals.map(g => ({ ...g, left: level.bonus ? 0 : g.count }));
  grid = [];
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    for (let c = 0; c < COLS; c++) {
      if (snap) {
        const [p, ice, crate, chain, tl, k] = snap.cells[r][c];
        let tile = null;
        if (tl) { tile = tl[2] ? newKey() : newTile(tl[0], tl[1] || null); tile.x = c; tile.y = r; }
        row.push({ p: !!p, ice, crate, k: k || 0, chain, tile });
      } else row.push({ p: level.mask[r][c], ice: level.ice[r][c], crate: level.crates[r][c], k: level.kinds ? level.kinds[r][c] : 0, chain: level.chains[r][c], tile: null });
    }
    grid.push(row);
  }
  computeExits();
  turns = snap?.turns ?? Math.max(0, level.moves - moves);
  slimeQuiet = snap?.slimeQuiet || 0;
  pausePending = false;
  if (!snap) fillBoard();
  dying.length = 0; particles.length = 0; fx.length = 0; propReserved.clear();
  selected = null; hintMove = null; activeTool = null; setTool(null);
  const teach = snap ? snap.lesson : !level.bonus && save.level === level.n && !save.seen['lesson' + level.n];
  showLesson(teach ? LESSONS[level.n] : null);
  if (lesson && !snap) {
    save.seen['lesson' + level.n] = 1;
    if (lesson.pieces) grid.forEach((row, r) => row.forEach((cl,c) => {
      cl.tile.color = Number(lesson.pieces[r * COLS + c]);
    }));
    else {
      grid[4][3].tile.special = 'rocketH';
      grid[4][4].tile.special = 'bomb';
    }
    persist();
  }
  state = 'play';
  busy = true;
  document.body.classList.add('in-game');
  applyTheme(worldOf(level.bonus ? level.n + 1 : level.n || save.level));
  $('#menu').classList.add('hidden');
  $('#game').classList.remove('hidden');
  $('#hScore').textContent = String(score);
  setHudTitle();
  renderGoals();
  updateTools();
  resize();
  hudDirty = true;

  if (snap) {
    // продолжаем с того же места
    if (goalsDone()) { await winSequence(); return; }
    if (moves <= 0) { if (level.bonus) await bonusEnd(); else showLose(); return; }
    showToast('Продолжаем уровень');
    busy = false; idleTime = 0;
    return;
  }

  // Сначала размещаем выбранные бонусы и сохраняем поле. При закрытии
  // приложения во время появления фишек оплаченный бонус останется на месте.
  const initial = [];
  for (const k of [...['rocket', 'bomb', 'light'].filter(k => chosen[k]), ...(chosen.free || [])]) {
    const cand = [];
    grid.forEach((row,r) => row.forEach(({tile:t, chain},c) => {
      if (t && !t.special && !t.key && !chain && !lesson?.cells.includes(r*COLS+c)) cand.push(t);
    }));
    if (!cand.length) break;
    const t = pickR(cand);
    t.special = k === 'rocket' ? (Math.random() < .5 ? 'rocketH' : 'rocketV') : k;
    if (k === 'light') t.color = -1;
    initial.push(t);
  }
  saveSession();

  // эффектное появление
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = grid[r][c].tile;
    if (!t) continue;
    t.y = r - ROWS - 1; t.scale = 1;
    tween(t, { y: r }, 0.45 + r * 0.03 + Math.random() * 0.1, ease.outQuad);
  }
  showBanner(level.mode ? level.mode.name : level.bonus ? 'Собирай монеты!' : level.royal ? 'Королевский уровень!' : level.hard ? 'Сложный уровень!' : 'Уровень ' + level.n, !!(level.bonus || level.royal));
  await wait(0.9);

  for (const t of initial) {
    t.scale = .2; t.flash = 1;
    tween(t, { scale: 1 }, .35, ease.outBack); tween(t, { flash: 0 }, .5);
    burst(t.x + .5, t.y + .5, '#fff', 12, 5, 'star');
    sfx.create();
    await wait(.25);
  }
  if (!findMove()) await shuffleBoard(true);
  busy = false;
  idleTime = 0;
  saveSession();
}

/* ---------- Незаконченный уровень переживает закрытие приложения ---------- */
const SESSION_KEY = 'gemburst-session-v1';
function saveSession() {
  if (state !== 'play' || !level) return;
  try {
    const cells = grid.map(row => row.map(cl => [cl.p ? 1 : 0, cl.ice, cl.crate, cl.chain, cl.tile ? [cl.tile.color, cl.tile.special, cl.tile.key ? 1 : 0] : null, cl.k || 0]));
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      gen: GEN_VERSION, n: level.n, event: !!level.mode, week: level.week, bonus: !!level.bonus, colors: level.colors, lm: level.moves,
      moves, score, turns, slimeQuiet, lesson: !!lesson, goals: goals.map(g => ({ type: g.type, color: g.color, count: g.count, left: g.left })), cells,
    }));
  } catch (e) { /* quota */ }
}
function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* empty */ } }
function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s && s.gen === GEN_VERSION && Array.isArray(s.cells) && s.cells.length === ROWS && s.cells[0].length === COLS && Array.isArray(s.goals) && s.goals.length) return s;
  } catch (e) { /* empty */ }
  return null;
}
function resumeSession(s) {
  let lv;
  if (s.bonus) lv = buildBonus(s.n);
  else {
    lv = s.event ? eventLevel(s.n, s.week ?? null) : generateLevel(s.n);
    lv.colors = s.colors || lv.colors;
    const m = s.lm || lv.moves;
    lv.moves = m; lv.t1 = m * 55; lv.t2 = m * 125; lv.t3 = m * 200;
  }
  return beginLevel(lv, {}, s);
}

/* ---------- Справка ---------- */
function showHelp() {
  sfx.click();
  const row = (img, title, text) => `<div class="tip"><img src="${img}" alt=""><div><b>${title}</b>${text}</div></div>`;
  const back = state === 'play' ? showPause : closeModal;
  openModal(`
    <div class="ribbon">Как играть</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    <p class="muted">Меняйте соседние фишки местами, чтобы собрать 3 и больше в ряд.</p>
    <div class="help">
      ${row(imgSrc('party'), 'Бонусы', 'Нажмите на бонус для активации. Чтобы соединить два бонуса, сдвиньте один на другой.')}
      ${row(icons.rocket, '4 в ряд — Ракета', 'Очищает ряд или столбец.')}
      ${row(imgSrc('heli'), 'Квадрат 2×2 — Вертолёт', 'Сам летит к цели уровня.')}
      ${row(icons.bomb, 'Буква Г или Т — Бомба', 'Взрывает всё вокруг.')}
      ${row(icons.light, '5 в ряд — Молния', 'Убирает все фишки одного цвета.')}
      ${row(imgSrc('castle'), 'Замок', 'Восстанавливайте замок за звёзды. Общий результат сохранится.')}
      ${row(icons.paint, 'Сундуки', 'Каждый десятый уровень приносит ещё 100 монет за первую победу.')}
      ${row(imgSrc('trophy'), 'Испытание недели', 'Особые правила без инструментов и риска для серии. Одна награда в неделю.')}
      ${EVENTS.map(mode => eventTip({mode})).join('')}
      ${row(icons.tool.hammer, 'Молот', 'Разбивает одну клетку. Ход не тратится.')}
      ${row(icons.tool.row, 'Стрела', 'Пролетает весь ряд. Ход не тратится.')}
      ${row(icons.tool.col, 'Комета', 'Пробивает весь столбец. Ход не тратится.')}
      ${row(icons.tool.shuffle, 'Микс', 'Перемешивает фишки на поле.')}
      ${row(imgSrc('trophy'), 'Праздник', 'Каждые 100 уровней — кубок, подарки и бонусная игра.')}
      ${row(imgSrc('fire'), 'Серия побед', 'Проходите уровни с первой попытки: от 3 побед подряд — бесплатные бонусы на старте.')}
      ${row(imgSrc('castle'), 'Профиль', 'Нажмите на панель мира в меню: задание дня, кубки и перенос прогресса на другой телефон.')}
    </div>
    <button class="bigbtn" id="okBtn">Понятно</button>`);
  $('#okBtn').onclick = $('#xBtn').onclick = back;
}

/* ---------- Задание дня ---------- */
const QUEST_REWARD = 150;
const QUEST_TEXT = {
  collect: q => `Соберите ${q.need} фишек`,
  special: q => `Создайте ${q.need} бонусов`,
  win: q => `Пройдите ${q.need} ${plural(q.need, 'уровень', 'уровня', 'уровней')}`,
};
function ensureQuest() {
  const day = todayStr();
  if (save.quest.day === day && QUEST_TEXT[save.quest.type]) return save.quest;
  const d = new Date();
  const seed = d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate();
  const type = ['collect', 'special', 'win'][seed % 3];
  save.quest = { day, type, color: seed % 5, need: type === 'collect' ? 120 : type === 'special' ? 15 : 3, have: 0, done: false };
  return save.quest;
}
const questIcon = q => (q.type === 'collect' ? icons.gem[q.color] : q.type === 'special' ? icons.rocket : imgSrc('star'));
function questAdd(type, n = 1, color = -1) {
  if (save.level < 3 || level?.week != null) return;
  const q = ensureQuest();
  if (q.done || q.type !== type || (type === 'collect' && color !== q.color)) return;
  q.have = Math.min(q.need, q.have + n);
  if (q.have >= q.need) {
    q.done = true;
    save.coins += QUEST_REWARD;
    persist();
    sfx.coin();
    showToast(`Задание дня выполнено! +${QUEST_REWARD} монет`, 2600);
  }
}
function updateQuestLine() {
  const el = $('#questLine');
  if (save.level < 3) { el.classList.add('hidden'); return; }
  const q = ensureQuest();
  el.classList.remove('hidden');
  el.classList.toggle('done', q.done);
  el.innerHTML = `<img src="${questIcon(q)}" alt="">${q.done ? 'Задание дня выполнено ✔' : `${QUEST_TEXT[q.type](q)}: ${q.have}/${q.need}`}`;
}

/* ---------- Профиль: задание дня, серия побед, кубки, перенос прогресса ---------- */
function showProfile() {
  unlock(); sfx.click();
  const w = worldOf(save.level);
  const q = save.level >= 3 ? ensureQuest() : null;
  const from = Math.max(0, w - 8);
  let cups = '';
  for (let i = from; i < w; i++) cups += `<div class="cup"><img src="${imgSrc('trophy')}" alt=""><small>${worldName(i)}</small></div>`;
  cups += `<div class="cup next"><img src="${imgSrc('trophy')}" alt=""><small>${worldName(w)}</small></div>`;
  const next = streakGift().length >= 3 ? '' : save.streak >= 5 ? 'ещё ' + (10 - save.streak) + ' — и в подарок добавится молния' : save.streak >= 3 ? 'ещё ' + (5 - save.streak) + ' — и в подарок добавится бомба' : 'от 3 побед подряд — ракета на старте';
  openModal(`
    <div class="ribbon">Профиль</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    ${q ? `<div class="pcard"><img src="${questIcon(q)}" alt=""><div><b>Задание дня</b>${QUEST_TEXT[q.type](q)}
      <div class="pbar"><i style="width:${Math.round(q.have / q.need * 100)}%"></i><span>${q.done ? 'Выполнено ✔' : q.have + ' / ' + q.need}</span></div>
      <small>Награда: ${QUEST_REWARD} монет</small></div></div>` : ''}
    <div class="pcard"><img src="${imgSrc('fire')}" alt=""><div><b>Серия побед: ${save.streak}</b>Рекорд: ${save.bestStreak}<small>${next}</small></div></div>
    <h3>Кубки: ${w}</h3>
    <div class="cups">${cups}</div>
    <p class="muted">${w > from ? '' : 'Первый кубок — за уровень 100. '}Всего звёзд: ${fmt(save.starsTotal)}</p>
    <button class="bigbtn alt" id="transferBtn">Перенос прогресса</button>`);
  $('#xBtn').onclick = closeModal;
  $('#transferBtn').onclick = showTransfer;
  const box = document.querySelector('.cups'); box.scrollLeft = box.scrollWidth;
}

// Код прогресса: всё сохранение одной строкой — её можно отправить себе в мессенджер и вставить на другом телефоне
function exportCode() {
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(save)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return 'GB1.' + b64 + '.' + codeSum(b64);
}
function codeSum(str) { let h = 7; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return (h % 1679616).toString(36); }
function importCode(text) {
  const m = /GB1\.([\w-]+)\.([0-9a-z]+)/.exec(String(text).replace(/\s+/g, ''));
  if (!m || codeSum(m[1]) !== m[2]) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const obj = JSON.parse(decodeURIComponent(escape(atob(b64 + '==='.slice((b64.length + 3) % 4)))));
    return obj && typeof obj === 'object' && +obj.level >= 1 ? obj : null;
  } catch (e) { return null; }
}
function showTransfer() {
  sfx.click();
  persist();
  const code = exportCode();
  openModal(`
    <div class="ribbon long">Перенос прогресса</div>
    <button class="xbtn" id="xBtn" aria-label="Закрыть">✕</button>
    <p class="muted">Прогресс хранится только в этом телефоне. Сохраните код — по нему игру можно восстановить на любом устройстве.</p>
    <textarea class="code" id="codeOut" readonly rows="3">${code}</textarea>
    <button class="bigbtn" id="copyBtn">${navigator.share ? 'Отправить код' : 'Скопировать код'}</button>
    <h3>Восстановить</h3>
    <textarea class="code" id="codeIn" rows="3" placeholder="Вставьте сюда код" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
    <button class="bigbtn alt" id="restoreBtn">Восстановить</button>
    <button class="linkbtn" id="backBtn">Назад</button>`);
  $('#xBtn').onclick = closeModal;
  $('#backBtn').onclick = showProfile;
  $('#codeOut').onfocus = e => e.target.select();
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); showToast('Код скопирован'); }
    catch (e) { const t = $('#codeOut'); t.focus(); t.select(); try { document.execCommand('copy'); showToast('Код скопирован'); } catch (e2) { showToast('Выделите код и скопируйте его'); } }
  };
  $('#copyBtn').onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Gem Burst — код прогресса', text: code }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    copy();
  };
  $('#restoreBtn').onclick = () => {
    const obj = importCode($('#codeIn').value);
    if (!obj) { sfx.invalid(); showToast('Код не подходит — проверьте, что он вставлен целиком', 2600); return; }
    openModal(`
      <div class="ribbon long">Заменить прогресс?</div>
      <p>В коде: уровень <b>${Math.floor(+obj.level)}</b>, монет <b>${fmt(Math.max(0, Math.floor(+obj.coins) || 0))}</b>.</p>
      <p>Сейчас в игре: уровень <b>${save.level}</b>. Он будет заменён.</p>
      <button class="bigbtn gold" id="yesBtn">Да, восстановить</button>
      <button class="linkbtn" id="noBtn">Отмена</button>`);
    $('#noBtn').onclick = showTransfer;
    $('#yesBtn').onclick = () => {
      restoring = true;
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(obj)); } catch (e) { /* quota */ }
      clearSession();
      location.reload();
    };
  };
}
$('#worldCard').onkeydown = e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#worldCard').click(); }
};
$('#worldCard').onclick = () => { if (state === 'menu' && $('#modal').classList.contains('hidden')) showProfile(); };

/* ---------- Ежедневный подарок ---------- */
const DAILY = [{ coins: 50 }, { coins: 75 }, { coins: 100, tool: 'hammer' }, { coins: 125 }, { coins: 150, pre: 'rocket' }, { coins: 200, tool: 'row' }, { coins: 300, tool: 'col', pre: 'bomb' }];
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
function checkDaily() {
  if (save.level < 3 || save.daily.day === todayStr() || state !== 'menu' || !$('#modal').classList.contains('hidden')) return;
  const idx = save.daily.streak % DAILY.length;
  const gift = DAILY[idx];
  const cell = (d, i) => `<div class="day ${i < idx ? 'past' : i === idx ? 'now' : ''}"><small>День ${i + 1}</small><img src="${imgSrc(i === DAILY.length - 1 ? 'gift' : 'coin')}" alt=""><b>${d.coins}</b></div>`;
  const extra = [gift.tool && `<img src="${icons.tool[gift.tool]}" alt="">${TOOL_NAMES[gift.tool]} +1`, gift.pre && `<img src="${icons[gift.pre]}" alt="">${PRE_NAMES[gift.pre]} +1`].filter(Boolean);
  openModal(`
    <div class="ribbon">Подарок дня</div>
    <div class="days">${DAILY.map(cell).join('')}</div>
    <div class="reward big"><img src="${imgSrc('coin')}" alt="">+${gift.coins}</div>
    ${extra.map(x => `<p class="gift">${x}</p>`).join('')}
    <button class="bigbtn gold" id="takeBtn">Забрать!</button>`);
  $('#takeBtn').onclick = () => {
    unlock();
    save.coins += gift.coins;
    if (gift.tool) save.tools[gift.tool]++;
    if (gift.pre) save.pre[gift.pre]++;
    save.daily = { day: todayStr(), streak: save.daily.streak + 1 };
    persist();
    sfx.coin(); sfx.star(1); confetti(60);
    closeModal();
    $('#mCoins').textContent = fmt(save.coins);
  };
}
const PRE_NAMES = { rocket: 'Ракета', bomb: 'Бомба', light: 'Молния' };

function showPause() {
  sfx.click();
  openModal(`
    <div class="ribbon">Пауза</div>
    <div class="intro-goals">${goalsHTML(goals)}</div>
    ${level.mode ? eventTip(level) : ''}
    <div class="menu-list">
      <button class="bigbtn" id="resumeBtn">Продолжить</button>
      ${level.bonus ? '' : '<button class="bigbtn alt" id="restartBtn">Заново</button>'}
      <button class="bigbtn gold" id="sndBtn">${save.sound ? 'Звук: включён' : 'Звук: выключен'}</button>
    </div>
    <button class="linkbtn" id="helpBtn2">Как играть</button>
    <button class="linkbtn" id="mapBtn">Выйти на карту</button>`);
  $('#resumeBtn').onclick = closeModal;
  if (!level.bonus) $('#restartBtn').onclick = () => level.week != null ? showWeekly(true) : openIntro(level.n, true);
  $('#sndBtn').onclick = () => { toggleSound(); $('#sndBtn').textContent = save.sound ? 'Звук: включён' : 'Звук: выключен'; };
  $('#helpBtn2').onclick = showHelp;
  $('#mapBtn').onclick = () => {
    const leave = () => { if (turns) breakStreak(); clearSession(); showMenu(); };
    if (!turns || level.bonus) return leave();
    openModal(`<div class="ribbon long">Выйти на карту?</div>
      <p>Текущая партия закончится.${atRisk() ? ' Серия побед прервётся.' : ''}</p>
      <button class="bigbtn" id="keepBtn">Продолжить игру</button>
      <button class="linkbtn" id="leaveBtn">Выйти</button>`);
    $('#keepBtn').onclick = closeModal;
    $('#leaveBtn').onclick = leave;
  };
}

function toggleSound() {
  save.sound = !save.sound;
  setEnabled(save.sound);
  persist();
  updateSoundBtn();
  unlock(); sfx.click();
}
function updateSoundBtn() {
  const b = $('#soundBtn');
  b.classList.toggle('off', !save.sound);
  b.querySelector('img').src = imgSrc(save.sound ? 'speaker' : 'mute');
}

$('#pauseBtn').onclick = () => {
  if (state !== 'play' || !$('#modal').classList.contains('hidden')) return;
  if (!busy) return showPause();
  pausePending = true;
  showToast('Пауза после хода');
};
$('#soundBtn').onclick = toggleSound;
$('#helpBtn').onclick = () => { unlock(); showHelp(); };
$('#playBtn').onclick = () => { unlock(); if (save.pendingBonus) showBonusIntro(save.pendingBonus); else openIntro(save.level); };
$('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') unlock(); });

/* ================= Главный цикл ================= */
let last = performance.now(), stuck = 0;
// Пауза между кадрами поля, мс. Пока на поле ничего не движется, оно не перерисовывается:
// телефон не греется, пока игрок думает над ходом.
let lastDraw = 0, lastGap = 0;
const hintActive = () => time % 3.6 < 1.3;   // подсказка покачивается короткими сериями, между ними поле неподвижно
function boardAnimated() {
  if (goalOf('key')?.left > 0) return true;
  for (const row of grid) for (const cl of row) {
    if (cl.tile && (cl.tile.special || cl.tile.key)) return true;
    if (cl.crate && cl.k === KIND_SLIME) return true;
  }
  return false;
}
function drawGap() {
  if (tweens.length || timers.length || particles.length || fx.length || dying.length || shake > 0 || flash > 0 || drag) return 10;   // движение: каждый кадр, но не чаще 60 в секунду
  if (!$('#modal').classList.contains('hidden')) return 1000;
  if (busy) return 10;
  if (selected || activeTool || lesson || (hintMove && hintActive())) return 33;
  return boardAnimated() ? 50 : 1000;   // бонусы, ключи и слизь слегка «дышат»; остальное неподвижно
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  updateTweens(dt);
  updateConfetti(dt);
  if (state === 'play') {
    if (pausePending && !busy) {
      $('#toast').classList.remove('show');
      showPause();
    }
    updateFx(dt);
    updateHint(dt);
    const gap = drawGap();
    if (redraw || gap !== lastGap || now - lastDraw >= gap - 1) {
      render();
      redraw = false; lastDraw = now; lastGap = gap;
    }
    if (hudDirty) { updateHUD(); hudDirty = false; }
    tickScore();
    // страховка: если ход «завис» (нет ни анимаций, ни таймеров, ни окна), возвращаем управление
    if (busy && !tweens.length && !timers.length && $('#modal').classList.contains('hidden')) {
      stuck += dt;
      if (stuck > 2.5) { stuck = 0; console.warn('ход завис — восстанавливаем поле'); recoverBoard(); busy = false; turn(async () => { await settle(); await resolve(); }); }
    } else stuck = 0;
  }
  requestAnimationFrame(frame);
}

// Сохраняемся, когда приложение сворачивают
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { persist(); if (state === 'play' && !busy) saveSession(); }
  else { last = performance.now(); redraw = true; unlock(); }
});
window.addEventListener('pagehide', persist);

await loadImages([...PIECES, 'rocket', 'bomb', 'heli', 'bolt', 'package', 'coin', 'star', 'key', 'chains', 'lock']);
initSky(document.getElementById('sky'), () => !$('.bgstack').classList.contains('hidden') && $('#modal').classList.contains('hidden'));
buildIcons();
showMenu();
document.body.classList.add('ready');
requestAnimationFrame(frame);
{
  const s = loadSession();
  if (s) resumeSession(s).catch(e => { console.error(e); clearSession(); showMenu(); });
}

// для отладки в консоли
window.__game = { get grid() { return grid; }, get goals() { return goals; }, get level() { return level; }, get busy() { return busy; }, get moves() { return moves; }, set moves(v) { moves = v; hudDirty = true; }, save, persist, startLevel, beginLevel, buildBonus, findMove, trySwap, onTap, showMenu, showFestival, confetti };

/* ================= PWA ================= */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const register = () => navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW', err));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
