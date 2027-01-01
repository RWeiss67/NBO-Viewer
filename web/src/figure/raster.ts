/** Turns projected lobes into smooth vector outlines and shades. */
export interface Lobe { x: Float32Array; y: Float32Array; z: Float32Array; nx: Float32Array; ny: Float32Array; nz: Float32Array; idx: Uint32Array; wx: Float32Array; wy: Float32Array; wz: Float32Array }
export interface Field { x0: number; y0: number; s: number; w: number; h: number; mask: Float32Array; z: Float32Array; lum: Float32Array; u: Float32Array; v: Float32Array; zm: number; area: number; cx: number; cy: number }

/** connected pieces of a mesh; cached on the index array */
const pieces = new WeakMap<Uint32Array, Uint32Array[]>();
export function split(idx: Uint32Array, nv: number): Uint32Array[] {
  const c = pieces.get(idx); if (c) return c; const p = new Int32Array(nv).map((_, i) => i); const f = (i: number) => { while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; };
  for (let t = 0; t < idx.length; t += 3) { const a = f(idx[t]); p[f(idx[t + 1])] = a; p[f(idx[t + 2])] = a; }
  const m = new Map<number, number[]>(); for (let t = 0; t < idx.length; t += 3) { const r = f(idx[t]); let l = m.get(r); if (!l) m.set(r, l = []); l.push(idx[t], idx[t + 1], idx[t + 2]); }
  const big = Math.max(...[...m.values()].map(l => l.length), 1), out = [...m.values()].filter(l => l.length > big * .004 && l.length > 60).map(l => new Uint32Array(l)); pieces.set(idx, out); return out;
}
/** front surface of one lobe on a pixel grid of step s */
export function raster(L: Lobe, s: number, light: [number, number, number]): Field | null {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const i of L.idx) { const x = L.x[i], y = L.y[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (!(x1 - x0 > 2)) return null;
  x0 -= 5 * s; y0 -= 5 * s; const w = Math.min(1600, Math.ceil((x1 - x0) / s) + 6), h = Math.min(1600, Math.ceil((y1 - y0) / s) + 6), n = w * h, z = new Float32Array(n).fill(-1e9), lum = new Float32Array(n).fill(-1), u = new Float32Array(n), v = new Float32Array(n), m = new Float32Array(n);
  for (let t = 0; t < L.idx.length; t += 3) {
    const a = L.idx[t], b = L.idx[t + 1], c = L.idx[t + 2], ax = (L.x[a] - x0) / s, ay = (L.y[a] - y0) / s, bx = (L.x[b] - x0) / s, by = (L.y[b] - y0) / s, cx = (L.x[c] - x0) / s, cy = (L.y[c] - y0) / s, D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(D) < 1e-9) continue;
    const X0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), X1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx))), Y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), Y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const q = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / D, r = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / D, p = 1 - q - r; if (p < -1e-4 || q < -1e-4 || r < -1e-4) continue; const zz = p * L.z[a] + q * L.z[b] + r * L.z[c], i = y * w + x; if (zz <= z[i]) continue;
      z[i] = zz; m[i] = 1; const nx = p * L.nx[a] + q * L.nx[b] + r * L.nx[c], ny = p * L.ny[a] + q * L.ny[b] + r * L.ny[c], nz = p * L.nz[a] + q * L.nz[b] + r * L.nz[c], l = Math.hypot(nx, ny, nz) || 1; lum[i] = (nx * light[0] + ny * light[1] + nz * light[2]) / l * .75 + nz / l * .25;
      u[i] = p * L.wx[a] + q * L.wx[b] + r * L.wx[c]; v[i] = p * L.wy[a] + q * L.wy[b] + r * L.wy[c];
    }
  }
  let k = 0, zm = 0, mx = 0, my = 0; for (let i = 0; i < n; i++) if (m[i]) { k++; zm += z[i]; mx += i % w; my += Math.floor(i / w); } if (k < 12) return null;
  for (const f of [lum, u, v, z]) spread(f, m, w, h, 7); return { x0, y0, s, w, h, mask: blur(blur(m, w, h), w, h), z, lum: blur(lum, w, h), u: blur(u, w, h), v: blur(v, w, h), zm: zm / k, area: k * s * s, cx: x0 + s * mx / k, cy: y0 + s * my / k };
}
/** carries values a few pixels beyond the edge, so that contour lines reach it cleanly */
function spread(f: Float32Array, m: Float32Array, w: number, h: number, n: number) { let on = Uint8Array.from(m); for (let k = 0; k < n; k++) { const nx = on.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (on[i]) continue; let s = 0, c = 0; for (const o of [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]) if (on[i + o]) { s += f[i + o]; c++; } if (c) { f[i] = s / c; nx[i] = 1; } } on = nx; } }
export function blur(f: Float32Array, w: number, h: number) { const t = new Float32Array(f.length), o = new Float32Array(f.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; t[i] = .25 * f[y * w + Math.max(0, x - 1)] + .5 * f[i] + .25 * f[y * w + Math.min(w - 1, x + 1)]; } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = .25 * t[Math.max(0, y - 1) * w + x] + .5 * t[i] + .25 * t[Math.min(h - 1, y + 1) * w + x]; } return o; }

