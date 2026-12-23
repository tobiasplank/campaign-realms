/**
 * Drawings of the small frames (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 2.1, chosen by the user on 2026-12-22): cards and lists carry one of
 * them, whatever the frame set of the large areas is. Used by
 * scripts/generate-frames.mjs ("pnpm frames").
 *
 * Everything is drawn along the card's edge: t = way along the edge from the
 * corner (negative: down the left side), n = distance outwards. All numbers
 * come from fixed seeds, so every build gives the same result; changing the
 * order of the `r()` calls changes the drawing. Each drawing has three
 * versions for neighbouring cards, each with one large ornament and one small
 * one, never the same size twice. `gold` and `accent` are the two mask layers
 * (metal color, theme accent).
 */
/** Weight of drawn lines and of strokes against the first proposals */
const LINE_WEIGHT = 1.5;
const STROKE_WEIGHT = 1.35;
const f = (n) => Math.round(n * 10) / 10;
const rng = (seed) => {
  let s = (seed * 2654435761) >>> 0;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  r();
  r();
  return r;
};
/** How far a drawing may reach outside the card (px) */
export const PAD = 22;
const RAD = 12,
  A = (Math.PI / 2) * RAD;
/** Point on the edge */
function P(t, n = 0) {
  if (t > A / 2) return [PAD + RAD + (t - A / 2), PAD - n];
  if (t < -A / 2) return [PAD - n, PAD + RAD + (-t - A / 2)];
  const a = Math.PI + Math.PI / 4 + (t / A) * (Math.PI / 2);
  return [PAD + RAD + Math.cos(a) * (RAD + n), PAD + RAD + Math.sin(a) * (RAD + n)];
}
/** Direction of the edge at t (degrees, pointing away from the corner towards +t) */
const dir = (t) => {
  const [a, b] = [P(t - 0.5), P(t + 0.5)];
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
};
const lerp = (a, b, k) => a + (b - a) * k;
/** Dense points of a Catmull-Rom spline */
function dense(pts, step = 1.6, curved = true) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[i + 2] ?? p2;
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push(
        curved
          ? [0, 1].map(
              (c) =>
                0.5 *
                (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t * t * t),
            )
          : [lerp(p1[0], p2[0], t), lerp(p1[1], p2[1], t)],
      );
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
/** A line as if drawn by hand: varying width, tapering ends, gaps. Returns filled shapes. */
function hand(r, pts, { w = 1, vary = 0.5, taper = 0.2, gaps = 0, gap = 8, curved = true, alpha = 1, thin = 0 } = {}) {
  const d = dense(pts, 1.6, curved);
  if (d.length < 3) return '';
  const len = d.length,
    holes = [];
  for (let g = 0; g < gaps; g++) {
    const at = Math.floor(lerp(len * 0.25, len * 0.92, r()));
    holes.push([at, at + (gap * (0.5 + r())) / 1.6]);
  }
  const runs = [];
  let run = [];
  d.forEach((p, i) => {
    if (holes.some(([a, b]) => i >= a && i < b)) {
      if (run.length > 3) runs.push(run);
      run = [];
    } else run.push([p, i]);
  });
  if (run.length > 3) runs.push(run);
  const ph = r() * 9,
    ph2 = r() * 9;
  let out = '';
  for (const q of runs) {
    const L = [],
      Q = [];
    q.forEach(([p, i], k) => {
      const a = q[Math.max(0, k - 1)][0],
        b = q[Math.min(q.length - 1, k + 1)][0];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        nx = -(b[1] - a[1]) / l,
        ny = (b[0] - a[0]) / l;
      const u = k / (q.length - 1),
        ends = Math.min(1, u / taper || 0, (1 - u) / taper || 0),
        whole = 1 - thin * (i / len);
      const half =
        ((w * LINE_WEIGHT) / 2) *
        whole *
        (0.25 + 0.75 * Math.sqrt(Math.max(0, ends))) *
        (1 + vary * 0.6 * Math.sin(i * 0.19 + ph) + vary * 0.4 * Math.sin(i * 0.47 + ph2));
      L.push(`${f(p[0] + nx * half)} ${f(p[1] + ny * half)}`);
      Q.unshift(`${f(p[0] - nx * half)} ${f(p[1] - ny * half)}`);
    });
    out += `M${L.join('L')}L${Q.join('L')}Z`;
  }
  return `<path d="${out}" fill="#000"${alpha < 1 ? ` fill-opacity="${alpha}"` : ''}/>`;
}
const shape = (d, a = 1, extra = '') => `<path d="${d}" fill="#000" fill-opacity="${a}" ${extra}/>`;
const stroke = (d, w = 0.8, a = 1) =>
  `<path d="${d}" fill="none" stroke="#000" stroke-width="${f(w * STROKE_WEIGHT)}" stroke-opacity="${a}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x, y, r, a = 1) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * 1.3)}" fill="#000" fill-opacity="${a}"/>`;
