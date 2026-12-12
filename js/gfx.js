// Отрисовка самоцветов, бонусов и препятствий (всё процедурно, без картинок)
export const COLORS = [
  { base: '#ff2e55', light: '#ffb3c0', dark: '#9e0022' }, // красное сердце
  { base: '#ff8a1f', light: '#ffd9a8', dark: '#a84300' }, // оранжевый кубик
  { base: '#ffd60a', light: '#fff7b8', dark: '#a87d00' }, // жёлтая звезда
  { base: '#22e06a', light: '#b8ffd0', dark: '#08803a' }, // зелёный шестигранник
  { base: '#2b8cff', light: '#b3d8ff', dark: '#0a3d9e' }, // синий кристалл
  { base: '#b44dff', light: '#e8c4ff', dark: '#5b0d9e' }, // фиолетовая сфера
];
export const RAINBOW = ['#ff2e55', '#ff8a1f', '#ffd60a', '#22e06a', '#2b8cff', '#b44dff', '#ff2e55'];

const TAU = Math.PI * 2;

// 3D-иконки Microsoft Fluent Emoji (MIT), лежат в assets/emoji
export const PIECES = ['heart', 'tangerine', 'star', 'clover', 'gem', 'grapes'];
export const IMG = {};
export const imgSrc = name => `assets/emoji/${name}.png`;
export function loadImages(names) {
  return Promise.all(names.map(n => new Promise(res => {
    const im = new Image();
    im.onload = () => { IMG[n] = im; res(); };
    im.onerror = () => res();
    im.src = imgSrc(n);
  })));
}

export function roundRectPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

const SHAPES = [
  (c, r) => { // heart
    c.beginPath();
    c.moveTo(0, r * 0.9);
    c.bezierCurveTo(-r * 1.45, -r * 0.05, -r * 0.8, -r * 1.15, 0, -r * 0.5);
    c.bezierCurveTo(r * 0.8, -r * 1.15, r * 1.45, -r * 0.05, 0, r * 0.9);
    c.closePath();
  },
  (c, r) => { const s = r * 0.8; roundRectPath(c, -s, -s, 2 * s, 2 * s, r * 0.32); }, // rounded cube
  (c, r) => { // star
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr = i % 2 ? r * 0.52 : r * 1.05;
      c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr + r * 0.08);
    }
    c.closePath();
  },
  (c, r) => { // hexagon
    c.beginPath();
    for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * TAU / 6; c.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95); }
    c.closePath();
  },
  (c, r) => { // crystal
    c.beginPath();
    c.moveTo(-r * 0.5, -r * 0.8); c.lineTo(r * 0.5, -r * 0.8); c.lineTo(r * 0.92, -r * 0.2);
    c.lineTo(0, r * 0.98); c.lineTo(-r * 0.92, -r * 0.2);
    c.closePath();
  },
  (c, r) => { c.beginPath(); c.arc(0, 0, r * 0.86, 0, TAU); }, // orb
];

function makeGemSpriteFallback(i, size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  const col = COLORS[i];
  const r = size * 0.4;
  const shape = SHAPES[i];
  c.translate(size / 2, size / 2);
  c.lineJoin = 'round';

  // shadow
  c.save(); c.translate(0, size * 0.045); shape(c, r); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fill(); c.restore();

  // body
  shape(c, r);
  const g = c.createRadialGradient(-r * 0.3, -r * 0.45, r * 0.05, 0, 0, r * 1.25);
  g.addColorStop(0, col.light); g.addColorStop(0.42, col.base); g.addColorStop(1, col.dark);
  c.fillStyle = g; c.fill();
  c.lineWidth = size * 0.04; c.strokeStyle = col.dark; c.stroke();

  // facets / gloss
  c.save(); shape(c, r); c.clip();
  if (i === 4) { // crystal facets
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = size * 0.02;
    c.beginPath(); c.moveTo(-r * 0.92, -r * 0.2); c.lineTo(r * 0.92, -r * 0.2);
    c.moveTo(-r * 0.25, -r * 0.8); c.lineTo(-r * 0.4, -r * 0.2); c.lineTo(0, r * 0.98);
    c.moveTo(r * 0.25, -r * 0.8); c.lineTo(r * 0.4, -r * 0.2); c.lineTo(0, r * 0.98); c.stroke();
  }
  const inner = c.createRadialGradient(0, r * 0.5, 0, 0, r * 0.5, r);
  inner.addColorStop(0, 'rgba(255,255,255,0.25)'); inner.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = inner; c.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);
  c.beginPath(); c.ellipse(-r * 0.28, -r * 0.42, r * 0.48, r * 0.24, -0.55, 0, TAU);
  c.fillStyle = 'rgba(255,255,255,0.65)'; c.fill();
  c.beginPath(); c.arc(r * 0.38, r * 0.3, r * 0.1, 0, TAU);
  c.fillStyle = 'rgba(255,255,255,0.35)'; c.fill();
  c.restore();
  return cv;
}

