// Координаты украшений совпадают с иллюстрацией в assets/bg/front.webp.
export const PROJECTS = [
  ['Восстановить ворота', 3], ['Зажечь окна', 6], ['Разбить цветник', 9],
  ['Поднять знамёна', 15], ['Зажечь фонари', 24], ['Украсить башни', 36],
];

export function availableStars(save) {
  return Math.max(0, save.starsTotal - PROJECTS.slice(0, save.castle).reduce((sum, [,cost]) => sum + cost, 0));
}

export function buildNext(save) {
  const project = PROJECTS[save.castle];
  if (!project || availableStars(save) < project[1]) return false;
  save.castle++;
  return true;
}

export function castleArt(stage, id) {
  const gold = 'url(#' + id + 'Gold)', red = 'url(#' + id + 'Red)', glow = 'url(#' + id + 'Glow)';
  const scatter = (spots, art) => spots.map(([x,y,s=1]) => `<g transform="translate(${x} ${y}) scale(${s})">${art}</g>`).join('');
  const star = '<path fill="#fff9be" d="M0 -18 Q2 -2 14 0 Q2 2 0 18 Q-2 2 -14 0 Q-2 -2 0 -18"/>';
  const pieces = [
    `<path fill="${red}" stroke="${gold}" stroke-width="6" d="M536 1544V1466Q536 1428 576 1411Q616 1428 616 1466V1544Z"/>
    <path d="M576 1413V1544M539 1463H613M539 1527H613" stroke="#fea744" stroke-width="5"/>
    <circle cx="576" cy="1494" r="20" fill="#691c50" stroke="${gold}" stroke-width="4"/><g transform="translate(576 1494)">${star}</g>`,
    scatter([[450,754],[528,754],[532,904,.7],[538,1098,1.3],[547,1235,1.9],[675,1472,.85],[334,1188,.62],[289,1188,.6]], `
      <circle cy="17" r="51" fill="${glow}"/><path d="M-8 36V7Q0 -8 8 7V36Z" fill="${gold}"/><path d="M0 4V36M-8 16H8" stroke="#995648" stroke-width="2"/>`),
    scatter([[224,1680],[295,1698,.72],[367,1626,.58],[412,1657,.7],[290,1774,.55],[800,1660,.6],[871,1624,1.1],[930,1670,.7],[831,1732,.8],[220,1570,.5]], `
      <ellipse rx="46" ry="25" cy="12" fill="#136b50"/>${[0,60,120,180,240,300].map(a=>`<ellipse transform="rotate(${a})" cy="-17" rx="14" ry="21" fill="${red}" stroke="#ffafc4" stroke-width="3"/>`).join('')}<circle r="13" fill="${gold}"/>`),
    scatter([[491,304],[674,856,.72],[320,818,.59]], `
      <path d="M0 41V-25" stroke="#573366" stroke-width="6"/><path d="M0 -20Q50 -46 130 -14L92 4L130 32Q53 6 0 32Z" fill="${red}" stroke="${gold}" stroke-width="4"/>
      <circle cy="-27" r="8" fill="${gold}"/><g transform="translate(48 -1)">${star}</g>`),
    scatter([[244,649,1.3],[1010,730,1.3],[506,1522,.52],[749,1516,.52]], `
      <path d="M0 -88V-23" stroke="#33204c" stroke-width="6"/><circle r="86" fill="${glow}"/>
      <path d="M-23 -22L0 -47L23 -22L16 28L0 40L-16 28Z" fill="${gold}" stroke="#623258" stroke-width="5"/>
      <path d="M-10 -16H10L7 21H-7Z" fill="#ffffb6"/>`),
    scatter([[417,1140,.78],[674,1155,.8],[446,831,1.1],[647,1360,.8]], `
      <path d="M-22 0H22V101L0 126L-22 101Z" stroke="${gold}" stroke-width="5" fill="${red}"/><g transform="translate(0 53)">${star}</g>`) +
      scatter([[334,825],[568,575],[830,1100],[765,750],[375,988],[489,213],[286,1105],[819,1473]], `<circle r="44" fill="${glow}"/>${star}`),
  ];
  return `<svg viewBox="0 0 1280 2240" aria-hidden="true"><defs>
    <linearGradient id="${id}Gold" x2="0.3" y2="1"><stop stop-color="#fffbc4"/><stop offset=".5" stop-color="#ffce39"/><stop offset="1" stop-color="#ed8114"/></linearGradient>
    <linearGradient id="${id}Red" x2="1" y2=".4"><stop stop-color="#922061"/><stop offset=".5" stop-color="#ff426e"/><stop offset="1" stop-color="#bf174b"/></linearGradient>
    <radialGradient id="${id}Glow"><stop stop-color="#fffeb0"/><stop offset="1" stop-color="#ffb628" stop-opacity="0"/></radialGradient>
    </defs>${pieces.slice(0,stage).join('')}</svg>`;
}

// Координаты узлов уже учитывают отступы и разную высоту пройденных уровней.
export function drawTrail(path) {
  const nodes = [...path.querySelectorAll('.node')];
  const points = nodes.map(node => [path.clientWidth / 2 + Number(node.dataset.x), node.offsetTop + node.offsetHeight / 2]);
  const d = points.map(([x,y],i) => {
    if (!i) return 'M' + x + ' ' + y;
    const [prev,top] = points[i-1], mid = (y + top) / 2;
    return 'C' + [prev,mid,x,mid,x,y].join(' ');
  }).join(' ');
  path.querySelector('.trail')?.remove();
  path.insertAdjacentHTML('afterbegin', `<svg class="trail" aria-hidden="true" width="100%" height="100%">
    <path d="${d}" stroke="#55206f" opacity=".58" stroke-width="18"/>
    <path d="${d}" stroke="#d67a38" stroke-width="13"/>
    <path d="${d}" stroke="#ffe199" stroke-width="9"/>
    <path d="${d}" stroke="#fff9e4" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round"/>
  </svg>`);
}
