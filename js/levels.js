// Процедурный генератор бесконечных уровней (детерминирован по номеру уровня)
import { MOVES, SCALE, FIT, GEN } from './moves-table.js';

export const COLS = 8, ROWS = 9;
// Версия генератора. Меняется вместе с правилами: таблица ходов и кеш калибровки от другой версии не используются.
export const GEN_VERSION = 3;

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ================= Миры: каждые 100 уровней ================= */
export const WORLD_SIZE = 100;
export const worldOf = n => Math.floor((n - 1) / WORLD_SIZE);
const ADJ = ['Изумрудн', 'Лунн', 'Солнечн', 'Хрустальн', 'Радужн', 'Сказочн', 'Янтарн', 'Жемчужн', 'Звёздн', 'Туманн', 'Цветочн', 'Рубинов', 'Сапфиров', 'Волшебн', 'Серебрян', 'Тайн'];
const NOUN = [['долина', 'f'], ['лес', 'm'], ['замок', 'm'], ['сад', 'm'], ['берег', 'm'], ['остров', 'm'], ['гора', 'f'], ['поляна', 'f'], ['бухта', 'f'], ['роща', 'f'], ['башня', 'f'], ['озеро', 'n'], ['королевство', 'n'], ['ущелье', 'n'], ['город', 'm']];
const ENDING = { m: 'ый', f: 'ая', n: 'ое' };
export function worldName(w) {
  if (w === 0) return 'Королевский замок';
  const adj = ADJ[(w - 1) % ADJ.length];
  const [noun, g] = NOUN[(w - 1) % NOUN.length];
  return adj + ENDING[g] + ' ' + noun;
}
// Оттенок фона мира: [поворот цвета, насыщенность, яркость]
const THEMES = [[0, 1, 1], [-28, 1.15, 1.02], [150, 0.9, 0.82], [40, 1.1, 1], [-70, 1, 0.95], [95, 0.95, 0.9], [200, 0.85, 0.78], [-45, 1.2, 1.03], [20, 1.25, 1.05], [250, 0.9, 0.88]];
export const worldTheme = w => THEMES[w % THEMES.length];

/* ================= Формы поля ================= */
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

// Случайная симметричная форма: из полного поля вырезаются углы, выемки и окна
function proceduralMask(rng) {
  const m = Array.from({ length: ROWS }, () => Array(COLS).fill(true));
  const cut = (r, c) => { if (r >= 0 && r < ROWS && c >= 0 && c < COLS / 2) { m[r][c] = false; m[r][COLS - 1 - c] = false; } };
  const int = k => Math.floor(rng() * k);
  const ops = [
    () => { const s = 1 + int(2); for (let i = 0; i < s; i++) for (let j = 0; j < s - i; j++) cut(i, j); },                 // верхние углы
    () => { const s = 1 + int(2); for (let i = 0; i < s; i++) for (let j = 0; j < s - i; j++) cut(ROWS - 1 - i, j); },      // нижние углы
    () => { const r0 = 3 + int(2), h = 1 + int(3); for (let i = 0; i < h; i++) cut(r0 + i, 3); },                           // окно в центре
    () => { const r0 = 2 + int(4), h = 1 + int(2); for (let i = 0; i < h; i++) cut(r0 + i, 0); },                           // выемки по бокам
    () => { cut(0, 3); if (rng() < 0.5) cut(1, 3); if (rng() < 0.3) cut(0, 2); },                                           // выемка сверху
    () => { cut(ROWS - 1, 3); if (rng() < 0.4) cut(ROWS - 1, 2); },                                                         // выемка снизу
    () => { const r0 = 3 + int(2), h = 1 + int(2); for (let i = 0; i < h; i++) cut(r0 + i, 1 + int(2)); },                  // два окна
  ];
  const k = 1 + int(3);
  for (let i = 0; i < k; i++) ops[int(ops.length)]();
  let cells = 0;
  for (const row of m) for (const v of row) if (v) cells++;
  return cells >= 56 ? m : null;
}