/** marching squares; returns polylines in grid units, closed when they come back to their start */
export function contour(f: ArrayLike<number>, w: number, h: number, L: number): number[][] {
  const next = new Map<number, number[]>(), pt = new Map<number, [number, number]>(); // edge ids: 2*i horizontal, 2*i+1 vertical
  const seg = (a: number, b: number) => { (next.get(a) ?? next.set(a, []).get(a)!).push(b); (next.get(b) ?? next.set(b, []).get(b)!).push(a); };
  const H = (x: number, y: number) => { const i = y * w + x, k = 2 * i; if (!pt.has(k)) { const a = f[i], b = f[i + 1]; pt.set(k, [x + (L - a) / (b - a), y]); } return k; }, V = (x: number, y: number) => { const i = y * w + x, k = 2 * i + 1; if (!pt.has(k)) { const a = f[i], b = f[i + w]; pt.set(k, [x, y + (L - a) / (b - a)]); } return k; };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x, a = f[i] > L, b = f[i + 1] > L, c = f[i + w + 1] > L, d = f[i + w] > L, k = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0); if (k === 0 || k === 15) continue; const mid = k === 5 || k === 10 ? (f[i] + f[i + 1] + f[i + w] + f[i + w + 1]) / 4 > L : false;
    switch (k) { case 1: case 14: seg(V(x, y), H(x, y + 1)); break; case 2: case 13: seg(H(x, y + 1), V(x + 1, y)); break; case 3: case 12: seg(V(x, y), V(x + 1, y)); break; case 4: case 11: seg(H(x, y), V(x + 1, y)); break; case 6: case 9: seg(H(x, y), H(x, y + 1)); break; case 7: case 8: seg(V(x, y), H(x, y)); break;
      case 5: if (mid) { seg(V(x, y), H(x, y)); seg(H(x, y + 1), V(x + 1, y)); } else { seg(V(x, y), H(x, y + 1)); seg(H(x, y), V(x + 1, y)); } break; case 10: if (mid) { seg(V(x, y), H(x, y + 1)); seg(H(x, y), V(x + 1, y)); } else { seg(V(x, y), H(x, y)); seg(H(x, y + 1), V(x + 1, y)); } break; }
  }
  const out: number[][] = [], seen = new Set<number>(); const walk = (s: number) => { const l: number[] = []; let c = s, p = -1; for (;;) { seen.add(c); l.push(...pt.get(c)!); const n = next.get(c)!.find(q => q !== p && !seen.has(q)); if (n === undefined) { if (next.get(c)!.includes(s) && l.length > 4) l.push(l[0], l[1]); return l; } p = c; c = n; } };
  for (const [k, n] of next) if (n.length === 1 && !seen.has(k)) out.push(walk(k)); for (const k of next.keys()) if (!seen.has(k)) out.push(walk(k)); return out;
}
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
/** simplifies then writes smooth cubic curves */
export function path(l: number[], x0: number, y0: number, s: number, tol = .12, smooth = true): string {
  const n = l.length / 2, closed = n > 3 && Math.abs(l[0] - l[2 * n - 2]) + Math.abs(l[1] - l[2 * n - 1]) < 1e-6, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st: [number, number][] = closed ? [[0, n >> 1], [n >> 1, n - 1]] : [[0, n - 1]]; if (closed) keep[n >> 1] = 1;
  while (st.length) { const [a, b] = st.pop()!; const ax = l[2 * a], ay = l[2 * a + 1], dx = l[2 * b] - ax, dy = l[2 * b + 1] - ay, D = Math.hypot(dx, dy) || 1e-9; let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = Math.abs((l[2 * i] - ax) * dy - (l[2 * i + 1] - ay) * dx) / D; if (d > m) { m = d; k = i; } } if (m > tol || (k >= 0 && b - a > 18)) { if (k < 0) k = (a + b) >> 1; keep[k] = 1; st.push([a, k], [k, b]); } }
  const p: [number, number][] = []; for (let i = 0; i < n; i++) if (keep[i]) p.push([x0 + s * l[2 * i], y0 + s * l[2 * i + 1]]); if (closed) p.pop(); const N = p.length; if (N < 2) return '';
  let d = `M${n1(p[0][0])} ${n1(p[0][1])}`; if (!smooth || N < 4) { for (let i = 1; i < N; i++) d += `L${n1(p[i][0])} ${n1(p[i][1])}`; return closed ? d + 'Z' : d; }
  const at = (i: number) => (closed ? p[(i + N) % N] : p[Math.max(0, Math.min(N - 1, i))]); for (let i = 0; i < (closed ? N : N - 1); i++) { const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2), q = Math.hypot(c[0] - b[0], c[1] - b[1]), t1 = Math.min(1, q / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1)) / 3, t2 = Math.min(1, q / (Math.hypot(e[0] - b[0], e[1] - b[1]) || 1)) / 3; d += `C${n1(b[0] + (c[0] - a[0]) * t1)} ${n1(b[1] + (c[1] - a[1]) * t1)} ${n1(c[0] - (e[0] - b[0]) * t2)} ${n1(c[1] - (e[1] - b[1]) * t2)} ${n1(c[0])} ${n1(c[1])}`; } return closed ? d + 'Z' : d;
}
export const sample = (F: Field, f: Float32Array, x: number, y: number): number | null => { const i = Math.round((x - F.x0) / F.s), j = Math.round((y - F.y0) / F.s); if (i < 0 || j < 0 || i >= F.w || j >= F.h || F.mask[j * F.w + i] < .5) return null; return f[j * F.w + i]; };
