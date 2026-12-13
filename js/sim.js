import { advanceEvent, rise } from './events.js';
// Безграфическая копия правил игры из js/game.js + бот.
// Если меняете правила в game.js (бонусы, гравитацию, совпадения) — синхронизируйте здесь
// и перезапустите `node tools/calibrate.mjs`.
import { COLS, ROWS, buildLevel, targetWinRate, KIND_SLIME, KIND_PAINT } from './levels.js';

const DIRS4 = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const inB = (r, c) => r >= 0 && c >= 0 && r < ROWS && c < COLS;
const pickR = a => a[Math.floor(Math.random() * a.length)];

export class Sim {
  constructor(lv) {
    this.turns = 0;
    this.lv = lv;
    this.colors = lv.colors;
    this.goals = lv.goals.map(g => ({ type: g.type, color: g.color, left: g.count }));
    this.grid = [];
    for (let r = 0; r < ROWS; r++) {
      const row = [];
      for (let c = 0; c < COLS; c++) row.push({ p: lv.mask[r][c], ice: lv.ice[r][c], crate: lv.crates[r][c], k: lv.kinds ? lv.kinds[r][c] : 0, chain: lv.chains[r][c], t: null });
      this.grid.push(row);
    }
    // выход для ключей — нижняя клетка каждого столбца
    this.exits = [];
    for (let c = 0; c < COLS; c++) { let r = ROWS - 1; while (r >= 0 && !lv.mask[r][c]) r--; this.exits.push(r); }
    this.fill();
  }

  // Для подсказки берём копию текущего поля без генерации случайной раскладки.
  static fromBoard(lv, grid, goals, exits) {
    const s = Object.create(Sim.prototype);
    s.lv = lv; s.colors = lv.colors; s.exits = exits; s.goals = goals;
    s.grid = grid.map(row => row.map(({p, ice, crate, chain, k, tile}) => ({
      p, ice, crate, chain, k, t: tile && {color: tile.color, sp: tile.special, key: tile.key}
    })));
    return s;
  }

  clone() {
    const s = Object.create(Sim.prototype);
    s.turns = this.turns;
    s.lv = this.lv; s.colors = this.colors; s.exits = this.exits; s.slimeHit = this.slimeHit; s.quiet = this.quiet;
    s.goals = this.goals.map(g => ({ ...g }));
    s.grid = this.grid.map(row => row.map(cl => ({ p: cl.p, ice: cl.ice, crate: cl.crate, k: cl.k, chain: cl.chain, t: cl.t ? { ...cl.t } : null })));
    return s;
  }