function sparkle(c, x, y, r, color) {
  c.save(); c.translate(x, y);
  c.beginPath();
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const rr = i % 2 ? r * 0.35 : r; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  c.closePath(); c.fillStyle = color; c.fill();
  c.restore();
}

// Рисует бонус в центре (0,0) размером S
function drawSpecialFallback(c, t, S, time, sprites) {
  const col = COLORS[t.color] || COLORS[4];
  c.lineJoin = 'round';
  switch (t.special) {
    case 'rocketH':
    case 'rocketV': {
      c.save();
      if (t.special === 'rocketV') c.rotate(Math.PI / 2);
      const pulse = 0.5 + 0.5 * Math.sin(time * 6 + t.id);
      const glow = c.createRadialGradient(0, 0, 0, 0, 0, S * 0.5);
      glow.addColorStop(0, `rgba(255,255,255,${0.25 + pulse * 0.2})`); glow.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = glow; c.fillRect(-S / 2, -S / 2, S, S);
      const w = S * 0.6, h = S * 0.34;
      roundRectPath(c, -w / 2, -h / 2, w, h, h / 2);
      const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, col.light); g.addColorStop(0.45, col.base); g.addColorStop(1, col.dark);
      c.fillStyle = g; c.fill();
      c.lineWidth = S * 0.035; c.strokeStyle = col.dark; c.stroke();
      c.save(); roundRectPath(c, -w / 2, -h / 2, w, h, h / 2); c.clip();
      c.fillStyle = 'rgba(255,255,255,0.9)';
      for (const k of [-1, 0, 1]) c.fillRect(k * w * 0.24 - w * 0.045, -h / 2, w * 0.09, h);
      c.fillStyle = 'rgba(255,255,255,0.45)'; c.fillRect(-w / 2, -h / 2 + h * 0.12, w, h * 0.16);
      c.restore();
      c.fillStyle = '#fff'; c.strokeStyle = col.dark; c.lineWidth = S * 0.03;
      for (const d of [-1, 1]) {
        const o = Math.sin(time * 8) * S * 0.02;
        c.beginPath(); c.moveTo(d * (S * 0.48 + o), 0); c.lineTo(d * (S * 0.32 + o), -S * 0.15); c.lineTo(d * (S * 0.32 + o), S * 0.15); c.closePath();
        c.fill(); c.stroke();
      }
      c.restore();
      break;
    }
    case 'bomb': {
      const r = S * 0.31;
      c.save(); c.translate(0, S * 0.06);
      const g = c.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r * 1.1);
      g.addColorStop(0, col.light); g.addColorStop(0.35, col.base); g.addColorStop(0.8, col.dark); g.addColorStop(1, '#1a0f2e');
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = g; c.fill();
      c.lineWidth = S * 0.035; c.strokeStyle = '#1a0f2e'; c.stroke();
      c.beginPath(); c.ellipse(-r * 0.35, -r * 0.45, r * 0.35, r * 0.2, -0.6, 0, TAU); c.fillStyle = 'rgba(255,255,255,0.7)'; c.fill();
      roundRectPath(c, -r * 0.28, -r * 1.22, r * 0.56, r * 0.34, r * 0.08); c.fillStyle = '#3d3552'; c.fill(); c.stroke();
      c.strokeStyle = '#d9b16b'; c.lineWidth = S * 0.045; c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, -r * 1.2); c.quadraticCurveTo(r * 0.3, -r * 1.75, r * 0.8, -r * 1.45); c.stroke();
      const sp = 0.75 + 0.25 * Math.sin(time * 30 + t.id);
      sparkle(c, r * 0.8, -r * 1.45, S * 0.13 * sp, '#ffb000');
      sparkle(c, r * 0.8, -r * 1.45, S * 0.07 * sp, '#fff');
      c.restore();
      break;
    }
    case 'prop': {
      c.drawImage(sprites[t.color], -S * 0.43, -S * 0.43, S * 0.86, S * 0.86);
      c.save(); c.rotate(time * 9 + t.id);
      c.fillStyle = '#fff'; c.strokeStyle = col.dark; c.lineWidth = S * 0.03;
      for (let i = 0; i < 3; i++) {
        c.rotate(TAU / 3);
        c.beginPath(); c.ellipse(0, -S * 0.19, S * 0.085, S * 0.19, 0, 0, TAU); c.fill(); c.stroke();
      }
      c.beginPath(); c.arc(0, 0, S * 0.08, 0, TAU); c.fillStyle = col.base; c.fill(); c.stroke();
      c.restore();
      break;
    }
    case 'light': {
      const r = S * 0.4 * (1 + 0.05 * Math.sin(time * 5 + t.id));
      let g;
      if (c.createConicGradient) {
        g = c.createConicGradient(time * 2.5, 0, 0);
        RAINBOW.forEach((cc, i) => g.addColorStop(i / (RAINBOW.length - 1), cc));
      } else {
        g = c.createLinearGradient(-r, -r, r, r);
        RAINBOW.forEach((cc, i) => g.addColorStop(i / (RAINBOW.length - 1), cc));
      }
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = g; c.fill();
      const w = c.createRadialGradient(-r * 0.3, -r * 0.35, 0, 0, 0, r);
      w.addColorStop(0, 'rgba(255,255,255,0.85)'); w.addColorStop(0.5, 'rgba(255,255,255,0.15)'); w.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = w; c.fill();
      c.lineWidth = S * 0.04; c.strokeStyle = '#fff'; c.stroke();
      const b = [[0.12, -0.78], [-0.38, 0.08], [-0.04, 0.08], [-0.14, 0.78], [0.38, -0.14], [0.04, -0.14]];
      c.beginPath(); b.forEach(([x, y]) => c.lineTo(x * r, y * r)); c.closePath();
      c.fillStyle = '#fff'; c.fill(); c.lineWidth = S * 0.03; c.strokeStyle = '#ff8a1f'; c.stroke();
      break;
    }
  }
}