const rot = (x, y, deg, body, s = 1) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(deg)}) scale(${f(s * 100) / 100})">${body}</g>`;
const step = (from, to, by) => {
  const o = [];
  for (let t = from; t < to; t += by()) o.push(t);
  return o;
};
const leaf = (x, y, deg, s, a = 0.8) =>
  rot(
    x,
    y,
    deg,
    `${shape(`M0 0C${f(s * 0.28)} ${f(-s * 0.36)} ${f(s * 0.72)} ${f(-s * 0.32)} ${s.toFixed(1)} 0C${f(s * 0.72)} ${f(s * 0.3)} ${f(s * 0.3)} ${f(s * 0.36)} 0 0Z`, a)}${stroke(`M0 0L${f(s * 0.86)} 0`, 0.6)}`,
  );
/** Size of the picture for a drawing that runs b down and a along the edge */
const sizeOf = (b, a) => ({ w: PAD + a + 26, h: PAD + b + 26 });

// ---- green ----
function vine(r, b, a, full = 0.9) {
  const ts = step(-b, a, () => 11 + r() * 8),
    pts = ts.map((t) => P(t, (r() - 0.45) * 7));
  let gold = hand(r, pts, { w: 1.5, vary: 0.5, gaps: 1, gap: 6, thin: 0.45 }),
    accent = '';
  const mid = ts.findIndex((t) => t > 0);
  for (let i = 1; i < pts.length; i++) {
    if (r() > full) continue;
    const k = 1 - 0.38 * Math.min(1, Math.abs(i - mid) / Math.max(mid, pts.length - mid)),
      side = i % 2 ? 1 : -1,
      back = ts[i] < 0 ? 180 : 0;
    const put = (sd, m) => {
      accent += leaf(...pts[i], dir(ts[i]) + back - (back ? -1 : 1) * sd * (30 + r() * 30), k * m * (sd < 0 ? 11.5 + r() * 3.5 : 15 + r() * 5));
    };
    put(side, 1);
    if (r() > 0.25) put(-side, 0.85);
  }
  for (let i = 2; i < pts.length - 1; i += 3 + Math.floor(r() * 2)) {
    const [x, y] = pts[i];
    gold += rot(x, y, dir(ts[i]) + (ts[i] < 0 ? 180 : 0), stroke('M0 0c5-1 9-4 10-7s-3-5-5-3 1 4 3 2', 0.7), 0.8 + r() * 0.35);
  }
  const e = pts[pts.length - 1];
  accent += leaf(...e, dir(ts[ts.length - 1]) + (ts[ts.length - 1] < 0 ? 180 : 0) - 6, 11 + r() * 3);
  const [cx, cy] = P(0, 0);
  for (const g of [-160, -112, -205]) accent += leaf(cx, cy, g + r() * 14, 15 + r() * 3);
  return { gold, accent };
}
function moss(r, b, a) {
  // lies on the lower edge (mirrored down): n < 0 is inside the card, growing up
  let accent = '',
    gold = '';
  const bumps = [];
  const from = -b,
    to = a;
  for (let t = from; t <= to; t += 2.2) {
    const k = 1 - Math.abs(t - 6) / (t > 6 ? to - 6 : 6 - from);
    const h = Math.max(0, k) ** 0.8 * (3.2 + 4.2 * r());
    bumps.push([t, h]);
  }
  const up = bumps.map(([t, h]) => P(t, -h).map(f).join(' ')),
    low = bumps
      .map(([t, h]) =>
        P(t, h * 0.45)
          .map(f)
          .join(' '),
      )
      .reverse();
  accent += shape(`M${up.join('L')}L${low.join('L')}Z`, 0.68);
  for (let i = 0; i < 80; i++) {
    const k = r() ** 1.7,
      t = r() < 0.72 ? k * a * 0.96 : -k * b * 0.95;
    const [x, y] = P(t, -1 - r() * 5 * (1 - k) - 1);
    accent += dot(x, y, 0.5 + r() * 0.9, 0.75);
  }
  // small ferns leaning along the edge
  const fern = (t, len, lean) => {
    const [x, y] = P(t, -2);
    const base = dir(t) + lean;
    let s = '',
      g = '';
    const n = Math.round(len / 2.6),
      pt = (k) => {
        const u = k / n;
        return [len * u, -len * 0.16 * u * u * Math.sign(lean || 1) * -1];
      };
    const st = [];
    for (let k = 0; k <= n; k++) st.push(pt(k));
    g += `<path d="M${st.map((p) => p.map(f).join(' ')).join('L')}" fill="none" stroke="#000" stroke-width=".7"/>`;
    for (let k = 1; k <= n; k++) {
      const [px, py] = pt(k),
        l = 6.6 * (1 - k / (n + 1)) ** 0.75 + 1;
      for (const sd of [1, -1])
        s += rot(
          px,
          py,
          sd * 58,
          shape(
            `M0 0C${f(l * 0.4)} ${f(-l * 0.24)} ${f(l * 0.8)} ${f(-l * 0.14)} ${f(l)} 0C${f(l * 0.7)} ${f(l * 0.22)} ${f(l * 0.3)} ${f(l * 0.2)} 0 0Z`,
            0.85,
          ),
        );
    }
    accent += rot(x, y, base, s);
    gold += rot(x, y, base, g);
  };
  fern(8 + r() * 5, 36 + r() * 8, 13);
  fern(-8 - r() * 5, 26 + r() * 5, 180 - 12);
  for (let t = 44 + r() * 8; t < a * 0.85; t += 26 + r() * 16) fern(t, 26 * (1 - (0.5 * t) / a) + r() * 4, r() > 0.45 ? 14 : 166);
  fern(20, 18, 24);
  return { gold, accent };
}
function twig(r, b, a, leaves) {
  const ts = step(-b, a, () => 11 + r() * 12),
    pts = ts.map((t, i) => P(t, (i % 2 ? 1 : -1) * (0.6 + r() * 2.4)));
  let gold = hand(r, pts, { w: 1.7, vary: 0.4, taper: 0.06, thin: 0.72, curved: false }),
    accent = '';
  const tips = [];
  for (let i = 1; i < pts.length - 1; i++) {
    if (r() < 0.12) continue;
    const out = r() > 0.36,
      l = out ? 7 + r() * 9 : 6 + r() * 6,
      a0 = ((dir(ts[i]) + (out ? -1 : 1) * (24 + r() * 22)) * Math.PI) / 180,
      [x, y] = pts[i];
    const m = [x + Math.cos(a0) * l * 0.55, y + Math.sin(a0) * l * 0.55],
      a1 = a0 + (r() - 0.5) * 0.7,
      e = [m[0] + Math.cos(a1) * l * 0.5, m[1] + Math.sin(a1) * l * 0.5];
    gold += hand(r, [[x, y], m, e], { w: 1, vary: 0.2, taper: 0.05, thin: 0.6, curved: false });
    tips.push([e, (a1 * 180) / Math.PI]);
    r();
  }
  tips
    .sort(() => r() - 0.5)
    .slice(0, leaves)
    .forEach(([e, d]) => {
      accent += leaf(...e, d + (r() - 0.5) * 40, 12 + r() * 5, 0.82);
      if (r() > 0.3) accent += leaf(...e, d + (r() > 0.5 ? 58 : -58), 9 + r() * 4, 0.82);
    });
  for (let i = 1; i < pts.length - 1; i++) if (r() > 0.45) accent += leaf(...pts[i], dir(ts[i]) + (r() > 0.5 ? 1 : -1) * (40 + r() * 50), 9 + r() * 4, 0.82);
  tips.slice(leaves).forEach(([e]) => {
    gold += dot(...e, 0.95);
  });
  return { gold, accent };
}
// ---- gold ----
function crack(r, b, a) {
  let gold = '';
  const go = (from, to, w) => {
    const by = Math.sign(to - from);
    let t = from,
      n = 0;
    const pts = [P(t, 0)],
      ts = [t];
    while ((to - t) * by > 0) {
      t += by * (4 + r() * 10);
      n = Math.max(-5, Math.min(5, n + (r() - 0.5) * 8));
      pts.push(P(t, n));
      ts.push(t);
    }
    gold += hand(r, pts, { w, vary: 0.8, taper: 0.03, thin: 0.75, curved: false });
    return [pts, ts];
  };
  for (const [pts, ts] of [go(0, a, 1.7), go(0, -b, 1.5)])
    for (let i = 1; i < pts.length - 1; i++)
      if (r() > 0.6) {
        const s = r() > 0.5 ? 1 : -1,
          a0 = ((dir(ts[i]) + (ts[i] < 0 ? 180 : 0) + s * (28 + r() * 40)) * Math.PI) / 180,
          l = 5 + r() * 9,
          [x, y] = pts[i],
          m = [x + Math.cos(a0) * l * 0.5, y + Math.sin(a0) * l * 0.5];
        gold += hand(r, [[x, y], m, [m[0] + Math.cos(a0 + (r() - 0.5)) * l * 0.55, m[1] + Math.sin(a0 + (r() - 0.5)) * l * 0.55]], {
          w: 0.8,
          thin: 0.7,
          taper: 0.05,
          curved: false,
        });
      }
  const [x, y] = P(0, 0);
  gold += shape(`M${f(x - 3)} ${f(y - 1)}L${f(x)} ${f(y - 3)}L${f(x + 3.4)} ${f(y)}L${f(x + 0.8)} ${f(y + 3.2)}L${f(x - 2)} ${f(y + 2)}Z`);
  return { gold, accent: '' };
}
function gilding(r, b, a) {
  const line = (n, w, gaps, k) =>
    hand(
      r,
      step(-b * k, a * k, () => 14).map((t) => P(t, n + (r() - 0.5) * 0.35)),
      { w, vary: 0.75, gaps, gap: 11, taper: 0.1 },
    );
  let gold = line(0, 2.1, 7, 1) + `<g opacity=".55">${line(-4.4, 0.8, 5, 0.62)}</g>`;
  for (let i = 0; i < 34; i++) {
    const u = r() ** 0.6,
      t = r() < 0.6 ? u * a * 1.12 : -u * b * 1.12,
      [x, y] = P(t, (r() - 0.62) * 9),
      s = 0.8 + r() * 2;
    gold += shape(
      `M${f(x - s)} ${f(y)}L${f(x + s * 0.2)} ${f(y - s * 0.9)}L${f(x + s)} ${f(y + s * 0.3)}L${f(x - s * 0.1)} ${f(y + s * 0.7)}Z`,
      0.5 + r() * 0.5,
    );
  }
  return { gold, accent: '' };
}
function grain(r, b, a) {
  let gold = '';
  const ear = (sgn, len, n0, bend) => {
    const pts = [0, 0.3, 0.6, 1].map((u) => P(sgn * (4 + len * u), n0 + bend * Math.sin(u * 2.4)));
    gold += hand(r, pts, { w: 1.1, vary: 0.2, taper: 0.05, thin: 0.3 });
    const k = len < 50 ? 3 : 6,
      from = 0.55;
    for (let i = 0; i < k; i++) {
      const u = from + ((1 - from) * i) / (k - 1),
        t = sgn * (4 + len * u),
        [x, y] = P(t, n0 + bend * Math.sin(u * 2.4)),
        d = dir(t) + (sgn < 0 ? 180 : 0),
        s = 8.4 - i * 0.5;
      for (const sd of i === k - 1 ? [0] : [1, -1]) {
        gold += rot(
          x,
          y,
          d + sd * 27,
          shape(
            `M0 0C${f(s * 0.3)} ${f(-s * 0.34)} ${f(s * 0.8)} ${f(-s * 0.26)} ${f(s)} 0C${f(s * 0.8)} ${f(s * 0.26)} ${f(s * 0.3)} ${f(s * 0.34)} 0 0Z`,
            0.9,
          ),
        );
        gold += rot(x, y, d + sd * 20, stroke(`M${f(s)} 0L${f(s + 7)} ${f(sd * 0.6)}`, 0.45, 0.8));
      }
    }
  };
  ear(1, a * 0.7, 1, 2.6);
  ear(1, a * 0.42, -4, -1.5);
  ear(-1, b * 0.78, 1, 2);
  const curl = (sgn, len) => {
    const ts = [0.1, 0.35, 0.6, 0.85, 1].map((u) => sgn * len * u),
      pts = ts.map((t, i) => P(t, [0, -2.4, 1.8, -1.6, 0.8][i]));
    gold += hand(r, pts, { w: 0.85, thin: 0.5 });
    const e = pts[4];
    const m = sgn > 0 ? [1, 0] : [0, 1];
    gold += rot(
      e[0],
      e[1],
      sgn > 0 ? 0 : 90,
      stroke(`M0 0c4 ${sgn > 0 ? -1 : 1} 7 ${sgn > 0 ? -7 : 7} 3 ${sgn > 0 ? -7.5 : 7.5}s-4 ${sgn > 0 ? 4 : -4}-1 ${sgn > 0 ? 4 : -4}`, 0.75),
    );
    return m;
  };
  curl(1, a);
  curl(-1, b);
  return { gold, accent: '' };
}
// ---- blue ----
function frost(r, b, a) {
  let gold = '';
  const arm = (x, y, deg, len, w, depth) => {
    const rad = (deg * Math.PI) / 180,
      e = [x + Math.cos(rad) * len, y + Math.sin(rad) * len];
    gold += hand(r, [[x, y], [(x + e[0]) / 2, (y + e[1]) / 2], e], { w, vary: 0.2, taper: 0.03, thin: 0.6, curved: false });
    if (depth > 0)
      for (let u = 0.25; u < 0.95; u += (depth > 1 ? 4.6 : 3.6) / len)
        for (const s of [1, -1])
          if (r() > 0.14)
            arm(
              x + Math.cos(rad) * len * u,
              y + Math.sin(rad) * len * u,
              deg + s * 60,
              len * (depth > 1 ? 0.2 : 0.34) * (1.05 - u) * (0.7 + r() * 0.7) + 1.4,
              w * 0.62,
              depth - 1,
            );
  };
  const [x, y] = P(0, 0);
  arm(x, y, 0 + (r() - 0.5) * 3 - 1.5, a * 0.62, 1.2, 2);
  arm(x, y, 90 + (r() - 0.5) * 3 + 1.5, b * 0.7, 1.2, 2);
  arm(x, y, 225, 11, 1, 1);
  arm(x + 4, y + 4, 45, 11, 0.8, 1);
  arm(...P(a * 0.52, 0), -3, a * 0.34, 0.9, 2);
  for (let i = 0; i < 12; i++) {
    const t = a * (0.8 + r() * 0.45);
    gold += dot(...P(t, (r() - 0.5) * 8), 0.4 + r() * 0.6, 0.8);
  }
  return { gold, accent: '' };
}
function ripple(r, b, a) {
  let gold = '';
  const wave = (from, to, n, amp, w, al, gaps) => {
    const ts = step(from, to, () => 6.5),
      p = r() * 6;
    gold += hand(
      r,
      ts.map((t, i) => P(t, n + Math.sin(i * 1.25 + p) * amp * (1 - Math.max(0, (t - from) / (to - from)) * 0.7))),
      { w, vary: 0.5, gaps, gap: 10, alpha: al },
    );
  };
  wave(-b * 0.5, a, 0.5, 1.7, 1.25, 1, 3);
  wave(6, a * 0.66, -4.4, 1.3, 0.8, 0.75, 2);
  wave(18, a * 0.4, -8, 1, 0.65, 0.5, 1);
  const drop = (t, n, s, al = 1) => {
    const [x, y] = P(t, n);
    gold += shape(
      `M${f(x)} ${f(y - 0)}C${f(x + s * 0.3)} ${f(y - s * 0.7)} ${f(x + s * 0.62)} ${f(y - s)} ${f(x + s * 0.5)} ${f(y - s * 1.45)}A${f(s * 0.52)} ${f(s * 0.52)} 0 0 0 ${f(x - s * 0.5)} ${f(y - s * 1.45)}C${f(x - s * 0.62)} ${f(y - s)} ${f(x - s * 0.3)} ${f(y - s * 0.7)} ${f(x)} ${f(y)}Z`,
      al,
    );
  };
  drop(24 + r() * 8, 2.4, 6.6);
  drop(42 + r() * 12, 3.2, 4.8, 1);
  drop(74 + r() * 20, 2.4, 3.8, 0.9);
  const [cx, cy] = P(a * 0.84, 0);
  for (const [q, al] of [
    [4, 1],
    [8.5, 0.7],
    [13, 0.4],
  ])
    gold += `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${q}" ry="${f(q * 0.34)}" fill="none" stroke="#000" stroke-width=".8" stroke-opacity="${al}" stroke-dasharray="${f(q * 2.3)} ${f(q * 0.5)}"/>`;
  return { gold, accent: '' };
}
const star = (x, y, s, a = 1) => rot(x, y, 0, shape('M0-6C.7-1.4 1.4-.7 6 0 1.4.7.7 1.4 0 6-.7 1.4-1.4.7-6 0-1.4-.7-.7-1.4 0-6Z', a), s);
function constellation(r, b, a) {
  let gold = '';
  const ts = [-b, -b * 0.55, -b * 0.18, a * 0.13, a * 0.33, a * 0.5, a * 0.76, a].map((t) => t + (r() - 0.5) * 9);
  const pts = ts.map((t, i) => P(t, (i % 2 ? 1 : -1) * (2.5 + r() * 6.5)));
  const seg = (p, q, al) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]),
      k = 5 / l;
    gold += stroke(`M${f(lerp(p[0], q[0], k))} ${f(lerp(p[1], q[1], k))}L${f(lerp(p[0], q[0], 1 - k))} ${f(lerp(p[1], q[1], 1 - k))}`, 0.7, al);
  };
  for (let i = 0; i < pts.length - 1; i++) seg(pts[i], pts[i + 1], 0.75);
  const side = P(a * 0.44, 12);
  seg(pts[4], side, 0.6);
  gold += dot(...side, 1.1);
  const big = 2 + Math.floor(r() * 2),
    mid = 5;
  pts.forEach((p, i) => {
    gold += i === big ? star(...p, 1.5) : i === mid ? star(...p, 1.05) : dot(...p, 1 + r() * 0.7);
  });
  for (let i = 0; i < 9; i++) gold += dot(...P(-b + r() * (a + b), (r() - 0.4) * 20), 0.35 + r() * 0.35, 0.7);
  return { gold, accent: '' };
}
// ---- violet ----
const prism = (r, x, y, deg, l, w) => {
  l *= 1.22;
  w *= 1.3;
  const k = 0.62 + r() * 0.16,
    s = (r() - 0.5) * w * 0.3;
  return rot(
    x,
    y,
    deg,
    `${shape(`M0 ${f(-w * 0.36)}L${f(l * k)} ${f(-w / 2)}L${f(l)} ${f(s)}L${f(l * (k - 0.05))} ${f(w / 2)}L0 ${f(w * 0.36)}Z`, 0.42)}${stroke(`M0 ${f(-w * 0.36)}L${f(l * k)} ${f(-w / 2)}L${f(l)} ${f(s)}L${f(l * (k - 0.05))} ${f(w / 2)}L0 ${f(w * 0.36)}`, 0.85)}${stroke(`M0 ${f(s * 0.4)}L${f(l * k)} ${f(s * 0.8)}L${f(l)} ${f(s)}M${f(l * k)} ${f(s * 0.8)}L${f(l * k)} ${f(-w / 2)}`, 0.5, 0.65)}`,
  );
};
function shards(r, b, a) {
  let accent = '';
  const grow = (t, l, w, lean, n = -2) => {
    const [x, y] = P(t, n);
    accent += prism(r, x, y, dir(t) - 90 + lean, l, w);
  };
  grow(-9, 11, 4.5, -38);
  grow(9, 13, 5, 34);
  grow(0, 17, 6.5, (r() - 0.5) * 24);
  grow(22 + r() * 5, 9, 4, 48);
  grow(-24 - r() * 5, 8, 3.6, -46);
  let t = 38;
  while (t < a) {
    grow(t, 4 + r() * 5 * (1 - t / a) + 1.5, 2.4 + r() * 1.4, (r() > 0.3 ? 1 : -1) * (30 + r() * 34), -1);
    t += 11 + r() * 20;
  }
  t = -40;
  while (t > -b) {
    grow(t, 4 + r() * 3, 2.4 + r(), -(30 + r() * 30), -1);
    t -= 13 + r() * 16;
  }
  return { gold: '', accent };
}
function marble(r, b, a) {
  let accent = '';
  const vein = (from, to, n0, w, al, amp) => {
    const ts = step(from, to, () => 9 + r() * 14);
    let n = n0;
    const pts = ts.map((t) => {
      n += (r() - 0.5) * amp;
      n = Math.max(-8, Math.min(6, n));
      return P(t, n);
    });
    accent += hand(r, pts, { w, vary: 0.95, taper: 0.3, alpha: al });
    return [pts, ts];
  };
  const [m, ts] = vein(-b, a, 0, 1.9, 0.95, 7);
  vein(-b * 0.6, a * 0.7, -3, 0.9, 0.55, 6);
  vein(4, a * 0.9, 3, 0.7, 0.45, 5);
  for (let i = 1; i < m.length - 1; i++)
    if (r() > 0.55) {
      const s = r() > 0.5 ? 1 : -1,
        d = ((dir(ts[i]) + s * 24) * Math.PI) / 180,
        l = 12 + r() * 14,
        [x, y] = m[i];
      accent += hand(
        r,
        [
          [x, y],
          [x + Math.cos(d) * l * 0.5, y + Math.sin(d) * l * 0.35],
          [x + Math.cos(d - s * 0.3) * l, y + Math.sin(d - s * 0.3) * l * 0.5],
        ],
        { w: 0.85, taper: 0.2, alpha: 0.7, thin: 0.6 },
      );
    }
  return { gold: '', accent };
}
function splinters(r, b, a) {
  let accent = '';
  const piece = (t, n, s) => {
    s *= 1.3;
    const [x, y] = P(t, n),
      k = 0.35 + r() * 0.4,
      d = r() * 360;
    accent += rot(
      x,
      y,
      d,
      `${shape(`M${f(-s)} ${f(-s * 0.1)}L${f(-s * 0.1)} ${f(-s * k)}L${f(s)} ${f(s * 0.12)}L${f(s * 0.05)} ${f(s * k * 0.8)}Z`, 0.52)}${stroke(`M${f(-s)} ${f(-s * 0.1)}L${f(-s * 0.1)} ${f(-s * k)}L${f(s)} ${f(s * 0.12)}L${f(s * 0.05)} ${f(s * k * 0.8)}ZM${f(-s * 0.1)} ${f(-s * k)}L${f(s * 0.05)} ${f(s * k * 0.8)}`, s > 3 ? 0.75 : 0.5)}`,
    );
  };
  piece(1, 2, 9);
  piece(-15, 1, 6.5);
  piece(17, -1, 6.4);
  for (let t = 30, s = 5; t < a; t += 8 + r() * 13 * (1 + t / a), s *= 0.88) piece(t, (r() - 0.45) * 11, Math.max(1.1, s));
  for (let t = -30, s = 4.2; t > -b; t -= 9 + r() * 12, s *= 0.84) piece(t, (r() - 0.45) * 9, Math.max(1.1, s));
  return { gold: '', accent };
}
// ---- circle (set `zirkel`) ----
function compass(r, b, a) {
  let gold = '';
  const [cx, cy] = P(0, 0);
  const ring = (rad, w, gaps, al = 1) => {
    const pts = [];
    const s = r() * 6;
    for (let i = 0; i <= 22; i++) {
      const g = s + (i / 22) * 6.1;
      pts.push([cx + Math.cos(g) * (rad + (r() - 0.5) * 0.7), cy + Math.sin(g) * (rad + (r() - 0.5) * 0.7)]);
    }
    gold += hand(r, pts, { w, vary: 0.6, gaps, gap: 6, taper: 0.08, alpha: al });
  };
  ring(13, 1.3, 2);
  ring(9, 0.7, 2, 0.65);
  for (let i = 0; i < 12; i++)
    if (r() > 0.25) {
      const g = (i / 12) * 6.283,
        l = i % 3 ? 2.4 : 4.4;
      gold += stroke(
        `M${f(cx + Math.cos(g) * 14.2)} ${f(cy + Math.sin(g) * 14.2)}L${f(cx + Math.cos(g) * (14.2 + l * 0.8))} ${f(cy + Math.sin(g) * (14.2 + l * 0.8))}`,
        i % 3 ? 0.7 : 1,
      );
    }
  gold += dot(cx, cy, 1.5) + stroke(`M${f(cx - 5)} ${f(cy)}H${f(cx + 5)}M${f(cx)} ${f(cy - 5)}V${f(cy + 5)}`, 0.6, 0.7);
  gold +=
    hand(
      r,
      step(18, a, () => 12).map((t) => P(t + 6, (r() - 0.5) * 1.2)),
      { w: 1.1, vary: 0.8, gaps: 3, thin: 0.5 },
    ) +
    hand(
      r,
      step(18, b, () => 12).map((t) => P(-t - 6, (r() - 0.5) * 1.2)),
      { w: 1.1, vary: 0.8, gaps: 2, thin: 0.5 },
    );
  return { gold, accent: '' };
}

