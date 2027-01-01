import { effect, signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './icons';
import { Btn } from './ui';
import { Renderer } from './render/renderer';
import { add, cross, len, mul, norm, qaxis, qfrom, qmul, qnorm, qrot, sub, type Q, type V3 } from './render/math';
import { drawRadius } from './render/elements';
import { atomPoints, bestView, hiddenH, molecule as buildMol, passes, surfaceList } from './scene';
import { contour, path, raster, split } from './figure/raster';
import { mmul } from './render/math';
import * as S from './state';
import { calc, camera, doc, edit, fmt, hover, label, layerColors, look, molecule, sel, surfaces, tool, work } from './state';

export const view: { r: Renderer | null; dirty: boolean; touched: boolean; spin: boolean; wake: () => void; ms: number } = { r: null, dirty: true, touched: false, spin: false, wake: () => {}, ms: 0 };
export const viewTick = S.camera; export const refine = S.progress;
const angle = (a: V3, b: V3, c: V3) => { const u = norm(sub(a, b)), v = norm(sub(c, b)); return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * 180 / Math.PI; };
export function measure(m: number[]): { text: string; at: V3 } | null {
  const c = calc.value; if (!c) return null; const p = m.map(i => c.atoms[i]?.pos); if (p.some(x => !x)) return null;
  if (m.length === 2) return { text: fmt(len(sub(p[0], p[1])), 3) + ' Å', at: mul(add(p[0], p[1]), .5) };
  if (m.length === 3) return { text: fmt(angle(p[0], p[1], p[2]), 1) + '°', at: add(p[1], mul(norm(add(norm(sub(p[0], p[1])), norm(sub(p[2], p[1])))), .75)) };
  const b1 = sub(p[1], p[0]), b2 = sub(p[2], p[1]), b3 = sub(p[3], p[2]), n1 = cross(b1, b2), n2 = cross(b2, b3), m1 = cross(n1, norm(b2)); const x = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2], y = m1[0] * n2[0] + m1[1] * n2[1] + m1[2] * n2[2];
  return { text: fmt(-Math.atan2(y, x) * 180 / Math.PI, 1) + '°', at: mul(add(p[1], p[2]), .5) };
}
const bgOf = () => look.value.bg;
/** The page of a figure has its own framing; the orientation is common */
const paged = (w: S.Work) => w === 'figure' || w === 'map'; const free = { zoom: 0, pan: [0, 0] as [number, number], touched: false, q: [0, 0, 0, 1] as Q, size: [1, 1] as [number, number] };
S.leaving.value = (from, to) => {
  const r = view.r; if (!r) return; if (paged(from) === paged(to)) return;
  if (paged(to)) { Object.assign(free, { zoom: r.cam.zoom, pan: [...r.cam.pan], touched: view.touched, q: [...r.cam.q], size: r.size }); if (!view.touched) queueMicrotask(() => fitView()); else { const [a, b] = doc.peek().fig.ratio.split(':').map(Number); r.cam.zoom *= Math.min(1, a / b / (free.size[0] / free.size[1])); } }
  else if (free.zoom) { const turned = free.q.some((v, i) => Math.abs(v - r.cam.q[i]) > 1e-4); r.cam.zoom = free.zoom; r.cam.pan = [...free.pan]; view.touched = free.touched; if (turned && !free.touched) queueMicrotask(() => fitView()); }
  view.wake();
};
/** orbitals under a point of the picture (CSS pixels), nearest first */
function orbitalsAt(x: number, y: number, W: number, H: number): { id: string; z: number }[] {
  const r = view.r; if (!r) return []; const { V, P } = r.matrices([0, 0], W, H), M = mmul(P, V), out: { id: string; z: number }[] = [];
  for (const l of doc.peek().layers) { const s = surfaces.peek()[l.id]; if (!s || l.hidden) continue; let best = 9;
    for (const m of [s.pos, s.neg]) { const n = m.pos.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n); for (let i = 0; i < n; i++) { const a = m.pos[3 * i], b = m.pos[3 * i + 1], c = m.pos[3 * i + 2], w = M[3] * a + M[7] * b + M[11] * c + M[15]; X[i] = ((M[0] * a + M[4] * b + M[8] * c + M[12]) / w * .5 + .5) * W - x; Y[i] = (.5 - (M[1] * a + M[5] * b + M[9] * c + M[13]) / w * .5) * H - y; Z[i] = (M[2] * a + M[6] * b + M[10] * c + M[14]) / w; }
      for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t], b = m.idx[t + 1], c = m.idx[t + 2], u = X[a] * Y[b] - X[b] * Y[a], v = X[b] * Y[c] - X[c] * Y[b], w = X[c] * Y[a] - X[a] * Y[c]; if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue; const z = Math.min(Z[a], Z[b], Z[c]); if (z < best) best = z; } }
    if (best < 9) out.push({ id: l.id, z: best }); }
  return out.sort((a, b) => a.z - b.z);
}
export const over = signal<{ name: string; x: number; y: number } | null>(null);
export function fitView(best = false, glide = false) {
  const r = view.r; if (!r || !calc.peek() || r.size[0] < 10) return; const pts: V3[] = [], w: { p: V3; w: number }[] = [], at = atomPoints(); at.forEach(p => w.push({ p, w: 1 }));
  const c = calc.peek()!; c.atoms.forEach(a => { const e = drawRadius(a.symbol) * .25; for (const s of [-1, 1]) pts.push(add(a.pos, [s * e, s * e, s * e])); });
  for (const l of doc.peek().layers) { const s = surfaces.peek()[l.id]; if (!s || l.hidden) continue; for (const m of [s.pos, s.neg]) { const n = m.pos.length / 3, st = Math.max(1, Math.floor(n / 160)); for (let i = 0; i < n; i += st) { const p: V3 = [m.pos[3 * i], m.pos[3 * i + 1], m.pos[3 * i + 2]]; pts.push(p); w.push({ p, w: at.length * 2.6 / Math.max(1, n / st) / doc.peek().layers.length }); } } }
  if (best) { const q = bestView(w); if (glide) { const o = r.cam.q; r.cam.q = q; fitTo(); r.cam.q = o; turnTo(q); view.touched = false; return; } r.cam.q = q; } fitTo(); view.touched = false; view.wake(); function fitTo() { const r = view.r!; const f = doc.peek().fig, [a, b] = f.ratio.split(':').map(Number), page = paged(work.peek()), fig = work.peek() === 'figure', [W, H] = page ? [1000, 1000 * b / a] : r.size;
    // the free part of the page: between the title and the note
    const t = fig ? f.text : 1, T = fig && f.title ? .055 * t * a / b : 0, B = fig && f.note ? .035 * t * a / b : 0, h = Math.max(.3, 1 - T - B);
    r.fit(pts, page ? 1.14 : 1.13, undefined, W, H * h); r.cam.zoom *= h; r.cam.pan = [r.cam.pan[0], r.cam.pan[1] + (B - T) / r.cam.zoom]; }
}
export function axis(k: 0 | 1 | 2) { const r = view.r; if (!r) return; const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1]; turnTo(qfrom(k === 0 ? [Y, Z, X] : k === 1 ? [Z, X, Y] : [X, Y, Z])); }
let anim = 0;
export function turnTo(q: Q) { const r = view.r!; const a = r.cam.q, s = a[0] * q[0] + a[1] * q[1] + a[2] * q[2] + a[3] * q[3] < 0 ? -1 : 1, t0 = performance.now(); cancelAnimationFrame(anim); const f = () => { const t = Math.min(1, (performance.now() - t0) / 260), e = 1 - (1 - t) ** 3; r.cam.q = qnorm([0, 1, 2, 3].map(i => a[i] * (1 - e) + s * q[i] * e) as Q); view.wake(); if (t < 1) anim = requestAnimationFrame(f); }; f(); }

