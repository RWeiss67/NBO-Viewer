import type { M4, V3 } from '../render/math';
import { hex } from '../render/math';
import { MESH_VS, PRIM_VS, QUAD_VS } from '../render/shaders';
import type { SceneSurface } from '../render/renderer';
import type { Look } from '../render/styles';
import { merge, meshPart, moleculePart, type Part } from './bvh';
import { CEL_FS, celScene } from './cel';
import { medium, mediumTexels } from './media';
import { molMaterial, molUniforms, type MolJob } from './molecule';
import { cloudPart, fatOf, netPart } from './fine';
import { withParts } from './path';
import { body, molBody, toon } from './plain';
import { GBUF_FS, SOLID_FS } from './rt_shaders';

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
export interface Job { V: M4; P: M4; IV: M4; MK: M4; MD: M4; /** in the world */ key: V3; dome: V3; persp: boolean; keyI: number; domeI: number; mol?: MolJob; /** the page behind the picture, as displayed */ page: V3; n: number; w: number; h: number; /** Mesh: radius of the hairlines, angstrom */ line: number; /** Cel: ink as displayed, half-width in pixels (a true width: 1.5 px in all for 700 px of height); size of a pixel, angstrom */ ink: [number, number, number, number]; pixel: number }
const lin = (c: V3) => c.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4) as V3, fr = (x: number) => x - Math.floor(x);
const NODE_W = 2048, PRIM_W = 1536, MATS = 64, GUARD = 'nbov.rays', /** as in Renderer.material() */ MOL_PANELS = .7;

type Body = { look: Look; opacity: number; solid: boolean };
/** A family of looks and the shader that traces it. One program each, compiled when first needed: a single one for all would take the Windows compiler many seconds */
export interface Family { id: string; fs: string; /** follows the way from the eye too, no picture by raster first */ whole?: boolean; /** gives colours as displayed, no tone curve after it */ display?: boolean; /** draws the outline of the look itself */ ink?: boolean }
const SOLID: Family = { id: 'solid', fs: SOLID_FS }, CEL: Family = { id: 'cel', display: true, ink: true, fs: CEL_FS }, paths = new Map<string, Family>();
/** the parts of PATH_FS that a scene needs; null: one of its bodies keeps the raster */
function pathParts(b: Body[], l: Look): string[] | null {
  if (l.molMode === 3 || (b.length && ![0, 1, 6].includes(l.mode)) || (b.length > 32 && b.some(x => medium(x.look, x.opacity)))) return null;
  if (!b.every(({ look: k, opacity: a, solid }) => solid && !k.lines && (k.cloud || k.mesh || medium(k, a) || (k.mode <= 1 && !k.sss && !k.vol) || (toon(k) && a >= .999)))) return null;
  const has = (f: (k: Look, a: number) => unknown) => b.some(x => f(x.look, x.opacity)), fine = (k: Look) => !!(k.mesh || k.cloud);
  return ([['VEIL', has(k => k.mode === 0 && !fine(k))], ['WALL', !!l.glass || has(k => k.glass && k.mode === 1)], ['MEDIA', has(medium)], ['PLAIN', !!molBody(l) || has((k, a) => body(k, a) || toon(k))], ['FINE', has(fine)], ['MOL', l.molMode !== 1 || !!l.fog || !!l.inkA || !!l.inkB || !!l.outline]] as [string, boolean][]).filter(x => x[1]).map(x => x[0]);
}
/** who draws this scene. b: every visible body (its look, its opacity) · l: the look of the whole */
export function familyOf(b: Body[], l: Look): Family | null {
  if (l.panels && l.molMode === 1 && !l.fog && !l.inkA && !l.inkB && !l.outline && b.length && b.every(({ look: k, opacity, solid }) => k.mode === 1 && !body(k, opacity) && !k.glass && !k.sss && !k.vol && !k.cloud && !k.mesh && !k.lines && solid && opacity >= .999)) return SOLID;
  if (b.length && celScene(b, l)) return CEL; const parts = pathParts(b, l); if (!parts) return null;
  const id = ['path', ...parts].join(' '); if (!paths.has(id)) paths.set(id, { id, whole: true, fs: withParts(parts) }); return paths.get(id)!;
}