/** One ornament: how far it runs down (b) and along (a) from its corner */
const ornament = (draw, corner, b, a, seed, ...options) => ({
  draw,
  corner,
  b: Math.round(Math.min(110, b * 1.2)),
  a: Math.round(Math.min(260, a * 1.2)),
  seed,
  options,
});
const OPPOSITE = { tl: 'br', br: 'tl', tr: 'bl', bl: 'tr' };
/** Moss and ripples lie on the lower edge, so their small ornament stays there */
const ALONG_THE_BOTTOM = { bl: 'br', br: 'bl' };
const withSmallOne = (parts) => {
  if (parts.length > 1) return parts;
  const [part] = parts;
  const corner = part.draw === moss || part.draw === ripple ? ALONG_THE_BOTTOM[part.corner] : OPPOSITE[part.corner];
  return [part, { ...part, corner, b: Math.round(part.b * 0.5), a: Math.round(part.a * 0.42), seed: part.seed + 40 }];
};

/** Per drawing the ornaments of its three versions; the ids are SMALL_FRAMES in src/lib/appearance.ts */
const DRAWINGS = {
  vines: [
    [ornament(vine, 'tl', 62, 170, 4), ornament(vine, 'br', 34, 74, 9)],
    [ornament(vine, 'tr', 88, 104, 12), ornament(vine, 'bl', 22, 60, 17)],
    [ornament(vine, 'bl', 70, 150, 23), ornament(vine, 'tr', 26, 50, 31)],
  ],
  moss: [
    [ornament(moss, 'bl', 44, 190, 3), ornament(moss, 'br', 18, 58, 8)],
    [ornament(moss, 'br', 52, 150, 14)],
    [ornament(moss, 'bl', 30, 120, 21), ornament(moss, 'br', 40, 84, 27)],
  ],
  twigs: [
    [ornament(twig, 'tl', 54, 180, 5, 9)],
    [ornament(twig, 'br', 84, 120, 11, 9), ornament(twig, 'tl', 20, 40, 13, 9)],
    [ornament(twig, 'tr', 60, 140, 18, 9)],
  ],
  cracks: [
    [ornament(crack, 'tl', 70, 200, 6), ornament(crack, 'br', 20, 50, 2)],
    [ornament(crack, 'br', 90, 150, 13)],
    [ornament(crack, 'tr', 54, 160, 19), ornament(crack, 'bl', 30, 40, 22)],
  ],
  gilding: [
    [ornament(gilding, 'tl', 84, 250, 7), ornament(gilding, 'br', 40, 90, 3)],
    [ornament(gilding, 'br', 110, 170, 15), ornament(gilding, 'tl', 26, 60, 16)],
    [ornament(gilding, 'tr', 70, 200, 20)],
  ],
  grain: [[ornament(grain, 'bl', 64, 130, 4)], [ornament(grain, 'tr', 70, 112, 10)], [ornament(grain, 'br', 58, 124, 25)]],
  frost: [[ornament(frost, 'tl', 74, 190, 5)], [ornament(frost, 'br', 88, 130, 12)], [ornament(frost, 'bl', 60, 160, 28)]],
  ripples: [[ornament(ripple, 'bl', 40, 230, 4)], [ornament(ripple, 'br', 30, 170, 9)], [ornament(ripple, 'bl', 24, 140, 16)]],
  constellation: [[ornament(constellation, 'tr', 70, 190, 3)], [ornament(constellation, 'tl', 90, 130, 10)], [ornament(constellation, 'br', 64, 160, 26)]],
  shards: [
    [ornament(shards, 'tl', 64, 150, 6), ornament(shards, 'br', 12, 30, 2)],
    [ornament(shards, 'br', 80, 110, 11)],
    [ornament(shards, 'tr', 50, 130, 24)],
  ],
  marble: [
    [ornament(marble, 'tl', 80, 230, 4), ornament(marble, 'br', 24, 70, 8)],
    [ornament(marble, 'br', 100, 160, 14)],
    [ornament(marble, 'tr', 60, 180, 21), ornament(marble, 'bl', 26, 60, 33)],
  ],
  splinters: [[ornament(splinters, 'tl', 60, 210, 5)], [ornament(splinters, 'br', 84, 140, 12)], [ornament(splinters, 'tr', 56, 170, 29)]],
  compass: [[ornament(compass, 'tl', 60, 150, 5)], [ornament(compass, 'br', 70, 110, 12)], [ornament(compass, 'tr', 50, 130, 20)]],
};

