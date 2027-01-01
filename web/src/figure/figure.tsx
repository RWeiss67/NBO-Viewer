import { signal, useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { E2 } from '../api';
import { mapList, nbo, nm, picked } from '../left';
import { add, mul, qaxis, qmul, qnorm, type V3 } from '../render/math';
import * as S from '../state';
import { calc, camera, doc, fmt, hover, look, pair, regionOf, sel, setFig, showPair, surfaces } from '../state';
import { Card, Panel, Slider, Swatches, Toggle, type Tab } from '../ui';
import { pick, view } from '../viewport';
import { Labels, Orbitals, Parts as Regions } from '../inspector';
import { orbReport, Report } from '../si';
import { drawFigure, project, size, type Arrow } from './draw';

/** where the page stands on the screen: the 3D view is laid there when the figure is the scene itself */
export const sheet = signal<{ x: number; y: number; w: number; h: number }>({ x: 0, y: 0, w: 10, h: 10 });
export const overSvg = signal('');

export const figureSvg = signal(''), mapSvg = signal('');
export const DONOR: Record<string, string> = { LP: '#1c8c7c', LV: '#b3741a', σ: '#2454d6', π: '#8a3fc4', CR: '#6b7785' };
export const donorKind = (e: E2) => { const n = nbo(e.d, e.spin); return !n ? 'LP' : n.type === 'BD' ? nm(n)[0] : n.type === 'LV' ? 'LV' : n.type === 'CR' ? 'CR' : 'LP'; };
/** where an NBO sits: its atoms, weighted by polarisation */
export function centre(i: number, spin?: string): V3 { const n = nbo(i, spin), c = calc.peek()!; if (!n) return [0, 0, 0]; let s: V3 = [0, 0, 0], w = 0; const a = n.atoms; a.forEach(x => { s = add(s, c.atoms[x - 1].pos); w++; }); return mul(s, 1 / Math.max(1, w)); }
export function arrowsOf(): Arrow[] { const l = mapList.value.slice(0, doc.value.map.max), m = Math.max(...l.map(e => e.e), 1), p = pair.value; return l.map(e => ({ e, from: centre(e.d, e.spin), to: centre(e.a, e.spin), color: DONOR[donorKind(e)], width: 1.2 + 6 * Math.sqrt(e.e / m), label: doc.value.map.labels ? fmt(e.e, 1) : undefined, on: !p || picked(e) })).filter(a => Math.hypot(a.from[0] - a.to[0], a.from[1] - a.to[1], a.from[2] - a.to[2]) > .3); }

/** The page. Either the scene of Explore, with what is written on it as vectors, or a vector drawing of that scene. */
export function Paper({ map, fill }: { map?: boolean; /** the drawing takes all the room, without a page */ fill?: boolean }) {
  const box = useRef<HTMLDivElement>(null), wh = useSignal<[number, number]>([800, 600]), fast = useSignal(false), html = useSignal(''); const c = calc.value, d = doc.value, [W, H] = fill ? [1000, Math.round(1000 * wh.value[1] / Math.max(1, wh.value[0]))] : size(d.fig), scene = !fill && d.fig.mode === 'scene';
  useEffect(() => { const o = new ResizeObserver(() => { const b = box.current; if (b) wh.value = [b.clientWidth, b.clientHeight]; }); o.observe(box.current!); return () => o.disconnect(); }, []);
  const k = fill ? wh.value[0] / W : Math.min((wh.value[0] - 56) / W, (wh.value[1] - 110) / H), w = Math.round(W * k), h = Math.round(H * k), x = Math.round((wh.value[0] - w) / 2), y = fill ? 0 : Math.max(12, Math.round((wh.value[1] - 56 - h) / 2));
  useLayoutEffect(() => { sheet.value = { x, y, w, h }; }, [x, y, w, h]);
  const cam = camera.value, surf = surfaces.value, regs = regionOf.value, arr = map ? arrowsOf() : undefined, akey = arr?.map(a => a.e.d + '-' + a.e.a + a.e.spin + a.on + a.label).join(), lk = look.value;
  useEffect(() => { let on = true; const f = requestAnimationFrame(() => { if (!on || !c || !view.r) return; html.value = drawFigure({ calc: c, doc: fill ? { ...d, fig: { ...d.fig, title: '', note: '', legend: false, at: {}, bg: null } } : d, r: view.r, W, H, surf, regions: regs, fast: fast.value || S.live.peek(), arrows: arr, noOrb: map, edit: true, over: scene }); if (!fast.value) (scene ? overSvg : map ? mapSvg : figureSvg).value = html.value; }); return () => { on = false; cancelAnimationFrame(f); }; }, [c, d, cam, surf, regs, W, H, akey, fast.value, scene, lk]);
  const g = useRef<{ x: number; y: number; m: number; pan: boolean } | null>(null);
  const move = (e: PointerEvent) => { const q = g.current, r = view.r; if (!r) return; if (!q) { const a = (e.target as Element).getAttribute?.('data-a'); const i = a === null ? null : +a; if (i !== hover.peek()) hover.value = i; return; } const dx = e.clientX - q.x, dy = e.clientY - q.y; q.x = e.clientX; q.y = e.clientY; q.m += Math.abs(dx) + Math.abs(dy); if (q.m < 4) return; fast.value = true; view.touched = true; if (q.pan) { const u = 2 / r.cam.zoom / h; r.cam.pan = [r.cam.pan[0] + dx * u, r.cam.pan[1] - dy * u]; } else r.cam.q = qnorm(qmul(e.ctrlKey ? qaxis([0, 0, 1], -dx * .008) : qaxis([dy, dx, 0], Math.hypot(dx, dy) * .0085), r.cam.q)); view.wake(); };
  const arrow = (t: Element) => { const ed = t.closest?.('[data-e]')?.getAttribute('data-e'); if (!ed) return false; const [a, b, w] = ed.split('-'), z = mapList.peek().find(q => q.d === +a && q.a === +b && (q.spin ?? '') === (w ?? '')); if (z) void showPair(z); return true; };
  const up = (e: PointerEvent) => { const q = g.current; g.current = null; fast.value = false; if (q && q.m < 4) { const t = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element); if (arrow(t)) return; const l = t.closest('[data-l]')?.getAttribute('data-l'); if (l) { sel.value = []; S.focusOrbital(l); return; } const a = t.getAttribute?.('data-a'); if (a === null) S.target.value = null; pick(a === null || a === undefined ? null : +a, e.shiftKey || e.ctrlKey || e.metaKey); } };
  useEffect(() => { const b = box.current!; const f = (e: WheelEvent) => { if (doc.peek().fig.mode === 'scene') return; e.preventDefault(); if (!view.r) return; view.r.cam.zoom *= Math.exp(-e.deltaY * (e.deltaMode ? .03 : .0011)); view.touched = true; view.wake(); }; b.addEventListener('wheel', f, { passive: false }); return () => b.removeEventListener('wheel', f); }, []);
  // the parts laid over the scene are moved by hand; a double click puts one back
  const mv = useRef<{ k: string; x: number; y: number; bx: number; by: number; m: number } | null>(null);
  const grab = (e: PointerEvent) => { const rm = (e.target as Element).closest?.('[data-rm]'); if (rm) { e.preventDefault(); S.removeMark(rm.getAttribute('data-rm')!); return; } const t = (e.target as Element).closest?.('[data-k]'); if (!t) return; const k = t.getAttribute('data-k')!; e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); mv.current = { k, x: e.clientX, y: e.clientY, bx: +t.getAttribute('data-x')!, by: +t.getAttribute('data-y')!, m: 0 }; };
  const drag = (e: PointerEvent) => { const q = mv.current; if (!q) return; q.m += 1; const dx = (e.clientX - q.x) / w, dy = (e.clientY - q.y) / h; if (Math.hypot(e.clientX - q.x, e.clientY - q.y) < 3 && q.m < 4) return; setFig({ at: { ...doc.peek().fig.at, [q.k]: [q.bx + dx, q.by + dy] } }, 'at' + q.k + q.x); };
  const pos = { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' };
  if (scene) return <><div class="paper" ref={box} /><div class="sheet lay2" style={pos} onContextMenu={e => e.preventDefault()} onClick={e => { arrow(e.target as Element); }} onPointerDown={grab} onPointerMove={drag} onPointerUp={() => { mv.current = null; }} onDblClick={e => { const k = (e.target as Element).closest?.('[data-k]')?.getAttribute('data-k'); if (k) { const { [k]: _, ...at } = doc.peek().fig.at; setFig({ at }); } }}><div class="svg" dangerouslySetInnerHTML={{ __html: html.value }} /></div></>;
  return <div class={'paper' + (fill ? ' fill' : '')} ref={box}><div class={'sheet' + (d.fig.bg ? '' : ' clear')} style={{ ...pos, position: 'absolute' }} onPointerDown={e => { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); g.current = { x: e.clientX, y: e.clientY, m: 0, pan: e.button > 0 || e.shiftKey }; }} onPointerMove={move} onPointerUp={up} onContextMenu={e => e.preventDefault()} onDblClick={() => { const i = hover.peek(); if (i !== null) { sel.value = S.molecule(i); } }}>
    <div class="svg" dangerouslySetInnerHTML={{ __html: html.value }} />
    {sel.value.length > 0 && <Rings k={k} W={W} H={H} />}</div></div>;
}
function Rings({ k, W, H }: { k: number; W: number; H: number }) { camera.value; const c = calc.value, r = view.r; if (!c || !r) return null; const p = project(r, W, H); return <svg class="over" width={W * k} height={H * k} viewBox={`0 0 ${W} ${H}`}>{sel.value.map(i => { const q = p.at(c.atoms[i].pos); return <circle cx={q[0]} cy={q[1]} r={16 / k + 4} fill="none" stroke="var(--acc)" stroke-width={2 / k} />; })}</svg>; }