/** Secondary rays for opaque looks of mode 1. First hit: raster. Everything that can fail leaves the raster look in place. */
export class RayPass {
  /** null: still being prepared · true · false: given up, see why */ ok: boolean | null = null; why = '';
  bounces = 1; clamp = 6; amb = .02; coatRough = .05; /** wanted time of one batch, ms */ slice = 28;
  g: { mesh: Prog; prim: Prog } | null = null; edges: number[] = []; rays = 0;
  private traces = new Map<string, Prog>(); private fam: Family = SOLID; private get trace() { return this.traces.get(this.fam.id) ?? null; } private raw: { p: WebGLProgram; sh: WebGLShader[] }[] | null = null; private par: { COMPLETION_STATUS_KHR: number } | null;
  private cache = new WeakMap<Float32Array, Part>(); /** Mesh and Cloud, by their points */ private fines = new Map<Float32Array, Part>(); private fat = .01; get whole() { return !!this.fam.whole; } get display() { return !!this.fam.display; } get ink() { return !!this.fam.ink; } /** the picture is shown without the curve neutral(): the colours of mode 0 are those of the screen */ get plain() { return this.list.length ? this.look.mode === 0 : this.look.molMode === 0; } private mol: Part | null = null; private molSrc: [number[], number[]] = [[], []]; private list: SceneSurface[] = []; private stale = true; private matsStale = true; private look!: Look;
  private tex: Record<string, { t: WebGLTexture; h: number }> = {}; private vao: WebGLVertexArrayObject;
  private px = 128 * 128; private credit = 128 * 128; private fence: WebGLSync | null = null; private t0 = 0; private cur = { x: 0, y: 0, s: 128 };

  constructor(private gl: WebGL2RenderingContext, force = false) {
    this.par = gl.getExtension('KHR_parallel_shader_compile'); this.vao = gl.createVertexArray()!; const d = gl.getExtension('WEBGL_debug_renderer_info'), name = String(d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '');
    if (!force && /swiftshader|llvmpipe|software|basic render/i.test(name)) this.off('no graphics card');
    try { if (!force && localStorage.getItem(GUARD) === 'trying') this.off('the last attempt stopped the graphics driver'); } catch { /* no storage */ }
    try { addEventListener('pagehide', () => { try { localStorage.removeItem(GUARD); } catch { /* */ } }); } catch { /* */ } // a window closed by hand is no crash
  }
  private off(why: string) { this.ok = false; this.why = why; }
  /** families whose picture was compared once with that of the raster: a driver may take a shader without a word and draw nothing */ private good = new Set<string>();
  /** the shader of this family is still with the driver: half a minute at worst, once, on some cards */ get coming() { return this.ok !== false && !this.trace; }
  get sound() { return this.good.has(this.fam.id); } judge(ok: boolean) { if (ok) this.good.add(this.fam.id); else { this.off('the graphics card returned an empty picture'); try { localStorage.removeItem(GUARD); } catch { /* */ } } }
  /** after a failure, on request of the user */ retry() { try { localStorage.removeItem(GUARD); } catch { /* */ } this.ok = null; this.why = ''; this.raw = null; }

