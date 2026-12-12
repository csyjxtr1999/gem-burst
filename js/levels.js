// Процедурный генератор бесконечных уровней (детерминирован по номеру уровня)
import { MOVES, SCALE, FIT } from './moves-table.js';

export const COLS = 8, ROWS = 9;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const F = '########';
const SHAPES = [
  [F, F, F, F, F, F, F, F, F],
  [' ###### ', F, F, F, F, F, F, F, ' ###### '],
  ['  ####  ', ' ###### ', F, F, F, F, F, ' ###### ', '  ####  '],
  [F, F, F, '###  ###', '###  ###', '###  ###', F, F, F],
  [F, F, ' ###### ', '  ####  ', '  ####  ', '  ####  ', ' ###### ', F, F],
  [F, F, F, ' ###### ', ' ###### ', ' ###### ', F, F, F],
  ['###  ###', '###  ###', F, F, F, F, F, F, F],
  [F, F, F, F, F, F, ' ###### ', '  ####  ', '   ##   '],
  ['## ## ##', F, F, F, F, F, F, F, F],
  [F, F, F, F, '#  ##  #', F, F, F, F],
];

// scale — множитель размера целей, подбирается калибровкой, чтобы уровень укладывался в разумное число ходов
export function buildLevel(n, scale = 1) {
  const sc = (x, min = 2) => Math.max(min, Math.round(x * scale));
  const rng = mulberry32(n * 7919 + 13);
  const pick = a => a[Math.floor(rng() * a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  const wave = (Math.sin(n * 0.85) + 1) / 2;
  const tier = Math.min(1, (n - 1) / 70);
  const diff = Math.min(1, 0.15 + 0.55 * tier + 0.3 * wave);
  const colors = n < 10 ? 5 : (rng() < 0.25 + 0.4 * diff ? 6 : 5);

  const shape = n <= 3 ? SHAPES[0] : (rng() < 0.3 ? SHAPES[0] : pick(SHAPES));
  const mask = shape.map(row => [...row].map(ch => ch !== ' '));
  const ice = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  const crates = Array.from({ length: ROWS }, () => Array(COLS).fill(0));

  // симметричная расстановка препятствий
  const place = (layerGrid, count, minRow, layer2Chance, layer3Chance = 0) => {
    const cand = [];
    for (let r = minRow; r < ROWS; r++) for (let c = 0; c < COLS / 2; c++) {
      if (mask[r][c] && !ice[r][c] && !crates[r][c]) cand.push([r, c]);
    }
    shuffle(cand);
    let placed = 0;
    for (const [r, c] of cand) {
      if (placed >= count) break;
      const roll = rng();
      const layers = roll < layer3Chance ? 3 : roll < layer2Chance ? 2 : 1;
      const mc = COLS - 1 - c;
      layerGrid[r][c] = layers; placed++;
      if (mask[r][mc] && !ice[r][mc] && !crates[r][mc] && placed < count + 1) { layerGrid[r][mc] = layers; placed++; }
    }
    return placed;
  };

  const goals = [];
  let chosen;
  if (n === 1) goals.push({ type: 'collect', color: 0, count: sc(15, 5) });
  else if (n === 2) goals.push({ type: 'collect', color: 1, count: sc(12, 5) }, { type: 'collect', color: 4, count: sc(12, 5) });
  else if (n === 3) goals.push({ type: 'collect', color: 2, count: sc(22, 5) });
  else {
    if (n === 4) chosen = ['ice'];
    else if (n === 7) chosen = ['crate'];
    else {
      const types = ['collect', 'ice'];
      if (n >= 7) types.push('crate');
      let k = 1;
      if (n >= 6 && rng() < 0.45 + 0.3 * diff) k = 2;
      if (n >= 20 && rng() < 0.25 * diff) k = 3;
      chosen = shuffle(types).slice(0, Math.min(k, types.length));
    }
    for (const t of chosen) {
      if (t === 'collect') {
        const nc = rng() < 0.5 ? 1 : 2;
        const cols = shuffle([...Array(colors).keys()]).slice(0, nc);
        const per = sc((16 + 34 * diff + Math.min(n, 100) * 0.15) * (nc === 2 ? 0.6 : 1), 5);
        cols.forEach(color => goals.push({ type: 'collect', color, count: per }));
      } else if (t === 'ice') {
        const cnt = place(ice, sc(10 + 18 * diff), 0, n > 12 ? 0.15 + diff * 0.5 : 0);
        if (cnt) goals.push({ type: 'ice', count: cnt });
      } else if (t === 'crate') {
        const cnt = place(crates, sc(6 + 14 * diff), 2, n > 10 ? 0.3 + diff * 0.5 : 0, n > 40 ? diff * 0.3 : 0);
        if (cnt) goals.push({ type: 'crate', count: cnt });
      }
    }
    if (!goals.length) goals.push({ type: 'collect', color: 0, count: sc(20, 5) });
  }

  let collect = 0, layersIce = 0, layersCrate = 0, cells = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    layersIce += ice[r][c]; layersCrate += crates[r][c]; if (mask[r][c]) cells++;
  }
  for (const g of goals) if (g.type === 'collect') collect += g.count;
  const features = { collect, ice: layersIce, crate: layersCrate, six: colors === 6 ? 1 : 0, goals: goals.length, cells, diff };
  return { n, colors, mask, ice, crates, goals, diff, features };
}

// Целевая доля побед бота-симулятора (без инструментов и бонусов).
// Живой игрок с инструментами проходит уровни заметно чаще.
// Первые уровни почти гарантированно проходимы, дальше — волнами, но не ниже ~60%.
export function targetWinRate(n, diff) {
  if (n <= 5) return 0.97;
  if (n <= 15) return 0.92 - 0.15 * diff;
  return Math.max(0.6, 0.95 - 0.35 * diff);
}

// Ходы и множитель целей:
//  1) уровни из таблицы, откалиброванной симуляцией (tools/calibrate.mjs);
//  2) дальше — калибровка той же симуляцией прямо в браузере (js/calib-worker.js), результат кешируется;
//  3) пока калибровки нет (или воркер недоступен) — приблизительная формула FIT.
export const MIN_MOVES = 15, MAX_MOVES = 40;
const runtime = new Map();
export function setCalibration(n, data) { runtime.set(n, data); }
export function hasCalibration(n) { return (n < MOVES.length && !!MOVES[n]) || runtime.has(n); }

function fitMoves(lv) {
  const f = lv.features;
  let m = FIT.b0;
  for (const k in FIT.w) m += FIT.w[k] * (f[k] || 0);
  return Math.round(Math.max(MIN_MOVES, Math.min(MAX_MOVES, m)));
}

export function generateLevel(n) {
  let moves = 0, scale = 1;
  if (n < MOVES.length && MOVES[n]) { moves = MOVES[n]; scale = SCALE[n] || 1; }
  else if (runtime.has(n)) ({ moves, scale } = runtime.get(n));
  const lv = buildLevel(n, scale);
  if (!moves) moves = fitMoves(lv);
  return { ...lv, moves, t1: moves * 55, t2: moves * 125, t3: moves * 200 };
}