const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
// Когда появляется каждое препятствие (на этом уровне — обучающий уровень только с ним)
export const INTRO = { ice: 4, crate: 7, chain: 25, key: 45, slime: 115, paint: 235 };
// Виды «ящиков» (сетка kinds): 0 — обычный, 1 — слизь (расползается), 10+цвет — цветной сундук (ломается только своим цветом)
export const KIND_SLIME = 1, KIND_PAINT = 10;

// scale — множитель размера целей, подбирается калибровкой, чтобы уровень укладывался в разумное число ходов
export function buildLevel(n, scale = 1) {
  const sc = (x, min = 2) => Math.max(min, Math.round(x * scale));
  const rng = mulberry32(n * 7919 + 13);
  const pick = a => a[Math.floor(rng() * a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  const royal = n % WORLD_SIZE === 0;          // последний уровень мира — после него праздник
  const hard = !royal && n % 10 === 0 && n >= 20;
  const introType = Object.keys(INTRO).find(k => INTRO[k] === n) || null;

  // Сложность идёт волнами по 10 уровней: после сложного уровня — передышка, потом постепенно труднее
  const tier = Math.min(1, (n - 1) / 70);
  const pos = ((n - 1) % 10) / 9;
  let diff = 0.15 + 0.3 * tier + 0.45 * pos * Math.min(1, n / 20) + (rng() - 0.5) * 0.12;
  diff = Math.max(0.1, Math.min(0.92, diff));
  if (hard || royal) diff = 1;
  if (introType) diff = Math.min(diff, 0.3);
  const colors = n < 10 || introType ? 5 : (rng() < 0.2 + 0.4 * diff ? 6 : 5);

  let mask = null;
  if (n > 3 && !introType && rng() >= 0.3) {
    if (n >= 12 && rng() < 0.55) mask = proceduralMask(rng);
    if (!mask) mask = pick(SHAPES).map(row => [...row].map(ch => ch !== ' '));
  }
  if (!mask) mask = SHAPES[0].map(row => [...row].map(ch => ch !== ' '));
  const grid0 = () => Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  const ice = grid0(), crates = grid0(), chains = grid0(), kinds = grid0();
  const keys = [];
  const free = (r, c) => mask[r][c] && !ice[r][c] && !crates[r][c] && !chains[r][c];

  // симметричная расстановка препятствий
  const place = (layerGrid, count, minRow, layer2Chance, layer3Chance = 0, ok = null) => {
    const cand = [];
    for (let r = minRow; r < ROWS; r++) for (let c = 0; c < COLS / 2; c++) if (free(r, c) && (!ok || ok(r, c))) cand.push([r, c]);
    shuffle(cand);
    let placed = 0;
    for (const [r, c] of cand) {
      if (placed >= count) break;
      const roll = rng();
      const layers = roll < layer3Chance ? 3 : roll < layer2Chance ? 2 : 1;
      const mc = COLS - 1 - c;
      layerGrid[r][c] = layers; placed++;
      if (free(r, mc) && (!ok || ok(r, mc)) && placed < count + 1) { layerGrid[r][mc] = layers; placed++; }
    }
    return placed;
  };
  // то же, но новые клетки помечаются видом (слизь / цветной сундук)
  const placeKind = (count, minRow, kindOf, ok = null) => {
    const before = crates.map(row => row.slice());
    const cnt = place(crates, count, minRow, 0, 0, ok);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (crates[r][c] && !before[r][c]) kinds[r][c] = kindOf();
    return cnt;
  };

  const goals = [];
  let chosen;
  if (n === 1) goals.push({ type: 'collect', color: 0, count: sc(15, 5) });
  else if (n === 2) goals.push({ type: 'collect', color: 1, count: sc(12, 5) }, { type: 'collect', color: 4, count: sc(12, 5) });
  else if (n === 3) goals.push({ type: 'collect', color: 2, count: sc(22, 5) });
  else {
    if (introType) chosen = [introType];
    else {
      // у каждого мира есть «любимое» препятствие — оно встречается чаще
      const wrng = mulberry32(worldOf(n) * 104729 + 7);
      const all = ['collect', 'ice', 'crate', 'chain', 'key', 'slime', 'paint'];
      const favPool = all.slice(1).filter(t => INTRO[t] <= worldOf(n) * WORLD_SIZE + 60);
      const fav = favPool[Math.floor(wrng() * favPool.length)];
      const weight = { collect: 1.3, ice: 1, crate: 1, chain: 0.8, key: 0.7, slime: 0.75, paint: 0.8 };
      const types = all.filter(t => t === 'collect' || n > INTRO[t]);
      let k = 1;
      if (n >= 6 && rng() < 0.45 + 0.3 * diff) k = 2;
      if (n >= 20 && rng() < 0.25 * diff) k = 3;
      if (hard) k = Math.max(k, 2);
      if (royal) k = 3;
      k = Math.min(k, types.length);
      chosen = [];
      const pool = types.slice();
      while (chosen.length < k) {
        const ws = pool.map(t => weight[t] * (t === fav ? 2 : 1));
        let x = rng() * ws.reduce((a, b) => a + b, 0), i = 0;
        while (i < pool.length - 1 && x >= ws[i]) x -= ws[i++];
        chosen.push(pool.splice(i, 1)[0]);
      }
      // слизь не сочетается с ящиками и сундуками (запертую со всех сторон слизь нечем убрать) — вместо них берём другие цели
      if (chosen.includes('slime')) {
        chosen = chosen.filter(t => t !== 'crate' && t !== 'paint');
        for (const t of ['ice', 'collect', 'chain', 'key']) if (chosen.length < k && types.includes(t) && !chosen.includes(t)) chosen.push(t);
      }
    }
    // сначала препятствия, которые занимают клетки, ключи — в конце
    const order = ['crate', 'paint', 'slime', 'chain', 'ice', 'collect', 'key'];
    chosen.sort((a, b) => order.indexOf(a) - order.indexOf(b));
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
      } else if (t === 'slime') {
        // слизи немного, но она расползается, если её не трогать
        const cnt = placeKind(sc(4 + 5 * diff, 3), 3, () => KIND_SLIME);
        if (cnt) goals.push({ type: 'slime', count: cnt });
      } else if (t === 'paint') {
        // сундук ставится только там, где вокруг него четыре клетки: в углу нужный цвет рядом почти не собрать
        const roomy = (r, c) => DIRS.every(([dr, dc]) => mask[r + dr] && mask[r + dr][c + dc]);
        const cnt = placeKind(sc(5 + 9 * diff, 3), 2, () => KIND_PAINT + Math.floor(rng() * colors), roomy);
        if (cnt) goals.push({ type: 'paint', count: cnt });
      } else if (t === 'chain') {
        const cnt = place(chains, sc(6 + 10 * diff), 1, 0);
        if (cnt) goals.push({ type: 'chain', count: cnt });
      } else if (t === 'key') {
        // ключи лежат наверху своих столбцов, их нужно опустить до нижней клетки
        const want = Math.min(4, sc(1.6 + 1.6 * diff, 1));
        const colsOrder = shuffle([...Array(COLS).keys()]);
        for (const c of colsOrder) {
          if (keys.length >= want) break;
          let r = 0;
          while (r < ROWS && !mask[r][c]) r++;
          if (r >= ROWS - 3 || !free(r, c)) continue;
          keys.push([r, c]);
        }
        if (keys.length) goals.push({ type: 'key', count: keys.length });
      }
    }
    if (!goals.length) goals.push({ type: 'collect', color: 0, count: sc(20, 5) });
  }

  let collect = 0, layersIce = 0, layersCrate = 0, nChain = 0, cells = 0, nSlime = 0, nPaint = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    layersIce += ice[r][c]; nChain += chains[r][c]; if (mask[r][c]) cells++;
    if (kinds[r][c] === KIND_SLIME) nSlime++; else if (kinds[r][c] >= KIND_PAINT) nPaint++; else layersCrate += crates[r][c];
  }
  for (const g of goals) if (g.type === 'collect') collect += g.count;
  const features = { collect, ice: layersIce, crate: layersCrate, chain: nChain, key: keys.length, slime: nSlime, paint: nPaint, six: colors === 6 ? 1 : 0, goals: goals.length, cells, diff };
  // ключи требуют планирования, поэтому такие уровни калибруются с запасом
  const ease = introType ? 1 : keys.length ? 0.2 : nSlime ? 0.1 : 0;   // обучающие уровни — с максимальным запасом
  return { n, colors, mask, ice, crates, chains, kinds, keys, goals, diff, ease, features, hard, royal, introType };
}

