import { DOTS } from './rt/fine';
import { batch, computed, effect, signal } from '@preact/signals';
import { get, post, surface, type Calc, type E2, type Orb, type Project, type Surface } from './api';
import { ELEMENTS, HUES, PALETTES, wheelPair, type Palette, type Wheel } from './palettes';
import { FINISH, GLAZE, LOOKS, MODELS, type Finish, type Look, type MolStyle } from './render/styles';
export type { MolStyle };

export type Work = 'explore' | 'figure' | 'map' | 'tables';
export type Side = 'project' | 'orbitals' | 'interactions' | 'atoms';
export type Tool = 'select' | 'distance' | 'angle' | 'dihedral';

/** an orbital on display */
export interface Layer { id: string; kind: string; i: number; /** number within its spin */ n?: number; name: string; second?: boolean; flip?: boolean; hidden?: boolean; pos?: string; neg?: string; look?: string; opacity?: number; iso?: number; frac?: number }
/** a group of atoms with its own style */
export interface Region { id: string; name: string; atoms: number[]; style?: MolStyle; color?: string; fade?: boolean; hull?: boolean }
export interface Tag { symbol: boolean; number: boolean; charge: boolean }
export interface Style {
  look: string; over: Partial<Look>; /** null: the colours of the look */ palette: string | null; /** the hue settings, when they were moved */ wheel?: Wheel; elements: string; iso: number; frac: number; byFrac: boolean; inner: boolean; persp: boolean;
  /** shine of the orbitals */ finish: Finish; /** Softbox: when the reflections are followed ray by ray */ rays: 'on' | 'export' | 'off';
  mol: { style: MolStyle; finish: Finish; atom: number; bond: number; h: 'all' | 'polar' | 'none'; orders: boolean; weak: boolean; byCharge: boolean; /** haze over the far atoms, 0: none */ fog: number };
  label: { symbol: boolean; number: boolean; charge: boolean; h: boolean; size: number; /** atoms that carry a label of their own */ own?: Record<number, Tag> };
}
export interface Fig {
  /** the scene of Explore itself, or a vector drawing of it */
  mode: 'scene' | 'vector'; preset: string; surface: 'smooth' | 'flat' | 'banded' | 'lines' | 'mesh' | 'dots' | 'outline'; opacity: number; contours: number; line: number;
  atom: 'gradient' | 'flat' | 'ring' | 'letter' | 'none'; atomSize: number; bond: 'solid' | 'gradient' | 'outlined' | 'split'; bondWidth: number; bondColor: string | null; outline: number; ink: string;
  fog: number; bg: string | null; w: number; ratio: string; halo: boolean; legend: boolean; title: string; phases: boolean;
  /** where the movable parts stand (fractions of the page) */
  at: Record<string, [number, number]>; text: number; note: string;
}
export interface MapOpt { min: number; inter: boolean; view: 'molecule' | 'arcs' | 'matrix'; labels: boolean; max: number; kinds: string[] }
export interface Doc { layers: Layer[]; style: Style; regions: Region[]; measures: number[][]; fig: Fig; map: MapOpt }

export const defStyle: Style = {
  look: 'veil2', over: {}, palette: 'hue', elements: 'usual', iso: .05, frac: .8, byFrac: false, inner: true, persp: true, finish: 'look', rays: 'on',
  mol: { style: 'stick', finish: 'look', atom: 1, bond: 1, h: 'all', orders: false, weak: true, byCharge: false, fog: 0 },
  label: { symbol: false, number: false, charge: false, h: false, size: 13 },
};
export const defFig: Fig = { mode: 'scene', preset: 'default', surface: 'smooth', opacity: .82, contours: 6, line: 1.2, atom: 'gradient', atomSize: 1, bond: 'outlined', bondWidth: 1, bondColor: null, outline: 1.4, ink: '#1b2430', fog: 0, bg: null, w: 1000, ratio: '4:3', halo: true, legend: false, title: '', phases: false, at: {}, text: 1, note: '' };
const defDoc: Doc = {
  layers: [], style: defStyle, regions: [], measures: [], fig: defFig,
  map: { min: 5, inter: false, view: 'molecule', labels: true, max: 14, kinds: [] },
};

