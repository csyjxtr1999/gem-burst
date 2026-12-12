// Калибрует уровни за пределами готовой таблицы прямо на устройстве (в фоне, не тормозит игру)
import { calibrateLevel } from './sim.js';
import { MIN_MOVES, MAX_MOVES } from './levels.js';

self.onmessage = e => {
  const n = e.data.n;
  const r = calibrateLevel(n, 40, MIN_MOVES, MAX_MOVES);
  self.postMessage({ n, moves: r.moves, scale: r.scale });
};