function drawCrateFallback(c, x, y, S, layers) {
  const p = S * 0.06, w = S - p * 2;
  c.save(); c.translate(x + p, y + p);
  roundRectPath(c, 0, 0, w, w, S * 0.12);
  const g = c.createLinearGradient(0, 0, 0, w);
  if (layers >= 2) { g.addColorStop(0, '#c98a4a'); g.addColorStop(1, '#7a4413'); }
  else { g.addColorStop(0, '#f5b960'); g.addColorStop(1, '#b8691d'); }
  c.fillStyle = g; c.fill();
  c.lineWidth = S * 0.05; c.strokeStyle = '#5a2e08'; c.stroke();
  const inset = w * 0.17;
  c.strokeStyle = 'rgba(90,46,8,0.75)'; c.lineWidth = S * 0.04;
  c.strokeRect(inset, inset, w - inset * 2, w - inset * 2);
  c.beginPath(); c.moveTo(inset, inset); c.lineTo(w - inset, w - inset); c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(w * 0.1, w * 0.06, w * 0.8, w * 0.06);
  if (layers >= 3) {
    // третий слой — стальные полосы поперёк
    c.fillStyle = '#8e9aab'; c.strokeStyle = '#4a5363'; c.lineWidth = S * 0.025;
    for (const by of [w * 0.3, w * 0.6]) { c.fillRect(0, by, w, w * 0.1); c.strokeRect(0, by, w, w * 0.1); }
  }
  if (layers >= 2) {
    c.fillStyle = '#c9d1dc'; c.strokeStyle = '#5c6675'; c.lineWidth = S * 0.025;
    for (const [bx, by] of [[0, 0], [w - w * 0.26, 0], [0, w - w * 0.26], [w - w * 0.26, w - w * 0.26]]) {
      roundRectPath(c, bx, by, w * 0.26, w * 0.26, S * 0.06); c.fill(); c.stroke();
      c.beginPath(); c.arc(bx + w * 0.13, by + w * 0.13, S * 0.03, 0, TAU); c.fillStyle = '#5c6675'; c.fill(); c.fillStyle = '#c9d1dc';
    }
  }
  c.restore();
}

export function drawIce(c, x, y, S, layers) {
  const p = S * 0.04;
  roundRectPath(c, x + p, y + p, S - p * 2, S - p * 2, S * 0.16);
  const g = c.createLinearGradient(x, y, x + S, y + S);
  if (layers >= 2) { g.addColorStop(0, 'rgba(200,245,255,0.95)'); g.addColorStop(1, 'rgba(70,170,240,0.9)'); }
  else { g.addColorStop(0, 'rgba(210,248,255,0.75)'); g.addColorStop(1, 'rgba(110,200,255,0.6)'); }
  c.fillStyle = g; c.fill();
  c.lineWidth = S * 0.035; c.strokeStyle = 'rgba(255,255,255,0.9)'; c.stroke();
  c.save(); c.clip();
  c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = S * 0.06;
  c.beginPath(); c.moveTo(x + S * 0.1, y + S * 0.45); c.lineTo(x + S * 0.45, y + S * 0.1);
  c.moveTo(x + S * 0.55, y + S * 0.95); c.lineTo(x + S * 0.95, y + S * 0.55); c.stroke();
  c.restore();
}

