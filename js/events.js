import { COLS, ROWS, buildBonus } from './levels.js';

export const EVENTS = [
  { type: 'portal', name: 'Порталы', icon: 'sparkles', rule: 'После хода каждая пара колец одного цвета меняет фишки местами.' },
  { type: 'belt', name: 'Конвейер', icon: 'shuffle', rule: 'После хода средний ряд сдвигается вправо. Крайняя фишка возвращается слева.' },
  { type: 'forge', name: 'Генератор', icon: 'gear', rule: 'Каждый третий ход на отмеченной клетке вырастает ящик. Бонусы защищены.' },
  { type: 'gravity', name: 'Смена притяжения', icon: 'comet', rule: 'После каждого хода направление падения меняется. Стрелка показывает, куда полетят фишки.' },
];
export const EVENT_START = 245;
export const EVENT_STEP = 20;
export function eventAt(n) {
  return n >= EVENT_START && (n - EVENT_START) % EVENT_STEP === 0
    ? EVENTS[((n - EVENT_START) / EVENT_STEP) % EVENTS.length] : null;
}

// Номер недели локального календаря от понедельника 05.01.1970, без поправок на летнее время.
export function weekId(date = new Date()) {
  const localDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((localDay - Date.UTC(1970, 0, 5)) / 604800000);
}


// Отдельные шаблоны с полным полем. Нет ключей, цепей и дыр в пути конвейера.
// У недельного испытания свой номер недели и нулевой номер уровня на карте.
export function eventLevel(n, week = null) {
  const weekly = week !== null;
  const seed = weekly ? week : (n - EVENT_START) / EVENT_STEP;
  const mode = weekly ? EVENTS[week % EVENTS.length] : eventAt(n);
  const lv = buildBonus(n);
  const first = seed % 5, second = (first + 1 + Math.floor(seed / 5) % 4) % 5;
  const goals = [first, second].map(color => ({type:'collect', color, count: weekly ? 32 : 26}));
  // Две симметричные ледяные дорожки со сдвигом по неделям.
  const shift = Math.floor(seed / 4) % 7;
  for (let r = 1; r <= 7; r++) {
    const c = (r + shift) % 4;
    lv.ice[r][c] = lv.ice[r][COLS-1-c] = 1;
  }
  goals.push({type:'ice', count:14});
  const advanced = weekly || seed >= EVENTS.length;
  const moves = advanced ? ({portal:20, belt:19, forge:25, gravity:25})[mode.type] : 18;
  return { ...lv, mode, week, colors:advanced ? 6 : 5, bonus:false, moves, goals,
    t1:moves*55, t2:moves*125, t3:moves*200 };
}

export const PORTALS = [[[2,1],[6,6]], [[2,6],[6,1]]];
export const BELT_ROW = 4;
const FORGE = [[3,2],[5,5],[3,5],[5,2],[4,3],[4,4]];
export const forgeTarget = turns => FORGE[Math.floor(turns / 3) % FORGE.length];
export function routes(type) {
  if (type === 'portal') return PORTALS;
  if (type === 'belt') return [Array.from({length:COLS}, (_,c) => [BELT_ROW,c])];
  return [];
}

// Возвращаем перенесённые фишки и их назначения для анимации в игре.
export function advanceEvent(type, grid, turns, field) {
  const changed = [];
  if (type === 'forge' && turns % 3 === 0) {
    const [r,c] = forgeTarget(turns-1), cell = grid[r][c], piece = cell[field];
    if (piece && !piece.special && !piece.sp && !piece.key) {
      cell[field] = null;
      cell.crate = 1;
      changed.push({r,c});
    }
  }
  for (const route of routes(type)) {
    const pieces = route.map(([r,c]) => grid[r][c][field]);
    route.forEach(([r,c],i) => {
      const piece = pieces[(i + pieces.length - 1) % pieces.length];
      grid[r][c][field] = piece;
      changed.push({r,c,piece});
    });
  }
  return changed;
}

// Обратная гравитация встречается только на сплошных полях без блокирующих клеток.
export function rise(grid, field, spawn) {
  const moved = [];
  for (let c = 0; c < COLS; c++) {
    let dst = 0;
    for (let r = 0; r < ROWS; r++) {
      const t = grid[r][c][field];
      if (!t) continue;
      if (dst !== r) {
        grid[dst][c][field] = t;
        grid[r][c][field] = null;
        moved.push({t,r:dst,c});
      }
      dst++;
    }
    let source = ROWS;
    while (dst < ROWS) {
      const t = spawn(c,source++);
      grid[dst][c][field] = t;
      moved.push({t,r:dst++,c});
    }
  }
  return moved;
}

export function paintEvent(ctx, size, type, turns) {
  ctx.save();
  ctx.scale(size,size);
  ctx.lineWidth = .065;
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#20105c'; ctx.shadowBlur = 3;
  if (type === 'portal') {
    PORTALS.forEach((pair,i) => {
      ctx.strokeStyle = i ? '#ffe678' : '#6efaff';
      for (const [r,c] of pair) {
        ctx.beginPath(); ctx.arc(c+.5,r+.5,.46,0,Math.PI*2); ctx.stroke();
        ctx.beginPath(); ctx.arc(c+.5,r+.5,.39,i*Math.PI,i*Math.PI+.9); ctx.stroke();
      }
    });
  } else if (type === 'belt') {
    ctx.strokeStyle = '#ffdf6c';
    const y = BELT_ROW+.91;
    for (let i=0;i<COLS;i++) {
      ctx.beginPath(); ctx.moveTo(i+.18,y); ctx.lineTo(i+.77,y);
      ctx.moveTo(i+.64,y-.12); ctx.lineTo(i+.77,y); ctx.lineTo(i+.64,y+.06); ctx.stroke();
    }
  } else if (type === 'forge') {
    const [r,c] = forgeTarget(turns);
    ctx.strokeStyle = turns % 3 === 2 ? '#ff7575' : '#ffdc5e';
    ctx.strokeRect(c+.05,r+.05,.9,.9);
    ctx.fillStyle = '#461357'; ctx.beginPath(); ctx.arc(c+.8,r+.2,.21,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = 'white'; ctx.font = '1000 .31px Nunito, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(3-turns%3,c+.8,r+.31);
  }
  ctx.restore();
}