export const doc = signal<Doc>(defDoc);
const past = signal<Doc[]>([]), future = signal<Doc[]>([]); let lastTag = '', lastTime = 0;
export const canUndo = computed(() => past.value.length > 0), canRedo = computed(() => future.value.length > 0);
/** every change of the scene goes through here, so that all of them can be undone */
export function edit(f: (d: Doc) => Partial<Doc>, tag = '') {
  const d = doc.peek(), n = { ...d, ...f(d) }, t = performance.now(), same = tag !== '' && tag === lastTag && t - lastTime < 900; lastTag = tag; lastTime = t;
  batch(() => { if (!same) { past.value = [...past.peek().slice(-80), d]; } future.value = []; doc.value = n; });
}
export const undo = () => { const p = past.peek(); if (!p.length) return; batch(() => { future.value = [doc.peek(), ...future.peek()]; doc.value = p[p.length - 1]; past.value = p.slice(0, -1); }); lastTag = ''; };
export const redo = () => { const f = future.peek(); if (!f.length) return; batch(() => { past.value = [...past.peek(), doc.peek()]; doc.value = f[0]; future.value = f.slice(1); }); lastTag = ''; };
export const setStyle = (p: Partial<Style>, tag = '') => edit(d => ({ style: { ...d.style, ...p } }), tag);
export const setMol = (p: Partial<Style['mol']>, tag = '') => edit(d => ({ style: { ...d.style, mol: { ...d.style.mol, ...p } } }), tag);
export const setLabel = (p: Partial<Style['label']>, tag = '') => edit(d => ({ style: { ...d.style, label: { ...d.style.label, ...p } } }), tag);
export const setOver = (p: Partial<Look>, tag = '') => edit(d => ({ style: { ...d.style, over: Object.fromEntries(Object.entries({ ...d.style.over, ...p }).filter(e => e[1] !== undefined)) as Partial<Look> } }), tag);
/** what is written on an atom: its own label if it has one, else the one of the molecule */
export const tagOf = (L: Style['label'], i: number, sym: string): Tag => L.own?.[i] ?? (sym === 'H' && !L.h ? { symbol: false, number: false, charge: false } : L);
export const setTag = (atoms: number[], p: Partial<Tag> | null) => edit(d => { const L = d.style.label, own = { ...L.own }, sy = calc.peek()?.atoms ?? []; for (const i of atoms) { if (!p) delete own[i]; else { const t = tagOf(L, i, sy[i]?.symbol ?? ''); own[i] = { symbol: t.symbol, number: t.number, charge: t.charge, ...p }; } } return { style: { ...d.style, label: { ...L, own } } }; });
export const setFig = (p: Partial<Fig>, tag = '') => edit(d => ({ fig: { ...d.fig, ...p } }), tag);
export const setMap = (p: Partial<MapOpt>, tag = '') => edit(d => ({ map: { ...d.map, ...p } }), tag);
/** takes one written part off the picture: a name, a value, the scale, the plot, a text */
export function removeMark(k: string) { if (work.peek() === 'figure') setFig(k === 'title' ? { title: '' } : k === 'note' ? { note: '' } : k === 'legend' ? { legend: false } : {}); }
export const setLayer = (id: string, p: Partial<Layer>, tag = '') => edit(d => ({ layers: d.layers.map(l => (l.id === id ? { ...l, ...p } : l)) }), tag);

