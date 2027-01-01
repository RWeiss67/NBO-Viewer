import { LAMPS_C, CLASSIC } from './render/styles';
/** Orbital colours. Each palette holds two pairs that stay apart from one another:
 *  the first for a single orbital or a donor, the second for its acceptor. */
export interface Palette { id: string; name: string; a: [string, string]; b: [string, string]; note?: string; own?: boolean }
export const PALETTES: Palette[] = [
  { id: 'hue', name: 'Twin hues', a: ['#a666ff', '#66a6ff'], b: ['#66ffa6', '#a6ff66'], note: 'Two close hues, 50° apart, turned by 120° for each new orbital' },
  { id: 'tone', name: 'Twin tones', a: ['#ff6666', '#ffa6a6'], b: ['#ffff66', '#ffffa6'], note: 'One hue, strong and pale, turned by 60°' },
  { id: 'duo', name: 'Opposites', a: ['#ffbf80', '#80bfff'], b: ['#ff80bf', '#80ffbf'], note: 'Two pale opposite hues, turned by 60° for each new orbital' },
  { id: 'deep', name: 'Deep', a: ['#1f3a93', '#c0392b'], b: ['#7a3fb5', '#27955b'], note: 'Deep blue and red' },
  { id: 'vivid', name: 'Vivid', a: ['#2e86de', '#ee5253'], b: ['#9b59d0', '#1fae6b'], note: 'The same pair, brighter' },
  { id: 'cyan-magenta', name: 'Cyan, magenta', a: ['#00a5bd', '#c8007d'], b: ['#2f6fe0', '#f2a01f'] },
  { id: 'nbo', name: 'Blue, orange', a: ['#0a5cf0', '#ff5a0a'], b: ['#0f9f8c', '#b8327f'] },
  { id: 'logo', name: 'NBO Viewer', a: ['#3b8d82', '#3f7bab'], b: ['#c98a4b', '#8a4b72'], note: 'Teal and blue, close to the logo' },
  { id: 'safe', name: 'Colour-blind', a: ['#0072b2', '#e69f00'], b: ['#009e73', '#cc79a7'], note: 'Okabe and Ito: told apart by everyone' },
  { id: 'coolwarm', name: 'Cool, warm', a: ['#3b4cc0', '#b40426'], b: ['#5e3c99', '#e66101'], note: 'From blue to red, as on scientific maps' },
  { id: 'jmol', name: 'Red first', a: ['#e0323f', '#1d4e89'], b: ['#f0914a', '#2a9d8f'], note: 'Red for the positive phase' },
  { id: 'wisconsin', name: 'Blue, gold', a: ['#1e5fe8', '#f5c400'], b: ['#7238d6', '#f07f13'], note: 'Close to NBOView' },
  { id: 'softbox', name: 'Studio lamps', note: 'The colours of Softbox: teal and navy, ochre and blue', a: ['#1f8f7a', '#12344a'], b: ['#c9862b', '#2c5a96'] },
  { id: 'cyan-violet', name: 'Cyan, violet', a: ['#17b8d4', '#8f73f0'], b: ['#f58634', '#2fb885'] },
  { id: 'jewel', name: 'Jewel', a: ['#0f766e', '#be185d'], b: ['#4338ca', '#c58a0a'] },
  { id: 'nordic', name: 'Nordic', a: ['#5278a8', '#bf5b66'], b: ['#a37fae', '#86a866'] },
  { id: 'pastel', name: 'Pastel', a: ['#86b2ea', '#f3a199'], b: ['#b79fe6', '#98d3a4'] },
  { id: 'mist', name: 'Coral, mist', a: ['#ff6b3d', '#b4bac2'], b: ['#5e35b1', '#d3d7dd'], note: 'One phase carries the colour' },
  { id: 'grey', name: 'Greyscale', a: ['#2f343b', '#c3c8ce'], b: ['#626a75', '#eceef1'], note: 'For black and white print' },
];
export const MAX_OWN = 3;

