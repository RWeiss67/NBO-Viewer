import { welds } from './molecule';
/** Bounding volume tree for the ray pass. No dependency, no GL. Original code. */
export interface Tree { /** 16 floats per node: lo0,code0, hi0,-, lo1,code1, hi1,- */ nodes: Float32Array; order: Uint32Array; box: Float32Array }
/** what one surface (or the molecule) gives to the ray pass; prim and attr: 12 floats per primitive (3 texels) */
export interface Part { tree: Tree; prim: Float32Array; attr: Float32Array; n: number; /** typical edge of the triangles */ edge: number }
export const LEAF = 4, DEPTH = 26; // two levels at least remain for the tree of trees; the stack of the shader holds 32

/** code of a child: >= 0 inner node, < 0 leaf: -(8 * first + count) */
const leafCode = (first: number, count: number) => -(8 * first + count);

/** binned surface-area heuristic. bb: 6 floats per primitive (lo, hi) */
export function buildTree(bb: Float32Array, n: number, leaf = LEAF, maxDepth = DEPTH, /** what a step down costs, in tests of a primitive */ step = 1.2): Tree {
  const B = 16, order = new Uint32Array(n), cen = new Float32Array(3 * n), out: number[] = [], box = new Float32Array([1e30, 1e30, 1e30, -1e30, -1e30, -1e30]);
  for (let i = 0; i < n; i++) { order[i] = i; for (let k = 0; k < 3; k++) { const a = bb[6 * i + k], b = bb[6 * i + 3 + k]; cen[3 * i + k] = (a + b) * .5; if (a < box[k]) box[k] = a; if (b > box[3 + k]) box[3 + k] = b; } }
  const cnt = new Int32Array(B), bbx = new Float32Array(6 * B), acc = new Float32Array(6), rA = new Float32Array(B);
  const area = (b: Float32Array, o: number) => { const x = b[o + 3] - b[o], y = b[o + 4] - b[o + 1], z = b[o + 5] - b[o + 2]; return x < 0 ? 0 : x * y + y * z + z * x; };
  const clear = (b: Float32Array, o: number) => { b[o] = b[o + 1] = b[o + 2] = 1e30; b[o + 3] = b[o + 4] = b[o + 5] = -1e30; };
  const grow = (b: Float32Array, o: number, s: Float32Array, q: number) => { for (let k = 0; k < 3; k++) { if (s[q + k] < b[o + k]) b[o + k] = s[q + k]; if (s[q + 3 + k] > b[o + 3 + k]) b[o + 3 + k] = s[q + 3 + k]; } };
  /** number of primitives sent left, 0: make a leaf */
  const cut = (first: number, count: number, depth: number, whole: Float32Array): number => {
    const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]; for (let i = first; i < first + count; i++) for (let k = 0; k < 3; k++) { const c = cen[3 * order[i] + k]; if (c < lo[k]) lo[k] = c; if (c > hi[k]) hi[k] = c; }
    let ax = 0; for (let k = 1; k < 3; k++) if (hi[k] - lo[k] > hi[ax] - lo[ax]) ax = k;
    const half = () => { const s = Array.from(order.subarray(first, first + count)).sort((a, b) => cen[3 * a + ax] - cen[3 * b + ax]); order.set(s, first); return count >> 1; };
    if (depth + Math.ceil(Math.log2(count / leaf)) >= maxDepth - 1 || hi[ax] - lo[ax] < 1e-7) return count > leaf ? half() : 0; // the depth is a promise made to the shader
    let best = 1e30, bAx = -1, bAt = 0;
    for (let k = 0; k < 3; k++) {
      const w = hi[k] - lo[k]; if (w < 1e-7 || (count > 64 && k !== ax)) continue; const f = B * .9999 / w; cnt.fill(0); for (let b = 0; b < B; b++) clear(bbx, 6 * b);
      for (let i = first; i < first + count; i++) { const p = order[i], b = ((cen[3 * p + k] - lo[k]) * f) | 0; cnt[b]++; grow(bbx, 6 * b, bb, 6 * p); }
      clear(acc, 0); let c = 0; for (let b = B - 1; b > 0; b--) { grow(acc, 0, bbx, 6 * b); c += cnt[b]; rA[b] = c * area(acc, 0); }
      clear(acc, 0); c = 0; for (let b = 0; b < B - 1; b++) { grow(acc, 0, bbx, 6 * b); c += cnt[b]; const s = c * area(acc, 0) + rA[b + 1]; if (c && c < count && s < best) { best = s; bAx = k; bAt = b; } }
    }
    if (bAx < 0) return count > leaf ? half() : 0;
    if (count <= leaf && step * area(whole, 0) + best >= count * area(whole, 0)) return 0; 
    const f = B * .9999 / (hi[bAx] - lo[bAx]); let i = first, j = first + count - 1;
    while (i <= j) { if ((((cen[3 * order[i] + bAx] - lo[bAx]) * f) | 0) <= bAt) i++; else { const t = order[i]; order[i] = order[j]; order[j--] = t; } }
    return i - first;
  };
  const bounds = (first: number, count: number) => { const b = new Float32Array(6); clear(b, 0); for (let i = first; i < first + count; i++) grow(b, 0, bb, 6 * order[i]); return b; };
  const put = (o: number, b: Float32Array, code: number) => { out[o] = b[0]; out[o + 1] = b[1]; out[o + 2] = b[2]; out[o + 3] = code; out[o + 4] = b[3]; out[o + 5] = b[4]; out[o + 6] = b[5]; out[o + 7] = 0; };
  const inner = (first: number, count: number, left: number, depth: number): number => {
    const me = out.length; for (let k = 0; k < 16; k++) out.push(0);
    for (const [s, f, c] of [[0, first, left], [8, first + left, count - left]]) { const b = bounds(f, c), l = c > 1 ? cut(f, c, depth + 1, b) : 0; put(me + s, b, l ? inner(f, c, l, depth + 1) : leafCode(f, c)); }
    return me / 16;
  };
  const l = n > 1 ? cut(0, n, 0, box) || (n > leaf ? n >> 1 : 0) : 0;
  if (l) inner(0, n, l, 0); else { const none = new Float32Array(6).fill(1e15); /* a point nobody reaches */ put(0, n ? box : none, n ? leafCode(0, n) : 0); put(8, none, 0); }
  return { nodes: new Float32Array(out), order, box };
}

