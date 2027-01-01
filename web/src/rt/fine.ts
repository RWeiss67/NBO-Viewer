import type { V3 } from '../render/math';
import { buildTree, meshPart, pack, type Part } from './bvh';
/** Bodies made of fine things: the Mesh look (hairlines and a film on the smooth surface) and the Cloud look (small balls). Their primitives carry the flag FINE beside the usual tag. */
const FINE = 1024;
/** a direction in one float, exact to a thousandth: two steps of 12 bits on an octahedron */
const oct = (x: number, y: number, z: number) => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let a = x / s, b = y / s; if (z < 0) { const t = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1); b = (1 - Math.abs(a)) * (b >= 0 ? 1 : -1); a = t; } return Math.round((a * .5 + .5) * 4095) * 4096 + Math.round((b * .5 + .5) * 4095); };
/** one part out of two: a node above both */
function join(a: Part, b: Part): Part {
  if (!a.n) return b; if (!b.n) return a; const A = a.tree.nodes, B = b.tree.nodes, nodes = new Float32Array(16 + A.length + B.length), box = new Float32Array(6); for (let k = 0; k < 3; k++) { box[k] = Math.min(a.tree.box[k], b.tree.box[k]); box[3 + k] = Math.max(a.tree.box[3 + k], b.tree.box[3 + k]); }
  let o = 0; for (const [p, at, first] of [[a, 16, 0], [b, 16 + A.length, a.n]] as const) { nodes.set(p.tree.box.subarray(0, 3), o); nodes[o + 3] = at / 16; nodes.set(p.tree.box.subarray(3), o + 4); o += 8; const s = p.tree.nodes; nodes.set(s, at); for (let i = 3; i < s.length; i += 8) nodes[at + i] = s[i] < 0 ? s[i] - 8 * first : s[i] + at / 16; }
  const cat = (x: Float32Array, y: Float32Array) => { const r = new Float32Array(x.length + y.length); r.set(x); r.set(y, x.length); return r; };
  return { tree: { nodes, box, order: new Uint32Array(0) }, prim: cat(a.prim, b.prim), attr: cat(a.attr, b.attr), n: a.n + b.n, edge: a.edge };
}
/** Mesh: the edges of the very mesh of the raster look (unique, without the diagonals), and the film between them. Both follow the cubic patch that the normals define over each triangle (Vlachos 2001), cut in k steps: an edge is
 *  a curve, the outline shows no polygon, and lines and film coincide. fat: the largest radius a line may take (uLine, see FINE_GLSL) */
