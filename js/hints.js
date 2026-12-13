// За первый удар по многослойному льду и ящикам прогресс цели
// ещё не меняется. Учитываем и эти удары, и освобождение пути ключа.
function remaining(board) {
  let total = board.progress();
  for (const row of board.grid) for (const cell of row) {
    total += .3 * Math.max(0, cell.ice - 1) + .3 * Math.max(0, cell.crate - 1);
  }
  return total;
}

// Оцениваем только прямой результат обмена, без угадывания новых фишек.
export function bestHint(board) {
  let best = null, maximum = -Infinity;
  const before = remaining(board);
  for (const move of board.moves()) {
    if (move.tap) continue;
    const { r1, c1, r2, c2 } = move;
    const a = board.grid[r1][c1].t, b = board.grid[r2][c2].t;
    const copy = board.clone();
    const created = copy.applyMove(move, true) || [];
    const gain = Math.max(0, before - remaining(copy));
    const big = created.includes('light') ? 2 : created.includes('bomb') ? 1 : 0;
    const priority = a.sp && b.sp ? 5 : big ? 4 : gain ? 3 : created.length ? 2 : 1;
    const value = priority * 1000 + gain * 5 + big + created.length;
    if (value > maximum) { best = move; maximum = value; }
  }
  return best;
}