// Бонусная игра после праздника: проиграть нельзя, каждая собранная фишка — монета
export const BONUS_MOVES = 15;
export function buildBonus(n) {
  const grid0 = v => Array.from({ length: ROWS }, () => Array(COLS).fill(v));
  return {
    n, bonus: true, colors: 5, mask: grid0(true), ice: grid0(0), crates: grid0(0), chains: grid0(0), kinds: grid0(0), keys: [],
    goals: [{ type: 'coin', count: 0 }], diff: 0, moves: BONUS_MOVES, t1: 1e9, t2: 1e9, t3: 1e9,
  };
}

// Целевая доля побед бота-симулятора (без инструментов и бонусов).
// Живой игрок с инструментами проходит уровни заметно чаще.
// Первые уровни почти гарантированно проходимы, дальше — волнами, но не ниже ~60%.
export function targetWinRate(n, diff, ease = 0) {
  if (n <= 5 || ease >= 1) return 0.97;
  if (n <= 15) return 0.92 - 0.15 * diff;
  return Math.min(0.92, Math.max(0.6, 0.95 - 0.35 * diff) + ease);
}

// Ходы и множитель целей:
//  1) уровни из таблицы, откалиброванной симуляцией (tools/calibrate.mjs);
//  2) дальше — калибровка той же симуляцией прямо в браузере (js/calib-worker.js), результат кешируется;
//  3) пока калибровки нет (или воркер недоступен) — приблизительная формула FIT.
export const MIN_MOVES = 15, MAX_MOVES = 40;
// Бот считает каждый ход идеально, человек — нет: к откалиброванным ходам добавляется запас.
const HUMAN_MARGIN = 1.1;
const TABLE_OK = GEN === GEN_VERSION;
const runtime = new Map();
export function setCalibration(n, data) { runtime.set(n, data); }
const inTable = n => TABLE_OK && n < MOVES.length && !!MOVES[n];
export function hasCalibration(n) { return inTable(n) || runtime.has(n); }

function fitMoves(lv) {
  if (!TABLE_OK) return 30;
  const f = lv.features;
  let m = FIT.b0;
  for (const k in FIT.w) m += FIT.w[k] * (f[k] || 0);
  return Math.round(Math.max(MIN_MOVES, Math.min(MAX_MOVES, m)));
}

export function generateLevel(n) {
  let moves = 0, scale = 1;
  if (inTable(n)) { moves = MOVES[n]; scale = SCALE[n] || 1; }
  else if (runtime.has(n)) ({ moves, scale } = runtime.get(n));
  // обучающий уровень не раздуваем: цели — как задумано, а ходы остаются с запасом
  if (scale > 1 && Object.values(INTRO).includes(n)) scale = 1;
  const lv = buildLevel(n, scale);
  if (!moves) moves = fitMoves(lv);
  moves = Math.ceil(moves * HUMAN_MARGIN) + 1;
  return { ...lv, moves, t1: moves * 55, t2: moves * 125, t3: moves * 200 };
}
