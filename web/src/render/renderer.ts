import { M4, Q, V3, add, cross, dot, hex, len, lookFrom, mmul, mul, norm, ortho, perspective, qmat, qrot, sub } from './math';
import { COPY_FS, DEPTH_FS, FINAL_FS, LAYER_FS, LINE_VS, MESH_VS, PRIM_VS, QUAD_VS, RESOLVE_FS, SHADE_FS } from './shaders';
import type { Look } from './styles';
import { familyOf, RayPass, type Job } from '../rt/raypass';
import { molJob } from '../rt/molecule';
import { lineR } from '../rt/fine';

export interface SceneAtom { pos: V3; r: number; color: string; hidden?: boolean; /** fixed radius in angstrom, whatever the look */ abs?: number; /** bond thickness, relative to the look */ bond?: number; /** its bonds end thinner */ small?: boolean }
export interface SceneBond { a: number; b: number; order: number; dashed?: boolean }
export interface SceneSurface {
  id: string; pos: Float32Array; nor: Float32Array; idx: Uint32Array; color: string; sign: 1 | -1; /** rgba per vertex */ col?: Float32Array;
  /** optional per-surface look (another style for one orbital) */ look?: Look; opacity?: number;
  /** points instead of triangles */ cloud?: { pos: Float32Array; r: number };
}
export interface Camera { q: Q; target: V3; zoom: number; pan: [number, number]; persp: boolean }

interface GeoS { s: SceneSurface; vao: WebGLVertexArrayObject; n: number; line?: { vao: WebGLVertexArrayObject; n: number }; cloud?: { vao: WebGLVertexArrayObject; n: number; bufs: WebGLBuffer[] }; /** octahedra, for the shadows of the ray pass */ low?: { vao: WebGLVertexArrayObject; n: number; bufs: WebGLBuffer[] }; bufs: WebGLBuffer[] }
interface Target { fb: WebGLFramebuffer; tex: WebGLTexture[]; depth?: WebGLTexture; w: number; h: number }
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

/** for tests on a machine without a graphics card */
const forced = () => { try { return localStorage.getItem('nbov.rays') === 'force'; } catch { return false; } };
export class Renderer {
  gl: WebGL2RenderingContext; look!: Look; cam: Camera = { q: [0, 0, 0, 1], target: [0, 0, 0], zoom: 1, pan: [0, 0], persp: true };
  radius = 6; samples = 0; bg = '#ffffff'; alpha = false; showMolecule = true; maxLayers = 7; ss = 1;
  private pr: Record<string, Prog> = {}; private surf: GeoS[] = []; private sphere!: { vao: WebGLVertexArrayObject; n: number; inst: WebGLBuffer; count: number };
  private cyl!: { vao: WebGLVertexArrayObject; n: number; inst: WebGLBuffer; count: number };
  private t: Record<string, Target> = {}; private shK!: Target; private shD!: Target; private fine = false; private w = 0; private h = 0; private ping = 0; private quad!: WebGLVertexArrayObject;
  private atoms: SceneAtom[] = []; private bonds: SceneBond[] = []; private bondLook = '';
  /** real reflections and coloured light between bodies; 'export': only for saved pictures */ rays: 'on' | 'export' | 'off' = 'on'; rt!: RayPass; private job: Job | null = null; private warm = 0; private exporting = false; /** a picture is being saved: the view waits */ get busy() { return this.exporting; } /** rays have taken over */ get tracing() { return this.warm >= 1e6; }

