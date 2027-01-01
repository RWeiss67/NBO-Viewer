import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { get, post } from './api';
import { Icon } from './icons';
import { MAX_OWN, PALETTES, type Palette } from './palettes';
import * as S from './state';
import { doc, edit, ownPalettes, paletteOf } from './state';
import { opt } from './tables';
import { Btn } from './ui';
import { view } from './viewport';

/** All the settings of the program under a name: one file each in the folder "My settings" of the program. */
interface Data { v: 1; doc: Partial<S.Doc>; layers: Partial<S.Layer>[]; tables: object; palette?: Palette; img?: string }
interface Preset { name: string; data: Data }
const list = signal<Preset[]>([]), open = signal<'' | 'save' | 'list'>(''), used = signal('');
const refresh = () => get<Preset[]>('presets').then(l => { list.value = l; }).catch(e => S.say((e as Error).message, true));

/** a small picture of what the settings give */
function thumb(): string | undefined { const c = view.r?.canvas as HTMLCanvasElement | undefined; if (!c || !c.width || !['explore', 'figure'].includes(S.work.peek())) return; const k = Math.min(c.width / 3, c.height / 2), o = document.createElement('canvas'); o.width = 168; o.height = 112; const x = o.getContext('2d')!; x.fillStyle = S.look.peek().bg; x.fillRect(0, 0, 168, 112); x.drawImage(c, (c.width - 3 * k) / 2, (c.height - 2 * k) / 2, 3 * k, 2 * k, 0, 0, 168, 112); return o.toDataURL('image/jpeg', .85); }
function collect(): Data {
  const { style, fig, map, layers } = doc.peek(), p = paletteOf(style.palette);
  return { v: 1, doc: { ...{ v: 3 }, style, fig: { ...fig, title: '', note: '' }, map }, layers: layers.map(({ pos, neg, opacity, look, iso, frac }) => ({ pos, neg, opacity, look, iso, frac })), tables: { ...opt.peek(), many: false, atoms: false }, palette: p?.own ? p : undefined, img: thumb() };
}
async function save(name: string) { try { const r = await post<{ name: string; path: string }>('presets', { name, data: collect() }); used.value = r.name; open.value = ''; S.say(`Settings saved as “${r.name}”`, false, r.path); void refresh(); } catch (e) { S.say((e as Error).message, true); } }
function apply(p: Preset) {
  const D = p.data, d = { v: 2, ...D.doc } as typeof D.doc, pal = D.palette, own = ownPalettes.peek(); let direct: Palette | undefined; if (pal && ![...PALETTES, ...own].some(x => x.id === pal.id)) { if (own.length < MAX_OWN) S.savePalettes([...own, pal]); else direct = pal; }
  edit(x => ({
    ...S.merged(d), layers: x.layers.map((l, i) => { const a = D.layers[i % Math.max(1, D.layers.length)] ?? {}, c = direct && (l.second ? direct.b : direct.a); return { ...l, pos: a.pos ?? c?.[0], neg: a.neg ?? c?.[1], opacity: a.opacity, look: a.look, iso: a.iso, frac: a.frac }; }),
    fig: { ...S.merged(d).fig, title: x.fig.title, note: x.fig.note },
  })); opt.value = { ...opt.peek(), ...D.tables, many: opt.peek().many }; used.value = p.name; open.value = ''; S.say(`Settings “${p.name}” applied. Ctrl+Z brings the previous ones back.`);
}
export function Presets() {
  const o = open.value, l = list.value, box = useRef<HTMLDivElement>(null), name = useRef<HTMLInputElement>(null); useEffect(() => { void refresh(); }, []);
  useEffect(() => { if (!o) return; if (o === 'save') { name.current?.focus(); name.current?.select(); } const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) open.value = ''; }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); open.value = ''; } }; addEventListener('pointerdown', out, true); addEventListener('keydown', esc, true); return () => { removeEventListener('pointerdown', out, true); removeEventListener('keydown', esc, true); }; }, [o]);
  const go = () => { const n = name.current!.value.trim(); if (!n) return S.say('Give a name to these settings.'); void save(n); }, typed = name.current?.value.trim(); void typed;
  return <div class="foot" ref={box}>
    {o === 'save' && <form class="pop" onSubmit={e => { e.preventDefault(); go(); }}><label class="field"><span>Name of these settings</span><input ref={name} defaultValue={used.peek()} placeholder="Article 2027" maxLength={60} onKeyDown={e => e.stopPropagation()} /></label><p class="hint">Look, molecule, palette, labels, figure, map and tables are kept. A name already used is replaced.</p><div class="end"><i /><Btn text="Cancel" label="Cancel" onClick={() => { open.value = ''; }} /><button type="submit" class="btn txt pri"><span>Save</span></button></div></form>}
    {o === 'list' && <div class="pop">{l.length ? <div class="psl">{l.map(p => <div class={p.name === used.value ? 'on' : ''}><button type="button" onClick={() => apply(p)}>{p.data.img ? <img src={p.data.img} alt="" /> : <span class="noimg"><Icon n="look" s={20} /></span>}<b>{p.name}</b></button><Btn icon="trash" label={`Delete “${p.name}”`} side="l" onClick={() => void post('presets/delete', { name: p.name }).then(refresh).catch(e => S.say(e.message, true))} /></div>)}</div> : <p class="hint">Nothing saved yet. Set the picture as you like it, then press “Save settings”.</p>}</div>}
    <Btn icon="save" text="Save settings" label="Save settings" on={o === 'save'} onClick={() => { open.value = o === 'save' ? '' : 'save'; }} /><Btn icon="folder" text={`My settings${l.length ? ` (${l.length})` : ''}`} label="My settings" on={o === 'list'} onClick={() => { open.value = o === 'list' ? '' : 'list'; }} />
  </div>;
}
