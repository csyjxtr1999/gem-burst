export const WEEKLY_COINS = 250;
export const CHEST_COINS = 100;
export const PRE_PRICE = { rocket: 120, bomb: 150, light: 250 };

// Вызывается только кнопкой подтверждения. Выбор и расход происходят отдельно.
export function buyStarter(save, kind) {
  const price = PRE_PRICE[kind];
  if (!price || save.pre[kind] !== 0 || save.coins < price) return false;
  save.coins -= price;
  save.pre[kind]++;
  return true;
}

export function awardWeek(save, week) {
  if (save.lastWeek >= week) return 0;
  save.lastWeek = week;
  save.coins += WEEKLY_COINS;
  return WEEKLY_COINS;
}

export function awardLevel(save, level, stars) {
  const n = level.n, first = save.level === n;
  const mult = level.royal ? 3 : level.hard ? 2 : 1;
  const chest = first && n % 10 === 0;
  const reward = first ? (20 + stars * 15) * mult + (chest ? CHEST_COINS : 0) : 10;
  const prev = save.stars[n] || 0;
  if (stars > prev) {
    save.starsTotal += stars - prev;
    save.stars[n] = stars;
  }
  save.coins += reward;
  if (first) {
    save.streak = save.failedLevel === n ? 0 : save.streak + 1;
    save.failedLevel = 0;
    save.bestStreak = Math.max(save.bestStreak, save.streak);
    save.level = n + 1;
  }
  return {first, chest, reward};
}

export function abandonLevel(save, level) {
  if (!level || level.bonus || level.n !== save.level) return;
  save.failedLevel = level.n;
  save.streak = 0;
}