export function canvasIcon(size, draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  draw(c, size);
  return cv.toDataURL();
}

// ---------- Версии на 3D-иконках (с откатом на процедурную графику) ----------
export function makeGemSprite(i, size) {
  const im = IMG[PIECES[i]];
  if (!im) return makeGemSpriteFallback(i, size);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  c.shadowColor = 'rgba(25,0,60,0.5)';
  c.shadowBlur = size * 0.06;
  c.shadowOffsetY = size * 0.045;
  const p = size * 0.06;
  c.drawImage(im, p, p, size - p * 2, size - p * 2);
  return cv;
}

function glow(c, S, color, time, id) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 5 + id);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, S * 0.5);
  g.addColorStop(0, '#ffffffee');
  g.addColorStop(0.35, color + 'ee');
  g.addColorStop(0.7, color + '77');
  g.addColorStop(1, color + '00');
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, S * (0.46 + pulse * 0.04), 0, TAU); c.fill();
  c.lineWidth = S * 0.035;
  c.strokeStyle = `rgba(255,255,255,${0.35 + pulse * 0.3})`;
  c.beginPath(); c.arc(0, 0, S * 0.42, 0, TAU); c.stroke();
}

export function drawSpecial(c, t, S, time, sprites) {
  const col = COLORS[t.color] || COLORS[4];
  const id = t.id || 0;
  switch (t.special) {
    case 'rocketH':
    case 'rocketV': {
      if (!IMG.rocket) return drawSpecialFallback(c, t, S, time, sprites);
      glow(c, S, col.base, time, id);
      c.save();
      c.rotate(t.special === 'rocketH' ? Math.PI / 4 : -Math.PI / 4);
      const w = Math.sin(time * 12 + id) * S * 0.02;
      c.drawImage(IMG.rocket, -S * 0.42 + w, -S * 0.42, S * 0.84, S * 0.84);
      c.restore();
      // стрелки направления
      c.save();
      if (t.special === 'rocketV') c.rotate(Math.PI / 2);
      c.fillStyle = '#fff'; c.strokeStyle = col.dark; c.lineWidth = S * 0.025; c.lineJoin = 'round';
      const o = (Math.sin(time * 6 + id) + 1) * S * 0.015;
      for (const d of [-1, 1]) {
        c.beginPath(); c.moveTo(d * (S * 0.5 + o), 0); c.lineTo(d * (S * 0.4 + o), -S * 0.08); c.lineTo(d * (S * 0.4 + o), S * 0.08); c.closePath();
        c.fill(); c.stroke();
      }
      c.restore();
      break;
    }
    case 'bomb': {
      if (!IMG.bomb) return drawSpecialFallback(c, t, S, time, sprites);
      glow(c, S, col.base, time, id);
      const k = 1 + Math.sin(time * 8 + id) * 0.04;
      c.save(); c.scale(k, k);
      c.drawImage(IMG.bomb, -S * 0.44, -S * 0.46, S * 0.88, S * 0.88);
      c.restore();
      break;
    }
    case 'prop': {
      if (!IMG.heli) return drawSpecialFallback(c, t, S, time, sprites);
      glow(c, S, col.base, time, id);
      const b = Math.sin(time * 6 + id) * S * 0.04;
      c.drawImage(IMG.heli, -S * 0.42, -S * 0.42 + b, S * 0.84, S * 0.84);
      break;
    }
    case 'light': {
      const r = S * 0.42 * (1 + 0.05 * Math.sin(time * 5 + id));
      let g;
      if (c.createConicGradient) {
        g = c.createConicGradient(time * 2.5, 0, 0);
        RAINBOW.forEach((cc, i) => g.addColorStop(i / (RAINBOW.length - 1), cc));
      } else {
        g = c.createLinearGradient(-r, -r, r, r);
        RAINBOW.forEach((cc, i) => g.addColorStop(i / (RAINBOW.length - 1), cc));
      }
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fillStyle = g; c.fill();
      const w = c.createRadialGradient(-r * 0.3, -r * 0.35, 0, 0, 0, r);
      w.addColorStop(0, 'rgba(255,255,255,0.9)'); w.addColorStop(0.45, 'rgba(255,255,255,0.2)'); w.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = w; c.fill();
      c.lineWidth = S * 0.045; c.strokeStyle = '#fff'; c.stroke();
      if (IMG.bolt) c.drawImage(IMG.bolt, -S * 0.27, -S * 0.27, S * 0.54, S * 0.54);
      else drawSpecialFallback(c, t, S, time, sprites);
      break;
    }
  }
}

