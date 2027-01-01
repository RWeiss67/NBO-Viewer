import type { Calc, E2, Surface } from '../api';
import { deco } from '../deco';
import { drawRadius } from '../render/elements';
import { add, cross, dot, len, mmul, mul, norm, sub, type M4, type V3 } from '../render/math';
import type { Renderer } from '../render/renderer';
import { atomColor, chargeColor, hiddenH, mix } from '../scene';
import { layerColors, look, lookOf, tagOf, type Doc, type Fig, type Region } from '../state';
import { contour, path, raster, sample, split, type Field } from './raster';

export const PRESETS: { id: string; name: string; hint: string; f: Partial<Fig> }[] = [
  { id: 'default', name: 'Classic 2D', hint: 'Vector drawing: shaded balls, outlined bonds, smooth lobes. Every line can be edited in Illustrator or Inkscape', f: { surface: 'smooth', atom: 'gradient', atomSize: 1, bond: 'outlined', bondWidth: 1, bondColor: null, outline: 1.4, ink: '#1b2430', opacity: .82, fog: 0, halo: true } },
  { id: 'flat', name: 'Flat 2D', hint: 'Vector drawing: plain colours, no shading', f: { surface: 'flat', atom: 'flat', atomSize: .95, bond: 'solid', bondWidth: .8, bondColor: '#4a5563', outline: 1.4, ink: '#1b2430', opacity: .62, fog: 0, halo: true } },
  { id: 'ink', name: 'Ink 2D', hint: 'Vector drawing in black and white, signs on the lobes', f: { surface: 'lines', atom: 'ring', atomSize: .85, bond: 'solid', bondWidth: .45, bondColor: '#17202b', outline: 1.5, ink: '#17202b', opacity: .95, fog: 0, halo: true, phases: true, contours: 8 } },
];
export interface Arrow { e: E2; from: V3; to: V3; color: string; width: number; label?: string; on?: boolean }
export interface Input { calc: Calc; doc: Doc; r: Renderer; W: number; H: number; surf: Record<string, Surface>; regions: Map<number, Region>; fast?: boolean; arrows?: Arrow[]; noOrb?: boolean; edit?: boolean; /** only what is written over the 3D scene */ over?: boolean }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)), f1 = (v: number) => (Math.round(v * 10) / 10).toString(), f2 = (v: number) => (Math.round(v * 100) / 100).toString();
export const size = (f: Fig): [number, number] => { const [a, b] = f.ratio.split(':').map(Number); return [f.w, Math.round(f.w * b / a)]; };