export function Viewport({ overlay = true, labels = true }: { overlay?: boolean; labels?: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), err = useSignal(''), size = useSignal<[number, number]>([10, 10]);
  useEffect(() => {
    let r: Renderer; try { r = new Renderer(cv.current!); } catch (e) { err.value = (e as Error).message; return; } const saved = view.r?.cam, rad = view.r?.radius; view.r = r; if (saved) { r.cam = saved; r.radius = rad!; }
    (window as any).nbov = view; let seen = '', raf = 0, moving = 0, lvl = 1, batch = 1, last = 0, slow = 0, rest = 0, cost = 0, drew = false, alive = true;
    const target = passes, onScreen = () => !!box.current && getComputedStyle(box.current).visibility !== 'hidden';
    const loop = (t: number) => {
      raf = 0; if (!alive || !onScreen()) return; if (r.busy) { raf = requestAnimationFrame(loop); return; } try { if (!r.ready()) { raf = requestAnimationFrame(loop); return; } } catch (e) { err.value = (e as Error).message; return; } if (view.spin) { r.cam.q = qnorm(qmul(qaxis([0, 1, 0], .006), r.cam.q)); moving = t; camera.value++; }
      if (drew) { drew = false; cost = t - last; if (cost > 60) rest = t + Math.min(400, cost); }
      const ck = [...r.cam.q, r.cam.zoom, ...r.cam.pan, ...r.cam.target].join(); if (ck !== seen) { seen = ck; r.reset(); } const mv = t - moving < 120; if (mv) { const dt = t - last; if (dt > 34) { if (++slow > 2 && lvl > 0) { lvl--; slow = 0; } } else if (dt < 19 && dt > 0) { if (--slow < -24 && lvl < 3) { lvl++; slow = 0; } } r.reset(); const n = [1, 1, 2, 4][lvl]; for (let i = 0; i < n; i++) r.sample(lvl === 0 || ![1, 6, 7].includes(look.peek().mode)); }
      else if (r.samples >= target() && (!r.awaiting || !r.call())) { /* finished, or its shader is still being compiled */ }
      else if (t < rest) { /* a slow card: as much time for the rest of the window as for the picture */ }
      else if (S.busy.peek() || r.drawing()) { /* a file is being read, or the card has not finished: the rest of the window comes first */ }
      else { const t0 = performance.now(); batch = r.samples < 4 ? 1 : Math.max(1, Math.min(8, batch * (r.late < 2 && cost < 24 ? 1.25 : .5))); const n = r.tracing ? 8 : Math.round(batch); for (let i = 0; i < n && (r.samples < target() || r.awaiting); i++) if (!r.sample()) break; drew = !r.tracing; if (drew) r.mark(); view.ms = performance.now() - t0; }
      last = t; S.progress.value = mv ? 0 : Math.min(1, r.samples / target()); if (mv || r.samples < target() || view.spin || r.awaiting) raf = requestAnimationFrame(loop);
    };
    view.wake = () => { moving = performance.now(); camera.value++; if (!raf) raf = requestAnimationFrame(loop); }; const still = () => { r.reset(); if (!raf) raf = requestAnimationFrame(loop); };
    const ro = new ResizeObserver(() => { const b = box.current; if (!b) return; const w = b.clientWidth, h = b.clientHeight, k = Math.min(2, devicePixelRatio || 1); if (w < 10) return; size.value = [w, h]; r.resize(w * k, h * k); if (!view.touched) fitView(); camera.value++; still(); }); ro.observe(box.current!);
    let shown = '', fitted = '';
    const stop = [
      effect(() => { const c = calc.value, d = doc.value, l = look.value; if (!c) return; r.bg = bgOf(); r.rays = d.style.rays; r.cam.persp = d.style.persp; r.setLook(look.value); const m = buildMol(d, c.atoms, c.links, S.regionOf.value, l, l.bg); r.setMolecule(m.atoms, m.bonds); if (shown !== c.id) { const first = shown === '' && saved; shown = c.id; if (!first) { view.touched = false; r.cam.q = bestView(c.atoms.map(a => ({ p: a.pos, w: 1 }))); fitView(); fitted = ''; } else fitted = c.id + doc.peek().layers.map(l => l.id).join(); } still(); }),
      effect(() => { const d = doc.value, map = work.value === 'map'; surfaces.value; const list = map || S.bare.value ? [] : surfaceList(d); r.setSurfaces(list); const set = shown + d.layers.map(l => l.id).join(); if (list.length && fitted !== set && d.layers.every(l => l.hidden || surfaces.peek()[l.id])) { const again = fitted !== '' && fitted.startsWith(shown); fitted = set; if (!view.touched) fitView(true, again); } still(); }),
    ];
    stop.push(effect(() => { work.value; doc.value.fig.mode; doc.value.map.view; S.bare.value; requestAnimationFrame(() => { if (alive && !raf && onScreen()) raf = requestAnimationFrame(loop); }); }));
    { let ratio = ''; stop.push(effect(() => { const F = doc.value.fig, q = [F.ratio, !!F.title, !!F.note, F.text > 1.2].join(); if (ratio && q !== ratio && paged(work.peek())) queueMicrotask(() => fitView()); ratio = q; })); }
    const lost = (e: Event) => { e.preventDefault(); err.value = 'The graphics driver was reset. Press F5 to draw the scene again.'; }; cv.current!.addEventListener('webglcontextlost', lost);
    return () => { alive = false; cancelAnimationFrame(raf); ro.disconnect(); stop.forEach(f => f()); view.wake = () => {}; cv.current?.removeEventListener('webglcontextlost', lost); r.dispose(); };
  }, []);
  const orbs = (e: PointerEvent | MouseEvent) => { if (work.peek() === 'map' || S.bare.peek()) return []; const b = cv.current!.getBoundingClientRect(); return orbitalsAt(e.clientX - b.left, e.clientY - b.top, b.width, b.height); };
  /** nearest atom under the pointer; with a depth, only if it is in front of it */
  const at = (e: PointerEvent | MouseEvent, front = 9): number | null => {
    const r = view.r, c = calc.peek(); if (!r || !c) return null; const b = cv.current!.getBoundingClientRect(), k = r.size[0] / b.width, x = (e.clientX - b.left) * k, y = (e.clientY - b.top) * k, ppa = r.size[1] / 2 * r.cam.zoom; let best = null as number | null, z = front;
    c.atoms.forEach((a, i) => { if (hiddenH(doc.peek(), c.atoms, c.links, i)) return; const p = r.project(a.pos), R = Math.max(8 * k, drawRadius(a.symbol) * .27 * ppa); if (Math.hypot(p[0] - x, p[1] - y) < R && p[2] < z) { z = p[2]; best = i; } }); return best;
  };
  const drag = useRef<{ x: number; y: number; pan: boolean; moved: number } | null>(null);
  const down = (e: PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey, moved: 0 }; };
  const move = (e: PointerEvent) => {
    const g = drag.current, r = view.r; if (!r) return; if (!g) { const o = tool.peek() === 'select' ? orbs(e) : [], a = at(e, o[0]?.z); if (a !== hover.peek()) hover.value = a; const l = a === null && o.length ? doc.peek().layers.find(x => x.id === o[0].id) : undefined, b = cv.current!.getBoundingClientRect(); over.value = l ? { name: l.name, x: e.clientX - b.left, y: e.clientY - b.top } : null; return; } const dx = e.clientX - g.x, dy = e.clientY - g.y; g.x = e.clientX; g.y = e.clientY; g.moved += Math.abs(dx) + Math.abs(dy); if (g.moved < 4) return; view.touched = true;
    if (g.pan) { const u = 2 / r.cam.zoom / cv.current!.clientHeight; r.cam.pan = [r.cam.pan[0] + dx * u, r.cam.pan[1] - dy * u]; }
    else if (e.ctrlKey) r.cam.q = qnorm(qmul(qaxis([0, 0, 1], -dx * .008), r.cam.q)); else r.cam.q = qnorm(qmul(qaxis([dy, dx, 0], Math.hypot(dx, dy) * .0085), r.cam.q)); view.wake();
  };
  const up = (e: PointerEvent) => { const g = drag.current; drag.current = null; if (!g || g.moved >= 4 || g.pan && e.button === 2) return; const many = e.shiftKey || e.ctrlKey || e.metaKey, o = tool.peek() === 'select' && !many ? orbs(e) : [], a = at(e, o[0]?.z); over.value = null; if (a !== null || !o.length) { if (a === null && !many) S.target.value = null; pick(a ?? (many ? at(e) : null), many); return; } sel.value = []; const k = o.findIndex(x => x.id === S.target.peek()); S.focusOrbital(o[(k + 1) % o.length].id); };
  const wheel = (e: WheelEvent) => { e.preventDefault(); const r = view.r; if (!r) return; r.cam.zoom *= Math.exp(-e.deltaY * (e.deltaMode ? .03 : .0011)); view.touched = true; view.wake(); };
  useEffect(() => { const c = cv.current!; c.addEventListener('wheel', wheel, { passive: false }); return () => c.removeEventListener('wheel', wheel); }, []);
  return <div class={'vp' + (hover.value !== null || over.value ? ' hot' : '')} ref={box}>
    <canvas ref={cv} tabIndex={0} aria-label="3D view of the molecule and its orbitals" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => { hover.value = null; over.value = null; }} onContextMenu={e => e.preventDefault()} onDblClick={e => { const a = at(e); if (a !== null) sel.value = molecule(a); }} />
    {overlay && <><Halo w={size.value[0]} h={size.value[1]} /><Overlay w={size.value[0]} h={size.value[1]} labels={labels} /></>}
    {over.value && <div class="tip2" style={{ left: over.value.x + 'px', top: over.value.y + 'px' }}>{over.value.name}</div>}
    {err.value && <div class="empty"><Icon n="warn" s={30} /><p>{err.value}</p></div>}
  </div>;
}
export function pick(a: number | null, many: boolean) {
  if (tool.peek() !== 'select') { if (a === null) return; const n = { distance: 2, angle: 3, dihedral: 4 }[tool.peek() as 'distance'], s = [...sel.peek().filter(x => x !== a), a]; if (s.length === n) { edit(d => ({ measures: [...d.measures, s] })); sel.value = []; } else sel.value = s; return; }
  if (a === null) { if (!many) sel.value = []; return; } const s = sel.peek(); sel.value = many ? (s.includes(a) ? s.filter(x => x !== a) : [...s, a]) : s.length === 1 && s[0] === a ? [] : [a];
}
/** labels, distances, selection: drawn over the image, always sharp */
/** a line around the chosen orbital */
function Halo({ w, h }: { w: number; h: number }) {
  camera.value; const id = S.target.value, l = doc.value.layers.find(x => x.id === id), s = id ? surfaces.value[id] : undefined, r = view.r; if (!l || !s || !r || l.hidden || w < 20 || work.value === 'map') return null;
  const { V, P } = r.matrices([0, 0], w, h), M = mmul(P, V), st = S.progress.value > 0 ? 2.5 : 5; let d = '';
  for (const m of [s.pos, s.neg]) { const n = m.pos.length / 3; if (!n) continue; const z = new Float32Array(n), x = new Float32Array(n), y = new Float32Array(n), q = new Float32Array(n); for (let i = 0; i < n; i++) { const a = m.pos[3 * i], b = m.pos[3 * i + 1], c = m.pos[3 * i + 2], k = M[3] * a + M[7] * b + M[11] * c + M[15]; x[i] = ((M[0] * a + M[4] * b + M[8] * c + M[12]) / k * .5 + .5) * w; y[i] = (.5 - (M[1] * a + M[5] * b + M[9] * c + M[13]) / k * .5) * h; q[i] = 1; }
    for (const idx of split(m.idx, n)) { const f = raster({ x, y, z, nx: z, ny: z, nz: q, wx: z, wy: z, wz: z, idx }, st, [0, 0, 1]); if (f) for (const c of contour(f.mask, f.w, f.h, .12)) if (c.length > 16) d += path(c, f.x0, f.y0, f.s); } }
  return <svg class="over" width={w} height={h} aria-hidden="true"><path d={d} fill="none" stroke="#fff" stroke-width="5" stroke-opacity=".9" /><path d={d} fill="none" stroke="var(--acc)" stroke-width="2" /></svg>;
}
export function Overlay({ w, h, project, labels = true }: { w: number; h: number; project?: (p: V3) => V3; labels?: boolean }) {
  camera.value; const c = calc.value, r = view.r, d = doc.value; if (!c || !r) return null; const k = r.size[0] / w || 1, P = project ?? ((p: V3): V3 => { const q = r.project(p); return [q[0] / k, q[1] / k, q[2]]; }), ppa = h / 2 * r.cam.zoom, L = d.style.label;
  const dark = parseInt(look.value.bg.slice(1, 3), 16) < 110, ink = dark ? '#fff' : '#17202b', halo = dark ? '#0e1420' : '#fff'; const p = c.atoms.map(a => P(a.pos)); const hv = hover.value;
  return <svg class="over tags" width={w} height={h} aria-hidden="true">
    {labels && d.measures.map(m => { const t = measure(m); if (!t) return null; const q = P(t.at); return <g><polyline points={m.map(i => p[i][0] + ',' + p[i][1]).join(' ')} fill="none" stroke={ink} stroke-width="1.5" stroke-dasharray="4 3" /><text x={q[0]} y={q[1] - 5} class="ms" fill={ink} stroke={halo}>{t.text}</text></g>; })}
    {S.bondTags.value.map(b => p[b.a] && p[b.b] && <text x={(p[b.a][0] + p[b.b][0]) / 2} y={(p[b.a][1] + p[b.b][1]) / 2 + 4} class="ms bt" fill={ink} stroke={halo}>{b.t}</text>)}
    {sel.value.map(i => p[i] && <circle cx={p[i][0]} cy={p[i][1]} r={Math.max(9, drawRadius(c.atoms[i].symbol) * .27 * ppa + 4)} fill="none" stroke="#2454d6" stroke-width="2.500" />)}
    {labels && c.atoms.map((a, i) => { const G = S.tagOf(L, i, a.symbol); if (!(G.symbol || G.number || G.charge) || hiddenH(d, c.atoms, c.links, i)) return null; const t = [(G.symbol ? a.symbol : '') + (G.number ? i + 1 : ''), G.charge && a.npa !== undefined ? (a.npa > 0 ? '+' : '') + fmt(a.npa, 2) : ''].filter(Boolean); return <text x={p[i][0]} y={p[i][1] + L.size * .35 - (t.length - 1) * L.size * .5} class="al" font-size={L.size} fill={ink} stroke={halo}>{t.map((x, j) => <tspan x={p[i][0]} dy={j ? L.size * 1.02 : 0}>{x}</tspan>)}</text>; })}
    {hv !== null && p[hv] && <g transform={`translate(${p[hv][0]},${p[hv][1] - Math.max(12, drawRadius(c.atoms[hv].symbol) * .27 * ppa) - 9})`}><Tip t={label(hv) + (c.atoms[hv].npa !== undefined ? `   q ${c.atoms[hv].npa! > 0 ? '+' : ''}${fmt(c.atoms[hv].npa, 3)}` : '')} /></g>}
  </svg>;
}
const Tip = ({ t }: { t: string }) => { const w = t.length * 7 + 18; return <><rect x={-w / 2} y={-20} width={w} height={22} rx={5} fill="#17202b" /><text y={-5} text-anchor="middle" fill="#fff" font-size="12">{t}</text></>; };