export function drawCrate(c, x, y, S, layers) {
  if (!IMG.package) return drawCrateFallback(c, x, y, S, layers);
  c.save();
  c.translate(x + S / 2, y + S / 2);
  c.shadowColor = 'rgba(25,0,60,0.45)'; c.shadowBlur = S * 0.06; c.shadowOffsetY = S * 0.04;
  c.drawImage(IMG.package, -S * 0.48, -S * 0.48, S * 0.96, S * 0.96);
  c.shadowColor = 'transparent';
  const w = S * 0.7;
  if (layers >= 3) {
    c.fillStyle = '#9aa6b8'; c.strokeStyle = '#4a5363'; c.lineWidth = S * 0.025;
    for (const by of [-0.1, 0.18]) { roundRectPath(c, -w / 2, by * S, w, S * 0.08, S * 0.03); c.fill(); c.stroke(); }
  }
  if (layers >= 2) {
    c.fillStyle = '#d4dae4'; c.strokeStyle = '#5c6675'; c.lineWidth = S * 0.025;
    const q = S * 0.17;
    for (const [bx, by] of [[-w / 2, -w / 2 + S * 0.02], [w / 2 - q, -w / 2 + S * 0.02], [-w / 2, w / 2 - q + S * 0.06], [w / 2 - q, w / 2 - q + S * 0.06]]) {
      roundRectPath(c, bx, by, q, q, S * 0.04); c.fill(); c.stroke();
    }
  }
  c.restore();
}

// Цепи поверх фишки: две цепи крест-накрест и замок
export function drawChain(c, x, y, S) {
  c.save();
  c.translate(x + S / 2, y + S / 2);
  c.fillStyle = 'rgba(20,10,60,0.12)';
  roundRectPath(c, -S * 0.46, -S * 0.46, S * 0.92, S * 0.92, S * 0.16); c.fill();
  c.lineCap = 'round';
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    c.save(); c.rotate(a);
    const n = 5, len = S * 1.12, step = len / n;
    for (let i = 0; i < n; i++) {
      const cx = -len / 2 + step * (i + 0.5);
      // звенья через одно: «плашмя» и «ребром»
      if (i % 2 === 0) {
        c.lineWidth = S * 0.075; c.strokeStyle = '#4a5363';
        c.beginPath(); c.ellipse(cx, 0, step * 0.62, S * 0.075, 0, 0, TAU); c.stroke();
        c.lineWidth = S * 0.04; c.strokeStyle = '#dfe6f0';
        c.beginPath(); c.ellipse(cx, 0, step * 0.62, S * 0.075, 0, 0, TAU); c.stroke();
      } else {
        c.lineWidth = S * 0.09; c.strokeStyle = '#4a5363';
        c.beginPath(); c.moveTo(cx - step * 0.4, 0); c.lineTo(cx + step * 0.4, 0); c.stroke();
        c.lineWidth = S * 0.05; c.strokeStyle = '#aab4c4';
        c.beginPath(); c.moveTo(cx - step * 0.4, 0); c.lineTo(cx + step * 0.4, 0); c.stroke();
      }
    }
    c.restore();
  }
  if (IMG.lock) {
    c.shadowColor = 'rgba(20,0,50,0.5)'; c.shadowBlur = S * 0.05; c.shadowOffsetY = S * 0.03;
    c.drawImage(IMG.lock, -S * 0.21, -S * 0.21, S * 0.42, S * 0.42);
  }
  c.restore();
}

// Ключ (в центре 0,0): его нужно опустить до нижней клетки
export function drawKey(c, S, time, id = 0) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 4 + id);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, S * 0.5);
  g.addColorStop(0, 'rgba(255,250,200,0.95)'); g.addColorStop(0.5, 'rgba(255,214,60,0.55)'); g.addColorStop(1, 'rgba(255,214,60,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, S * (0.45 + pulse * 0.04), 0, TAU); c.fill();
  if (IMG.key) {
    c.save(); c.rotate(Math.sin(time * 2.5 + id) * 0.12);
    c.shadowColor = 'rgba(60,20,0,0.45)'; c.shadowBlur = S * 0.05; c.shadowOffsetY = S * 0.04;
    c.drawImage(IMG.key, -S * 0.4, -S * 0.4, S * 0.8, S * 0.8);
    c.restore();
  } else {
    c.fillStyle = '#ffc72c'; c.strokeStyle = '#8a5a00'; c.lineWidth = S * 0.04;
    c.beginPath(); c.arc(0, -S * 0.15, S * 0.16, 0, TAU); c.fill(); c.stroke();
    c.fillRect(-S * 0.04, 0, S * 0.08, S * 0.32);
  }
}

