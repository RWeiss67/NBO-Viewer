import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { post } from './api';

/** no movement: asked for in About, or by the settings of Windows */
export const still = signal(false);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const quiet = () => calm.matches || document.documentElement.hasAttribute('data-still');
new MutationObserver(() => { still.value = document.documentElement.hasAttribute('data-still'); }).observe(document.documentElement, { attributeFilter: ['data-still'] });
export const setStill = (v: boolean) => { document.documentElement.toggleAttribute('data-still', v); void post('prefs', { still: v }); };

/** the mark behind the chosen button of a group: it slides from one to the next. Last child of the group. */
export function Thumb(_: { on: string }) {
  const r = useRef<HTMLElement>(null), at = useRef(''), of = useRef<Element | null>(null);
  const put = (glide: boolean) => {
    const e = r.current; if (!e) return; const b = e.parentElement!.querySelector<HTMLElement>(':scope>.on'); e.hidden = !b;
    if (!b) { at.current = ''; of.current = null; return; }
    const s = `transform:translate(${b.offsetLeft}px,${b.offsetTop}px);width:${b.offsetWidth}px;height:${b.offsetHeight}px`; if (s === at.current) return;
    // it glides when another button is chosen, and simply follows when the window changes size
    e.style.cssText = s + (glide && at.current && of.current !== b ? '' : ';transition:none'); at.current = s; of.current = b;
  };
  useLayoutEffect(() => put(true));
  useEffect(() => { const o = new ResizeObserver(() => put(false)), p = r.current!.parentElement!; o.observe(p); for (const b of p.children) if (b !== r.current) o.observe(b); return () => o.disconnect(); }, []);
  return <i class="thumb" ref={r} aria-hidden="true" />;
}

/** side from which a panel comes in, after the order of its tabs */
const seen: Record<string, number> = {};
export function slideFrom(work: string, i: number) { const was = seen[work] ?? i; if (was !== i) seen[work + '>'] = i > was ? 1 : -1; seen[work] = i; return was === i ? seen[work + '>'] ?? 0 : i > was ? 1 : -1; }

/** the line under the banner: a wave packet leaves the workspace that is left and dies out at the one that is entered; while a calculation runs it keeps crossing */
export function Wave({ at, busy }: { at: string; busy: boolean }) {
  const r = useRef<SVGSVGElement>(null), was = useRef<number | null>(null), f = useRef(0), run = useRef(busy); run.current = busy;
  const where = () => { const b = r.current!.parentElement!.querySelector<HTMLElement>('.works .on'); if (!b) return null; const p = r.current!.getBoundingClientRect(), q = b.getBoundingClientRect(); return q.left + q.width / 2 - p.left; };
  const draw = (x0: number, amp: number, ph: number, wide: number) => {
    const e = r.current; if (!e) return; const W = e.clientWidth, P = e.children, n = 90, a = Math.max(0, x0 - 3 * wide), b = Math.min(W, x0 + 3 * wide); let d = `M0 ${Y}`, up = '', dn = '';
    if (amp > .05 && b > a) { const pts: [number, number][] = []; for (let i = 0; i <= n; i++) { const x = a + (b - a) * i / n, u = (x - x0) / wide; pts.push([x, amp * Math.exp(-u * u) * Math.sin((x - x0) / 7.5 + ph)]); } const at2 = (v: [number, number], s: number) => `L${v[0].toFixed(1)} ${(Y - s).toFixed(2)}`; d += pts.map(v => at2(v, v[1])).join(''); up = `M${a} ${Y}` + pts.map(v => at2(v, Math.max(0, v[1]))).join('') + `L${b} ${Y}Z`; dn = `M${a} ${Y}` + pts.map(v => at2(v, Math.min(0, v[1]))).join('') + `L${b} ${Y}Z`; }
    P[0].setAttribute('d', up); P[1].setAttribute('d', dn); P[2].setAttribute('d', d + `L${W} ${Y}`);
  };
  useEffect(() => {
    const to = where(), from = was.current; was.current = to; if (to === null || from === null || Math.abs(to - from) < 2 || quiet() || run.current) { if (!run.current) draw(0, 0, 0, 1); return; }
    cancelAnimationFrame(f.current); const t0 = performance.now(), T = 520 + Math.min(320, Math.abs(to - from) * .5), dir = Math.sign(to - from);
    const step = (t: number) => { const k = Math.min(1, (t - t0) / T), s = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; draw(from + (to - from) * s, 8 * Math.pow(Math.sin(Math.PI * Math.min(1, k * .94 + .06)), .8), -dir * k * 5, 30); if (k < 1) f.current = requestAnimationFrame(step); else draw(0, 0, 0, 1); }; f.current = requestAnimationFrame(step);
  }, [at]);
  /** the travelling wave is drawn once, then only moved, by the compositor: it stays fluid whatever the page is busy with */
  const go = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const e = go.current!; if (!busy || quiet()) return; cancelAnimationFrame(f.current); const W = r.current!.clientWidth, c = W + 130, w = 38, pts: string[] = []; for (let i = 0; i <= 120; i++) { const x = c + 3 * w * (i / 60 - 1), u = (x - c) / w; pts.push(`${x.toFixed(1)} ${(Y - 5.5 * Math.exp(-u * u) * Math.sin((x - c) / 7.5)).toFixed(2)}`); }
    const bump = `M${c - 3 * w} ${Y}L${pts.join('L')}L${c + 3 * w} ${Y}Z`, line = `M0 ${Y}L${pts.join('L')}L${2 * W + 260} ${Y}`, s = e.firstElementChild as SVGSVGElement; s.setAttribute('width', String(2 * W + 260)); s.children[0].setAttribute('d', bump); s.children[1].setAttribute('d', line);
    const an = s.animate([{ transform: `translate3d(${-W - 260}px,0,0)` }, { transform: 'translate3d(0,0,0)' }], { duration: (W + 260) / 340 * 1000, iterations: Infinity }); e.classList.add('on'); r.current!.style.visibility = 'hidden'; draw(0, 0, 0, 1);
    return () => { r.current!.style.visibility = ''; const out = e.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(0)' }], { duration: 260, easing: 'ease-in' }); out.onfinish = () => { an.cancel(); if (!run.current) e.classList.remove('on'); }; };
  }, [busy]);
  useEffect(() => { draw(0, 0, 0, 1); const o = new ResizeObserver(() => { was.current = where(); draw(0, 0, 0, 1); }); o.observe(r.current!); return () => { o.disconnect(); cancelAnimationFrame(f.current); }; }, []);
  return <><svg class="wave" ref={r} aria-hidden="true"><path class="up" /><path class="dn" /><path class="ln" /></svg><div class="wrun" ref={go} aria-hidden="true"><svg height="22"><path class="up" /><path class="ln" /></svg></div></>;
}
const Y = 14.5;