/** Mirrors a drawing from the top left into its corner */
const MIRROR = {
  tl: () => '',
  tr: (w) => `translate(${w} 0) scale(-1 1)`,
  bl: (_w, h) => `translate(0 ${h}) scale(1 -1)`,
  br: (w, h) => `translate(${w} ${h}) scale(-1 -1)`,
};

/**
 * Every drawing as SVG pictures: id, version (1 to 3) and the parts of its two
 * layers with corner and size
 */
export function smallFrames() {
  return Object.entries(DRAWINGS).map(([id, versions]) => ({
    id,
    versions: versions.map((parts) => {
      const layers = { gold: [], accent: [] };
      for (const { draw, corner, b, a, seed, options } of withSmallOne(parts)) {
        const drawing = draw(rng(seed), b, a, ...options);
        const { w, h } = sizeOf(b, a);
        for (const layer of ['gold', 'accent']) {
          if (drawing[layer])
            layers[layer].push({
              corner,
              w,
              h,
              svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g transform="${MIRROR[corner](w, h)}">${drawing[layer]}</g></svg>`,
            });
        }
      }
      return layers;
    }),
  }));
}

/** For the large frames (large.mjs) */
export { vine, moss, twig, crack, gilding, grain, frost, ripple, constellation, shards, marble, splinters, compass, rng, sizeOf, MIRROR };