export function project(r: Renderer, W: number, H: number) {
  const { V, P } = r.matrices([0, 0], W, H), M = mmul(P, V); const v = (m: M4, p: V3) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]];
  const at = (p: V3): V3 => { const c = v(M, p), q = v(V, p); return [(c[0] / c[3] * .5 + .5) * W, (.5 - c[1] / c[3] * .5) * H, q[2]]; }; const u: V3 = [V[0], V[4], V[8]]; const scale = (p: V3) => { const a = at(p), b = at(add(p, mul(u, .1))); return Math.hypot(a[0] - b[0], a[1] - b[1]) * 10; };
  return { at, scale, nor: (n: V3): V3 => [V[0] * n[0] + V[4] * n[1] + V[8] * n[2], V[1] * n[0] + V[5] * n[1] + V[9] * n[2], V[2] * n[0] + V[6] * n[1] + V[10] * n[2]] };
}
export function drawFigure(I: Input): string {
  const { calc, doc, W, H } = I, F = doc.fig, pr = project(I.r, W, H), bg = I.over ? look.value.bg : F.bg ?? '#ffffff', L = calc.links, A = calc.atoms, carbon = '#8d9298', defs: string[] = [], grads = new Map<string, string>(); const P = A.map(a => pr.at(a.pos)), PX = A.map(a => pr.scale(a.pos));
  const zs = P.map(p => p[2]), z0 = Math.min(...zs), z1 = Math.max(...zs), fog = (c: string, z: number) => (F.fog > 0 && z1 > z0 ? mix(c, bg, F.fog * .85 * Math.min(1, Math.max(0, (z1 - z) / (z1 - z0)))) : c);
  const M = doc.style.mol, st = A.map((_, i) => I.regions.get(i)?.style ?? (['wire', 'none'].includes(M.style) ? (M.style as 'wire' | 'none') : null)), hide = A.map((_, i) => st[i] === 'none' || hiddenH(doc, A, L, i));
  const col = A.map((a, i) => { const r = I.regions.get(i), m = M; let c = atomColor(doc, a.symbol); if (c === 'C') c = carbon; if (m.byCharge && a.npa !== undefined) c = chargeColor(a.npa); if (r?.color) c = r.color; if (r?.fade) c = mix(c, bg, .74); return c; }), inkOf = (i: number) => (I.regions.get(i)?.fade ? mix(F.ink, bg, .7) : F.ink);
  const bw = .115 * F.bondWidth * M.bond, az = F.atomSize * M.atom, rad = A.map((a, i) => { const s = st[i]; if (s === 'stick') return bw * 1.02; if (s === 'wire') return bw * .3; if (!s && F.atom === 'none') return bw * 1.0; if (!s && F.atom === 'letter') return 0; return drawRadius(a.symbol) * .25 * az; });
  // lobes
  interface Lb { F: Field; color: string; sign: number; op: number; layer: string }
  const lobes: Lb[] = []; const lt = norm([-.45, -.62, .64]) as V3, res = I.over ? 5 : I.fast ? 3 : W > 1400 ? 2 : 1.5;
  if (!I.noOrb && (!I.over || F.phases)) for (const y of doc.layers) {
    const s = I.surf[y.id]; if (!s || y.hidden) continue; const [cp, cn] = layerColors(y, lookOf(y.look ?? doc.style.look) ? { ...lookOf(y.look ?? doc.style.look)!, ...doc.style.over } : undefined); const ink = F.preset === 'ink';
    for (const [g, m, c] of [[1, s.pos, cp], [-1, s.neg, cn]] as const) {
      const n = m.pos.length / 3; if (!n) continue; const o = { x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n), wx: new Float32Array(n), wy: new Float32Array(n), wz: new Float32Array(n), idx: m.idx };
      let c0: V3 = [0, 0, 0]; for (let i = 0; i < n; i++) c0 = [c0[0] + m.pos[3 * i] / n, c0[1] + m.pos[3 * i + 1] / n, c0[2] + m.pos[3 * i + 2] / n]; const at = nearest(A, c0), ax = norm(sub(c0, at)), e1 = norm(cross(Math.abs(ax[1]) < .8 ? [0, 1, 0] : [1, 0, 0], ax)), e2 = cross(ax, e1);
      for (let i = 0; i < n; i++) { const p: V3 = [m.pos[3 * i], m.pos[3 * i + 1], m.pos[3 * i + 2]], q = pr.at(p), k = pr.nor([m.nor[3 * i], m.nor[3 * i + 1], m.nor[3 * i + 2]]), d = sub(p, at); o.x[i] = q[0]; o.y[i] = q[1]; o.z[i] = q[2]; o.nx[i] = k[0]; o.ny[i] = -k[1]; o.nz[i] = k[2]; o.wx[i] = dot(d, ax); o.wy[i] = dot(d, e1); o.wz[i] = dot(d, e2); }
      for (const part of split(m.idx, n)) { const q = raster({ ...o, idx: part }, res, lt); if (q) lobes.push({ F: q, color: ink ? ((y.flip ? -g : g) > 0 ? '#c9ced4' : '#ffffff') : c, sign: y.flip ? -g : g, op: y.opacity ?? F.opacity, layer: y.id }); }
    }
  }
  // back to front; overlapping lobes are compared where they overlap
  const before = (a: Field, b: Field) => { let s = 0, n = 0; for (let j = 0; j < a.h; j += 3) for (let i = 0; i < a.w; i += 3) { const k = j * a.w + i; if (a.mask[k] < .5) continue; const z = sample(b, b.z, a.x0 + i * a.s, a.y0 + j * a.s); if (z !== null) { s += a.z[k] - z; n++; } } return n > 2 ? s / n : a.zm - b.zm; };
  const ord: Lb[] = []; for (const l of [...lobes].sort((a, b) => a.F.zm - b.F.zm)) { let k = ord.length; while (k > 0 && before(l.F, ord[k - 1].F) < 0) k--; ord.splice(k, 0, l); }
  const slot = (x: number, y: number, z: number) => { let k = 0; ord.forEach((l, j) => { const q = sample(l.F, l.F.z, x, y); if (q !== null && z > q) k = j + 1; else if (q === null && z > l.F.zm + 1.2) k = Math.max(k, 0); }); return k; };
  const items: { s: number; z: number; t: string }[] = [], ow = F.outline;
  const ball = (c: string) => { const k = 'g' + c.slice(1); if (!grads.has(k)) { grads.set(k, k); defs.push(`<radialGradient id="${k}" cx=".5" cy=".5" r=".5" fx=".34" fy=".3"><stop offset="0" stop-color="${mix(c, '#ffffff', .72)}"/><stop offset=".32" stop-color="${mix(c, '#ffffff', .2)}"/><stop offset=".72" stop-color="${c}"/><stop offset="1" stop-color="${mix(c, '#101820', .42)}"/></radialGradient>`); } return `url(#${k})`; };
  if (!I.over) A.forEach((a, i) => {
    if (hide[i]) return; const s = st[i], r = rad[i] * PX[i], [x, y, z] = P[i], c = fog(col[i], z), ink = fog(inkOf(i), z), sl = slot(x, y, z + rad[i] * .7), id = I.edit ? ` data-a="${i}"` : ''; let t = '';
    const letter = !s && F.atom === 'letter';
    if (letter) { if (a.symbol !== 'C') { const fs = f1(PX[i] * .46 * az); t = `<text x="${f1(x)}" y="${f1(y)}" dy=".36em" font-size="${fs}" font-weight="600" text-anchor="middle" fill="${a.symbol === 'H' ? ink : mix(c, '#101820', .22)}" stroke="${bg}" stroke-width="${f1(PX[i] * .16)}" stroke-linejoin="round" paint-order="stroke"${id}>${a.symbol}</text>`; } }
    else if (s === 'stick' || s === 'wire' || (!s && F.atom === 'none')) { t = `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f2(r)}" fill="${c}"${id}/>`; items.push({ s: sl, z: z - .02, t: ow && s !== 'wire' ? `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f2(r + ow * .8)}" fill="${ink}"/>` : '' }); items.push({ s: sl, z: z + rad[i] * .3, t }); return; }
    else if (F.atom === 'ring') t = `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f2(r)}" fill="${a.symbol === 'C' ? ink : bg}" stroke="${ink}" stroke-width="${f2(ow || 1)}"${id}/>${a.symbol !== 'C' && a.symbol !== 'H' ? `<text x="${f1(x)}" y="${f1(y)}" dy=".36em" font-size="${f1(r * 1.05)}" font-weight="600" text-anchor="middle" fill="${ink}">${a.symbol}</text>` : ''}`;
    else t = `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f2(r)}" fill="${F.atom === 'gradient' ? ball(c) : c}"${ow ? ` stroke="${ink}" stroke-width="${f2(ow)}"` : ''}${id}/>`;
    if (t) items.push({ s: sl, z, t });
  });
  if (!I.over) for (const b of L) {
    if (hide[b.a] || hide[b.b] || (b.weak && !M.weak)) continue; const pa = A[b.a].pos, pb = A[b.b].pos, d = norm(sub(pb, pa)), D = len(sub(pb, pa)), w3 = (i: number) => (st[i] === 'wire' ? bw * .3 : bw); let side: V3 = [0, 0, 0]; const od = M.orders && !b.weak && (F.atom !== 'none' || st[b.a]) ? b.order : 1;
    if (od > 1) { let n: V3 = [0, 0, 0]; for (const q of L) if (!q.weak) for (const [x, y] of [[q.a, q.b], [q.b, q.a]]) if ((x === b.a && y !== b.b) || (x === b.b && y !== b.a)) { let c = cross(d, sub(A[y].pos, A[x].pos)); if (dot(c, n) < 0) c = mul(c, -1); n = add(n, c); } side = norm(cross(len(n) > 1e-3 ? n : Math.abs(d[2]) < .9 ? [0, 0, 1] : [1, 0, 0], d)); }
    const gapA = F.atom === 'letter' && !st[b.a] ? (A[b.a].symbol === 'C' ? 0 : .26 * az) : rad[b.a] > bw * 1.05 ? rad[b.a] * .82 : 0, gapB = F.atom === 'letter' && !st[b.b] ? (A[b.b].symbol === 'C' ? 0 : .26 * az) : rad[b.b] > bw * 1.05 ? rad[b.b] * .82 : 0; if (gapA + gapB > D) continue;
    if (b.weak) { const p = pr.at(add(pa, mul(d, gapA + .06))), q = pr.at(sub(pb, mul(d, gapB + .06))), m = P[b.a].map((v, k) => (v + P[b.b][k]) / 2); items.push({ s: slot(m[0], m[1], m[2]), z: m[2], t: `<path d="M${f1(p[0])} ${f1(p[1])}L${f1(q[0])} ${f1(q[1])}" fill="none" stroke="${fog(mix(F.ink, bg, .25), m[2])}" stroke-width="${f2(Math.max(1.4, bw * .5 * PX[b.a]))}" stroke-linecap="round" stroke-dasharray="${f1(.02 * PX[b.a])} ${f1(.15 * PX[b.a])}"/>` }); continue; }
    const skel = F.atom === 'letter', k = od === 1 || skel ? 1 : od === 2 ? .52 : .4, gap = od === 1 ? 0 : skel ? .085 : bw * (od === 2 ? .98 : 1.1); let inner = 1;
    if (skel && od === 2) { let q = 0; const mid = mul(add(pa, pb), .5); for (const l of L) if (!l.weak) for (const [x, y] of [[l.a, l.b], [l.b, l.a]]) if ((x === b.a && y !== b.b) || (x === b.b && y !== b.a)) q += dot(sub(A[y].pos, mid), side); inner = q < 0 ? -1 : 1; }
    if (F.halo) for (const c of L) { // a gap only where this bond really passes in front of another one
      if (c === b || c.weak || hide[c.a] || hide[c.b] || c.a === b.a || c.a === b.b || c.b === b.a || c.b === b.b) continue; const [x1, y1] = P[b.a], [x2, y2] = P[b.b], [x3, y3] = P[c.a], [x4, y4] = P[c.b], q = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3); if (Math.abs(q) < 1e-6) continue;
      const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / q, v = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / q; if (t < .08 || t > .92 || v < 0 || v > 1 || P[b.a][2] + t * (P[b.b][2] - P[b.a][2]) < P[c.a][2] + v * (P[c.b][2] - P[c.a][2])) continue;
      const l = Math.hypot(x2 - x1, y2 - y1), r = Math.min(.3, 1.5 * bw * PX[b.a] / l + .03), w = 2 * bw * PX[b.a] * (od > 1 ? 1.6 : 1) + 2 * ow + 5, m = (k: number) => f1(x1 + (x2 - x1) * k) + ' ' + f1(y1 + (y2 - y1) * k); items.push({ s: 0, z: Math.min(P[b.a][2], P[b.b][2]) - .04, t: `<path d="M${m(Math.max(.05, t - r))}L${m(Math.min(.95, t + r))}" stroke="${bg}" stroke-width="${f2(w)}"/>` }); }
    const dz = P[b.b][2] - P[b.a][2], steep = Math.abs(dz) / D > .82;
    for (let o = 0; o < od; o++) {
      const sk2 = skel && od === 2, off = sk2 ? mul(side, o * inner * .17) : mul(side, (o - (od - 1) / 2) * 2 * gap), M = ord.length ? 12 : 2, segs: { s: number; a: number; b: number }[] = [], sh = sk2 && o ? .11 : 0, t0 = Math.max(gapA / D, sh), t1 = 1 - Math.max(gapB / D, sh);
      for (let i = 0; i < M; i++) { const ta = t0 + (t1 - t0) * i / M, tb = t0 + (t1 - t0) * (i + 1) / M, m = pr.at(add(add(pa, mul(d, D * (ta + tb) / 2)), off)), s = slot(m[0], m[1], m[2]), l = segs[segs.length - 1]; if (l && l.s === s) l.b = tb; else segs.push({ s, a: ta, b: tb }); }
      for (const g of segs) for (const [ta, tb, i, j] of g.a < .5 - 1e-6 && g.b > .5 + 1e-6 ? [[g.a, .5, b.a, b.b], [.5, g.b, b.b, b.a]] : [[g.a, g.b, ...((g.a + g.b) / 2 < .5 ? [b.a, b.b] : [b.b, b.a])]]) {
        // each half lies just under its own atom, unless the bond comes steeply towards the viewer
        const p = pr.at(add(add(pa, mul(d, D * ta)), off)), q = pr.at(add(add(pa, mul(d, D * tb)), off)), zr = (p[2] + q[2]) / 2, z = P[i][2] + (steep && P[j][2] > P[i][2] ? .02 : -.02), w = 2 * w3(i) * k * (PX[b.a] + PX[b.b]) / 2, own = st[i] === 'stick' || F.bond === 'split' || F.bondColor === null, c = fog(own ? col[i] : I.regions.get(i)?.fade ? mix(F.bondColor!, bg, .74) : I.regions.get(i)?.color ?? F.bondColor!, zr), ink = fog(inkOf(i), zr);
        const e = q[0] - p[0], h = q[1] - p[1], ll = Math.hypot(e, h) || 1, ex = e / ll, ey = h / ll, l0 = Math.abs(ta - g.a) > 1e-6 ? .5 : 0, x1 = p[0] - ex * l0, y1 = p[1] - ey * l0, ln = `M${f1(x1)} ${f1(y1)}L${f1(q[0])} ${f1(q[1])}`, cap = skel || st[i] === 'stick' || F.atom === 'none' ? ' stroke-linecap="round"' : '';
        const outl = ow > 0 && (F.bond === 'outlined' || F.bond === 'split') && st[i] !== 'wire', v0 = tb === .5 ? .6 : 0; if (outl) items.push({ s: g.s, z: Math.min(P[i][2], P[j][2]) - .03, t: `<path d="M${f1(x1)} ${f1(y1)}L${f1(q[0] + ex * v0)} ${f1(q[1] + ey * v0)}" stroke="${ink}" stroke-width="${f2(w + 1.6 * ow)}"/>` });
        const nx = -ey, ny = ex, sg = nx * lt[0] + ny * lt[1] > 0 ? 1 : -1, sf = (o2: number, wd: number, cl: string) => `<path d="M${f1(x1 + nx * o2)} ${f1(y1 + ny * o2)}L${f1(q[0] + nx * o2)} ${f1(q[1] + ny * o2)}" stroke="${cl}" stroke-width="${f2(wd)}"/>`; let t = `<path d="${ln}" stroke="${c}" stroke-width="${f2(w)}"${cap}/>`;
        if (F.bond === 'gradient') t = `<path d="${ln}" stroke="${mix(c, '#101820', .25)}" stroke-width="${f2(w)}"${cap}/>` + sf(w * .06 * sg, w * .8, c) + sf(w * .14 * sg, w * .5, mix(c, '#ffffff', .22)) + sf(w * .19 * sg, w * .22, mix(c, '#ffffff', .6)); else if (F.bond === 'outlined' && w > 3) t += sf(w * .17 * sg, w * .3, mix(c, '#ffffff', .5));
        items.push({ s: g.s, z, t });
      }
    }
  }
  const body: string[] = []; // regions first
  for (const r of doc.regions) if (r.hull) { const h = hull(r.atoms.filter(i => !hide[i]).map(i => P[i]), .62 * PX[r.atoms[0] ?? 0]); if (h) body.push(`<path d="${h}" fill="${r.color ?? '#2454d6'}" fill-opacity=".1" stroke="${r.color ?? '#2454d6'}" stroke-opacity=".55" stroke-width="1.6" stroke-dasharray="7 5"/>`); }
  for (let s = 0; s <= ord.length; s++) {
    const g = items.filter(i => i.s === s && i.t).sort((a, b) => a.z - b.z); if (g.length) body.push(`<g fill="none">${g.map(i => i.t).join('')}</g>`); if (s < ord.length && !I.over) body.push(I.edit ? `<g data-l="${ord[s].layer}" style="cursor:pointer">${lobe(ord[s], s, F, defs, bg)}</g>` : lobe(ord[s], s, F, defs, bg));
  }
  if (I.arrows) body.push(arrows(I.arrows, pr, W, H));
  // text on top
  const lb = doc.style.label, fs = lb.size * W / 760, halo = `stroke="${bg}" stroke-width="${f1(fs * .28)}" stroke-linejoin="round" paint-order="stroke"`;
  if (F.phases) for (const l of ord) if (l.F.area > W * W * .0012) body.push(`<text x="${f1(l.F.cx)}" y="${f1(l.F.cy)}" dy=".34em" font-size="${f1(W * .034)}" font-weight="600" text-anchor="middle" fill="${F.ink}" ${halo.replace(bg, l.color)}>${l.sign > 0 ? '+' : '−'}</text>`);
  for (const m of doc.measures) { const p = m.map(i => A[i]?.pos); if (p.some(x => !x)) continue; body.push(`<polyline points="${m.map(i => f1(P[i][0]) + ',' + f1(P[i][1])).join(' ')}" fill="none" stroke="${F.ink}" stroke-width="1.6" stroke-dasharray="6 4"/>`); }
  A.forEach((a, i) => { const g = tagOf(lb, i, a.symbol); if (hide[i] || !(g.symbol || g.number || g.charge)) return; const t = [(g.symbol ? a.symbol : '') + (g.number ? i + 1 : ''), g.charge && a.npa !== undefined ? (a.npa > 0 ? '+' : '−') + Math.abs(a.npa).toFixed(2) : ''].filter(Boolean), [x, y] = P[i]; body.push(`<text font-size="${f1(fs)}" font-weight="600" text-anchor="middle" fill="${F.ink}" ${halo}>${t.map((q, j) => `<tspan x="${f1(x)}" y="${f1(y + fs * (.35 + (j - (t.length - 1) / 2) * 1.05))}">${esc(q)}</tspan>`).join('')}</text>`); });
  if (!I.arrows) body.push(deco({ W, H, d: doc }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, Helvetica, sans-serif">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${F.bg && !I.over ? `<rect width="${W}" height="${H}" fill="${F.bg}"/>` : ''}${body.join('\n')}</svg>`;
}
function nearest(A: { pos: V3 }[], c: V3): V3 { let b = A[0].pos, d = 1e9; for (const a of A) { const q = len(sub(a.pos, c)); if (q < d) { d = q; b = a.pos; } } return b; }
function lobe(l: { F: Field; color: string; op: number; sign: number }, n: number, F: Fig, defs: string[], bg: string): string {
  const q = l.F, P = (c: number[], t = .045, sm = true) => path(c, q.x0, q.y0, q.s, t, sm), out = contour(q.mask, q.w, q.h, .5).filter(c => c.length > 16).map(c => P(c)).join(''); if (!out) return ''; const dark = mix(l.color, '#101820', .45), ol = F.outline > 0 ? `<path d="${out}" fill="none" stroke="${dark}" stroke-width="${f2(F.outline)}" stroke-linejoin="round"/>` : ''; const id = `c${n}`, clip = () => defs.push(`<clipPath id="${id}"><path d="${out}" clip-rule="evenodd"/></clipPath>`);
  if (F.surface === 'outline') return `<path d="${out}" fill="none" stroke="${l.color}" stroke-width="${f2(Math.max(1.6, F.outline * 1.5))}"${l.sign < 0 ? ' stroke-dasharray="7 4.5"' : ''}/>`;
  if (F.surface === 'flat') return `<g><path fill-rule="evenodd" d="${out}" fill="${l.color}" fill-opacity="${f2(l.op)}"/>${ol}</g>`;
  if (F.surface === 'smooth' || F.surface === 'banded') { // stacked tones, from the darkest up
    clip(); const N = F.surface === 'banded' ? 4 : 14, lo = -.05, hi = .8; let t = `<path fill-rule="evenodd" d="${out}" fill="${mix(l.color, '#101820', .46)}"/>`; for (let i = 1; i <= N; i++) { const v = i / N, L = F.surface === 'banded' ? [0, .32, .58, .9, .975][i] : lo + (hi - lo) * Math.pow((i - .5) / N, .8), c = F.surface === 'smooth' ? mix(mix(l.color, '#101820', .46), mix(l.color, '#ffffff', .08), Math.min(1, v * 1.02)) : v < .62 ? mix(mix(l.color, '#101820', .46), l.color, v / .62) : mix(l.color, '#ffffff', Math.pow((v - .62) / .38, 1.6) * .62); const p = contour(q.lum, q.w, q.h, L), d = p.map(x => P(x, .16)).join(''); if (d) t += `<path d="${d}" fill="${c}" fill-rule="evenodd"/>`; }
    if (F.surface === 'smooth') { // the highlight is a gradient, fitted on the brightest area
      let w = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0; for (let j = 0; j < q.h; j++) for (let i = 0; i < q.w; i++) { const k = j * q.w + i, a = q.mask[k] > .5 ? Math.max(0, q.lum[k] - .78) : 0; if (a) { w += a; x += a * i; y += a * j; xx += a * i * i; yy += a * j * j; xy += a * i * j; } }
      if (w > 0) { x /= w; y /= w; xx = xx / w - x * x; yy = yy / w - y * y; xy = xy / w - x * y; const T = (xx + yy) / 2, D = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy), an = .5 * Math.atan2(2 * xy, xx - yy) * 180 / Math.PI, e1 = 3.1 * q.s * Math.sqrt(T + D), e2 = 3.1 * q.s * Math.sqrt(Math.max(.05, T - D)); defs.push(`<radialGradient id="h${n}"><stop offset="0" stop-color="#fff" stop-opacity=".68"/><stop offset=".22" stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`); t += `<ellipse rx="${f1(e1)}" ry="${f1(e2)}" transform="translate(${f1(q.x0 + q.s * x)} ${f1(q.y0 + q.s * y)}) rotate(${f1(an)})" fill="url(#h${n})"/>`; }
    }
    return `<g opacity="${f2(l.op)}"><g clip-path="url(#${id})">${t}</g>${ol}</g>`;
  }
  clip(); let t = ''; const lines = (f: Float32Array, k: number, a = .9) => { let mn = 1e9, mx = -1e9; for (let i = 0; i < f.length; i++) if (q.mask[i] > .5) { if (f[i] < mn) mn = f[i]; if (f[i] > mx) mx = f[i]; } for (let i = 0; i < k; i++) { const d = contour(f, q.w, q.h, mn + (mx - mn) * (i + .5) / k).filter(c => c.length > 10).map(c => P(c, .1)).join(''); if (d) t += `<path d="${d}" fill="none" stroke="${F.preset === 'ink' ? F.ink : l.color}" stroke-width="${f2(F.line)}" stroke-opacity="${a}"/>`; } };
  if (F.surface === 'lines') { t = `<path fill-rule="evenodd" d="${out}" fill="${l.color}" fill-opacity="${f2(F.preset === 'ink' ? l.op : l.op * .22)}"/>`; if (F.preset !== 'ink' || l.sign > 0) lines(q.z, F.contours); return `<g><g clip-path="url(#${id})">${t}</g>${F.preset === 'ink' ? `<path d="${out}" fill="none" stroke="${F.ink}" stroke-width="${f2(F.outline * 1.1)}"/>` : ol}</g>`; }
  if (F.surface === 'mesh') { t = `<path fill-rule="evenodd" d="${out}" fill="${l.color}" fill-opacity="${f2(l.op * .16)}"/>`; lines(q.u, F.contours + 2, .8); lines(q.v, F.contours + 2, .8); return `<g><g clip-path="url(#${id})">${t}</g>${ol}</g>`; }
  // halftone: dots grow where the surface turns away from the light
  const g = Math.max(5, 46 / Math.sqrt(F.contours + 1.5)); t = `<path fill-rule="evenodd" d="${out}" fill="${mix(l.color, bg, .82)}" fill-opacity="${f2(l.op)}"/><path fill="${l.color}" d="`; for (let j = 0, y = q.y0; y < q.y0 + q.h * q.s; y += g * .866, j++) for (let x = q.x0 + (j % 2) * g / 2; x < q.x0 + q.w * q.s; x += g) { const v = sample(q, q.lum, x, y); if (v === null) continue; const r = g * .56 * Math.sqrt(Math.max(.03, Math.min(1, 1.02 - v))); t += `M${f1(x - r)} ${f1(y)}a${f1(r)} ${f1(r)} 0 1 0 ${f1(2 * r)} 0a${f1(r)} ${f1(r)} 0 1 0 ${f1(-2 * r)} 0Z`; } return `<g><g clip-path="url(#${id})">${t}"/></g>${ol}</g>`;
}
function hull(p: V3[], pad: number): string | null {
  if (!p.length) return null; const q: [number, number][] = []; for (const [x, y] of p) for (let k = 0; k < 20; k++) q.push([x + pad * Math.cos(k * Math.PI / 10), y + pad * Math.sin(k * Math.PI / 10)]); q.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const c = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const half = (l: [number, number][]) => { const h: [number, number][] = []; for (const v of l) { while (h.length > 1 && c(h[h.length - 2], h[h.length - 1], v) <= 0) h.pop(); h.push(v); } h.pop(); return h; }; return 'M' + [...half(q), ...half([...q].reverse())].map(v => f1(v[0]) + ' ' + f1(v[1])).join('L') + 'Z';
}
function arrows(l: Arrow[], pr: ReturnType<typeof project>, W: number, H: number): string {
  const mine = l.map(a => [pr.at(a.from), pr.at(a.to)]), key = (i: number) => mine[i].map(q => Math.round(q[0]) + ',' + Math.round(q[1])).sort().join('|'), seen = new Map<string, number>(), twin = l.map((_, i) => { const k = key(i), n = seen.get(k) ?? 0; seen.set(k, n + 1); return n; });
  const cx = mine.reduce((t, m) => t + m[0][0] + m[1][0], 0) / (2 * l.length || 1), cy = mine.reduce((t, m) => t + m[0][1] + m[1][1], 0) / (2 * l.length || 1); void H;
  function geo(i: number) {
    const a = l[i], [p, q] = mine[i], near = mine.filter(m => Math.hypot(m[0][0] - p[0], m[0][1] - p[1]) < W * .2), gx = near.length > 1 ? near.reduce((t, m) => t + m[0][0] + m[1][0], 0) / (2 * near.length) : cx, gy = near.length > 1 ? near.reduce((t, m) => t + m[0][1] + m[1][1], 0) / (2 * near.length) : cy;
    const dx = q[0] - p[0], dy = q[1] - p[1], D = Math.hypot(dx, dy) || 1, nx = -dy / D, ny = dx / D, s = ((p[0] + q[0]) / 2 - gx) * nx + ((p[1] + q[1]) / 2 - gy) * ny >= 0 ? 1 : -1, b = Math.max(.34 * D, W * .03) * s * (1 + .95 * twin[i]), c: [number, number] = [(p[0] + q[0]) / 2 + nx * b, (p[1] + q[1]) / 2 + ny * b], w = a.width * W / 900, tl = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, ux = (q[0] - c[0]) / tl, uy = (q[1] - c[1]) / tl, h = w * 1.9 + 5 * W / 900;
    return { p, q, c, nx, ny, s, w, ux, uy, h, ex: q[0] - ux * h * .8, ey: q[1] - uy * h * .8, m: [(p[0] + 2 * c[0] + q[0]) / 4, (p[1] + 2 * c[1] + q[1]) / 4] };
  }
  const boxes: number[][] = [], place = (x: number, y: number, dx: number, dy: number, w: number, h: number): [number, number] | null => { for (const k of [0, 1.1, -1.1, 2.2]) { const X = x + dx * h * k, Y = y + dy * h * k, b = [X - w / 2, Y - h / 2, X + w / 2, Y + h / 2]; if (!boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) { boxes.push(b); return [X, Y]; } } return null; };
  const text = l.map((a, i) => { if (!a.label) return ''; const g = geo(i), fs = 13 * W / 760, q = place(g.m[0] + g.nx * 9 * g.s, g.m[1] + g.ny * 9 * g.s, g.nx * g.s, g.ny * g.s, a.label.length * fs * .58, fs * 1.02); return q ? `<text x="${f1(q[0])}" y="${f1(q[1])}" dy=".35em" font-size="${f1(fs)}" font-weight="600" text-anchor="middle" fill="${mix(a.color, '#101820', .3)}" stroke="#fff" stroke-width="${f1(fs * .3)}" stroke-linejoin="round" paint-order="stroke">${a.label}</text>` : ''; }).join('');
  return `<g fill="none">` + l.map((a, i) => [a, i] as const).reverse().map(([a, i]) => {
    const { p, q, c, ux, uy, w, h, ex, ey } = geo(i), line = `M${f1(p[0])} ${f1(p[1])}Q${f1(c[0])} ${f1(c[1])} ${f1(ex)} ${f1(ey)}`;
    return `<g data-e="${a.e.d}-${a.e.a}${a.e.spin ? '-' + a.e.spin : ''}" style="cursor:pointer"><path d="${line}" stroke="#ffffff" stroke-width="${f2(w + 4 * W / 900)}" stroke-linecap="round"/><path d="${line}" stroke="${a.color}" stroke-width="${f2(w)}" stroke-linecap="round"${a.on === false ? ' stroke-opacity=".35"' : ''}/><path d="M${f1(q[0])} ${f1(q[1])}L${f1(q[0] - ux * h - uy * h * .5)} ${f1(q[1] - uy * h + ux * h * .5)}L${f1(q[0] - ux * h * .72)} ${f1(q[1] - uy * h * .72)}L${f1(q[0] - ux * h + uy * h * .5)} ${f1(q[1] - uy * h - ux * h * .5)}Z" fill="${a.color}" stroke="#fff" stroke-width="1"/></g>`; }).join('') + text + '</g>';
}