export const SIDES: Record<Work, Side[]> = { explore: ['project', 'orbitals', 'interactions', 'atoms'], figure: ['project', 'orbitals', 'interactions', 'atoms'], map: ['project', 'interactions', 'atoms'], tables: ['project', 'atoms'] };
const sides: Partial<Record<Work, Side>> = { map: 'interactions' };
export const fold = signal<Partial<Record<Work, boolean>>>({ tables: true });
export const setFold = (v: boolean, w: Work = work.peek()) => { fold.value = { ...fold.peek(), [w]: v }; void post('prefs', { fold: fold.peek() }); };
export const leftOpen = computed(() => !fold.value[work.value]);
/** the molecule without its orbitals */
export const bare = signal(false);
/** values written on bonds */
export const bondTags = signal<{ a: number; b: number; t: string }[]>([]);
export const work = signal<Work>('explore'), side = signal<Side>('orbitals'), tool = signal<Tool>('select');
/** set by the 3D view: keeps the framing from one workspace to the next */
export const leaving = signal<((from: Work, to: Work) => void) | null>(null);
/** The page of Figure starts from what the other workspaces show, then lives its own life:
 *  what is changed there stays there, and is found again as long as they have not changed. */
const PARTS = ['style', 'layers', 'regions', 'measures'] as const;
const DRAW = ['mode', 'preset', 'surface', 'opacity', 'contours', 'line', 'atom', 'atomSize', 'bond', 'bondWidth', 'bondColor', 'outline', 'ink', 'fog', 'halo', 'phases'] as const;
type Parts = Pick<Doc, (typeof PARTS)[number]>; type Drawn = Pick<Fig, (typeof DRAW)[number]>;
const partsOf = (d: Doc) => Object.fromEntries(PARTS.map(k => [k, d[k]])) as unknown as Parts, drawnOf = (f: Fig) => Object.fromEntries(DRAW.map(k => [k, f[k]])) as unknown as Drawn;
let base: Parts | null = null, drawn: Drawn | null = null, page: { base: Parts; mine: Parts; was: Drawn; draw: Drawn } | null = null, stack: [Doc[], Doc[]] = [[], []];
/** the settings of the other workspaces, whatever Figure does with its own */
export const outside = (d: Doc): Doc => (base ? { ...d, ...base, fig: { ...d.fig, ...drawn } } : d);
export const newBase = () => { base = work.peek() === 'figure' ? partsOf(doc.peek()) : null; drawn = base && drawnOf(doc.peek().fig); page = null; stack = [[], []]; };
function toPage() {
  const d = doc.peek(), src = partsOf(d), again = page && PARTS.every(k => page!.base[k] === src[k]) && JSON.stringify(page.was) === JSON.stringify(drawnOf(d.fig)); drawn = drawnOf(d.fig); stack = [past.peek(), future.peek()]; past.value = []; future.value = []; base = src;
  doc.value = again ? { ...d, ...page!.mine, fig: { ...d.fig, ...page!.draw } } : { ...d, fig: { ...d.fig, at: {} } };
}
function offPage() { const d = doc.peek(), b = base; if (!b) return; page = { base: b, mine: partsOf(d), was: drawn!, draw: drawnOf(d.fig) }; doc.value = { ...d, ...b, fig: { ...d.fig, ...drawn }, layers: b.layers.length ? b.layers : d.layers }; if (!b.layers.length) page.base = partsOf(doc.peek()); base = drawn = null; past.value = stack[0]; future.value = stack[1]; lastTag = ''; }
export function go(w: Work) { if (w === work.peek()) return; const from = work.peek(); batch(() => { if (from === 'figure') offPage(); if (w === 'figure') toPage(); leaving.value?.(work.peek(), w); sides[from] = side.peek(); const s = sides[w] ?? side.peek(); side.value = SIDES[w].includes(s) ? s : SIDES[w][SIDES[w].length - 1]; if (w === 'map') pair.value = null; work.value = w; }); }
export const calc = signal<Calc | null>(null), project = signal<Project | null>(null), recent = signal<{ path: string; name: string }[]>([]);
export const family = signal('NBO'), lists = signal<Record<string, Orb[]>>({}), sel = signal<number[]>([]), hover = signal<number | null>(null), pair = signal<E2 | null>(null);
export const busy = signal(''), toast = signal<{ text: string; bad?: boolean; path?: string } | null>(null), env = signal<{ version: string; native: boolean; os: string; threads: number; home: string } | null>(null);
export const progress = signal(0), camera = signal(0), dialog = signal<'' | 'export' | 'browse' | 'keys' | 'about'>(''), dragging = signal(false);

