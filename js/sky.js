// Облака в стиле аниме, плывут между задником (небо+горы) и передним планом (арка, замок, листья)
const rnd = (a, b) => a + Math.random() * (b - a);

function makeCloud(w) {
  const h = Math.round(w * 0.5);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c = cv.getContext('2d');
  const base = h * 0.86;
  const n = 5 + Math.floor(Math.random() * 4);
  const puffs = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const mid = 1 - Math.abs(t - 0.5) * 1.6;
    const r = h * (0.16 + 0.24 * mid) * rnd(0.85, 1.15);
    puffs.push({ x: w * (0.14 + 0.72 * t) + rnd(-w * 0.03, w * 0.03), y: base - r * rnd(0.55, 0.95), r });
  }
  const path = (shrink = 1, dx = 0, dy = 0) => {
    c.beginPath();
    for (const p of puffs) { c.moveTo(p.x + dx + p.r * shrink, p.y + dy); c.arc(p.x + dx, p.y + dy, p.r * shrink, 0, Math.PI * 2); }
    const x0 = puffs[0].x, x1 = puffs[n - 1].x;
    c.rect(x0 + dx, base - h * 0.16 + dy, x1 - x0, h * 0.16 * shrink);
  };
  // тень снизу
  path(); c.fillStyle = '#b9d6f2'; c.fill();
  c.save(); path(); c.clip();
  // средний тон
  path(0.96, -h * 0.02, -h * 0.05); c.fillStyle = '#e3f0fb'; c.fill();
  // освещённая часть
  path(0.9, -h * 0.04, -h * 0.1); c.fillStyle = '#ffffff'; c.fill();
  c.restore();
  return cv;
}

export function initSky(canvas, active = () => true) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let clouds = [];

  function resize() {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const nw = Math.round(r.width * dpr), nh = Math.round(r.height * dpr);
    if (nw === W && nh === H) return;
    W = canvas.width = nw; H = canvas.height = nh;
    const old = clouds;
    clouds = [];
    const N = 7;
    for (let i = 0; i < N; i++) {
      const size = rnd(0.28, 0.55);
      clouds.push({
        img: makeCloud(Math.round(W * size)),
        size,
        x: old[i] ? old[i].x : rnd(-0.4, 1.0),
        y: rnd(0.13, 0.37),           // доля высоты картинки: полоса неба над горами
        speed: rnd(0.006, 0.014) * (0.6 + size), // доля ширины в секунду; большие — ближе и быстрее
        alpha: rnd(0.85, 1),
      });
    }
    clouds.sort((a, b) => a.size - b.size);
  }

  // Облака ползут медленно (до ~6 px/с), поэтому 10 кадров в секунду выглядят так же, как 30.
  // Таймер вместо requestAnimationFrame: браузер не готовит кадр, когда рисовать нечего.
  let last = performance.now();
  function tick() {
    const now = performance.now();
    const dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    if (document.hidden || !active()) return;
    resize();
    ctx.clearRect(0, 0, W, H);
    for (const cl of clouds) {
      cl.x += cl.speed * dt;
      if (cl.x > 1.05) { cl.x = -cl.size - rnd(0.02, 0.3); cl.y = rnd(0.13, 0.37); }
      ctx.globalAlpha = cl.alpha;
      const ch = cl.img.height;
      ctx.drawImage(cl.img, Math.round(cl.x * W), Math.round(cl.y * H - ch * 0.86));
    }
    ctx.globalAlpha = 1;
  }
  window.addEventListener('resize', resize);
  tick();
  setInterval(tick, 100);
}