export function netPart(pos: Float32Array, nor: Float32Array, idx: Uint32Array, col: Float32Array | undefined, fat: number, k: number): Part {
  const nt = idx.length / 3, nv = pos.length / 3, m = (k + 1) * (k + 2) / 2, P = new Float32Array(3 * m * nt), N = new Float32Array(3 * m * nt), C = col ? new Float32Array(4 * m * nt) : undefined, I = new Uint32Array(3 * k * k * nt), v = [0, 0, 0], b = new Float64Array(30); let o = 0, q = 0;
  const row = (i: number) => i * (2 * k + 3 - i) / 2; // corners i, j of the small triangles: place in the list
  for (let t = 0; t < nt; t++) {
    for (let c = 0; c < 3; c++) v[c] = idx[3 * t + c]; const base = o;
    for (let c = 0; c < 3; c++) { const a = 3 * v[c], d = 3 * v[(c + 1) % 3]; let x = 0, y = 0; for (let e = 0; e < 3; e++) { const D = pos[d + e] - pos[a + e]; x += D * nor[a + e]; y -= D * nor[d + e]; } for (let e = 0; e < 3; e++) { b[3 * c + e] = pos[a + e]; b[9 + 6 * c + e] = (2 * pos[a + e] + pos[d + e] - x * nor[a + e]) / 3; b[12 + 6 * c + e] = (2 * pos[d + e] + pos[a + e] - y * nor[d + e]) / 3; } }
    for (let e = 0; e < 3; e++) { let E = 0; for (let c = 0; c < 6; c++) E += b[9 + 3 * c + e] / 6; b[27 + e] = 1.5 * E - (b[e] + b[3 + e] + b[6 + e]) / 6; }
    for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) { const V = i / k, W = j / k, U = 1 - V - W; for (let e = 0; e < 3; e++) { P[3 * o + e] = U * U * U * b[e] + V * V * V * b[3 + e] + W * W * W * b[6 + e] + 3 * (U * U * V * b[9 + e] + U * V * V * b[12 + e] + V * V * W * b[15 + e] + V * W * W * b[18 + e] + W * W * U * b[21 + e] + W * U * U * b[24 + e]) + 6 * U * V * W * b[27 + e]; N[3 * o + e] = U * nor[3 * v[0] + e] + V * nor[3 * v[1] + e] + W * nor[3 * v[2] + e]; }
      const l = Math.hypot(N[3 * o], N[3 * o + 1], N[3 * o + 2]) || 1; for (let e = 0; e < 3; e++) N[3 * o + e] /= l; if (C) for (let e = 0; e < 4; e++) C[4 * o + e] = U * col![4 * v[0] + e] + V * col![4 * v[1] + e] + W * col![4 * v[2] + e]; o++; }
    for (let i = 0; i < k; i++) for (let j = 0; j < k - i; j++) { const a = base + row(i) + j, d = base + row(i + 1) + j; I[q++] = a; I[q++] = d; I[q++] = a + 1; if (j < k - i - 1) { I[q++] = d; I[q++] = d + 1; I[q++] = a + 1; } }
  }
  const seen = new Set<number>(), L: number[] = [];
  for (let t = 0; t < idx.length; t += 3) for (let c = 0; c < 3; c++) { let a = idx[t + c], d = idx[t + (c + 1) % 3]; const w = t % 6 ? t - 3 : t + 3; let same = 0; for (let e = 0; e < 3; e++) if (idx[w + e] === a || idx[w + e] === d) same++; if (same === 2) continue; if (a > d) [a, d] = [d, a]; const key = a * nv + d; if (!seen.has(key)) { seen.add(key); L.push(a, d); } } // as in Renderer.lines()
  const n = L.length / 2 * k, raw = new Float32Array(12 * n), bb = new Float32Array(6 * n); let z = 0;
  for (let l = 0; l < L.length; l += 2) { const a = 3 * L[l], d = 3 * L[l + 1]; let x = 0, y = 0; for (let e = 0; e < 3; e++) { const D = pos[d + e] - pos[a + e]; x += D * nor[a + e]; y -= D * nor[d + e]; }
    let p0 = [0, 0, 0], n0 = 0; for (let i = 0; i <= k; i++) { const t = i / k, s = 1 - t, p = [0, 0, 0], u = [0, 0, 0]; for (let e = 0; e < 3; e++) { p[e] = s * s * s * pos[a + e] + s * s * t * (2 * pos[a + e] + pos[d + e] - x * nor[a + e]) + s * t * t * (2 * pos[d + e] + pos[a + e] - y * nor[d + e]) + t * t * t * pos[d + e]; u[e] = s * nor[a + e] + t * nor[d + e]; } const n1 = oct(u[0], u[1], u[2]);
      if (i) { const g = 4 * L[t < .5 + .5 / k ? l : l + 1]; raw.set([p0[0], p0[1], p0[2], 2 + FINE, p[0], p[1], p[2], 0, n0, n1, 0, col && col[g + 3] >= .5 ? pack(col[g], col[g + 1], col[g + 2]) : -1], 12 * z); for (let e = 0; e < 3; e++) { bb[6 * z + e] = Math.min(p0[e], p[e]) - fat; bb[6 * z + 3 + e] = Math.max(p0[e], p[e]) + fat; } z++; } p0 = p; n0 = n1; } }
  const tree = buildTree(bb, n, 2), prim = new Float32Array(12 * n); for (let i = 0; i < n; i++) prim.set(raw.subarray(12 * tree.order[i], 12 * tree.order[i] + 12), 12 * i);
  return join(meshPart(P, N, I, C), { tree, prim, attr: new Float32Array(12 * n), n, edge: 0 });
}
/** Cloud: equal small balls, up to three in one primitive: a third of the memory, and a leaf of the tree is one primitive */
export function cloudPart(pos: Float32Array, r: number): Part {
  const n = pos.length / 3, bb = new Float32Array(6 * n); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { bb[6 * i + k] = pos[3 * i + k] - r; bb[6 * i + 3 + k] = pos[3 * i + k] + r; }
  const tree = buildTree(bb, n, 3, undefined, 3), s = tree.nodes, prim: number[] = []; let m = 0;
  if (n) for (let i = 3; i < s.length; i += 8) { const c = -s[i]; if (c <= 0) continue; const f = c >> 3, q = c & 7, at = (j: number, k: number) => pos[3 * tree.order[f + Math.min(j, q - 1)] + k]; prim.push(at(0, 0), at(0, 1), at(0, 2), 1 + FINE, at(1, 0), at(1, 1), at(1, 2), r, at(2, 0), at(2, 1), at(2, 2), q); s[i] = -(8 * m++ + 1); }
  return { tree, prim: new Float32Array(prim), attr: new Float32Array(12 * m), n: m, edge: 0 };
}
/** Cloud: dots drawn for one orbital, inside the isosurface or not */
export const DOTS = 20000;
/** radius of a dot, from the volume of both lobes: large and small orbitals let the same part of the light through, so that an atom inside stays in view */
export function dotR(...lobes: { pos: Float32Array; idx: Uint32Array }[]): number {
  let V = 0; for (const { pos: p, idx } of lobes) for (let t = 0; t < idx.length; t += 3) { const a = 3 * idx[t], b = 3 * idx[t + 1], c = 3 * idx[t + 2]; V += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; }
  return Math.min(.033, Math.max(.005, .0069 * Math.cbrt(Math.abs(V))));
}
/** the largest radius of a line for a scene of this size; what the camera wants (Job.line) is cut there */
export const fatOf = (atoms: ArrayLike<number>): number => { const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (let i = 0; i < atoms.length; i += 12) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], atoms[i + k]); hi[k] = Math.max(hi[k], atoms[i + k]); } const R = atoms.length ? Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 2 : 4; return Math.min(.03, .0026 * R); };
/** radius of a line, angstrom, for a picture this high: a set part of the height of the picture, whatever its size and the zoom, as in the raster look */
export const lineR = (zoom: number) => .5 * 1.3 * 2 / 900 / zoom;