export const look = computed<Look>(() => { const s = doc.value.style, m = MODELS.find(x => x.id === s.mol.style) ?? MODELS[0], l = { ...(LOOKS.find(l => l.id === s.look) ?? LOOKS[0]), ...m.look }; return { ...l, ...(l.mode === 6 ? GLAZE[s.finish] : l.mode > 1 || l.cloud || l.mesh ? {} : FINISH[s.finish].orb), ...(l.molMode < 4 ? FINISH[s.mol.finish].mol : l.molMode === 8 && s.mol.finish !== 'look' ? { molSpec: FINISH[s.mol.finish].mol.molSpec ?? 1 } : {}), fog: s.mol.fog, ...s.over }; });
export const lookOf = (id?: string): Look | undefined => LOOKS.find(l => l.id === id);
export const ownPalettes = signal<Palette[]>([]);
export const paletteOf = (id: string | null): Palette | undefined => PALETTES.find(p => p.id === id) ?? ownPalettes.value.find(p => p.id === id);
export const savePalettes = (l: Palette[]) => { ownPalettes.value = l; void post('prefs', { palettes: l }); };
/** colours made with the Hue sliders, kept to be used again: four at most, a single row */
export const MAX_CUSTOM = 4, customs = signal<{ id: string; c: [string, string] }[]>([]); let made: { layer: string; id: string } | null = null, ct = 0;
const setCustoms = (l: { id: string; c: [string, string] }[]) => { customs.value = l; clearTimeout(ct); ct = setTimeout(() => void post('prefs', { customs: customs.peek() }), 500) as unknown as number; };
/** while the same orbital is being tuned its box follows; another orbital opens another box */
export function keepColour(layer: string, c: [string, string]) {
  const l = customs.peek(), own = made?.layer === layer ? l.find(x => x.id === made!.id) : undefined; if (own) { setCustoms(l.map(x => (x === own ? { ...x, c } : x))); return; }
  if (l.length >= MAX_CUSTOM || l.some(x => x.c.join() === c.join())) return; const id = lid(); made = { layer, id }; setCustoms([...l, { id, c }]);
}
/** a box that is used, or a palette that is chosen, ends the tuning */
export const colourDone = () => { made = null; };
export const dropCustom = (id: string) => { setCustoms(customs.peek().filter(x => x.id !== id)); };
/** the orbital that the right-hand panel is about; null: all of them */
export const target = signal<string | null>(null);
export const tabs = signal<Record<string, string>>({});
export const setTab = (t: string, w: string = work.peek()) => { tabs.value = { ...tabs.peek(), [w]: t }; };
/** an orbital was chosen in the picture; the open tab stays open */
export function focusOrbital(id: string | null) { target.value = id; }
export const layerColors = (l: Layer, k: Look = look.value): [string, string] => {
  const o = l.look ? lookOf(l.look) ?? k : k, s = doc.value.style, id = s.palette ?? (o.id === 'veil' || o.id === 'veil2' ? 'hue' : ''), w = o.id === 'print' ? undefined : HUES[id] && (s.palette && s.wheel || HUES[id]), p = o.id === 'print' ? undefined : paletteOf(s.palette), q = w ? wheelPair(w, Math.max(0, doc.value.layers.findIndex(x => x.id === l.id))) : p ? (l.second ? p.b : p.a) : l.second ? [o.pos2, o.neg2] : [o.pos, o.neg], a = l.pos ?? q[0], b = l.neg ?? q[1]; return l.flip ? [b, a] : [a, b]; };

