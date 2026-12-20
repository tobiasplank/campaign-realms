/**
 * Drawn placeholders for the painted artwork (phase 6): layered silhouettes
 * in a neutral warm palette, rendered to raster by build-art.mjs until a
 * painted original lands in art-source/. Deterministic (seeded).
 */

const P = {
  bg: '#0c0b0a', ink: '#040303', tint: '#a99c86', glow: '#e8c27a', moon: '#f1ead2',
  star: '#efe6d2', skyTop: '#070606', skyLow: '#2a2520', gold: '#c5a059', goldLight: '#e2c275',
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** a at p percent over b (sRGB) */
const mix = (a, p, b = P.bg) => {
  const [x, y] = [hex(a), hex(b)];
  return '#' + x.map((v, i) => Math.round((v * p + y[i] * (100 - p)) / 100).toString(16).padStart(2, '0')).join('');
};
const f = (n) => Math.round(n * 10) / 10;

let state = 1;
const seed = (s) => { state = s; };
const rnd = () => { state = (state * 16807) % 2147483647; return (state - 1) / 2147483646; };

function ridge(W, H, base, amp, rough, s) {
  seed(s);
  let pts = [[0, base], [W, base]];
  let a = amp;
  for (let it = 0; it < 7; it++) {
    const next = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      next.push(pts[i], [(x1 + x2) / 2, (y1 + y2) / 2 + (rnd() - 0.5) * a]);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
    a *= rough;
  }
  return { d: `M0 ${H}L` + pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L') + `L${W} ${H}Z`, pts };
}
const yAt = (pts, x) => {
  for (let i = 0; i < pts.length - 1; i++) if (pts[i + 1][0] >= x) {
    const t = (x - pts[i][0]) / (pts[i + 1][0] - pts[i][0]);
    return pts[i][1] + t * (pts[i + 1][1] - pts[i][1]);
  }
  return pts[pts.length - 1][1];
};
const tree = (x, y, h, fill) => {
  const w = h * 0.42;
  return `<path d="M${f(x)} ${f(y - h)}L${f(x + w * 0.55)} ${f(y - h * 0.45)}L${f(x + w * 0.3)} ${f(y - h * 0.45)}L${f(x + w)} ${f(y)}L${f(x - w)} ${f(y)}L${f(x - w * 0.3)} ${f(y - h * 0.45)}L${f(x - w * 0.55)} ${f(y - h * 0.45)}Z" fill="${fill}"/>`;
};
const stars = (W, H, n, s) => {
  seed(s);
  let o = '';
  for (let i = 0; i < n; i++) o += `<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(0.6 + rnd() * 1.6)}" fill="${P.star}" opacity="${f(0.3 + rnd() * 0.6)}"/>`;
  return o;
};
const sky = (W, H, extra = '') => `<defs><linearGradient id="sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${P.skyTop}"/><stop offset="1" stop-color="${P.skyLow}"/></linearGradient><radialGradient id="glow"><stop offset="0" stop-color="${P.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${P.glow}" stop-opacity="0"/></radialGradient>${extra}</defs><rect width="${W}" height="${H}" fill="url(#sky)"/>`;
const moon = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r * 4}" fill="url(#glow)"/><circle cx="${x}" cy="${y}" r="${r}" fill="${P.moon}"/>`;
const L = (d, p) => `<path d="${d}" fill="${mix(P.tint, p)}"/>`;
const LD = (d, p) => `<path d="${d}" fill="${mix(P.tint, p, P.ink)}"/>`;
const fog = (W, y, h, o) => `<rect y="${y}" width="${W}" height="${h}" fill="${P.skyLow}" opacity="${o}"/>`;
/** Dark edges, like the painted brief asks for */
const vignette = (W, H) => `<defs><radialGradient id="vig" cx=".5" cy=".5" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#vig)"/>`;

const SCENES = {
  wald(W, H) {
    let o = sky(W, H) + stars(W, H * 0.5, 50, 3) + moon(W * 0.72, H * 0.28, H * 0.07);
    const r1 = ridge(W, H, H * 0.55, H * 0.25, 0.55, 11);
    o += L(r1.d, 38) + fog(W, H * 0.5, H * 0.5, 0.15);
    const r2 = ridge(W, H, H * 0.7, H * 0.12, 0.5, 12);
    o += L(r2.d, 24);
    seed(5);
    for (let x = 0; x < W; x += W / 38 + rnd() * 8) o += tree(x, yAt(r2.pts, x) + 4, H * (0.12 + rnd() * 0.08), mix(P.tint, 24));
    const r3 = ridge(W, H, H * 0.86, H * 0.06, 0.5, 13);
    o += LD(r3.d, 10);
    seed(7);
    for (let x = -10; x < W; x += W / 16 + rnd() * 20) o += tree(x, yAt(r3.pts, x) + 6, H * (0.25 + rnd() * 0.15), mix(P.tint, 10, P.ink));
    return o;
  },
  kueste(W, H) {
    let o = sky(W, H) + stars(W, H * 0.45, 60, 4) + moon(W * 0.3, H * 0.25, H * 0.06);
    const sea = H * 0.62;
    o += L(ridge(W, H, sea - 6, H * 0.08, 0.5, 21).d, 30);
    o += `<rect y="${sea}" width="${W}" height="${H - sea}" fill="${mix(P.tint, 18)}"/>`;
    seed(9);
    for (let i = 0; i < 14; i++) {
      const y = sea + 6 + i * i * H * 0.0045;
      const w = (30 - i) * (2 + rnd() * 2) * W / 480;
      o += `<rect x="${f(W * 0.3 - w / 2 + (rnd() - 0.5) * 20)}" y="${f(y)}" width="${f(w)}" height="${f(H / 120)}" rx="1" fill="${P.moon}" opacity="${f(0.55 - i * 0.03)}"/>`;
    }
    const cx = W * 0.78;
    const cliff = mix(P.tint, 8, P.ink);
    o += `<path d="M${f(cx - W * 0.12)} ${H}L${f(cx - W * 0.06)} ${f(H * 0.62)}L${f(cx + W * 0.04)} ${f(H * 0.55)}L${W} ${f(H * 0.5)}L${W} ${H}Z" fill="${cliff}"/>`;
    const lx = cx + W * 0.06, ly = H * 0.53, s = H / 200;
    o += `<path d="M${f(lx - 7 * s)} ${f(ly)}L${f(lx - 4 * s)} ${f(ly - H * 0.25)}L${f(lx + 4 * s)} ${f(ly - H * 0.25)}L${f(lx + 7 * s)} ${f(ly)}Z" fill="${cliff}"/><circle cx="${f(lx)}" cy="${f(ly - H * 0.27)}" r="${f(H * 0.12)}" fill="url(#glow)"/><rect x="${f(lx - 4 * s)}" y="${f(ly - H * 0.3)}" width="${f(8 * s)}" height="${f(H * 0.05)}" fill="${P.glow}"/><path d="M${f(lx - 6 * s)} ${f(ly - H * 0.3)}L${f(lx)} ${f(ly - H * 0.35)}L${f(lx + 6 * s)} ${f(ly - H * 0.3)}Z" fill="${cliff}"/>`;
    return o;
  },
  gebirge(W, H) {
    let o = sky(W, H) + stars(W, H * 0.5, 45, 5) + moon(W * 0.2, H * 0.22, H * 0.05);
    const r1 = ridge(W, H, H * 0.5, H * 0.7, 0.44, 31);
    o += L(r1.d, 30);
    const r2 = ridge(W, H, H * 0.62, H * 0.45, 0.46, 32);
    o += fog(W, H * 0.45, H * 0.6, 0.25) + L(r2.d, 21);
    const r3 = ridge(W, H, H * 0.78, H * 0.22, 0.5, 33);
    o += L(r3.d, 13);
    const tx = W * 0.64, ty = yAt(r3.pts, tx) + 3, s = H / 200;
    o += `<path d="M${f(tx - 6 * s)} ${f(ty)}L${f(tx - 5 * s)} ${f(ty - H * 0.2)}L${f(tx)} ${f(ty - H * 0.28)}L${f(tx + 5 * s)} ${f(ty - H * 0.2)}L${f(tx + 6 * s)} ${f(ty)}Z" fill="${mix(P.tint, 8, P.ink)}"/><rect x="${f(tx - 1.2 * s)}" y="${f(ty - H * 0.17)}" width="${f(2.4 * s)}" height="${f(4 * s)}" fill="${P.glow}"/>`;
    o += LD(ridge(W, H, H * 0.9, H * 0.1, 0.5, 34).d, 8);
    return o;
  },
  stadt(W, H) {
    let o = sky(W, H) + stars(W, H * 0.4, 40, 6) + moon(W * 0.8, H * 0.22, H * 0.06);
    o += L(ridge(W, H, H * 0.6, H * 0.15, 0.5, 41).d, 30);
    seed(43);
    const base = H * 0.82, house = mix(P.tint, 14, P.ink), s = H / 200;
    let x = -5, win = '';
    while (x < W) {
      const w = W * (0.03 + rnd() * 0.05), h = H * (0.12 + rnd() * 0.3), roof = rnd();
      o += `<rect x="${f(x)}" y="${f(base - h)}" width="${f(w)}" height="${f(h + H)}" fill="${house}"/>`;
      if (roof < 0.4) o += `<path d="M${f(x - 1)} ${f(base - h)}L${f(x + w / 2)} ${f(base - h - w * 0.7)}L${f(x + w + 1)} ${f(base - h)}Z" fill="${house}"/>`;
      else if (roof < 0.55) o += `<path d="M${f(x + w * 0.35)} ${f(base - h)}L${f(x + w / 2)} ${f(base - h - w * 1.6)}L${f(x + w * 0.65)} ${f(base - h)}Z" fill="${house}"/>`;
      for (let k = 0; k < 3; k++) if (rnd() < 0.5) win += `<rect x="${f(x + w * (0.2 + rnd() * 0.55))}" y="${f(base - h + h * (0.15 + rnd() * 0.6))}" width="${f(2.2 * s)}" height="${f(3 * s)}" fill="${P.glow}"/>`;
      x += w + rnd() * 3;
    }
    return o + win + `<rect y="${f(base)}" width="${W}" height="${H}" fill="${mix(P.tint, 8, P.ink)}"/>`;
  },
  unterreich(W, H) {
    let o = `<defs><radialGradient id="cave" cx=".5" cy=".7" r=".8"><stop offset="0" stop-color="${mix(P.tint, 35)}"/><stop offset="1" stop-color="${P.ink}"/></radialGradient><radialGradient id="shroom"><stop offset="0" stop-color="${P.glow}" stop-opacity=".7"/><stop offset="1" stop-color="${P.glow}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#cave)"/>`;
    seed(51);
    let top = 'M0 0';
    for (let x = 0; x <= W; x += W / 40) {
      const d = rnd() < 0.3 ? H * (0.15 + rnd() * 0.3) : H * (0.03 + rnd() * 0.06);
      top += `L${f(x)} ${f(d)}L${f(x + W / 80)} ${f(H * 0.03)}`;
    }
    o += `<path d="${top}L${W} 0Z" fill="${mix(P.tint, 8, P.ink)}"/>`;
    const r = ridge(W, H, H * 0.78, H * 0.12, 0.55, 52);
    o += L(r.d, 16);
    seed(53);
    const s = H / 200;
    for (let x = W * 0.05; x < W; x += W / 9 + rnd() * 30) {
      const y = yAt(r.pts, x);
      o += `<path d="M${f(x - 8 * s)} ${f(y + 2)}L${f(x)} ${f(y - H * (0.1 + rnd() * 0.15))}L${f(x + 8 * s)} ${f(y + 2)}Z" fill="${mix(P.tint, 16)}"/>`;
    }
    for (let i = 0; i < 9; i++) {
      const x = W * (0.1 + rnd() * 0.8), y = yAt(r.pts, x) + 4, m = (4 + rnd() * 6) * s;
      o += `<circle cx="${f(x)}" cy="${f(y - m)}" r="${f(m * 3)}" fill="url(#shroom)"/><path d="M${f(x - 1)} ${f(y)}L${f(x - 1)} ${f(y - m)}M${f(x - m)} ${f(y - m)}A${f(m)} ${f(m * 0.8)} 0 0 1 ${f(x + m)} ${f(y - m)}Z" fill="${P.glow}" stroke="${P.glow}" stroke-width="${f(2 * s)}"/>`;
    }
    return o + LD(ridge(W, H, H * 0.93, H * 0.05, 0.5, 54).d, 6);
  },
  wueste(W, H) {
    let o = sky(W, H) + stars(W, H * 0.4, 30, 7) + moon(W * 0.5, H * 0.42, H * 0.14);
    const dune = (base, amp, p, s) => {
      seed(s);
      let d = `M0 ${H}L0 ${f(base)}`;
      for (let x = 0; x <= W; x += W / 6) d += `Q${f(x + W / 12)} ${f(base - amp * (0.5 + rnd()))} ${f(x + W / 6)} ${f(base + (rnd() - 0.5) * amp * 0.3)}`;
      return `<path d="${d}L${W} ${H}Z" fill="${mix(P.tint, p)}"/>`;
    };
    o += dune(H * 0.6, H * 0.15, 36, 62) + dune(H * 0.72, H * 0.15, 24, 63);
    const rx = W * 0.3, ry = H * 0.72, s = H / 200, ruin = mix(P.tint, 16);
    for (let i = 0; i < 4; i++) {
      const h = H * (0.18 - (i % 3) * 0.04);
      o += `<rect x="${f(rx + i * 14 * s)}" y="${f(ry - h)}" width="${f(7 * s)}" height="${f(h)}" fill="${ruin}"/>`;
    }
    o += `<rect x="${f(rx - 3 * s)}" y="${f(ry - H * 0.2)}" width="${f(34 * s)}" height="${f(5 * s)}" fill="${ruin}"/>`;
    return o + dune(H * 0.88, H * 0.1, 10, 64);
  },
  eis(W, H) {
    let o = sky(W, H, `<linearGradient id="aur" x1="0" x2="1"><stop offset="0" stop-color="${P.moon}" stop-opacity="0"/><stop offset=".5" stop-color="${P.moon}" stop-opacity=".35"/><stop offset="1" stop-color="${P.moon}" stop-opacity="0"/></linearGradient>`) + stars(W, H * 0.5, 70, 8);
    for (let i = 0; i < 3; i++) o += `<path d="M0 ${f(H * (0.2 + i * 0.07))}C${f(W * 0.3)} ${f(H * (0.05 + i * 0.07))} ${f(W * 0.6)} ${f(H * (0.35 + i * 0.05))} ${W} ${f(H * (0.15 + i * 0.06))}" stroke="url(#aur)" stroke-width="${f(H * 0.05)}" fill="none" opacity="${f(0.6 - i * 0.15)}"/>`;
    o += `<path d="${ridge(W, H, H * 0.55, H * 0.55, 0.42, 71).d}" fill="${mix(P.moon, 30, mix(P.tint, 40))}"/>`;
    o += `<path d="${ridge(W, H, H * 0.72, H * 0.3, 0.45, 72).d}" fill="${mix(P.moon, 18, mix(P.tint, 22))}"/>`;
    return o + `<rect y="${f(H * 0.85)}" width="${W}" height="${f(H * 0.15)}" fill="${mix(P.moon, 12, mix(P.tint, 14))}"/>`;
  },
};

/** Small drawings on a transparent ground (160 x 120 viewBox) */
const g = P.gold, gl = P.goldLight;
const EMPTY = {
  kampagnen: `<path d="M20 30 60 20 100 30 140 20V96L100 106 60 96 20 106Z" fill="${mix(g, 18)}" stroke="${g}" stroke-width="1.5"/><path d="M60 20V96M100 30V106" stroke="${mix(g, 50)}"/><path d="M34 80C50 60 70 76 84 56S112 46 124 40" stroke="${gl}" stroke-width="1.5" stroke-dasharray="3 4" fill="none"/><path d="M118 34 128 44M128 34 118 44" stroke="${P.glow}" stroke-width="2.2"/>`,
  charaktere: `<ellipse cx="80" cy="100" rx="62" ry="10" fill="${mix(g, 14)}" stroke="${g}" stroke-width="1.2"/><path d="M58 26H102V60H58Z" fill="${mix(g, 16)}" stroke="${g}" stroke-width="1.5"/><path d="M64 26V60M96 26V60M58 38H102" stroke="${mix(g, 50)}"/><path d="M54 60H106V68H54ZM58 68V108M102 68V108M62 68V100M98 68V100" fill="${mix(g, 22)}" stroke="${g}" stroke-width="1.5"/><path d="M118 82H128V94H118Z" fill="${mix(P.moon, 25)}" stroke="${gl}"/><path d="M128 85C133 85 133 91 128 91" stroke="${gl}" fill="none"/><path d="M30 86 37 82 44 86 44 93 37 97 30 93Z" fill="${mix(g, 30)}" stroke="${gl}"/>`,
  encounter: `<path d="M8 104C40 96 120 96 152 104" stroke="${mix(g, 60)}" stroke-width="1.5" fill="none"/>${Array.from({ length: 16 }, (_, i) => `<path d="M${14 + i * 9} 104l-2 -${4 + (i * 7) % 6}M${16 + i * 9} 104l2 -${3 + (i * 5) % 5}" stroke="${mix(g, 55)}"/>`).join('')}<path d="M80 102V22" stroke="${g}" stroke-width="2"/><path d="M80 24C92 20 104 30 116 26V48C104 52 92 42 80 46Z" fill="${mix(g, 22)}" stroke="${g}" stroke-width="1.3"/><circle cx="80" cy="21" r="2.5" fill="${gl}"/>`,
  quests: `<rect x="20" y="16" width="120" height="78" rx="3" fill="${mix(g, 22)}" stroke="${g}" stroke-width="1.5"/><path d="M20 30H140M20 60H140" stroke="${mix(g, 35)}"/><circle cx="52" cy="38" r="2" fill="${g}"/><circle cx="104" cy="66" r="2" fill="${g}"/><circle cx="76" cy="44" r="2" fill="${g}"/><path d="M48 36 58 44 54 48Z" fill="${mix(P.moon, 60)}" opacity=".8"/><path d="M34 94V112M126 94V112" stroke="${g}" stroke-width="3"/>`,
  codex: `<path d="M50 104H110L104 92H56Z" fill="${mix(g, 22)}" stroke="${g}" stroke-width="1.3"/><path d="M80 92V112" stroke="${g}" stroke-width="3"/><path d="M48 40H112V86H48Z" fill="${mix(g, 24)}" stroke="${g}" stroke-width="1.5"/><path d="M54 44H106V82H54Z" fill="none" stroke="${mix(g, 55)}"/><path d="M70 63 80 53 90 63 80 73Z" fill="none" stroke="${gl}" stroke-width="1.3"/>`,
  journal: `<path d="M30 92C50 84 70 86 80 92 90 86 110 84 130 92V40C110 32 90 34 80 40 70 34 50 32 30 40Z" fill="${mix(P.moon, 12)}" stroke="${g}" stroke-width="1.5"/><path d="M80 40V92" stroke="${g}"/><path d="M118 16C100 26 92 44 90 62L94 60C100 44 110 30 118 16Z" fill="${mix(P.moon, 70)}"/><path d="M90 62 88 70" stroke="${P.moon}" stroke-width="1.5"/><ellipse cx="44" cy="100" rx="10" ry="3" fill="${P.ink}"/><path d="M36 100V90C36 86 52 86 52 90V100Z" fill="${mix(P.tint, 30, P.ink)}" stroke="${g}"/>`,
};

const svg = (W, H, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;

/** SVG source of a placeholder, or null when the id has none */
export function placeholderSvg(id, W, H) {
  const scene = { 'auth-turm': 'gebirge', 'auth-taverne': 'stadt', 'auth-lager': 'wald', 'auth-tor': 'kueste' }[id] ?? (id.startsWith('banner-') ? id.slice(7) : null);
  if (scene && SCENES[scene]) return svg(W, H, SCENES[scene](W, H) + vignette(W, H));
  if (id.startsWith('leer-') && EMPTY[id.slice(5)]) return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 160 120" fill="none">${EMPTY[id.slice(5)]}</svg>`;
  return null;
}