/** how rays meet them. uLine: radius of the hairlines. A line of the far wall is thinner */
export const FINE_GLSL = `
uniform float uLine;
vec3 unoct(float f){ float a=floor(f/4096.); vec2 e=vec2(a,f-a*4096.)/4095.*2.-1.; vec3 v=vec3(e,1.-abs(e.x)-abs(e.y)); if(v.z<0.) v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.); return normalize(v); }
void fine(int p, vec4 a, vec3 ro, vec3 rd, inout Hit h){ vec4 b=pr(p,1), c=pr(p,2);
 if((int(a.w)&3)==1){ float r2=b.w*b.w; for(int i=0;i<3;i++){ vec3 s=ro-(i==0?a.xyz:i==1?b.xyz:c.xyz); float e=dot(s,rd); if(e>=0.) continue; vec3 l=s-e*rd; float q=r2-dot(l,l); if(q<=0.) continue; float t=-e-sqrt(q); if(t>0.&&t<h.t) h=Hit(t,p,vec2(i,0)); } return; }
 float r=uLine*(1.-.22*smoothstep(-.05,.3,dot(unoct(c.x),rd))); vec3 d=b.xyz-a.xyz; float L=length(d); d/=L; vec3 s=ro-a.xyz; float y=dot(s,d), z=dot(rd,d); vec3 P=s-y*d, D=rd-z*d; float A=dot(D,D), B=dot(P,D), C=dot(P,P)-r*r;
 if(A<1e-9||C<=0.||B>=0.) return; float q=B*B-A*C; if(q<=0.) return; float t=(-B-sqrt(q))/A, w=y+t*z; if(t>0.&&t<h.t&&w>=-.4*r&&w<=L+.4*r) h=Hit(t,p,vec2(clamp(w/L,0.,1.),0)); }
void fineAt(Hit h, vec4 a, vec4 b, vec4 c, vec3 rd, inout vec3 p, out vec3 n, out vec3 alb, int slot){ alb=texelFetch(uMat,ivec2(slot*5,0),0).rgb;
 if((int(a.w)&3)==1){ n=normalize(p-(h.uv.x<.5?a.xyz:h.uv.x<1.5?b.xyz:c.xyz)); p+=n*2e-4; return; }
 gLine=true; n=normalize(mix(unoct(c.x),unoct(c.y),h.uv.x)); gBack=dot(n,rd)>0.; if(c.w>=0.) alb=unpack(c.w); vec3 d=normalize(b.xyz-a.xyz), q=p-a.xyz; q=normalize(q-d*dot(q,d)); p+=q*2e-4; }
`;
