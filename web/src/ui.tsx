import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons';
import { slideFrom, Thumb } from './motion';
import { live, setTab, tabs as tabState } from './state';

export function Btn({ icon, label, on, onClick, kbd, disabled, text, kind = '', side = 'b' }: { icon?: IconName; label: string; on?: boolean; onClick?: (e: MouseEvent) => void; kbd?: string; disabled?: boolean; text?: string; kind?: string; side?: 'b' | 't' | 'r' | 'l' }) {
  return <button type="button" class={`btn ${kind} ${on ? 'on' : ''} ${text ? 'txt' : ''}`} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick} data-tip={text && !kbd ? undefined : label + (kbd ? `  ${kbd}` : '')} data-side={side}>{icon && <Icon n={icon} />}{text && <span>{text}</span>}</button>;
}
export function Seg<T extends string>({ value, options, onChange, label, icons }: { value: T; options: [T, string, IconName?][]; onChange: (v: T) => void; label: string; icons?: boolean }) {
  return <div class={'seg' + (icons ? ' icons' : '')} role="radiogroup" aria-label={label}>{options.map(([v, t, i]) => <button type="button" role="radio" aria-checked={v === value} aria-label={t} class={v === value ? 'on' : ''} onClick={() => onChange(v)} data-tip={icons ? t : undefined}>{i && <Icon n={i} s={17} />}{!icons && <span>{t}</span>}</button>)}<Thumb on={value} /></div>;
}
export function Slider({ label, value, min, max, step, onInput, show, log, heavy, icon, track }: { track?: string; label: string; value: number; min: number; max: number; step: number; onInput: (v: number) => void; show?: (v: number) => string; log?: boolean; heavy?: boolean; icon?: IconName }) {
  const f = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)), g = (t: number) => { const v = log ? min * Math.pow(max / min, t) : min + t * (max - min); return Math.round(v / step) * step; }; const d = (String(step).split('.')[1] ?? '').length;
  const [txt, setTxt] = useState<string | null>(null), t = Math.max(0, Math.min(1, f(value)));
  return <div class="sl"><label>{icon && <Icon n={icon} s={16} />}<span>{label}</span><input class="num" aria-label={label + ', value'} value={txt ?? (show ? show(value) : value.toFixed(d))} onFocus={e => { setTxt(String(+value.toFixed(d + 1))); setTimeout(() => (e.target as HTMLInputElement).select()); }} onInput={e => setTxt((e.target as HTMLInputElement).value)} onBlur={() => { if (txt !== null) { const v = parseFloat(txt.replace(',', '.')); if (Number.isFinite(v)) onInput(Math.min(max, Math.max(min, v))); } setTxt(null); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); e.stopPropagation(); }} /></label>
    <input type="range" min={0} max={1} step={.001} value={t} aria-label={label} class={track ? 'trk' : undefined} style={{ '--t': t * 100 + '%', '--trk': track }} onInput={e => { if (heavy) live.value = true; onInput(g(+(e.target as HTMLInputElement).value)); }} onChange={() => { live.value = false; }} onPointerUp={() => { live.value = false; }} /></div>;
}
export function Toggle({ label, on, onChange, icon, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; icon?: IconName; hint?: string }) {
  return <label class="tog" title={hint}>{icon && <Icon n={icon} s={16} />}<span>{label}</span><input type="checkbox" role="switch" checked={on} onChange={() => onChange(!on)} /><i /></label>;
}
/** a short row of chosen tints; free colours live in the palette editor only */
export function Swatches({ value, options, onChange, label, none }: { value?: string; options: string[]; onChange: (v: string | undefined) => void; label: string; none?: string }) {
  return <div class="swr" role="radiogroup" aria-label={label}>{none !== undefined && <button type="button" role="radio" aria-checked={value === undefined} class={'nul' + (value === undefined ? ' on' : '')} aria-label={none} data-tip={none} onClick={() => onChange(undefined)} />}{options.map(c => <button type="button" role="radio" aria-checked={c === value} aria-label={c} class={c === value ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} />)}</div>;
}
export const Card = ({ title, icon, right, children }: { title?: string; icon?: IconName; right?: ComponentChildren; children: ComponentChildren }) => <section class="cd">{title && <h3>{icon && <Icon n={icon} s={16} />}<span>{title}</span>{right}</h3>}<div>{children}</div></section>;
/** a setting that has no effect here: it stays in its place, greyed, and says why */
export const Off = ({ why, children }: { why?: string | false; children: ComponentChildren }) => <div class={why ? 'off' : 'offn'} data-tip={why || undefined} data-side="l" aria-disabled={!!why}><div {...({ inert: !!why } as object)}>{children}</div></div>;
export interface Tab { id: string; name: string; icon: IconName; zone: Zone; body: () => ComponentChildren }
export type Zone = 'orb' | 'style' | 'mol' | 'sel' | 'lab' | 'view';
/** what stands at the foot of every panel */
export const foot: { body: () => ComponentChildren } = { body: () => null };
/** the right-hand panel: one zone at a time, each with its colour */
export function Panel({ work, tabs, label }: { work: string; tabs: Tab[]; label: string }) {
  const cur = tabs.find(t => t.id === tabState.value[work]) ?? tabs[0]; return <aside class="insp" aria-label={label} data-z={cur.zone}>{tabs.length > 1 && <div class="tabs" role="tablist">{tabs.map(t => <button type="button" role="tab" aria-selected={t === cur} class={t === cur ? 'on' : ''} data-z={t.zone} onClick={() => setTab(t.id, work)}><Icon n={t.icon} s={23} w={1.5} /><span>{t.name}</span></button>)}<Thumb on={cur.id} /></div>}<div class="tabb" role="tabpanel" key={work + cur.id} style={{ '--from': slideFrom(work, tabs.indexOf(cur)) }}>{cur.body()}</div>{foot.body()}</aside>;
}
export function Tiles<T extends string>({ value, options, onChange, cols = 4 }: { value: T; options: [T, string, IconName | ComponentChildren][]; onChange: (v: T) => void; cols?: number }) {
  return <div class="tiles" style={{ gridTemplateColumns: `repeat(${cols},1fr)` }}>{options.map(([v, t, i]) => <button type="button" class={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{typeof i === 'string' ? <Icon n={i as IconName} s={22} w={1.4} /> : i}<span>{t}</span></button>)}</div>;
}
export function Search({ value, onInput, ph }: { value: string; onInput: (v: string) => void; ph: string }) {
  return <label class="search"><Icon n="search" s={16} /><input value={value} placeholder={ph} aria-label={ph} onInput={e => onInput((e.target as HTMLInputElement).value)} onKeyDown={e => e.stopPropagation()} />{value && <button type="button" aria-label="Clear" onClick={() => onInput('')}><Icon n="close" s={13} /></button>}</label>;
}
/** draws only the rows in view */
export function Rows<T>({ items, h, row, focus }: { items: T[]; h: number; row: (t: T, i: number) => ComponentChildren; focus?: number }) {
  const r = useRef<HTMLDivElement>(null), [v, set] = useState({ top: 0, hh: 600 });
  useEffect(() => { const e = r.current!, f = () => set({ top: e.scrollTop, hh: e.clientHeight }); f(); const o = new ResizeObserver(f); o.observe(e); e.addEventListener('scroll', f, { passive: true }); return () => { o.disconnect(); e.removeEventListener('scroll', f); }; }, []);
  useEffect(() => { const e = r.current!; if (focus !== undefined && focus >= 0) { const y = focus * h; if (y < e.scrollTop || y > e.scrollTop + e.clientHeight - h) e.scrollTop = y - e.clientHeight / 2; } }, [focus]);
  const a = Math.max(0, Math.floor(v.top / h) - 6), b = Math.min(items.length, Math.ceil((v.top + v.hh) / h) + 6);
  return <div class="rows" ref={r}><div style={{ height: items.length * h + 'px', position: 'relative' }}><div style={{ position: 'absolute', top: a * h + 'px', left: 0, right: 0 }}>{items.slice(a, b).map((t, k) => row(t, a + k))}</div></div></div>;
}