let tt = 0;
export const say = (text: string, bad = false, path?: string) => { toast.value = { text, bad, path }; clearTimeout(tt); tt = setTimeout(() => { toast.value = null; }, bad ? 9000 : 4500) as unknown as number; };
export async function guard<T>(what: string, f: () => Promise<T>): Promise<T | undefined> { busy.value = what; try { return await f(); } catch (e) { if ((e as Error).name !== 'AbortError') say((e as Error).message, true); } finally { busy.value = ''; } }

// ── opening ─────────────────────────────────────────────
const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
export async function openPath(path: string, scan = true) {
  await guard('Opening', async () => {
    if (scan) {
      const p = await get<Project>('scan', { path });
      if (p.calcs.length > 1) { project.value = p; }
      const own = p.calcs.find(c => c.path === path);
      if (!own && p.calcs.length && p.root === path) { // a folder of calculations: open the first with NBOs
        const f = p.calcs.find(c => c.nbo) ?? p.calcs[0]; if (p.calcs.length > 1) side.value = 'project'; path = f.path;
      } else if (p.calcs.length <= 1) { const up = await get<Project>('scan', { path: dirOf(p.root) }).catch(() => null); if (up && up.calcs.length > 1 && up.calcs.length < 400 && !project.peek()?.calcs.some(c => c.path === p.root)) project.value = up; }
    }
    show(await post<Calc>('open', { path }));
  });
}
export const showing = signal<{ iso: Record<string, number>; hidden: Record<string, number> }>({ iso: {}, hidden: {} });
export function show(c: Calc) {
  const before = calc.peek(), keep = doc.peek();
  batch(() => {
    calc.value = c; sel.value = []; pair.value = null; target.value = null; lists.value = {}; spinShown.value = ''; surfaces.value = {}; past.value = []; future.value = [];
    const k = c.families.map(f => f.kind); family.value = k.includes(family.peek()) ? family.peek() : k.includes('NBO') ? 'NBO' : k[0];
    const same = before && before.atoms.length === c.atoms.length && before.atoms.every((a, i) => a.symbol === c.atoms[i].symbol);
    doc.value = { ...keep, style: { ...keep.style, label: { ...keep.style.label, own: same ? keep.style.label.own : undefined } }, layers: [], regions: same ? keep.regions : [], measures: same ? keep.measures : [], fig: { ...keep.fig, at: {} } };
    if (side.peek() !== 'project') side.value = 'orbitals';
    recent.value = [{ path: c.path, name: c.title }, ...recent.peek().filter(r => r.path !== c.path)].slice(0, 12);
  });
  newBase(); void post('prefs', { recent: recent.peek() }); if (c.notes?.length) say(c.notes[0], c.families.length > 1);
  camera.value++; void loadList(family.peek()).then(first);
}
export async function loadList(kind: string) { const c = calc.peek(); if (!c || lists.peek()[kind]) return; try { const l = await get<Orb[]>('list', { id: c.id, kind }); if (calc.peek() === c) lists.value = { ...lists.peek(), [kind]: l }; } catch (e) { say((e as Error).message, true); } }
/** something meaningful on screen straight away: the strongest interaction, else the frontier orbital */
function first() {
  const c = calc.peek(); if (!c || doc.peek().layers.length) return; const e = c.report?.e2;
  if (e?.length && c.families.some(f => f.kind === 'NBO')) { const inter = e.filter(x => x.inter), b = [...(inter.length ? inter : e)].sort((x, y) => y.e - x.e)[0]; void showPair(b, true); return; }
  const l = lists.peek()[family.peek()] ?? [], occ = l.filter(o => (o.occ ?? 0) > .5); const o = family.peek() === 'MO' ? l.find(x => /· HOMO( α)?$/.test(x.name)) : occ[occ.length - 1]; if (o) showOrbital(o);
}