export function Drawing() {
  const f = doc.value.fig;
  return <><Orbitals /><Regions />{f.mode === 'vector' && <Lines />}</>;
}
/** pen settings of a vector drawing */
function Lines() { const f = doc.value.fig; return <Card title="Lines" icon="pen"><Slider label="Outline" value={f.outline} min={0} max={5} step={.1} onInput={v => setFig({ outline: v }, 'fw')} /><Slider label="Fade far atoms" value={f.fog * 100} min={0} max={100} step={5} show={v => v.toFixed(0) + ' %'} onInput={v => setFig({ fog: v / 100 }, 'ff')} /><div class="lay"><span>Ink</span><Swatches label="Ink" value={f.ink} options={['#1b2430', '#000000', '#5a6673', '#24406e']} onChange={v => setFig({ ink: v ?? '#1b2430' })} /></div><div class="lay"><span>Bonds</span><Swatches label="Bonds" none="Colour of the atoms" value={f.bondColor ?? undefined} options={['#8b95a1', '#4a5563', '#17202b']} onChange={v => setFig({ bondColor: v ?? null })} /></div><Toggle label="Gap where bonds cross" icon="layers" on={f.halo} onChange={v => setFig({ halo: v })} /></Card>; }
export function Page() {
  const f = doc.value.fig; return <><Card title="Written on the figure" icon="text"><label class="field"><span>Title</span><input value={f.title} placeholder="None" onKeyDown={e => e.stopPropagation()} onInput={e => setFig({ title: (e.target as HTMLInputElement).value }, 'ft')} /></label><label class="field"><span>Note under the figure</span><textarea rows={2} value={f.note} placeholder="None" onKeyDown={e => e.stopPropagation()} onInput={e => setFig({ note: (e.target as HTMLTextAreaElement).value }, 'fn')} /></label><><Toggle label="Legend of the orbitals" icon="orbital" on={f.legend} onChange={v => setFig({ legend: v })} /><Toggle label="Signs on the lobes" icon="phase" on={f.phases} onChange={v => setFig({ phases: v })} /></></Card>
    <Labels /><Report r={orbReport()} /></>;
}
export const DRAW: Tab = { id: 'drawing', name: 'Drawing', icon: 'figure', zone: 'style', body: () => <Drawing /> };
export const FigureInspector = () => <Panel work="figure" label="Figure settings" tabs={[DRAW, { id: 'page', name: 'Texts', icon: 'text', zone: 'view', body: () => <Page /> }]} />;