// Стрела, летящая вправо (в центре 0,0)
export function drawArrow(c, S) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  // светящийся след
  const g = c.createLinearGradient(-S * 2.2, 0, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,245,170,0.85)');
  c.strokeStyle = g; c.lineWidth = S * 0.2;
  c.beginPath(); c.moveTo(-S * 2.2, 0); c.lineTo(-S * 0.2, 0); c.stroke();
  // древко
  c.strokeStyle = '#5a2e08'; c.lineWidth = S * 0.12;
  c.beginPath(); c.moveTo(-S * 0.7, 0); c.lineTo(S * 0.35, 0); c.stroke();
  c.strokeStyle = '#c98a4a'; c.lineWidth = S * 0.07;
  c.beginPath(); c.moveTo(-S * 0.7, 0); c.lineTo(S * 0.35, 0); c.stroke();
  // оперение
  c.fillStyle = '#ff4f7b'; c.strokeStyle = '#8f1438'; c.lineWidth = S * 0.025;
  for (const d of [-1, 1]) {
    c.beginPath(); c.moveTo(-S * 0.42, 0); c.lineTo(-S * 0.62, d * S * 0.2); c.lineTo(-S * 0.82, d * S * 0.2); c.lineTo(-S * 0.66, 0); c.closePath();
    c.fill(); c.stroke();
  }
  // наконечник
  c.fillStyle = '#e8eef7'; c.strokeStyle = '#4a5363'; c.lineWidth = S * 0.035;
  c.beginPath(); c.moveTo(S * 0.72, 0); c.lineTo(S * 0.3, -S * 0.2); c.lineTo(S * 0.38, 0); c.lineTo(S * 0.3, S * 0.2); c.closePath();
  c.fill(); c.stroke();
}