  constructor(public canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('This computer offers no WebGL 2. Update the graphics driver, or enable hardware acceleration in the browser.');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('The graphics driver does not support floating-point render targets.');
    gl.getExtension('OES_texture_float_linear'); const fb = gl.getExtension('EXT_float_blend') !== null;
    this.gl = gl; this.par = gl.getExtension('KHR_parallel_shader_compile');
    this.pr.mesh = this.prog(MESH_VS, SHADE_FS); this.pr.prim = this.prog(PRIM_VS, SHADE_FS); this.pr.line = this.prog(LINE_VS, SHADE_FS);
    this.pr.dmesh = this.prog(MESH_VS, DEPTH_FS); this.pr.dprim = this.prog(PRIM_VS, DEPTH_FS);
    this.pr.resolve = this.prog(QUAD_VS, RESOLVE_FS); this.pr.final = this.prog(QUAD_VS, FINAL_FS); this.pr.copy = this.prog(QUAD_VS, COPY_FS); this.pr.layer = this.prog(QUAD_VS, LAYER_FS);
    this.quad = gl.createVertexArray()!; this.sphere = this.makeSphere(96, 64); this.cyl = this.makeCyl(72, 12);
    this.shK = this.target(2048, 2048, 0, true); this.shD = this.target(1024, 1024, 0, true); this.fine = fb; this.rt = new RayPass(gl, forced());
  }
  /** programs on their way: the driver compiles them all at once, and nobody asks for a result before it is there, since asking would freeze the window */
  private coming: { p: WebGLProgram; sh: WebGLShader[]; u: Prog['u'] }[] = []; private par: { COMPLETION_STATUS_KHR: number } | null = null;
  private prog(vs: string, fs: string): Prog {
    const gl = this.gl, p = gl.createProgram()!, u: Prog['u'] = {}, sh = ([[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const).map(([t, s]) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); return o; });
    gl.linkProgram(p); this.coming.push({ p, sh, u }); return { p, u };
  }
  /** true once everything can be drawn; takes one program at each call */
  ready(): boolean {
    const gl = this.gl; if (!this.coming.length) return true; if (this.par && !gl.isContextLost() && this.coming.some(c => !gl.getProgramParameter(c.p, this.par!.COMPLETION_STATUS_KHR))) return false;
    const { p, sh, u } = this.coming.pop()!; if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Shader: ' + (sh.map(s => gl.getShaderInfoLog(s)).join(' ').trim() || gl.getProgramInfoLog(p)));
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i)!; u[a.name] = gl.getUniformLocation(p, a.name); }
    sh.forEach(s => gl.deleteShader(s)); return !this.coming.length;
  }
  /** the graphics card is still at work on what it was last given */
  private fence: WebGLSync | null = null; private asked = 0; /** frames the last batch took on the card: 1 when it was done by the next one */ late = 1;
  drawing(): boolean { const gl = this.gl; if (!this.fence) return false; this.asked++; if (gl.clientWaitSync(this.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return true; gl.deleteSync(this.fence); this.fence = null; this.late = this.asked; return false; }
  mark() { const gl = this.gl; if (this.fence) gl.deleteSync(this.fence); this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); this.asked = 0; }
  private buf(d: BufferSource, t: number = this.gl.ARRAY_BUFFER) { const b = this.gl.createBuffer()!; this.gl.bindBuffer(t, b); this.gl.bufferData(t, d, this.gl.STATIC_DRAW); return b; }
  private inst(vao: WebGLVertexArrayObject) {
    const gl = this.gl, b = gl.createBuffer()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(2 + k); gl.vertexAttribPointer(2 + k, 4, gl.FLOAT, false, 48, 16 * k); gl.vertexAttribDivisor(2 + k, 1); } return b;
  }
  private makeSphere(nu: number, nv: number) {
    const gl = this.gl, v: number[] = [], ix: number[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = i / nu * 2 * Math.PI, b = j / nv * Math.PI; v.push(Math.sin(b) * Math.cos(a), Math.cos(b), -Math.sin(b) * Math.sin(a)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
    const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); this.buf(new Float32Array(v)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.buf(new Uint16Array(ix), gl.ELEMENT_ARRAY_BUFFER); return { vao, n: ix.length, inst: this.inst(vao), count: 0 };
  }
  private makeCyl(nu: number, nz: number) {
    const gl = this.gl, v: number[] = [], ix: number[] = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nu; i++) { const a = i / nu * 2 * Math.PI; v.push(Math.cos(a), Math.sin(a), j / nz); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; ix.push(a, a + 1, b, b, a + 1, b + 1); }
    const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); this.buf(new Float32Array(v)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    this.buf(new Uint16Array(ix), gl.ELEMENT_ARRAY_BUFFER); return { vao, n: ix.length, inst: this.inst(vao), count: 0 };
  }
  private target(w: number, h: number, colors: number, depth: boolean, fmt: number = this.gl.RGBA16F): Target {
    const gl = this.gl, fb = gl.createFramebuffer()!, tex: WebGLTexture[] = []; gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const mk = (f: number, filt: number) => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, f, w, h); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, filt); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); return t; };
    for (let i = 0; i < colors; i++) { const t = mk(fmt, gl.NEAREST); tex.push(t); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); }
    let d: WebGLTexture | undefined;
    if (depth) { d = mk(gl.DEPTH_COMPONENT32F, gl.NEAREST); if (!colors) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); } gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, d, 0); }
    if (colors) gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); else { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
    return { fb, tex, depth: d, w, h };
  }
  private free(t?: Target) { if (!t) return; const gl = this.gl; t.tex.forEach(x => gl.deleteTexture(x)); if (t.depth) gl.deleteTexture(t.depth); gl.deleteFramebuffer(t.fb); }
  get size(): [number, number] { return [this.w, this.h]; }
  resize(w: number, h: number) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.canvas.width = w; this.canvas.height = h; Object.values(this.t).forEach(t => this.free(t)); const f = this.gl.RGBA32F;
    this.t = { opaque: this.target(w, h, 2, true), p0: this.target(w, h, 2, true), p1: this.target(w, h, 2, true), front: this.target(w, h, 1, false), a0: this.target(w, h, 1, false, f), a1: this.target(w, h, 1, false, f) }; this.reset();
  }
  reset() { this.samples = 0; this.warm = 0; this.job = null; }

  setMolecule(atoms: SceneAtom[], bonds: SceneBond[]) { this.atoms = atoms; this.bonds = bonds; this.buildMolecule(); this.reset(); }
  setLook(l: Look) { this.look = l; this.rt.setLook(l); this.buildMolecule(); this.reset(); }
  private buildMolecule() {
    if (!this.look || !this.atoms.length) return; const gl = this.gl, l = this.look, key = JSON.stringify([l.atom, l.bond, l.waist, l.carbon, l.bondColor]); void key; this.bondLook = key;
    const col = (a: SceneAtom): V3 => a.color === 'C' ? hex(l.carbon) : hex(a.color); const s: number[] = [], b: number[] = [];
    this.atoms.forEach((a, i) => { if (!a.hidden) s.push(...a.pos, a.abs ?? a.r * l.atom, 0, 0, 0, 0, ...col(a), .1 + (i % 200) * .004); });
    const flat = l.molMode === 2;
    for (const e of this.bonds) {
      const A = this.atoms[e.a], B = this.atoms[e.b]; if (A.hidden || B.hidden) continue; const m = mul(add(A.pos, B.pos), .5), d = norm(sub(B.pos, A.pos));
      let side: V3 = [0, 0, 0];
      if (e.order > 1) { // in the plane of the neighbours
        let nrm: V3 = [0, 0, 0]; for (const f of this.bonds) for (const [p, q] of [[f.a, f.b], [f.b, f.a]]) if ((p === e.a && q !== e.b) || (p === e.b && q !== e.a)) { const v = sub(this.atoms[q].pos, this.atoms[p].pos); let c = cross(d, v); if (dot(c, nrm) < 0) c = mul(c, -1); nrm = add(nrm, c); }
        side = norm(cross(len(nrm) > 1e-3 ? nrm : Math.abs(d[2]) < .9 ? [0, 0, 1] : [1, 0, 0], d));
      }
      const push = (p: V3, q: V3, c: V3, r: number, w: number) => b.push(...p, r, ...q, w, ...c, l.bondColor ? .02 : .02);
      const cA = l.bondColor ? hex(l.bondColor) : col(A), cB = l.bondColor ? hex(l.bondColor) : col(B);
      if (e.dashed) { const L = len(sub(B.pos, A.pos)), n = Math.max(5, Math.round(L / .24)); for (let i = 1; i < n; i++) { const p = add(A.pos, mul(d, L * i / n)); s.push(...p, l.bond * .62 * Math.min(A.bond ?? 1, B.bond ?? 1), 0, 0, 0, 0, ...(l.bondColor ? hex(l.bondColor) : [.45, .48, .52] as V3), .03); } continue; }
      const n = Math.max(1, Math.round(e.order)), r = n === 1 ? l.bond : l.bond * (n === 2 ? .58 : .46), gap = n === 1 ? 0 : l.bond * (n === 2 ? 1.02 : 1.15), wa = flat || n > 1 ? 0 : l.waist, thin = (q: number) => (l.mid && n === 1 ? 1 - Math.min(1, l.mid / l.bond / q) : wa);
      for (let k = 0; k < n; k++) { const o = mul(side, (k - (n - 1) / 2) * 2 * gap * (n === 2 ? 1 : .85)); const fa = (A.bond ?? 1) * (l.mid && A.small ? .78 : 1), fb = (B.bond ?? 1) * (l.mid && B.small ? .78 : 1), mb = Math.min(A.bond ?? 1, B.bond ?? 1); push(add(A.pos, o), add(m, o), cA, r * fa, thin(fa / mb)); push(add(B.pos, o), add(m, o), cB, r * fb, thin(fb / mb)); }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sphere.inst); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s), gl.DYNAMIC_DRAW); this.sphere.count = s.length / 12;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cyl.inst); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b), gl.DYNAMIC_DRAW); this.cyl.count = b.length / 12; this.rt.setMolecule(s, b);
  }
  setSurfaces(list: SceneSurface[]) {
    const gl = this.gl; const keep = new Map(this.surf.map(g => [g.s.id, g])); const out: GeoS[] = [];
    for (const s of list) {
      const old = keep.get(s.id); if (old && old.s.pos === s.pos && old.s.col === s.col && old.s.cloud?.pos === s.cloud?.pos) { if (old.s.color !== s.color) for (const c of [old.cloud, old.low]) c?.bufs.forEach(b => gl.deleteBuffer(b)); if (old.s.color !== s.color) old.cloud = old.low = undefined; /* the dots carry their colour */ old.s = s; keep.delete(s.id); out.push(old); continue; }
      const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); const bufs = [this.buf(s.pos as BufferSource)]; gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      bufs.push(this.buf(s.nor as BufferSource)); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0); if (s.col) { bufs.push(this.buf(s.col as BufferSource)); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0); }
      bufs.push(this.buf(s.idx as BufferSource, gl.ELEMENT_ARRAY_BUFFER));
      out.push({ s, vao, n: s.idx.length, bufs });
    }
    for (const g of keep.values()) { [...g.bufs, ...(g.cloud?.bufs ?? []), ...(g.low?.bufs ?? [])].forEach(b => gl.deleteBuffer(b)); gl.deleteVertexArray(g.vao); } this.surf = out; gl.bindVertexArray(null); this.rt.setSurfaces(out.map(g => g.s)); this.reset();
  }
  private lines(g: GeoS) { // unique edges as camera-facing ribbons
    if (g.line) return g.line; const gl = this.gl, { pos, nor, idx, col } = g.s, seen = new Set<number>(), e: number[] = []; const nv = pos.length / 3;
    for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { let a = idx[t + k], b = idx[t + (k + 1) % 3]; const o = t % 6 ? t - 3 : t + 3; /* triangles come in quads: skip the diagonal */ let na = 0; for (let q = 0; q < 3; q++) if (idx[o + q] === a || idx[o + q] === b) na++; if (na === 2) continue; if (a > b) [a, b] = [b, a]; const key = a * nv + b; if (!seen.has(key)) { seen.add(key); e.push(a, b); } }
    const n = e.length / 2, Z = 18, d = new Float32Array(n * 6 * Z), C = [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]];
    for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) { const o = (i * 6 + k) * Z, a = e[2 * i] * 3, b = e[2 * i + 1] * 3; for (let q = 0; q < 3; q++) { d[o + q] = pos[a + q]; d[o + 3 + q] = nor[a + q]; d[o + 6 + q] = pos[b + q]; d[o + 9 + q] = nor[b + q]; } d[o + 12] = C[k][0]; d[o + 13] = C[k][1]; if (col) { const v = 4 * (C[k][0] ? e[2 * i + 1] : e[2 * i]); d[o + 14] = col[v]; d[o + 15] = col[v + 1]; d[o + 16] = col[v + 2]; d[o + 17] = 1; } }
    const vao = gl.createVertexArray()!; gl.bindVertexArray(vao); g.bufs.push(this.buf(d)); [3, 3, 3, 3, 2, 4].reduce((off, s, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, 72, off); return off + 4 * s; }, 0);
    return g.line = { vao, n: n * 6 };
  }
  private cloudGeo(g: GeoS, low = false) {
    const had = low ? g.low : g.cloud; if (had) return had; const c = g.s.cloud!, gl = this.gl; const m = low ? this.makeSphere(4, 2) : this.makeSphere(8, 6), v: number[] = [], k = hex(g.s.color); for (let i = 0; i < c.pos.length; i += 3) v.push(c.pos[i], c.pos[i + 1], c.pos[i + 2], c.r * (low ? 1.2 : 1), 0, 0, 0, 0, ...k, g.s.sign > 0 ? .95 : .9);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.inst); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); const o = { vao: m.vao, n: c.pos.length / 3, bufs: [m.inst] }; if (low) g.low = o; else g.cloud = o; return o;
  }
  fit(points: V3[], margin = 1.1, center?: V3, W = this.w, H = this.h) {
    if (!points.length) return; const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9]; for (const p of points) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    this.cam.target = center ?? mul(add(lo, hi), .5); let r = 0; for (const p of points) r = Math.max(r, len(sub(p, this.cam.target))); this.radius = r + .3; this.cam.pan = [0, 0];
    this.cam.zoom = 1 / (r * 1.05);
    // refine with the real projection, so that nothing touches the frame
    for (let it = 0; it < 8; it++) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of points) { const q = this.project(p, W, H), x = q[0] / W * 2 - 1, y = 1 - q[1] / H * 2; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } const c = this.cam; c.pan = [c.pan[0] - (x0 + x1) / 2 * (W / H) / c.zoom, c.pan[1] - (y0 + y1) / 2 / c.zoom]; c.zoom *= 1 / Math.max(.05, Math.max(x1 - x0, y1 - y0) / 2 * margin); }
    this.reset();
  }
  /** view and projection; jitter in pixels */
  matrices(j: [number, number] = [0, 0], W = this.w, H = this.h): { V: M4; P: M4 } {
    const c = this.cam, R = qmat(c.q), T = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -c.target[0], -c.target[1], -c.target[2], 1]); let V = mmul(R, T); const aspect = W / H, half = 1 / c.zoom; let P: M4;
    V[12] += c.pan[0]; V[13] += c.pan[1];
    if (c.persp) { const tan = Math.tan(11 * Math.PI / 180), D = half / tan; V[14] -= D; P = perspective(tan, aspect, Math.max(.3, D - this.radius * 1.6), D + this.radius * 1.6 + 1); P[8] += j[0] * 2 / W; P[9] += j[1] * 2 / H; }
    else { V[14] -= this.radius * 2; P = ortho(half * aspect, half, this.radius * .2, this.radius * 3.8); P[12] -= j[0] * 2 / W; P[13] -= j[1] * 2 / H; }
    return { V, P };
  }
  /** pixel position of a point, and its depth */
  project(p: V3, W = this.w, H = this.h): V3 { const { V, P } = this.matrices([0, 0], W, H), M = mmul(P, V); const w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / w * .5 + .5) * W, (.5 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / w * .5) * H, (M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]) / w]; }

  private drawMol(prog: Prog) {
    const gl = this.gl; if (!this.showMolecule) return; gl.uniform1i(prog.u.uBond, 0); if (this.sphere.count) { gl.bindVertexArray(this.sphere.vao); gl.drawElementsInstanced(gl.TRIANGLES, this.sphere.n, gl.UNSIGNED_SHORT, 0, this.sphere.count); }
    if (this.cyl.count) { gl.uniform1i(prog.u.uBond, 1); gl.bindVertexArray(this.cyl.vao); gl.drawElementsInstanced(gl.TRIANGLES, this.cyl.n, gl.UNSIGNED_SHORT, 0, this.cyl.count); }
  }
  private shadow(t: Target, dir: V3, s: number, IV: M4): M4 { // dir in view space
    const gl = this.gl, R = this.radius * 1.12, w: V3 = [IV[0] * dir[0] + IV[4] * dir[1] + IV[8] * dir[2], IV[1] * dir[0] + IV[5] * dir[1] + IV[9] * dir[2], IV[2] * dir[0] + IV[6] * dir[1] + IV[10] * dir[2]];
    const V = lookFrom(add(this.cam.target, mul(w, R * 2)), this.cam.target, Math.abs(w[1]) < .95 ? [0, 1, 0] : [1, 0, 0]), P = ortho(R, R, R * .5, R * 4.5);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND);
    let p = this.pr.dprim; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.uV, false, V); gl.uniformMatrix4fv(p.u.uP, false, P); gl.uniform1f(p.u.uKeep, 1); this.drawMol(p); this.surf.forEach(g => { if ((g.s.look ?? this.look).cloud && g.s.cloud) { const c = this.cloudGeo(g, this.tracing); gl.uniform1i(p.u.uBond, 0); gl.bindVertexArray(c.vao); gl.drawElementsInstanced(gl.TRIANGLES, this.tracing ? 48 : 288, gl.UNSIGNED_SHORT, 0, c.n); } });
    p = this.pr.dmesh; gl.useProgram(p.p); gl.uniformMatrix4fv(p.u.uV, false, V); gl.uniformMatrix4fv(p.u.uP, false, P); gl.uniform2f(p.u.uSeed, (s * 17.13) % 97, (s * 7.77) % 89);
    for (const g of this.surf) { const l = g.s.look ?? this.look; if (l.cloud || l.mesh) continue; { const a = g.s.opacity ?? l.opacity, k = l.vol ? .14 + .2 * l.vol.milk : a > .97 ? 1 : a * .75; if ((s * .61803398875 + this.surf.indexOf(g) * .37) % 1 > k) continue; } /* what is see-through throws a thin shadow: whole, in some of the samples, so without grain */ gl.uniform1f(p.u.uKeep, 1); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); }
    return mmul(P, V);
  }
  private common(p: Prog, o: { V: M4; P: M4; IV: M4; MK?: M4; MD?: M4; key: V3; dome: V3; shadows: boolean; linear: boolean }) {
    const gl = this.gl, u = p.u; gl.useProgram(p.p); gl.uniformMatrix4fv(u.uV, false, o.V); gl.uniformMatrix4fv(u.uP, false, o.P); gl.uniformMatrix4fv(u.uIV, false, o.IV); gl.uniform2f(u.uRes, this.w, this.h);
    gl.uniform3f(u.uKeyDir, ...o.key); gl.uniform3f(u.uDomeDir, ...o.dome); gl.uniform1i(u.uShadows, o.shadows ? 1 : 0); gl.uniform1i(u.uLin, o.linear ? 1 : 0); gl.uniform1i(u.uBond, 0); gl.uniform1f(u.uPersp, this.cam.persp ? 1 : 0); gl.uniform1f(u.uKey, this.look.key); gl.uniform1f(u.uDome, this.look.dome);
    const tex = (n: string, i: number, t: WebGLTexture) => { if (u[n] === undefined) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[n], i); };
    tex('uShK', 2, this.shK.depth!); tex('uShD', 3, this.shD.depth!); if (o.MK) { gl.uniformMatrix4fv(u.uMK, false, o.MK); gl.uniformMatrix4fv(u.uMD, false, o.MD!); }
  }
  private material(p: Prog, l: Look, mol: boolean, opacity?: number) {
    const gl = this.gl, u = p.u, a = opacity ?? l.opacity; gl.uniform1i(u.uMode, mol ? l.molMode : l.mode); gl.uniform1f(u.uOpacity, mol ? 1 : a); gl.uniform1f(u.uRim, mol ? 1 : Math.max(a, l.rim)); gl.uniform1f(u.uRimPow, l.rimPow); gl.uniform1f(u.uBack, mol ? 1 : l.back);
    gl.uniform1f(u.uPanels, l.panels ? (mol ? .7 : 1) : 0); gl.uniform1f(u.uRough, mol ? l.molRough : l.rough); gl.uniform1f(u.uCoat, mol ? l.molCoat : l.coat); gl.uniform1f(u.uSss, mol ? 0 : l.sss); gl.uniform1f(u.uBands, mol ? 3 : Math.max(2, l.bands)); gl.uniform1f(u.uLines, mol ? 0 : l.lines); gl.uniform1f(u.uGap, l.lineGap); gl.uniform1f(u.uIso, mol ? 0 : l.iso ?? 0); gl.uniform1f(u.uSpec, (mol ? l.molSpec : l.spec) ?? 1); gl.uniform3f(u.uAmb, ...(l.amb ?? [1, 0, 0]));
    { const v = l.vol ?? { dens: 0, milk: 0, bend: 0 }; gl.uniform4f(u.uBody, v.dens, v.milk, v.bend, 0); }
    gl.uniform2f(u.uInkW, mol ? l.inkA ?? 0 : 0, mol ? l.inkB ?? 0 : 0); gl.uniform3f(u.uInkC, .05, .055, .065); gl.uniform3f(u.uFogC, ...hex(this.bg)); gl.uniform3f(u.uTone, ...(l.tint ?? [0, 0, 0]));
    if (mol) { gl.uniform4f(u.uFog, l.fog ?? 0, this.depths[0], Math.max(7.5, this.depths[0] - this.depths[1]), .7); } else gl.uniform4f(u.uFog, 0, 0, 1, 0);
  }
  private quadPass(p: Prog, texs: [string, WebGLTexture][]) { const gl = this.gl; gl.useProgram(p.p); texs.forEach(([n, t], i) => { if (p.u[n] === undefined) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u[n], i); }); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  /** matrices, key lamp and dome direction of sample i */
  private aim(i: number, quick: boolean, rays = false) {
    const l = this.look; const j: [number, number] = quick ? [0, 0] : [halton(i + 1, 2) - .5, halton(i + 1, 3) - .5], { V, P } = this.matrices(quick ? [0, 0] : [j[0] * 1.25, j[1] * 1.25]); if (l.lens && !quick) { const a = 2 * Math.PI * halton(i + 1, 17), r = l.lens * Math.sqrt(halton(i + 1, 19)), x = r * Math.cos(a), y = r * Math.sin(a), D = -(V[2] * this.cam.target[0] + V[6] * this.cam.target[1] + V[10] * this.cam.target[2] + V[14]); V[12] += x; V[13] += y; if (this.cam.persp) { P[8] += P[0] * x / D; P[9] += P[5] * y / D; } else { P[8] += P[0] * x / D; P[9] += P[5] * y / D; } }
    const IV = inverseRigid(V); const k0 = norm([-.42, .75, .62]), a = 2 * Math.PI * halton(i + 1, 5), r = ((rays && l.lamp) || (l.panels ? .3 : .16)) * Math.sqrt(halton(i + 1, 7)), t1 = norm(cross([0, 1, 0], k0)), t2 = cross(k0, t1);
    const key = quick ? k0 : norm(add(k0, add(mul(t1, r * Math.cos(a)), mul(t2, r * Math.sin(a))))); const z = 1 - 2 * ((i * .61803398875 + .17) % 1), ph = 2 * Math.PI * ((i * .7548776662 + .31) % 1), s = Math.sqrt(1 - z * z); const dome: V3 = quick ? norm([0, .5, .8]) : [s * Math.cos(ph), s * Math.sin(ph), z];
    return { V, P, IV, key, dome };
  }
  /** a family of the ray pass knows every look of this scene (the molecule: always); if not, everything keeps its own way */
  traceable(): boolean {
    const l = this.look; if (this.rays === 'off' || (this.rays === 'export' && !this.exporting) || !this.rt || this.rt.ok === false) return false;
    const f = familyOf(this.surf.map(g => ({ look: g.s.look ?? l, opacity: g.s.opacity ?? (g.s.look ?? l).opacity, solid: !((g.s.look ?? l).iso && g.s.col) })), l); if (f) this.rt.use(f); return !!f;
  }
  /** rays are wanted here and have not taken over yet, though the raster picture may be finished */
  get awaiting(): boolean { return !this.tracing && !!this.look && this.w > 0 && this.traceable(); }
  /** true: they can start now */ call(): boolean { return this.rt.prepare(this.showMolecule); }
  /** which lobe stands in front, and its slope: for the line around the lobes. The atoms and bonds get theirs from the rays */
  private contours(o: Parameters<Renderer['common']>[1]) {
    const gl = this.gl, T = this.t, l = this.look; let p = this.pr.prim; gl.bindFramebuffer(gl.FRAMEBUFFER, T.opaque.fb); gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); this.common(p, o); gl.uniform1i(p.u.uPeel, 0); this.material(p, l, true); gl.uniform1i(p.u.uMode, 3); this.drawMol(p); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.p1.fb); gl.clearDepth(0); gl.clear(gl.DEPTH_BUFFER_BIT); gl.clearDepth(1); gl.bindFramebuffer(gl.FRAMEBUFFER, T.p0.fb); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); p = this.pr.mesh; this.common(p, o); gl.uniform1i(p.u.uPeel, 1); gl.uniform1i(p.u.uVol, 0);
    [['uPrev', T.p1.depth!], ['uOpaque', T.opaque.depth!]].forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t as WebGLTexture); gl.uniform1i(p.u[n as string], i); }); gl.vertexAttrib4f(2, 0, 0, 0, 0);
    for (const g of this.surf) { const m = g.s.look ?? l; if (m.cloud || m.mesh) continue; this.material(p, m, false, g.s.opacity); gl.uniform1i(p.u.uMode, 3); gl.uniform1f(p.u.uId, g.s.sign > 0 ? .95 : .9); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); }
  }
  /** one sample with rays, possibly over several frames. true: another one may start in this frame */
  private traceSample(): boolean {
    const gl = this.gl, l = this.look, T = this.t, i = this.samples;
    if (!this.job) {
      const { V, P, IV, key, dome } = this.aim(i, false, true), w = (d: V3): V3 => [IV[0] * d[0] + IV[4] * d[1] + IV[8] * d[2], IV[1] * d[0] + IV[5] * d[1] + IV[9] * d[2], IV[2] * d[0] + IV[6] * d[1] + IV[10] * d[2]];
      const MK = this.shadow(this.shK, key, i, IV), MD = this.shadow(this.shD, dome, i + 7, IV);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.opaque.fb); gl.viewport(0, 0, this.w, this.h); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!this.rt.whole) for (const p of [this.rt.g!.prim, this.rt.g!.mesh]) {
        const u = p.u; gl.useProgram(p.p); gl.uniformMatrix4fv(u.uV, false, V); gl.uniformMatrix4fv(u.uP, false, P); gl.uniformMatrix4fv(u.uIV, false, IV); gl.uniform1f(u.uPersp, this.cam.persp ? 1 : 0); gl.uniform1f(u.uBack, 1); gl.uniform1f(u.uSlot, 0); gl.uniform1f(u.uEdge, 0);
        if (p === this.rt.g!.prim) { this.drawMol(p); continue; } gl.vertexAttrib4f(2, 0, 0, 0, 0);
        this.surf.forEach((g, k) => { gl.uniform3f(u.uColor, ...hex(g.s.color)); gl.uniform1f(u.uBack, (g.s.look ?? l).back); gl.uniform1f(u.uSlot, k + 2); gl.uniform1f(u.uEdge, this.rt.edges[k + 1]); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); });
      }
      this.job = { V, P, IV, MK, MD, key: w(key), dome: w(dome), persp: this.cam.persp, keyI: l.key, domeI: l.dome, mol: molJob(l, V, P, this.cam.persp, this.atoms, this.h, this.bg), n: i, w: this.w, h: this.h, line: lineR(this.cam.zoom), page: hex(this.bg), ink: [...hex(l.outlineColor), l.outline * .95 * this.h / 700], pixel: 2 / this.cam.zoom / this.h }; if (l.outline && !this.rt.ink) this.contours({ V, P, IV, key, dome, shadows: false, linear: true }); this.rt.start();
    }
    const two = T.front.tex.length > 1, bufs = (on: boolean) => { if (two) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.front.fb); gl.drawBuffers([gl.COLOR_ATTACHMENT0, on ? gl.COLOR_ATTACHMENT0 + 1 : gl.NONE]); } }; // glass by raster draws into two textures here, rays into one
    bufs(false); const over = this.rt.step(this.job, T.opaque, T.front.fb, this.shK.depth!, this.shD.depth!); bufs(true); if (!over) return false; this.job = null;
    const dst = this.ping ? T.a0 : T.a1, src = this.ping ? T.a1 : T.a0, p = this.pr.resolve; this.ping ^= 1; gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, this.w, this.h); gl.useProgram(p.p); gl.uniform1f(p.u.uN, i); gl.uniform1f(p.u.uOutline, this.rt.ink ? 0 : l.outline * this.h / 700); gl.uniform2f(p.u.uRes, this.w, this.h); gl.uniform3f(p.u.uInk, ...hex(l.outlineColor)); gl.uniform1i(p.u.uShell, 1); gl.uniform1i(p.u.uVol, 0); gl.uniform1i(p.u.uLinear, 1);
    // where a body stands the rays give alpha 1 and hide uOpaqueC (here: bare colours); elsewhere both are empty
    this.quadPass(p, [['uFront', T.front.tex[0]], ['uOpaqueC', T.opaque.tex[0]], ['uOpaqueG', T.opaque.tex[1]], ['uOpaqueD', T.opaque.depth!], ['uFrontG', (l.outline ? T.p0 : T.opaque).tex[1]], ['uFrontD', (l.outline ? T.p0 : T.opaque).depth!], ['uAcc', src.tex[0]]]);
    this.samples++; this.lastLinear = !this.rt.display; this.lastVol = this.surf.some(g => (g.s.look ?? l).vol); this.lastPlain = this.rt.plain && !this.rt.display; if (this.samples >= 8 || this.exporting) { if (this.samples >= 8 && !this.rt.sound) { this.rt.judge(!this.empty()); if (!this.rt.sound) { this.reset(); return false; } } this.present(null); } // the raster picture stays until the grain is fine
    return this.rt.room;
  }

  /** adds one sample to the accumulated image; quick skips shadows while the view moves. false: nothing more to do in this frame */
  sample(quick = false): boolean {
    if (!quick && this.look && this.w && this.traceable() && this.rt.prepare(this.showMolecule)) { if (this.warm >= 4 || this.exporting) { if (this.warm < 1e6) { if (!this.rt.sound) this.proof = this.glance(); this.samples = 0; this.warm = 1e6; } return this.traceSample(); } this.warm++; }
    const gl = this.gl, l = this.look, i = this.samples, T = this.t; if (!l || !this.w) return false;
    const vols = this.surf.filter(g => (g.s.look ?? l).vol), vol = vols.length > 0; if (T.p0.tex.length !== (vol ? 4 : 2)) /* glass carries its depth and its medium from layer to layer */ for (const [k, n, d] of [['p0', vol ? 4 : 2, true], ['p1', vol ? 4 : 2, true], ['front', vol ? 2 : 1, false]] as const) { this.free(T[k]); T[k] = this.target(this.w, this.h, n, d); } const { V, P, IV, key, dome } = this.aim(i, quick);
    const linear = vol || (this.surf.length ? l.mode === 1 : l.molMode === 1), shadows = !quick && (vol || l.mode === 1 || l.mode === 7 || l.molMode === 1); let z0 = 1e9, z1 = -1e9; for (const t of this.atoms) if (!t.hidden) { const d = V[2] * t.pos[0] + V[6] * t.pos[1] + V[10] * t.pos[2] + V[14]; z0 = Math.min(z0, d); z1 = Math.max(z1, d); } this.depths = [z1, z0]; let MK: M4 | undefined, MD: M4 | undefined; if (shadows) { MK = this.shadow(this.shK, key, i, IV); MD = this.shadow(this.shD, dome, i + 7, IV); }
    const o = { V, P, IV, MK, MD, key, dome, shadows, linear }; gl.viewport(0, 0, this.w, this.h);
    // opaque: molecule, clouds
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.opaque.fb); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let p = this.pr.prim; this.common(p, o); gl.uniform1i(p.u.uPeel, 0); this.material(p, l, true); this.drawMol(p);
    for (const g of this.surf) if ((g.s.look ?? l).cloud && g.s.cloud) { this.material(p, g.s.look ?? l, true); const c = this.cloudGeo(g); gl.uniform1i(p.u.uBond, 0); gl.uniform1f(p.u.uCoat, 0); gl.uniform1f(p.u.uRough, .8); gl.bindVertexArray(c.vao); gl.drawElementsInstanced(gl.TRIANGLES, 288, gl.UNSIGNED_SHORT, 0, c.n); }
        // translucent surfaces, peeled front to back
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.front.fb); gl.clear(gl.COLOR_BUFFER_BIT); const list = this.surf.filter(g => !(g.s.look ?? l).cloud), solid = !vol && list.every(g => (g.s.opacity ?? (g.s.look ?? l).opacity) >= .999);
    const layers = !list.length ? 0 : solid ? 1 : quick ? Math.min(4, this.maxLayers) : this.maxLayers; let gFront = T.opaque;
    for (let k = 0; k < layers; k++) {
      const cur = k % 2 ? T.p1 : T.p0, prev = k % 2 ? T.p0 : T.p1; gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fb); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); if (k === 0) { gl.bindFramebuffer(gl.FRAMEBUFFER, prev.fb); gl.clearDepth(0); gl.clear(gl.DEPTH_BUFFER_BIT | (vol ? gl.COLOR_BUFFER_BIT : 0)); gl.clearDepth(1); gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fb); } gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const bindPeel = (q: Prog) => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, prev.depth!); gl.uniform1i(q.u.uPrev, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.opaque.depth!); gl.uniform1i(q.u.uOpaque, 1); gl.uniform1i(q.u.uPeel, 1); gl.uniform1i(q.u.uVol, vol ? 1 : 0); gl.uniform1f(q.u.uJit, quick ? -1 : (i * .61803398875) % 1); gl.uniform3f(q.u.uPz, P[10], P[14], this.cam.persp ? 1 : 0); (['uPrevG', 'uPrevS', 'uPrevM'] as const).forEach((n, k) => { gl.activeTexture(gl.TEXTURE4 + k); gl.bindTexture(gl.TEXTURE_2D, prev.tex[vol ? k + 1 : 0]); gl.uniform1i(q.u[n], 4 + k); }); };
      p = this.pr.mesh; this.common(p, o); bindPeel(p); gl.vertexAttrib4f(2, 0, 0, 0, 0);
      for (const g of list) { const m = g.s.look ?? l; this.material(p, m, false, g.s.opacity); gl.uniform3f(p.u.uColor, ...hex(g.s.color)); gl.uniform1f(p.u.uId, g.s.sign > 0 ? .95 : .9); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0); }
      if (list.some(g => (g.s.look ?? l).mesh)) { p = this.pr.line; this.common(p, o); bindPeel(p); for (const g of list) { const m = g.s.look ?? l; if (!m.mesh) continue; const q = this.lines(g); this.material(p, m, false, .95); gl.uniform1i(p.u.uMode, 3); gl.uniform1f(p.u.uBack, 1); gl.uniform1f(p.u.uWidth, 1.05 * this.h / 900); const c = hex(g.s.color).map(v => linear ? Math.pow(v, 2.2) : v) as V3; gl.uniform3f(p.u.uColor, ...c); gl.uniform1f(p.u.uId, g.s.sign > 0 ? .95 : .9); gl.bindVertexArray(q.vao); gl.drawArrays(gl.TRIANGLES, 0, q.n); } }
      if (k === 0) { gFront = cur; if ((l.outline > 0 || vol) && layers > 2) { /* keep first layer for the ink pass */ const c = this.keep(); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cur.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, c.fb); gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST); gFront = c; } }
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.front.fb); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE); if (vol) this.quadPass(this.pr.layer, [['uC', cur.tex[0]], ['uG', cur.tex[1]], ['uS', cur.tex[2]], ['uS0', prev.tex[2]]]); else this.quadPass(this.pr.copy, [['uT', cur.tex[0]]]);
    }
    // resolve and accumulate
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); const dst = this.ping ? T.a0 : T.a1, src = this.ping ? T.a1 : T.a0; this.ping ^= 1; gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); p = this.pr.resolve; gl.useProgram(p.p);
    gl.uniform1f(p.u.uN, i); gl.uniform1f(p.u.uOutline, l.outline * this.h / 700); gl.uniform2f(p.u.uRes, this.w, this.h); gl.uniform3f(p.u.uInk, ...hex(l.outlineColor)); gl.uniform1i(p.u.uLinear, linear ? 1 : 0); gl.uniform1i(p.u.uShell, l.shell ? 1 : 0); gl.uniform1i(p.u.uVol, vol ? 1 : 0); if (vol) { const v = (vols[0].s.look ?? l).vol!, B = hex(this.bg).map(x => Math.pow(x, 2.2)); gl.uniform4f(p.u.uBody, v.dens, v.milk, v.bend, 0); gl.uniform3f(p.u.uBgL, B[0], B[1], B[2]); gl.uniform1f(p.u.uHalf, 1 / this.cam.zoom); gl.uniform1i(p.u.uFine, quick ? 0 : 1); gl.uniform3f(p.u.uPz, P[10], P[14], this.cam.persp ? 1 : 0); }
    this.quadPass(p, [['uFront', T.front.tex[0]], ['uOpaqueC', T.opaque.tex[0]], ['uOpaqueG', T.opaque.tex[1]], ['uOpaqueD', T.opaque.depth!], ['uFrontG', layers ? (gFront === T.opaque ? T.opaque.tex[1] : gFront.tex[gFront.tex.length > 1 ? 1 : 0]) : T.opaque.tex[1]], ['uFrontD', gFront.depth!], ['uAcc', src.tex[0]], ...(vol ? [['uThick', T.front.tex[1]]] as [string, WebGLTexture][] : [])]);
    this.samples++; this.lastLinear = linear; this.lastVol = vol; this.lastPlain = false; this.present(null); return true;
  }
  private lastLinear = true; private lastPlain = false; private lastVol = false; private depths: [number, number] = [0, 1];
  private keep() { if (!this.t.keep) this.t.keep = this.target(this.w, this.h, 1, true); return this.t.keep; }
  /** the picture as it stands, 64 x 40, with its opacity: enough to tell a scene from an empty page */
  private proof: Uint8Array | null = null;
  private glance(): Uint8Array { const gl = this.gl, t = this.target(64, 40, 1, false, gl.RGBA8), d = new Uint8Array(4 * 64 * 40); this.present(t.fb, true, 64, 40); gl.readPixels(0, 0, 64, 40, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.free(t); return d; }
  /** the rays left out, or drew in black, most of what the raster shows */
  private empty(): boolean { const a = this.proof; if (!a) return false; const b = this.glance(); let n = 0, lost = 0; for (let i = 0; i < a.length; i += 4) if (a[i + 3] > 200) { n++; if (b[i + 3] < 40 || (b[i] + b[i + 1] + b[i + 2] < 6 && a[i] + a[i + 1] + a[i + 2] > 60)) lost++; } return n > 12 && lost > .6 * n; }
  private present(fb: WebGLFramebuffer | null, alpha = this.alpha, W = this.w, H = this.h) {
    const gl = this.gl, p = this.pr.final; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.useProgram(p.p); gl.uniform1i(p.u.uLinear, this.lastLinear ? 1 : 0); gl.uniform1i(p.u.uVol, this.lastVol ? 1 : 0); gl.uniform1i(p.u.uPlain, this.lastPlain ? 1 : 0); gl.uniform1i(p.u.uAlpha, alpha ? 1 : 0); gl.uniform1i(p.u.uDeep, this.look?.panels ? 1 : 0); gl.uniform3f(p.u.uBg, ...hex(this.bg)); this.quadPass(p, [['uT', (this.ping ? this.t.a1 : this.t.a0).tex[0]]]);
  }
  /** renders the current view at another size, without touching the one on screen */
  async capture(w: number, h: number, n: number, transparent: boolean, tick?: (f: number) => void): Promise<Blob> {
    const o = { w: this.w, h: this.h, a: this.alpha, s: this.samples }, max = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number, k = Math.min(1, max / Math.max(w, h));
    while (!this.ready()) await new Promise(r => setTimeout(r, 10)); let b: Blob | null = null;
    try {
    this.alpha = transparent; this.exporting = true; this.rt.slice = 90; this.resize(w * k, h * k); this.reset(); const rest = () => new Promise(r => setTimeout(r));
    if (this.traceable()) { while (!this.rt.prepare(this.showMolecule) && this.traceable()) await rest(); }
    if (this.traceable()) { if (!this.rt.sound) { this.sample(true); this.proof = this.glance(); this.samples = 0; } this.warm = 1e6; while (this.samples < n && this.traceable()) { if (!this.sample()) { tick?.(this.samples / n); await rest(); } } } // a batch at a time: the driver never waits two seconds
    for (let i = this.samples; i < n; i++) { this.sample(); if (i % 4 === 3) { this.gl.finish(); tick?.((i + 1) / n); await rest(); } }
        const c = this.canvas as HTMLCanvasElement; b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
    } finally { this.exporting = false; this.rt.slice = 28; this.alpha = o.a; this.resize(o.w, o.h); this.reset(); }
    if (!b || this.gl.isContextLost()) throw new Error('The image is too large for this graphics card.'); return b;
  }
  /** compiles everything once on a canvas nobody sees, while the welcome page is shown: the driver keeps the result, and the first molecule appears at once */
  static async preheat(l: Look) {
    try { const r = new Renderer(new OffscreenCanvas(8, 8)); while (!r.ready()) await new Promise(f => setTimeout(f, 30)); await r.rt.preheat(l); r.dispose(); } catch { /* the real one will tell */ }
  }
  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
function inverseRigid(m: M4): M4 { const o = new Float32Array(16); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c]; for (let r = 0; r < 3; r++) o[12 + r] = -(m[r * 4] * m[12] + m[r * 4 + 1] * m[13] + m[r * 4 + 2] * m[14]); o[15] = 1; return o; }