/** element colours; an element that a set does not name keeps the usual colour */
export const ELEMENTS: { id: string; name: string; c: Record<string, string> }[] = [
  { id: 'usual', name: 'Usual', c: {} },
  { id: 'bright', name: 'Bright', c: CLASSIC },
  { id: 'deep', name: 'Deep', c: LAMPS_C },
  { id: 'clear', name: 'Clear', c: { C: '#8a8a8a', H: '#ffffff', B: '#ffb5b5', N: '#2222ff', O: '#f01010', F: '#b3ff00', P: '#ff8000', S: '#ffd21a', Cl: '#1ff01f', Se: '#ffa100', Br: '#a62929', Sb: '#9e63b5', Te: '#d47a00', I: '#940094' } },
  { id: 'dark', name: 'Dark carbon', c: { C: '#4a4f57' } },
  { id: 'soft', name: 'Soft', c: { C: '#b6babf', N: '#7f9be8', O: '#ec8a80', S: '#ecd66f', P: '#f3b57a', Cl: '#8fd39a', Br: '#c98f82', Te: '#d6b68a', I: '#b98cc9', F: '#a9dd9a', B: '#f5c8c3' } },
  { id: 'mono', name: 'One grey', c: Object.fromEntries('H B C N O F Si P S Cl Se Br Te I Sb Sn Ge As'.split(' ').map(s => [s, s === 'H' ? '#eef0f2' : '#9aa0a7'])) },
];
/** the few tints offered for a group of atoms, a background or a line */
export const TINTS = ['#2454d6', '#1786c9', '#0e8f82', '#3f9b45', '#c58a0a', '#e8641b', '#cf3b3b', '#b8327f', '#7446c9', '#5a6673'];
export const GROUNDS = ['#ffffff', '#f6f7f9', '#eef3fa', '#faf6ef', '#1b2430', '#0e1420'];

/** colours made two by two: a hue in the middle, both phases on either side of it, and a turn for every new orbital */
export interface Wheel { h: number; dh: number; s: number; ds: number; v: number; step: number }
export const HUES: Record<string, Wheel> = { hue: { h: 240, dh: 25, s: .6, ds: 0, v: 1, step: -120 }, tone: { h: 0, dh: 0, s: .475, ds: .125, v: 1, step: 60 }, duo: { h: 300, dh: 90, s: .5, ds: 0, v: 1, step: -60 } };
const mod = (x: number) => ((x % 360) + 360) % 360, c01 = (x: number) => Math.max(0, Math.min(1, x));
const hsv = (h: number, s: number, v: number) => '#' + [5, 3, 1].map(n => { const k = (n + mod(h) / 60) % 6; return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }).join('');
const unhsv = (c: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), d = M - Math.min(r, g, b); return { h: d < 1e-6 ? 0 : 60 * mod((M === r ? (g - b) / d : M === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60) / 60, s: M ? d / M : 0, v: M }; };
export const wheelPair = (w: Wheel, i = 0): [string, string] => { const h = w.h + i * w.step; return [hsv(h + w.dh, c01(w.s + w.ds), w.v), hsv(h - w.dh, c01(w.s - w.ds), w.v)]; };
/** the same settings read back from two colours */
export function wheelOf([a, b]: [string, string], step = -120): Wheel { const p = unhsv(a), q = unhsv(b), d = mod(p.h - q.h + 180) - 180; return { h: Math.round(mod(q.h + d / 2)), dh: Math.round(d / 2), s: (p.s + q.s) / 2, ds: (p.s - q.s) / 2, v: Math.max(p.v, q.v), step }; }
/** the same hue, dark enough to be read as a thin line on white paper (contrast of 3 at least) */
export function onPaper(c: string): string {
  let v = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255); const y = (q: number[]) => { const [r, g, b] = q.map(x => (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
  for (let i = 0; i < 40 && 1.05 / (y(v) + .05) < 3; i++) v = v.map(x => x * .96); return '#' + v.map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