  /** the family that draws the next samples */ use(f: Family) { if (f !== this.fam) { this.fam = f; this.raw = null; } }
  // ---------- programs, compiled without waiting
  private compile(): boolean {
    const gl = this.gl; if (this.trace) return true;
    if (!this.raw) { this.raw = [[MESH_VS, GBUF_FS], [PRIM_VS, GBUF_FS], [QUAD_VS, this.fam.fs]].map(([v, f]) => { const p = gl.createProgram()!, sh = [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].map(([t, s]) => { const o = gl.createShader(t as number)!; gl.shaderSource(o, s as string); gl.compileShader(o); gl.attachShader(p, o); return o; }); gl.linkProgram(p); return { p, sh }; }); return false; }
    if (this.par && this.raw.some(r => !gl.getProgramParameter(r.p, this.par!.COMPLETION_STATUS_KHR))) return false;
    const out: Prog[] = []; for (const r of this.raw) { if (!gl.getProgramParameter(r.p, gl.LINK_STATUS)) { this.off('shader: ' + (r.sh.map(s => gl.getShaderInfoLog(s)).join(' ') || gl.getProgramInfoLog(r.p))); return false; } r.sh.forEach(s => gl.deleteShader(s)); const u: Prog['u'] = {}; for (let i = 0; i < gl.getProgramParameter(r.p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(r.p, i)!; u[a.name] = gl.getUniformLocation(r.p, a.name); } out.push({ p: r.p, u }); }
    this.g = { mesh: out[0], prim: out[1] }; this.traces.set(this.fam.id, out[2]); this.raw = null; return true;
  }

  /** compiles the shader of a look ahead of time */
  async preheat(l: Look) { if (this.ok === false) return; for (const f of [familyOf([{ look: l, opacity: l.opacity, solid: true }], l)]) if (f) { this.use(f); while (!this.compile() && this.ok !== (false as boolean | null)) await new Promise(r => setTimeout(r, 30)); } }
  // ---------- scene
  setMolecule(s: number[], b: number[]) { this.molSrc = [s, b]; this.mol = null; this.stale = true; }
  setSurfaces(list: SceneSurface[]) { this.list = list; this.stale = this.matsStale = true; }
  setLook(l: Look) { this.look = l; this.matsStale = true; }
  /** a little of the work at each call (one tree at most); true once rays can start */
  prepare(showMolecule = true): boolean {
    if (this.ok === false || !this.compile()) return false;
    if (this.stale) {
      this.mol ??= moleculePart(...this.molSrc); const kind = (s: SceneSurface) => { const k = s.look ?? this.look; return k.cloud && s.cloud ? 2 : k.mesh ? 1 : 0; }, key = (s: SceneSurface) => kind(s) === 2 ? s.cloud!.pos : s.pos, fat = fatOf(this.molSrc[0]); if (fat !== this.fat) { this.fat = fat; this.fines.clear(); } for (const k of [...this.fines.keys()]) if (!this.list.some(s => key(s) === k && kind(s))) this.fines.delete(k);
      for (const s of this.list) { const k = kind(s); if (k ? this.fines.has(key(s)) : this.cache.has(s.pos)) continue; if (k) this.fines.set(key(s), k === 2 ? cloudPart(s.cloud!.pos, s.cloud!.r) : netPart(s.pos, s.nor, s.idx, s.col, fat, this.list.length > 40 || s.idx.length > 9000 ? 2 : this.list.length > 16 || s.idx.length > 3000 ? 3 : 4)); else this.cache.set(s.pos, meshPart(s.pos, s.nor, s.idx, s.col)); return false; }
      const parts = [showMolecule ? this.mol : moleculePart([], []), ...this.list.map(s => kind(s) ? this.fines.get(key(s))! : this.cache.get(s.pos)!)], m = merge(parts); this.edges = parts.map(p => p.edge);
      if (parts.length + 1 > MATS || m.n >= 1 << 21 || Math.ceil(m.n / 512) > this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)) { this.off('scene too large'); return false; }
      this.up('node', NODE_W, m.nodes); this.up('prim', PRIM_W, m.prim); this.up('attr', PRIM_W, m.attr); this.stale = false;
    }
    if (this.matsStale) {
      const T = 20, d = new Float32Array(T * MATS), l = this.look; for (const rod of [false, true]) d.set([...molMaterial(l, rod, MOL_PANELS), 0, 0, 0, molBody(l)], rod ? T : 0); // 0 atoms, 1 bonds, then the surfaces; see path.ts
      this.list.forEach((s, i) => { const k = s.look ?? l, a = s.opacity ?? k.opacity, fine = !!(k.mesh || k.cloud), thin = !k.cloud && (!!k.mesh || k.mode === 0 || a < .999), at = T * (i + 2); if (medium(k, a)) { d.set(mediumTexels(k, lin(hex(s.color)), a), at); return; }
        d.set([...lin(hex(s.color)), thin ? 1 : 0, k.mesh ? .3 : k.coat, k.mesh ? .1 : k.rough, fine ? 0 : 1, k.panels ? 1 : l.panels ? .7 : 0, a, Math.max(a, k.rim), k.rimPow, k.back, k.spec ?? 1, k.mode, 0, 0, k.mode === 0 && !fine ? 1 : 0, ...(k.glass && k.mode === 1 && thin && !fine ? [k.glass.pigment, k.glass.wall] : [0, 0]), body(k, a)], at); });
      this.up('mat', 5 * MATS, d); this.matsStale = false;
    }
    this.ok = true; return true;
  }
  private up(name: string, w: number, d: Float32Array) {
    const gl = this.gl, h = Math.max(1, Math.ceil(d.length / 4 / w)); let e = this.tex[name]; gl.activeTexture(gl.TEXTURE0);
    if (!e || e.h < h) { if (e) gl.deleteTexture(e.t); e = this.tex[name] = { t: gl.createTexture()!, h: Math.ceil(h * 1.25) }; gl.bindTexture(gl.TEXTURE_2D, e.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, e.h); for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST); }
    gl.bindTexture(gl.TEXTURE_2D, e.t); const full = Math.floor(d.length / 4 / w), rest = d.length / 4 - full * w; if (full) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, full, gl.RGBA, gl.FLOAT, d, 0); if (rest) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, full, rest, 1, gl.RGBA, gl.FLOAT, d, full * w * 4);
  }

  // ---------- one sample, in as many batches as the graphics card needs
  start() { this.cur = { x: 0, y: 0, s: 0 }; }
  /** false: come back later (the card is busy, or its share of this frame is used up). A fence only opens between two tasks of the browser */
  step(j: Job, g: { tex: WebGLTexture[]; depth?: WebGLTexture }, out: WebGLFramebuffer, shK: WebGLTexture, shD: WebGLTexture): boolean {
    const gl = this.gl, c = this.cur;
    if (this.fence) { const s = gl.clientWaitSync(this.fence, 0, 0); if (s === gl.TIMEOUT_EXPIRED) return false; gl.deleteSync(this.fence); this.fence = null; const dt = performance.now() - this.t0; this.px = Math.max(4096, Math.min(1 << 26, this.px * (dt < .7 * this.slice ? 1.7 : Math.min(1.2, Math.max(.2, this.slice / dt))))); this.credit = this.px; }
    if (c.x === 0 && c.y === 0) try { if (j.n === 0) localStorage.setItem(GUARD, 'trying'); else if (j.n === 2) localStorage.removeItem(GUARD); } catch { /* */ }
    const { p, u } = this.trace!; gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, out); gl.viewport(0, 0, j.w, j.h); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.vao);
    ([['uG0', g.tex[0]], ['uG1', g.tex[1]], ['uGD', g.depth!], ['uNode', this.tex.node.t], ['uPrim', this.tex.prim.t], ['uAttr', this.tex.attr.t], ['uMat', this.tex.mat.t], ['uShK', shK], ['uShD', shD]] as [string, WebGLTexture][]).forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[n], i); });
    gl.uniformMatrix4fv(u.uIPV, false, invert(mul4(j.P, j.V))); gl.uniformMatrix4fv(u.uV, false, j.V); gl.uniformMatrix4fv(u.uMK, false, j.MK); gl.uniformMatrix4fv(u.uMD, false, j.MD); gl.uniform3f(u.uEye, j.IV[12], j.IV[13], j.IV[14]); gl.uniform3f(u.uFwd, j.IV[8], j.IV[9], j.IV[10]); gl.uniform1i(u.uPersp, j.persp ? 1 : 0); gl.uniform2f(u.uRes, j.w, j.h);
    gl.uniform3f(u.uKeyDir, ...j.key); gl.uniform3f(u.uDomeDir, ...j.dome); gl.uniform1f(u.uKey, j.keyI); gl.uniform1f(u.uDome, j.domeI); gl.uniform1f(u.uAmb, this.amb); gl.uniform1f(u.uClamp, this.clamp); gl.uniform1f(u.uCoatR, this.coatRough); gl.uniform1i(u.uN, j.n); molUniforms(gl, u, j.mol); gl.uniform1i(u.uPlain, this.plain ? 1 : 0); gl.uniform1f(u.uLine, Math.min(j.line, this.fat));
    gl.uniform3f(u.uPage, ...lin(j.page)); gl.uniform1f(u.uRoom, this.look.glass ? this.look.glass.wall > .05 ? 2 : 1 : 0); gl.uniform4f(u.uInk, ...j.ink); gl.uniform1f(u.uStep, j.pixel);
    const n = j.n + 1; gl.uniform1i(u.uBounces, Math.max(1, this.bounces)); gl.uniform4f(u.uR, fr(n * .7548776662466927), fr(n * .5698402909980532), fr(.5 + n * .7548776662466927), fr(.5 + n * .5698402909980532)); // R2; two pairs, each stratified by itself
    gl.enable(gl.SCISSOR_TEST);
    while (c.y < j.h && this.credit > 0) { if (c.x === 0) c.s = Math.max(64, Math.min(512, Math.round(Math.sqrt(this.px / 4) / 64) * 64)); gl.scissor(c.x, c.y, c.s, c.s); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.flush(); this.credit -= c.s * c.s; c.x += c.s; if (c.x >= j.w) { c.x = 0; c.y += c.s; } }
    gl.disable(gl.SCISSOR_TEST); if (this.credit <= 0) { this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); this.t0 = performance.now(); }
    for (let i = 0; i < 9; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); } // the raster passes draw into some of these: left bound, they would be refused as a feedback loop
    return c.y >= j.h;
  }
  /** the share of this frame is not used up: another sample may start at once */ get room() { return !this.fence; }
}
function mul4(a: M4, b: M4): number[] { const o: number[] = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o.push(s); } return o; }
/** general inverse, in double precision (Gauss-Jordan) */
export function invert(m: ArrayLike<number>): Float32Array {
  const a = [0, 1, 2, 3].map(r => [m[r], m[4 + r], m[8 + r], m[12 + r], ...[0, 1, 2, 3].map(c => c === r ? 1 : 0)]);
  for (let c = 0; c < 4; c++) { let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r; [a[c], a[p]] = [a[p], a[c]]; const d = a[c][c]; a[c] = a[c].map(v => v / d); for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; a[r] = a[r].map((v, k) => v - f * a[c][k]); } }
  const o = new Float32Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r][4 + c]; return o;
}