export function Toolbar() {
  const t = tool.value, st = doc.value.style, set = (x: S.Tool) => () => { tool.value = tool.peek() === x ? 'select' : x; sel.value = []; };
  const spin = useSignal(view.spin);
  return <div class={'tb'} role="toolbar" aria-label="View">
    <Btn icon="fit" label="Best view" kbd="F" side="t" onClick={() => fitView(true)} /><Btn icon="axisx" label="Look along X" side="t" onClick={() => axis(0)} /><Btn icon="axisy" label="Look along Y" side="t" onClick={() => axis(1)} /><Btn icon="axisz" label="Look along Z" side="t" onClick={() => axis(2)} /><Btn icon="spin" label="Rotate slowly" on={spin.value} side="t" onClick={() => { view.spin = spin.value = !view.spin; view.wake(); }} /><Btn icon="persp" label="Perspective" on={st.persp} side="t" onClick={() => S.setStyle({ persp: !st.persp })} /><hr />
    <Btn icon="cursor" label="Select atoms" on={t === 'select'} side="t" onClick={set('select')} /><Btn icon="distance" label="Measure a distance: click 2 atoms" on={t === 'distance'} side="t" onClick={set('distance')} /><Btn icon="angle" label="Measure an angle: click 3 atoms" on={t === 'angle'} side="t" onClick={set('angle')} /><Btn icon="dihedral" label="Measure a dihedral: click 4 atoms" on={t === 'dihedral'} side="t" onClick={set('dihedral')} />{doc.value.measures.length > 0 && <Btn icon="close" label="Remove the measurements" side="t" onClick={() => edit(() => ({ measures: [] }))} />}<hr />
    <Btn icon="label" label="Atom labels" on={st.label.number || st.label.symbol} side="t" onClick={() => { const on = !(st.label.number || st.label.symbol); S.setLabel({ number: on, symbol: on }); }} /><Btn icon="charge" label="Natural charges" on={st.label.charge} side="t" onClick={() => S.setLabel({ charge: !st.label.charge })} /><Btn icon="hydrogen" label="Hydrogen atoms: all, polar, none" on={st.mol.h !== 'none'} side="t" onClick={() => S.setMol({ h: st.mol.h === 'all' ? 'polar' : st.mol.h === 'polar' ? 'none' : 'all' })} />
  </div>;
}
/** what can be done with the chosen atoms: it comes with them, and goes with them */
export function Chosen() {
  const s = sel.value, w = work.value, q = calc.value?.report?.npa, n = s.length; if (!n || tool.value !== 'select' || !calc.value) return null;
  return <div class="chz" role="toolbar" aria-label="Chosen atoms"><b>{s.slice(0, 4).map(S.label).join(', ')}{n > 4 ? ` +${n - 4}` : ''}</b>{q && <small>{(x => (x > 0 ? '+' : '') + fmt(x, 3) + ' e')(s.reduce((t, i) => t + (q[i]?.q ?? 0), 0))}</small>}<hr />
    {(w === 'explore' || w === 'figure' || w === 'map') && <><Btn icon="region" text="Own style" label="Give them their own style" side="t" onClick={() => { S.addRegion(); if (w === 'explore') S.setTab('molecule'); }} /><Btn icon="opacity" text="Fade" label="Fade them" side="t" onClick={() => S.addRegion({ fade: true, name: 'Faded' })} /><Btn icon="layers" text="Fade the rest" label="Fade everything else" side="t" onClick={() => { sel.value = calc.peek()!.atoms.map((_, i) => i).filter(i => !s.includes(i)); S.addRegion({ fade: true, name: 'Background' }); }} /><Btn icon="eyeoff" text="Hide" label="Hide them" side="t" onClick={() => S.addRegion({ style: 'none', name: 'Hidden' })} /></>}
    <Btn icon="close" label="Clear" kbd="Esc" side="t" onClick={() => { sel.value = []; }} /></div>;
}
export function Legend() {
  const d = doc.value; if (!d.layers.length) return null;
  return <div class="lg">{d.layers.map(l => { const [p, n] = layerColors(l), iso = surfaces.value[l.id]; return <div class={(l.hidden ? 'off' : '') + (S.target.value === l.id ? ' on' : '')}><button type="button" class="eye" aria-label={(l.hidden ? 'Show ' : 'Hide ') + l.name} onClick={() => S.setLayer(l.id, { hidden: !l.hidden })}><Icon n={l.hidden ? 'eyeoff' : 'eye'} s={15} /></button><button type="button" class="nm" onClick={() => S.focusOrbital(S.target.peek() === l.id ? null : l.id)}><b>{l.name}</b><span class="ph"><i style={{ background: p }} />ψ+<i style={{ background: n }} />ψ−</span></button>{d.style.byFrac && iso && <em>{fmt(iso.iso, 3)}</em>}
    <button type="button" class="eye" aria-label={'Swap the phases of ' + l.name} data-tip="Swap phases" onClick={() => S.setLayer(l.id, { flip: !l.flip })}><Icon n="phase" s={15} /></button><button type="button" class="eye" aria-label={'Remove ' + l.name} onClick={() => edit(x => ({ layers: x.layers.filter(y => y.id !== l.id) }))}><Icon n="close" s={13} /></button></div>; })}</div>;
}
void qrot;