/** three bytes in one float: exact, and never a NaN */
export const pack = (r: number, g: number, b: number) => { const q = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255); return q(r) * 65536 + q(g) * 256 + q(b); };

/** triangles. Texels: v0,tag · e1 · e2 — attributes: normal and colour (or -1) of each corner. tag 0; the material is added in merge() */
export function meshPart(pos: Float32Array, nor: Float32Array, idx: Uint32Array, col?: Float32Array): Part {
  const n = idx.length / 3, bb = new Float32Array(6 * n); let e2 = 0;
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const a = pos[3 * idx[3 * t] + k], b = pos[3 * idx[3 * t + 1] + k], c = pos[3 * idx[3 * t + 2] + k]; bb[6 * t + k] = Math.min(a, b, c); bb[6 * t + 3 + k] = Math.max(a, b, c); e2 += (b - a) ** 2 + (c - b) ** 2 + (a - c) ** 2; }
  const tree = buildTree(bb, n), prim = new Float32Array(12 * n), attr = new Float32Array(12 * n);
  for (let i = 0; i < n; i++) {
    const t = tree.order[i], v = [idx[3 * t], idx[3 * t + 1], idx[3 * t + 2]];
    for (let k = 0; k < 3; k++) { const a = pos[3 * v[0] + k]; prim[12 * i + k] = a; prim[12 * i + 4 + k] = pos[3 * v[1] + k] - a; prim[12 * i + 8 + k] = pos[3 * v[2] + k] - a; for (let c = 0; c < 3; c++) attr[12 * i + 4 * c + k] = nor[3 * v[c] + k]; }
    for (let c = 0; c < 3; c++) attr[12 * i + 4 * c + 3] = col && col[4 * v[c] + 3] >= .5 ? pack(col[4 * v[c]], col[4 * v[c] + 1], col[4 * v[c] + 2]) : -1;
  }
  return { tree, prim, attr, n, edge: Math.sqrt(e2 / Math.max(1, 3 * n)) };
}
/** the molecule, from the very instance data the raster draws (12 floats each, see Renderer.buildMolecule) */
export function moleculePart(s: ArrayLike<number>, b: ArrayLike<number>, /** material of the rods, next to that of the balls */ rod = 1): Part {
  const P: number[] = [], bb: number[] = [], W = rod ? welds(s, b) : [], A: number[] = new Array(s.length).fill(0), none = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < s.length; i += 12) { const r = s[i + 3]; P.push(s[i], s[i + 1], s[i + 2], 1, r, 0, 0, 0, 0, 0, 0, pack(s[i + 8], s[i + 9], s[i + 10])); bb.push(s[i] - r, s[i + 1] - r, s[i + 2] - r, s[i] + r, s[i + 1] + r, s[i + 2] + r); }
  for (let i = 0; i < b.length; i += 12) { // a waisted bond is a chain of cones
    const k = b[i + 7], m = k > 1e-4 ? 6 : 1, at = (t: number) => [0, 1, 2].map(q => b[i + q] + (b[i + 4 + q] - b[i + q]) * t), R = (t: number) => b[i + 3] * (1 - k * t * (2 - t)), whole = Math.hypot(b[i + 4] - b[i], b[i + 5] - b[i + 1], b[i + 6] - b[i + 2]) || 1, slope = (t: number) => -2 * k * (1 - t) * b[i + 3] / whole;
    for (let j = 0; j < m; j++) { const p = at(j / m), q = at((j + 1) / m), r0 = R(j / m), r1 = R((j + 1) / m), d = q.map((v, c) => v - p[c]), L = Math.hypot(...d) || 1;
      P.push(...p, 2 + 4 * rod, ...q, r0, r1, slope(j / m), slope((j + 1) / m), pack(b[i + 8], b[i + 9], b[i + 10])); A.push(...(W[i / 12] ? [...W[i / 12], 0, 0, 0, 0] : none)); const e = d.map(v => Math.sqrt(Math.max(0, 1 - (v / L) ** 2))); bb.push(...[0, 1, 2].map(c => Math.min(p[c] - r0 * e[c], q[c] - r1 * e[c])), ...[0, 1, 2].map(c => Math.max(p[c] + r0 * e[c], q[c] + r1 * e[c]))); }
  }
  if (rod) for (let i = 0; i + 12 < b.length; i += 24) { // two halves of unlike width: the thick one ends in a cone, not in an open tube
    const r = [0, 12].map(o => b[i + o + 3] * (1 - b[i + o + 7])), o = r[0] > r[1] ? 0 : 12, d = Math.abs(r[0] - r[1]); if (d < .02 * Math.max(...r) || [4, 5, 6].some(q => Math.abs(b[i + q] - b[i + 12 + q]) > 1e-5)) continue;
    const p = [0, 1, 2].map(q => b[i + 4 + q]), a = [0, 1, 2].map(q => b[i + 4 + q] - b[i + o + q]), L = Math.hypot(...a) || 1, h = .7 * d, q = p.map((v, c) => v + a[c] / L * h), R = Math.max(...r), S = Math.min(...r) * .98; P.push(...p, 2 + 4 * rod, ...q, R, S, (S - R) / h, (S - R) / h, pack(b[i + o + 8], b[i + o + 9], b[i + o + 10])); A.push(...none); bb.push(...[0, 1, 2].map(c => Math.min(p[c], q[c]) - R), ...[0, 1, 2].map(c => Math.max(p[c], q[c]) + R));
  }
  const n = P.length / 12, tree = buildTree(new Float32Array(bb), n, 2), prim = new Float32Array(12 * n), attr = new Float32Array(12 * n); for (let i = 0; i < n; i++) for (let k = 0; k < 12; k++) { prim[12 * i + k] = P[12 * tree.order[i] + k]; attr[12 * i + k] = A[12 * tree.order[i] + k]; }
  return { tree, prim, attr, n, edge: 0 };
}
/** one tree over the trees: everything lives in the same space, so the roots are simply linked. the molecule comes first (materials 0 and 1), then the surfaces (2, 3...) */
export function merge(parts: Part[]): { nodes: Float32Array; prim: Float32Array; attr: Float32Array; n: number } {
  const use = parts.map((p, m) => ({ p, m })).filter(x => x.p.n), n = use.reduce((a, x) => a + x.p.n, 0), bb = new Float32Array(6 * use.length); use.forEach((x, i) => bb.set(x.p.tree.box, 6 * i));
  const top = buildTree(bb, use.length, 1, 5), size = top.nodes.length + use.reduce((a, x) => a + x.p.tree.nodes.length, 0), nodes = new Float32Array(size), prim = new Float32Array(12 * n), attr = new Float32Array(12 * n), root: number[] = [];
  let o = top.nodes.length, q = 0;
  for (const { p, m } of use) {
    root.push(o / 16); const s = p.tree.nodes; for (let i = 0; i < s.length; i += 8) { for (let k = 0; k < 8; k++) nodes[o + i + k] = s[i + k]; const c = s[i + 3]; nodes[o + i + 3] = c < 0 ? c - 8 * q : c + o / 16; } o += s.length;
    prim.set(p.prim, 12 * q); attr.set(p.attr, 12 * q); for (let i = 0; i < p.n; i++) prim[12 * (q + i) + 3] += m ? 4 * (m + 1) : 0; q += p.n;
  }
  nodes.set(top.nodes, 0); for (let i = 0; i < top.nodes.length; i += 8) { const c = top.nodes[i + 3]; if (c < 0) nodes[i + 3] = root[top.order[(-c) >> 3]]; }
  return { nodes, prim, attr, n };
}