  rc() { return Math.floor(Math.random() * this.colors); }
  tile(color, sp = null) { return { color, sp, act: false }; }
  swappable(r, c) { if (!inB(r, c)) return false; const cl = this.grid[r][c]; return cl.p && !cl.crate && !cl.chain && !!cl.t; }
  colorAt(r, c) {
    if (!inB(r, c)) return -1;
    const t = this.grid[r][c].t;
    return t && t.sp !== 'light' && !t.act ? t.color : -1;
  }
  createsMatchAt(r, c, col) {
    const ca = (a, b) => this.colorAt(a, b) === col;
    return (ca(r, c - 1) && ca(r, c - 2)) || (ca(r - 1, c) && ca(r - 2, c)) || (ca(r - 1, c) && ca(r, c - 1) && ca(r - 1, c - 1));
  }
  fill() {
    for (let a = 0; a < 200; a++) {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const cl = this.grid[r][c]; cl.t = null;
        if (!cl.p || cl.crate) continue;
        let col, k = 0;
        do { col = this.rc(); k++; } while (k < 30 && this.createsMatchAt(r, c, col));
        cl.t = this.tile(col);
      }
      for (const [r, c] of this.lv.keys) this.grid[r][c].t = { color: -1, sp: null, act: false, key: true };
      if (!this.findGroups().length && this.moves().length) return;
    }
  }
  goalsDone() { return this.goals.every(g => g.left <= 0); }
  // Сколько осталось до победы. Для ключей учитывается и путь до низа, иначе бот не видит пользы от их опускания.
  progress() {
    let p = 0;
    for (const g of this.goals) if (g.type !== 'key') p += Math.max(0, g.left);
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      const t = this.grid[r][c].t;
      if (t && t.key) { p += 3; for (let k = r + 1; k <= this.exits[c]; k++) if (this.grid[k][c].p) p++; }
    }
    return p;
  }

  findGroups() {
    const parent = new Map();
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const add = x => { if (!parent.has(x)) parent.set(x, x); };
    const union = (a, b) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
    const runs = [], squares = [];
    for (let r = 0; r < ROWS; r++) {
      let c = 0;
      while (c < COLS) {
        const col = this.colorAt(r, c);
        if (col < 0) { c++; continue; }
        let e = c + 1;
        while (e < COLS && this.colorAt(r, e) === col) e++;
        if (e - c >= 3) { const cells = []; for (let k = c; k < e; k++) cells.push(r * COLS + k); runs.push({ dir: 'h', cells, len: e - c }); }
        c = e;
      }
    }
    for (let c = 0; c < COLS; c++) {
      let r = 0;
      while (r < ROWS) {
        const col = this.colorAt(r, c);
        if (col < 0) { r++; continue; }
        let e = r + 1;
        while (e < ROWS && this.colorAt(e, c) === col) e++;
        if (e - r >= 3) { const cells = []; for (let k = r; k < e; k++) cells.push(k * COLS + c); runs.push({ dir: 'v', cells, len: e - r }); }
        r = e;
      }
    }
    for (const run of runs) { add(run.cells[0]); for (const x of run.cells) union(run.cells[0], x); }
    for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) {
      const col = this.colorAt(r, c);
      if (col >= 0 && this.colorAt(r, c + 1) === col && this.colorAt(r + 1, c) === col && this.colorAt(r + 1, c + 1) === col) {
        const cs = [r * COLS + c, r * COLS + c + 1, (r + 1) * COLS + c, (r + 1) * COLS + c + 1];
        squares.push(cs); for (const x of cs) union(cs[0], x);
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

  decideSpecial(g) {
    const maxLen = g.runs.reduce((m, r) => Math.max(m, r.len), 0);
    if (maxLen >= 5) return 'light';
    const hasH = g.runs.some(r => r.dir === 'h'), hasV = g.runs.some(r => r.dir === 'v');
    if (hasH && hasV) return 'bomb';
    if (maxLen === 4) return g.runs.find(r => r.len === 4).dir === 'h' ? 'rocketH' : 'rocketV';
    if (g.square) return 'prop';
    return null;
  }
  tById(id) { return this.grid[Math.floor(id / COLS)][id % COLS].t; }
  pickSpawnPos(g, sp, swapIds) {
    const ok = id => { const t = this.tById(id); return t && !t.sp && !this.grid[Math.floor(id / COLS)][id % COLS].chain; };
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

  goal(type) { return this.goals.find(g => g.type === type); }
  collect(t) {
    if (t.color < 0 || t.sp === 'light') return;
    for (const g of this.goals) if (g.type === 'collect' && g.color === t.color && g.left > 0) g.left--;
  }
  damageIce(r, c) {
    const cl = this.grid[r][c];
    if (!cl.ice) return;
    cl.ice--;
    if (!cl.ice) { const g = this.goal('ice'); if (g && g.left > 0) g.left--; }
  }
  // colors — цвета совпадений рядом (null — удар бонусом: ломает любой сундук)
  damageCrate(r, c, colors = null) {
    const cl = this.grid[r][c];
    if (!cl.crate) return;
    if (cl.k >= KIND_PAINT && colors && !colors.has(cl.k - KIND_PAINT)) return;
    cl.crate--;
    if (!cl.crate) {
      const type = cl.k === KIND_SLIME ? 'slime' : cl.k >= KIND_PAINT ? 'paint' : 'crate';
      if (cl.k === KIND_SLIME) this.slimeHit = true;
      cl.k = 0;
      const g = this.goal(type); if (g && g.left > 0) g.left--;
    }
  }
  // Слизь: если два хода подряд не убрали ни одной — одна соседняя фишка превращается в слизь
  spreadSlime() {
    const g = this.goal('slime');
    if (!g || g.left <= 0) return;
    if (this.slimeHit) { this.quiet = 0; return; }
    this.quiet = (this.quiet || 0) + 1;
    if (this.quiet < 2) return;
    this.quiet = 0;
    const cand = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (this.grid[r][c].k !== KIND_SLIME || !this.grid[r][c].crate) continue;
      for (const [dr, dc] of DIRS4) {
        const rr = r + dr, cc = c + dc;
        if (!inB(rr, cc)) continue;
        const cl = this.grid[rr][cc];
        if (cl.p && !cl.crate && !cl.chain && cl.t && !cl.t.key && !cl.t.sp) cand.push(cl);
      }
    }
    if (!cand.length) return;
    const cl = pickR(cand);
    cl.t = null; cl.crate = 1; cl.k = KIND_SLIME; g.left++;
  }
  damageChain(r, c) {
    const cl = this.grid[r][c];
    if (!cl.chain) return;
    cl.chain = 0;
    const g = this.goal('chain'); if (g && g.left > 0) g.left--;
  }
  hit(r, c, q) {
    if (!inB(r, c)) return;
    const cl = this.grid[r][c];
    if (!cl.p) return;
    if (cl.crate) { this.damageCrate(r, c); return; }
    if (cl.chain) { this.damageChain(r, c); return; }   // цепь рвётся, фишка остаётся
    const t = cl.t;
    if (t) {
      if (t.key) { this.damageIce(r, c); return; }      // ключ нельзя уничтожить
      if (t.sp) { if (!t.act) { t.act = true; q.push({ r, c, t }); } return; }
      cl.t = null; this.collect(t);
    }
    this.damageIce(r, c);
  }
  takeOff({ r, c, t }) {
    if (this.grid[r][c].t === t) this.grid[r][c].t = null;
    t.act = true; this.collect(t); this.damageIce(r, c);
  }
  run(q) {
    let guard = 0;
    while (q.length && guard++ < 200) {
      const gen = q.splice(0);
      for (const s of gen) this.activate(s, q);
    }
  }
  activate(s, q) {
    this.takeOff(s);
    const { r, c, t } = s;
    switch (t.sp) {
      case 'rocketH': this.rocket(r, c, 'h', q); break;
      case 'rocketV': this.rocket(r, c, 'v', q); break;
      case 'bomb': this.explode(r, c, 2, q); break;
      case 'prop': this.prop(r, c, q); break;
      case 'light': this.lightning(r, c, this.mostCommon(), q); break;
    }
  }
  rocket(r, c, dir, q) {
    if (!inB(r, c)) return;
    for (let d = 1; d <= Math.max(COLS, ROWS); d++) {
      if (dir === 'h') { this.hit(r, c - d, q); this.hit(r, c + d, q); } else { this.hit(r - d, c, q); this.hit(r + d, c, q); }
    }
  }
  explode(r, c, R, q) {
    for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
      if (Math.abs(dr) + Math.abs(dc) <= R + (R > 2 ? 1 : 0)) this.hit(r + dr, c + dc, q);
    }
  }
  propTarget(r0, c0) {
    const iceG = this.goal('ice'), chainG = this.goal('chain'), keyG = this.goal('key');
    const need = new Set(this.goals.filter(g => g.type === 'collect' && g.left > 0).map(g => g.color));
    const underKey = new Set();
    if (keyG && keyG.left > 0) for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS - 1; r++) {
      const t = this.grid[r][c].t;
      if (!t || !t.key) continue;
      let k = r + 1; while (k < ROWS && !this.grid[k][c].p) k++;
      if (k < ROWS) underKey.add(k * COLS + c);
    }
    let best = [], bs = -1;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const cl = this.grid[r][c];
      if (!cl.p || Math.abs(r - r0) + Math.abs(c - c0) <= 1) continue;
      let s = -1;
      if (cl.crate) { const cg = this.goal(cl.k === KIND_SLIME ? 'slime' : cl.k >= KIND_PAINT ? 'paint' : 'crate'); s = cg && cg.left > 0 ? (cl.k === KIND_SLIME ? 5.5 : 5) : 2; }
      else if (cl.chain) s = chainG && chainG.left > 0 ? 5 : 2;
      else if (cl.t && cl.t.key) s = -1;
      else if (cl.ice) s = iceG && iceG.left > 0 ? 4 + cl.ice : 1.5;
      else if (cl.t && !cl.t.act) s = (need.has(cl.t.color) && !cl.t.sp) ? 3 : (cl.t.sp ? 0.5 : 1);
      if (s >= 0 && underKey.has(r * COLS + c)) s = Math.max(s, 4.5);
      if (s < 0) continue;
      if (s > bs) { bs = s; best = [{ r, c }]; } else if (s === bs) best.push({ r, c });
    }
    return best.length ? pickR(best) : null;
  }
  prop(r, c, q, carry = null) {
    for (const [dr, dc] of DIRS4) this.hit(r + dr, c + dc, q);
    const tg = this.propTarget(r, c);
    if (!tg) return;
    if (carry === 'bomb') this.explode(tg.r, tg.c, 2, q);
    else if (carry === 'rocketH' || carry === 'rocketV') { this.hit(tg.r, tg.c, q); this.rocket(tg.r, tg.c, carry === 'rocketH' ? 'h' : 'v', q); }
    else this.hit(tg.r, tg.c, q);
  }
  mostCommon() {
    const cnt = Array(6).fill(0);
    for (const row of this.grid) for (const cl of row) if (cl.t && !cl.t.sp && !cl.t.act && cl.t.color >= 0) cnt[cl.t.color]++;
    let b = 0; for (let i = 1; i < 6; i++) if (cnt[i] > cnt[b]) b = i;
    return b;
  }
  lightning(r, c, color, q, transform = null) {
    const ts = [];
    for (let rr = 0; rr < ROWS; rr++) for (let cc = 0; cc < COLS; cc++) {
      const t = this.grid[rr][cc].t;
      if (t && !t.act && t.color === color && t.sp !== 'light') ts.push({ r: rr, c: cc, t });
    }
    if (transform) for (const x of ts) x.t.sp = transform === 'rocket' ? (Math.random() < 0.5 ? 'rocketH' : 'rocketV') : transform;
    for (const x of ts) if (this.grid[x.r][x.c].t === x.t) this.hit(x.r, x.c, q);
  }
  clearAll(q) { for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) this.hit(r, c, q); }

  combo(ta, ra, ca, tb, rb, cb) {
    const q = [], sa = ta.sp, sb = tb.sp;
    const isR = s => s === 'rocketH' || s === 'rocketV';
    if (sa === 'light' || sb === 'light') {
      const [L, Lr, Lc, O, Or, Oc] = sa === 'light' ? [ta, ra, ca, tb, rb, cb] : [tb, rb, cb, ta, ra, ca];
      this.takeOff({ r: Lr, c: Lc, t: L });
      if (O.sp === 'light') { this.takeOff({ r: Or, c: Oc, t: O }); this.clearAll(q); }
      else if (O.sp) this.lightning(Lr, Lc, O.color, q, isR(O.sp) ? 'rocket' : O.sp);
      else this.lightning(Lr, Lc, O.color >= 0 ? O.color : this.mostCommon(), q);
    } else if (sa && sb) {
      this.takeOff({ r: ra, c: ca, t: ta }); this.takeOff({ r: rb, c: cb, t: tb });
      if (isR(sa) && isR(sb)) { this.rocket(ra, ca, 'h', q); this.rocket(ra, ca, 'v', q); }
      else if ((isR(sa) && sb === 'bomb') || (sa === 'bomb' && isR(sb))) {
        for (let d = -1; d <= 1; d++) { this.rocket(ra + d, ca, 'h', q); this.rocket(ra, ca + d, 'v', q); }
      } else if (sa === 'bomb' && sb === 'bomb') this.explode(ra, ca, 4, q);
      else if (sa === 'prop' && sb === 'prop') { for (let i = 0; i < 3; i++) this.prop(ra, ca, q); }
      else this.prop(ra, ca, q, sa === 'prop' ? sb : sa);
    } else {
      const [S, Sr, Sc] = sa ? [ta, ra, ca] : [tb, rb, cb];
      S.act = true; q.push({ r: Sr, c: Sc, t: S });
    }
    this.run(q);
  }

  vBlocked(r, c) {
    let rr = r - 1;
    while (rr >= 0 && !this.grid[rr][c].p) rr--;
    if (rr < 0) return false;
    const a = this.grid[rr][c];
    if (a.crate || a.chain) return true;
    if (a.t) return false;
    return this.vBlocked(rr, c);
  }
  // Ключ, дошедший до нижней клетки столбца, собирается
  collectKeys() {
    let any = false;
    for (let c = 0; c < COLS; c++) {
      const r = this.exits[c];
      if (r < 0) continue;
      const cl = this.grid[r][c];
      if (cl.t && cl.t.key && !cl.chain) { cl.t = null; any = true; const g = this.goal('key'); if (g && g.left > 0) g.left--; }
    }
    return any;
  }
  gravity() { do { this.fall(); } while (this.collectKeys()); }
  fall() {
    if (this.lv.mode?.type === 'gravity' && this.turns % 2) {
      rise(this.grid, 't', () => this.tile(this.rc()));
      return;
    }
    const g = this.grid;
    const open = (r, c) => g[r][c].p && !g[r][c].crate;
    let changed = true, guard = 0;
    while (changed && guard++ < 500) {
      changed = false;
      let v = true;
      while (v) {
        v = false;
        for (let r = ROWS - 1; r >= 0; r--) for (let c = 0; c < COLS; c++) {
          const cl = g[r][c];
          if (!open(r, c) || cl.t) continue;
          let rr = r - 1;
          while (rr >= 0 && !g[rr][c].p) rr--;
          if (rr < 0) { cl.t = this.tile(this.rc()); v = true; continue; }
          const a = g[rr][c];
          if (!a.crate && !a.chain && a.t) { cl.t = a.t; a.t = null; v = true; }
        }
      }
      outer:
      for (let r = ROWS - 1; r >= 1; r--) for (let c = 0; c < COLS; c++) {
        const cl = g[r][c];
        if (!open(r, c) || cl.t || !this.vBlocked(r, c)) continue;
        for (const dc of (Math.random() < 0.5 ? [-1, 1] : [1, -1])) {
          const sc = c + dc;
          if (sc < 0 || sc >= COLS) continue;
          const src = g[r - 1][sc];
          if (!src.p || src.crate || src.chain || !src.t) continue;
          cl.t = src.t; src.t = null; changed = true;
          break outer;
        }
      }
    }
  }

  resolve(swapIds = null, preview = false) {
    for (let guard = 0; guard < 60; guard++) {
      const groups = this.findGroups();
      if (!groups.length) break;
      const clear = new Set(), cr = [];
      for (const gr of groups) {
        const sp = this.decideSpecial(gr);
        const first = this.tById([...gr.cells][0]);
        gr.cells.forEach(x => clear.add(x));
        if (sp) cr.push({ pos: this.pickSpawnPos(gr, sp, swapIds), sp, color: first ? first.color : 0 });
      }
      const keep = new Set(cr.map(x => x.pos));
      const crateHits = new Map(), q = [];
      for (const id of clear) {
        const r = Math.floor(id / COLS), c = id % COLS;
        const col = this.grid[r][c].t ? this.grid[r][c].t.color : -1;
        for (const [dr, dc] of DIRS4) {
          const rr = r + dr, cc = c + dc;
          if (!inB(rr, cc) || !this.grid[rr][cc].crate) continue;
          const k = rr * COLS + cc;
          if (!crateHits.has(k)) crateHits.set(k, new Set());
          crateHits.get(k).add(col);
        }
        if (keep.has(id)) { this.damageChain(r, c); this.damageIce(r, c); continue; }
        this.hit(r, c, q);
      }
      for (const [id, cols] of crateHits) this.damageCrate(Math.floor(id / COLS), id % COLS, cols);
      this.run(q);
      for (const x of cr) {
        const r = Math.floor(x.pos / COLS), c = x.pos % COLS, cl = this.grid[r][c];
        if (cl.crate) continue;
        let t = cl.t;
        if (!t || t.act) { t = this.tile(x.color); cl.t = t; }
        t.sp = x.sp; t.act = false;
        if (x.sp === 'light') t.color = -1;
      }
      if (preview) return cr.map(x => x.sp);
      this.gravity();
      swapIds = null;
    }
  }

  // Все допустимые ходы: обмены и нажатия на бонусы
  moves() {
    const out = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!this.swappable(r, c)) continue;
      if (this.grid[r][c].t.sp) out.push({ tap: true, r, c });
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        const r2 = r + dr, c2 = c + dc;
        if (!this.swappable(r2, c2)) continue;
        const a = this.grid[r][c].t, b = this.grid[r2][c2].t;
        if (a.sp || b.sp) { out.push({ r1: r, c1: c, r2, c2 }); continue; }
        this.grid[r][c].t = b; this.grid[r2][c2].t = a;
        const ok = this.hasMatchAround(r, c) || this.hasMatchAround(r2, c2);
        this.grid[r][c].t = a; this.grid[r2][c2].t = b;
        if (ok) out.push({ r1: r, c1: c, r2, c2 });
      }
    }
    return out;
  }
  hasMatchAround(r, c) {
    const col = this.colorAt(r, c);
    if (col < 0) return false;
    const ca = (a, b) => this.colorAt(a, b) === col;
    let n = 1;
    for (let k = c - 1; ca(r, k); k--) n++;
    for (let k = c + 1; ca(r, k); k++) n++;
    if (n >= 3) return true;
    n = 1;
    for (let k = r - 1; ca(k, c); k--) n++;
    for (let k = r + 1; ca(k, c); k++) n++;
    if (n >= 3) return true;
    for (const [dr, dc] of [[0, 0], [0, -1], [-1, 0], [-1, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (ca(rr, cc) && ca(rr, cc + 1) && ca(rr + 1, cc) && ca(rr + 1, cc + 1)) return true;
    }
    return false;
  }

  apply(m) {
    this.slimeHit = false;
    this.applyMove(m);
    this.turns++;
    if (this.lv.mode && !this.goalsDone()) {
      if (advanceEvent(this.lv.mode.type, this.grid, this.turns, 't').length) this.resolve();
    }
    this.spreadSlime();
  }
  applyMove(m, preview = false) {
    if (m.tap) {
      const t = this.grid[m.r][m.c].t;
      t.act = true;
      this.run([{ r: m.r, c: m.c, t }]);
      if (!preview) { this.gravity(); this.resolve(); }
      return;
    }
    const A = this.grid[m.r1][m.c1], B = this.grid[m.r2][m.c2];
    const ta = A.t, tb = B.t;
    A.t = tb; B.t = ta;
    if (ta.sp || tb.sp) {
      this.combo(ta, m.r2, m.c2, tb, m.r1, m.c1);
      if (!preview) { this.gravity(); this.resolve(); }
      return;
    }
    return this.resolve([m.r2 * COLS + m.c2, m.r1 * COLS + m.c1], preview);
  }

  shuffle() {
    const cells = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (this.swappable(r, c)) cells.push([r, c]);
    for (let a = 0; a < 100; a++) {
      for (const [r, c] of cells) {
        const t = this.grid[r][c].t;
        if (t.sp || t.key) continue;
        let col, k = 0;
        do { col = this.rc(); k++; } while (k < 30 && this.createsMatchAt(r, c, col));
        t.color = col;
      }
      if (!this.findGroups().length && this.moves().length) return;
    }
  }

  specials() { let n = 0; for (const row of this.grid) for (const cl of row) if (cl.t && cl.t.sp) n++; return n; }
}

// Жадный бот: пробует каждый ход на копии поля и выбирает лучший по прогрессу целей.
// Бонусы ценит, но не планирует комбо намеренно — примерно уровень обычного игрока.
export function botMove(sim) {
  const ms = sim.moves();
  if (!ms.length) return null;
  const before = sim.progress(), spBefore = sim.specials();
  let best = null, bestV = -Infinity;
  for (const m of ms) {
    const s = sim.clone();
    s.apply(m);
    const v = (before - s.progress()) + 0.6 * Math.max(0, s.specials() - spBefore) + Math.random() * 0.3;
    if (v > bestV) { bestV = v; best = m; }
  }
  return best;
}

// Сколько ходов понадобилось боту, чтобы выполнить цели (cap — если не справился)
export function playToWin(lv, cap = 150) {
  const sim = new Sim(lv);
  for (let used = 1; used <= cap; used++) {
    let m = botMove(sim);
    if (!m) { sim.shuffle(); m = botMove(sim); if (!m) return cap + 1; }
    sim.apply(m);
    if (sim.goalsDone()) return used;
    if (!sim.moves().length) sim.shuffle();
  }
  return cap + 1;
}

const CAP = 90;
function quantile(sorted, p) { return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]; }

// Подбирает множитель целей и число ходов так, чтобы бот выигрывал с целевой вероятностью,
// а ходов было от MIN до MAX. Возвращает { moves, scale, win, p, needed }.
export function calibrateLevel(n, trials = 40, MIN = 15, MAX = 40) {
  let scale = 1, res = null;
  for (let it = 0; it < 5; it++) {
    const lv = buildLevel(n, scale);
    const needed = [];
    for (let i = 0; i < trials; i++) needed.push(playToWin(lv, CAP));
    needed.sort((a, b) => a - b);
    const p = targetWinRate(n, lv.diff, lv.ease);
    const m = quantile(needed, p);
    const moves = Math.max(MIN, Math.min(MAX, m));
    res = { moves, scale, p, needed, win: needed.filter(x => x <= moves).length / trials, features: lv.features };
    if (m > MAX) scale *= Math.max(0.35, (MAX * 0.85) / m);
    else if (m < MIN - 3 && n > 5) scale *= Math.min(2.5, (MIN * 1.2) / Math.max(m, 2));
    else break;
    scale = Math.round(scale * 100) / 100;
  }
  return res;
}