/** open shells: the spin that the lists and the map show; '' both */ export const spinShown = signal<'' | 'α' | 'β'>('');
const titled = (o: Orb) => (o.spin && !o.name.includes(o.spin) ? `${o.name} ${o.spin}` : o.name);

// ── what is on screen ───────────────────────────────────
const lid = () => Math.random().toString(36).slice(2, 9);
export function showOrbital(o: Orb, add = false, kind = family.peek()) {
  const d = doc.peek(), old = d.layers.find(l => l.kind === kind && l.i === o.i);
  pair.value = null; target.value = null; if (add && old) { edit(x => ({ layers: x.layers.filter(l => l !== old) })); return; }
  const n: Layer = { id: lid(), kind, i: o.i, n: o.n, name: titled(o), second: add && d.layers.length % 2 === 1 }; edit(x => ({ layers: add ? [...x.layers, n] : [n] }));
}
/** donor and acceptor together; pre-orthogonal orbitals are drawn, whose overlap makes sense, with matching phases */
export async function showPair(e: E2, quiet = false) {
  const c = calc.peek(); if (!c) return; const kind = c.families.some(f => f.kind === 'PNBO') ? 'PNBO' : 'NBO'; if (e.of) e = [...e.of].sort((x, y) => y.e - x.e)[0];
  await loadList(kind); const l = lists.peek()[kind] ?? [], off = e.spin === 'β' ? Math.max(0, l.findIndex(o => o.spin === 'β')) : 0, a = l[e.d - 1 + off], b = l[e.a - 1 + off]; if (!a || !b) return;
  pair.value = e; target.value = null; const id2 = lid(); const next: Layer[] = [{ id: lid(), kind, i: a.i, n: a.n, name: titled(a) }, { id: id2, kind, i: b.i, n: b.n, name: titled(b), second: true }];
  if (quiet) doc.value = { ...doc.peek(), layers: next }; else edit(() => ({ layers: next }));
  try { const p = await get<{ overlap: number }>('phase', { id: c.id, kind, a: a.i, b: b.i }); if (p.overlap < 0) doc.value = { ...doc.peek(), layers: doc.peek().layers.map(x => (x.id === id2 ? { ...x, flip: true } : x)) }; } catch { /* phases stay as computed */ }
}

// ── surfaces: one request per layer, newest wins ────────
export const surfaces = signal<Record<string, Surface & { key: string }>>({}); export const live = signal(false); // true while a slider moves
const asked = new Map<string, { key: string; ctl: AbortController }>();
/** waits until every surface on its way has arrived: an export never starts on a coarse one */
export const settled = async () => { for (let i = 0; asked.size && i < 1200; i++) await new Promise(r => setTimeout(r, 50)); };
effect(() => {
  const c = calc.value, d = doc.value, s = d.style, moving = live.value; if (!c) return; const now = new Set<string>();
  for (const l of d.layers) {
    now.add(l.id); if (l.hidden) continue; const k = lookOf(l.look) ?? look.value, q = moving ? 'draft' : k.mesh ? 'coarse' : k.fine || look.value.fine ? 'fine' : 'std';
    const p = { id: c.id, kind: l.kind, i: l.i, q, inner: s.inner ? 1 : 0, cloud: k.cloud ? DOTS : undefined, ...(s.byFrac ? { frac: l.frac ?? s.frac } : { iso: l.iso ?? s.iso }) }, key = JSON.stringify(p);
    if (surfaces.peek()[l.id]?.key === key || asked.get(l.id)?.key === key) continue; asked.get(l.id)?.ctl.abort(); const ctl = new AbortController(); asked.set(l.id, { key, ctl });
    surface(p, ctl.signal).then(r => { if (asked.get(l.id)?.key === key) { asked.delete(l.id); surfaces.value = { ...surfaces.peek(), [l.id]: { ...r, key } }; } }).catch(e => { if (e.name !== 'AbortError') { asked.delete(l.id); say(e.message, true); } });
  }
  const cur = surfaces.peek(), gone = Object.keys(cur).filter(k => !now.has(k)); if (gone.length) { const n = { ...cur }; gone.forEach(k => delete n[k]); surfaces.value = n; }
});