// Слизь: зелёная клякса с глазами, слегка «дышит»
export function drawSlime(c, x, y, S, time = 0, id = 0) {
  const w = Math.sin(time * 2.6 + id * 1.7) * 0.03;
  c.save();
  c.translate(x + S / 2, y + S / 2);
  c.scale(1 + w, 1 - w);
  const R = S * 0.44;
  c.beginPath();
  for (let i = 0; i <= 10; i++) {
    const a = i / 10 * TAU, rr = R * (i % 2 ? 0.9 : 1.03);
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr * 0.96 + S * 0.02;
    if (!i) c.moveTo(px, py);
    else { const am = (i - 0.5) / 10 * TAU, rm = R * 1.04; c.quadraticCurveTo(Math.cos(am) * rm, Math.sin(am) * rm * 0.96 + S * 0.02, px, py); }
  }
  c.closePath();
  const g = c.createRadialGradient(-S * 0.12, -S * 0.16, S * 0.04, 0, 0, R * 1.1);
  g.addColorStop(0, '#c9ff7a'); g.addColorStop(0.5, '#5fd63c'); g.addColorStop(1, '#1f9a36');
  c.shadowColor = 'rgba(10,40,0,0.45)'; c.shadowBlur = S * 0.07; c.shadowOffsetY = S * 0.04;
  c.fillStyle = g; c.fill();
  c.shadowColor = 'transparent';
  c.lineWidth = S * 0.045; c.strokeStyle = '#14702a'; c.stroke();
  // блик
  c.fillStyle = 'rgba(255,255,255,0.55)';
  c.beginPath(); c.ellipse(-S * 0.17, -S * 0.22, S * 0.1, S * 0.055, -0.5, 0, TAU); c.fill();
  // глаза
  for (const ex of [-0.13, 0.13]) {
    c.fillStyle = '#fff'; c.beginPath(); c.arc(ex * S, S * 0.0, S * 0.095, 0, TAU); c.fill();
    c.fillStyle = '#12351a'; c.beginPath(); c.arc(ex * S + S * 0.015, S * 0.015, S * 0.048, 0, TAU); c.fill();
  }
  c.strokeStyle = '#14702a'; c.lineWidth = S * 0.035; c.lineCap = 'round';
  c.beginPath(); c.arc(0, S * 0.14, S * 0.09, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
  c.restore();
}

// Цветной сундук: ящик с меткой цвета — ломается только совпадением этого цвета (sprite = null — радужная метка для иконки)
export function drawPaint(c, x, y, S, sprite = null) {
  c.save();
  c.translate(x + S / 2, y + S / 2);
  c.shadowColor = 'rgba(25,0,60,0.45)'; c.shadowBlur = S * 0.06; c.shadowOffsetY = S * 0.04;
  if (IMG.package) c.drawImage(IMG.package, -S * 0.48, -S * 0.48, S * 0.96, S * 0.96);
  else { c.fillStyle = '#c98a45'; roundRectPath(c, -S * 0.42, -S * 0.42, S * 0.84, S * 0.84, S * 0.1); c.fill(); }
  c.shadowColor = 'transparent';
  const r = S * 0.27, cy = S * 0.04;
  c.beginPath(); c.arc(0, cy, r, 0, TAU);
  if (sprite) c.fillStyle = '#fff8e8';
  else if (c.createConicGradient) {
    const g = c.createConicGradient(0, 0, cy);
    RAINBOW.forEach((col, i) => g.addColorStop(i / (RAINBOW.length - 1), col));
    c.fillStyle = g;
  } else c.fillStyle = '#ff8a1f';
  c.fill();
  c.lineWidth = S * 0.045; c.strokeStyle = '#7a4a12'; c.stroke();
  if (sprite) c.drawImage(sprite, -S * 0.24, cy - S * 0.24, S * 0.48, S * 0.48);
  else { c.lineWidth = S * 0.03; c.strokeStyle = '#fff'; c.beginPath(); c.arc(0, cy, r * 0.62, 0, TAU); c.stroke(); }
  c.restore();
}

/* ---------- Иконки инструментов: рисованные, в одном стиле (толстый контур, блик) ---------- */
const INK = '#2a1150';
function toolHammer(c) {
  c.translate(0.05, 0.07); c.scale(0.88, 0.88); c.rotate(0.62);
  // рукоять
  let g = c.createLinearGradient(-0.07, 0, 0.07, 0);
  g.addColorStop(0, '#ffd58a'); g.addColorStop(0.55, '#e59a45'); g.addColorStop(1, '#b86a24');
  roundRectPath(c, -0.065, -0.14, 0.13, 0.6, 0.055); c.fillStyle = g; c.fill(); c.stroke();
  roundRectPath(c, -0.065, 0.3, 0.13, 0.16, 0.055); c.fillStyle = '#7a3fd0'; c.fill(); c.stroke();
  // боёк
  g = c.createLinearGradient(0, -0.44, 0, -0.1);
  g.addColorStop(0, '#dfe8f5'); g.addColorStop(0.5, '#9fb0c8'); g.addColorStop(1, '#63738f');
  roundRectPath(c, -0.33, -0.44, 0.66, 0.33, 0.08); c.fillStyle = g; c.fill(); c.stroke();
  // золотые накладки
  c.fillStyle = '#ffcf33';
  for (const x of [-0.33, 0.21]) { roundRectPath(c, x, -0.44, 0.12, 0.33, 0.05); c.fill(); c.stroke(); }
  c.fillStyle = 'rgba(255,255,255,.7)';
  roundRectPath(c, -0.17, -0.395, 0.34, 0.055, 0.027); c.fill();
}
function toolArrow(c) {
  c.rotate(-0.1);
  // линии скорости
  c.save(); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 0.045;
  for (const [x1, x2, y] of [[-0.2, 0.02, -0.33], [-0.12, 0.12, 0.36], [-0.02, 0.06, -0.2]]) { c.beginPath(); c.moveTo(x1, y); c.lineTo(x2, y); c.stroke(); }
  c.restore();
  // оперение
  c.fillStyle = '#ff4f86';
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(-0.44, 0.03 * s); c.lineTo(-0.18, 0.03 * s); c.lineTo(-0.29, 0.24 * s); c.lineTo(-0.5, 0.24 * s); c.closePath(); c.fill(); c.stroke();
  }
  // древко
  let g = c.createLinearGradient(0, -0.065, 0, 0.065);
  g.addColorStop(0, '#ffe9b0'); g.addColorStop(1, '#e0913a');
  roundRectPath(c, -0.42, -0.065, 0.62, 0.13, 0.065); c.fillStyle = g; c.fill(); c.stroke();
  // наконечник
  g = c.createLinearGradient(0.1, -0.24, 0.3, 0.24);
  g.addColorStop(0, '#fff6b0'); g.addColorStop(0.5, '#ffc928'); g.addColorStop(1, '#ff8a00');
  c.beginPath(); c.moveTo(0.49, 0); c.lineTo(0.08, -0.28); c.lineTo(0.17, 0); c.lineTo(0.08, 0.28); c.closePath();
  c.fillStyle = g; c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.75)';
  c.beginPath(); c.moveTo(0.36, -0.03); c.lineTo(0.17, -0.15); c.lineTo(0.2, -0.05); c.closePath(); c.fill();
}
function toolComet(c) {
  // хвост пламени — сверху вниз, значит столбец
  const flame = (w, top, base, col) => {
    c.beginPath();
    c.moveTo(-w, base);
    c.bezierCurveTo(-w * 1.2, base - 0.3, -w * 0.55, base - 0.34, -w * 0.78, top + 0.2);
    c.bezierCurveTo(-w * 0.38, top + 0.36, -w * 0.2, top + 0.2, -w * 0.05, top);
    c.bezierCurveTo(w * 0.12, top + 0.26, w * 0.5, top + 0.3, w * 0.8, top + 0.1);
    c.bezierCurveTo(w * 0.6, base - 0.34, w * 1.2, base - 0.3, w, base);
    c.closePath(); c.fillStyle = col; c.fill();
  };
  let g = c.createLinearGradient(0, -0.5, 0, 0.3);
  g.addColorStop(0, '#ffe04a'); g.addColorStop(0.55, '#ff8a1a'); g.addColorStop(1, '#f0431f');
  flame(0.3, -0.5, 0.26, g); c.stroke();
  g = c.createLinearGradient(0, -0.3, 0, 0.3);
  g.addColorStop(0, '#fffbd6'); g.addColorStop(1, '#ffc93a');
  flame(0.17, -0.26, 0.26, g);
  // ядро
  g = c.createRadialGradient(-0.06, 0.18, 0.02, 0, 0.24, 0.23);
  g.addColorStop(0, '#d9fbff'); g.addColorStop(0.5, '#4fc3ff'); g.addColorStop(1, '#1f6fe0');
  c.beginPath(); c.arc(0, 0.25, 0.2, 0, TAU); c.fillStyle = g; c.fill(); c.stroke();
  c.fillStyle = 'rgba(15,60,160,.5)';
  for (const [x, y, r] of [[0.07, 0.31, 0.045], [-0.08, 0.33, 0.03], [0.09, 0.19, 0.026]]) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }
  c.fillStyle = 'rgba(255,255,255,.8)';
  c.beginPath(); c.ellipse(-0.08, 0.16, 0.06, 0.035, -0.6, 0, TAU); c.fill();
}
function toolShuffle(c) {
  const R = 0.27, W = 0.13;
  const arc = (a0, a1, col) => {
    const head = () => {
      const x = Math.cos(a1) * R, y = Math.sin(a1) * R, t = a1 + Math.PI / 2;
      const tx = Math.cos(t), ty = Math.sin(t), nx = Math.cos(a1), ny = Math.sin(a1), h = 0.2, hw = 0.17;
      c.beginPath(); c.moveTo(x + tx * h, y + ty * h); c.lineTo(x + nx * hw, y + ny * hw); c.lineTo(x - nx * hw, y - ny * hw); c.closePath();
    };
    c.save();
    c.lineCap = 'round';
    c.beginPath(); c.arc(0, 0, R, a0, a1); c.strokeStyle = INK; c.lineWidth = W + 0.11; c.stroke();
    head(); c.lineWidth = 0.11; c.lineJoin = 'round'; c.stroke();
    c.beginPath(); c.arc(0, 0, R, a0, a1); c.strokeStyle = col; c.lineWidth = W; c.stroke();
    head(); c.fillStyle = col; c.fill();
    c.beginPath(); c.arc(0, 0, R + W * 0.2, a0 + 0.25, a1 - 0.3); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 0.03; c.stroke();
    c.restore();
  };
  c.rotate(-0.35);
  arc(Math.PI * 1.08, Math.PI * 1.78, '#35d6ff');
  arc(Math.PI * 0.08, Math.PI * 0.78, '#ff5fa2');
}
const TOOL_DRAW = { hammer: toolHammer, row: toolArrow, col: toolComet, shuffle: toolShuffle };
export function toolIcon(kind, size = 192) {
  const layer = () => { const cv = document.createElement('canvas'); cv.width = cv.height = size; return cv; };
  // сам рисунок
  const art = layer(), a = art.getContext('2d');
  a.translate(size / 2, size / 2); a.scale(size * 0.86, size * 0.86);
  a.lineJoin = 'round'; a.lineCap = 'round'; a.lineWidth = 0.06; a.strokeStyle = INK;
  TOOL_DRAW[kind](a);
  // белая обводка-«наклейка», чтобы предмет не сливался с фиолетовой кнопкой
  const rim = layer(), r = rim.getContext('2d'), R = size * 0.035;
  for (let i = 0; i < 28; i++) { const an = i / 28 * TAU; r.drawImage(art, Math.cos(an) * R, Math.sin(an) * R); }
  r.globalCompositeOperation = 'source-in'; r.fillStyle = '#fff'; r.fillRect(0, 0, size, size);
  return canvasIcon(size, c => {
    c.save(); c.shadowColor = 'rgba(20,0,60,.45)'; c.shadowBlur = size * 0.04; c.shadowOffsetY = size * 0.03; c.drawImage(rim, 0, 0); c.restore();
    c.drawImage(art, 0, 0);
  });
}