// ── regions, preferences ────────────────────────────────
export const regionOf = computed(() => { const m = new Map<number, Region>(); for (const r of doc.value.regions) for (const a of r.atoms) m.set(a, r); return m; });
export function addRegion(p: Partial<Region> = {}) { const s = sel.peek(); if (!s.length) return say('Click atoms first, then make them a region. Double-click takes the whole molecule.'); edit(d => ({ regions: [...d.regions.map(r => ({ ...r, atoms: r.atoms.filter(a => !s.includes(a)) })).filter(r => r.atoms.length), { id: lid(), name: `Region ${d.regions.length + 1}`, atoms: [...s], ...p }] })); sel.value = []; }
export function molecule(a: number): number[] { const c = calc.peek()!; const seen = new Set([a]), q = [a]; while (q.length) { const x = q.pop()!; for (const l of c.links) if (!l.weak) { const o = l.a === x ? l.b : l.b === x ? l.a : -1; if (o >= 0 && !seen.has(o)) { seen.add(o); q.push(o); } } } return [...seen]; }
let pt = 0; effect(() => { const { style, fig, map } = outside(doc.value); clearTimeout(pt); if (env.value) pt = setTimeout(() => void post('prefs', { v: 3, style, fig, map }), 1200) as unknown as number; });
/** saved settings over the defaults: a file written by an older version stays valid */
export function merged(p: any): Pick<Doc, 'style' | 'fig' | 'map'> {
  const st = p?.style?.mol?.style, v3 = p?.v >= 3, { shadow, key, dome, fog, bg, molSpec, ...kept } = p?.style?.over ?? {}, over = p?.v >= 3 ? kept : {};
  return { style: { ...defStyle, ...p?.style, over, byFrac: false, look: LOOKS.some(l => l.id === p?.style?.look) ? p.style.look : p?.style?.look ? 'veil' : defStyle.look, elements: ELEMENTS.some(e => e.id === p?.style?.elements) ? p.style.elements : p?.style?.elements ? 'bright' : defStyle.elements, mol: { ...defStyle.mol, ...p?.style?.mol, atom: 1, bond: 1, style: MODELS.some(m => m.id === st) ? st : st ? 'taper' : defStyle.mol.style, ...(v3 ? {} : { orders: ['bs', 'flat'].includes(st) && !!p?.style?.mol?.orders, fog: p?.style?.mol?.fog > 0 ? p.style.mol.fog < .9 ? .6 : 1.2 : 0 }) }, label: { ...defStyle.label, ...p?.style?.label, own: undefined } }, fig: { ...defFig, ...p?.fig, ...(v3 ? {} : { fog: 0, mode: 'scene' as const, preset: 'default' }) }, map: { ...defDoc.map, ...p?.map } };
}
export async function boot() {
  const s = await get<any>('state'); const p = s.prefs ?? {}; recent.value = p.recent ?? []; ownPalettes.value = p.palettes ?? []; document.documentElement.toggleAttribute('data-still', !!p.still); if (p.fold) fold.value = { ...fold.peek(), ...p.fold }; customs.value = Array.isArray(p.customs) ? p.customs.slice(0, MAX_CUSTOM) : [];
doc.value = { ...defDoc, ...merged(p) } as Doc; doc.value = { ...doc.peek(), fig: { ...doc.peek().fig, title: '', note: '', at: {} } };
  env.value = s; if (s.first) await openPath(s.first);
}
export const label = (a: number) => { const c = calc.peek()!; return c.atoms[a] ? c.atoms[a].symbol + (a + 1) : ''; };
export const fmt = (v: number | null | undefined, n: number) => (v === null || v === undefined ? '' : v.toFixed(n).replace('-', '−'));
