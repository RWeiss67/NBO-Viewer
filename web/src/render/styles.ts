import type { V3 } from './math';
import { element } from './elements';
/** One look for the orbitals, the molecule and the light. Everything here is plain data. */
export interface Look {
  id: string; name: string; hint: string;
  /** 0 classic three-light gloss · 1 studio (physically inspired) · 2 cel bands · 3 flat */
  mode: 0 | 1 | 2 | 3 | 5 | 6 | 7;
  /** strength of the highlight, 1 as designed (modes 0 and 8) */ spec?: number; molSpec?: number;
  /** a body with a real thickness: colour deepens along the path of light. dens: absorption per angstrom · milk: light scattered back · bend: refraction, angstrom */
  vol?: { dens: number; milk: number; bend: number };
  /** radius of the lens, angstrom: what is far from the middle of the scene softens */ lens?: number;
  opacity: number; rim: number; /** 0: opacity divided by the slope of the surface, two fifths of the way · -1: all the way */ rimPow: number; back: number;
  rough: number; coat: number; sss: number; bands: number;
  /** 7: lights of the display kind, as in structure viewers: ambient (occluded from every side), key, highlight */ amb?: [number, number, number];
  /** lines of equal value on a coloured surface */ iso?: number;
  lines: number; lineGap: number; cloud?: boolean; mesh?: boolean; /** lamps with a readable shape: three soft panels and a white floor, seen in the glaze */ panels?: boolean; /** drawn on the finest grid once it stops moving */ fine?: boolean; /** a glaze over a pale paste that lets a little light through */ ceramic?: boolean; /** half-width of the key lamp when rays draw (radian) */ lamp?: number; /** the way to draw the molecule that comes with this look */ model?: MolStyle;
  /** a thin wall for the ray pass: share of the light its pigment scatters, thickness in radii */ glass?: { pigment: number; wall: number };
  outline: number; outlineColor: string; /** the line runs around the surfaces only */ shell?: boolean;
  pos: string; neg: string; pos2: string; neg2: string;
  bg: string; dome: number; key: number;
  atom: number; bond: number; waist: number; /** 8 two lamps · 4 shaded or flat ink drawing · 5 soft print shading */
  molMode: 0 | 1 | 2 | 3 | 4 | 5 | 8; molRough: number; molCoat: number; carbon: string; bondColor: string | null;
  /** molecule only: ink around atoms and bonds (angstrom), haze with depth, shift of hue, lightness and saturation, bond radius half-way */
  inkA?: number; inkB?: number; fog?: number; tint?: V3; mid?: number;
}
const base: Look = {
  id: '', name: '', hint: '', mode: 1, opacity: .85, rim: 1, rimPow: 3, back: .8, rough: .3, coat: .5, sss: 0, bands: 0, lines: 0, lineGap: .22,
  outline: 0, outlineColor: '#111418', pos: '#2f6fde', neg: '#e2553f', pos2: '#8557d3', neg2: '#2fa866', bg: '#ffffff', dome: 1, key: 1,
  atom: .24, bond: .11, waist: .35, molMode: 1, molRough: .35, molCoat: .5, carbon: '#8d9196', bondColor: null,
};
const L = (o: Partial<Look>): Look => ({ ...base, ...o });
export const LOOKS: Look[] = [
  L({ id: 'veil', name: 'Veil', hint: 'Bright and shiny, see-through in front, dense at the edge', mode: 0, opacity: .6, rim: 1, rimPow: 0, back: 1, spec: 1.15, molMode: 0, waist: 0, pos: '#a666ff', neg: '#66a6ff', pos2: '#66ffa6', neg2: '#a6ff66', carbon: '#999999' }),
  L({ id: 'veil2', name: 'Full veil', hint: 'As Veil, with a wider shine and an edge that closes completely', mode: 0, opacity: .6, rim: 1, rimPow: -1, back: 1, spec: 1, molSpec: .57, molMode: 0, waist: 0, pos: '#a666ff', neg: '#66a6ff', pos2: '#66ffa6', neg2: '#a6ff66', carbon: '#999999' }),
  L({ id: 'classic', name: 'Shiny', hint: 'Glossy and translucent, on white', mode: 0, opacity: .72, rim: .97, rimPow: 2.2, back: .62, molMode: 0, waist: .45, pos: '#3f6bd6', neg: '#d8433a', carbon: '#9a9da1' }),
  L({ id: 'studio', name: 'Studio', hint: 'Satin surfaces, light from everywhere, shade in the hollows', opacity: .93, rough: .34, coat: .45, back: .75, fine: true, lamp: .22, pos: '#2b6de0', neg: '#e4572e' }),
  L({ id: 'film', name: 'Film', hint: 'Thin coloured film with a dense edge, dark glossy atoms', opacity: .6, rim: .96, rimPow: 2.6, glass: { pigment: .6, wall: .025 }, back: .85, rough: .22, coat: .5, dome: .95, pos: '#e4542c', neg: '#5b3fd6', pos2: '#eba31c', neg2: '#1c9c8c', atom: .27, bond: .085, waist: 0, molRough: .22, molCoat: .8, carbon: '#2b3a4a', bondColor: '#8fa3b8' }),
  L({ id: 'crystal', name: 'Crystal', hint: 'Solid tinted glass: colour deepens with thickness, light bends and gathers inside', mode: 6, opacity: 1, rough: .06, coat: 1, vol: { dens: .6, milk: .34, bend: .3 }, lens: .035, fine: true, pos: '#2468d8', neg: '#e2482f', molRough: .22, molCoat: .8, carbon: '#75797f' }),
  L({ id: 'opal', name: 'Opal', hint: 'Milky resin lit from within, soft and deep', mode: 6, opacity: 1, rough: .24, coat: .8, vol: { dens: .4, milk: .74, bend: .18 }, lens: .035, fine: true, pos: '#3f86ea', neg: '#f0684c', pos2: '#9a6be0', neg2: '#35b57e', molRough: .3, molCoat: .6 }),
  L({ id: 'glass', name: 'Glass', hint: 'Clear shells: the bonds stay readable inside', opacity: .13, rim: .92, rimPow: 1.9, glass: { pigment: .15, wall: .06 }, rough: .07, coat: 1, back: .55, pos: '#1677d2', neg: '#e0483e' }),
  L({ id: 'porcelain', name: 'Porcelain', hint: 'Opaque glaze with crisp studio reflections', fine: true, ceramic: true, lamp: .24, opacity: 1, rough: .12, coat: 1, pos: '#3d73d8', neg: '#efe9e1', pos2: '#2f3f63', neg2: '#e3b23c', carbon: '#6f7479' }),
  L({ id: 'softbox', name: 'Softbox', hint: 'Solid lobes under studio lamps, as in a 3D render. Brings its own molecule: dark carbons, pale bonds', opacity: 1, rough: .16, coat: 1, panels: true, fine: true, model: 'pale', key: .7, dome: 1.35, pos: '#1f8f7a', neg: '#12344a', pos2: '#c9862b', neg2: '#2c5a96' }),
  L({ id: 'matte', name: 'Matte clay', hint: 'No reflection at all, only shape and shade', fine: true, lamp: .3, opacity: 1, rough: 1, coat: 0, dome: 1.15, key: .8, molRough: 1, molCoat: 0, pos: '#6f9fd8', neg: '#eaa585', pos2: '#a793d6', neg2: '#86bf9c', carbon: '#85888c' }),
  L({ id: 'silicone', name: 'Silicone', hint: 'Light passes through the lobes, edges glow', opacity: .96, rough: .45, coat: .25, sss: .85, fine: true, pos: '#3a86e8', neg: '#ff6f59', pos2: '#a06ee8', neg2: '#35c08a' }),
  L({ id: 'wire', name: 'Mesh', hint: 'Fine irregular mesh of the exact surface, with a faint film', opacity: .1, rim: .25, mesh: true, rough: .6, coat: 0, back: .9, pos: '#1d5fc4', neg: '#cf3d2e' }),
  L({ id: 'cloud', name: 'Cloud', hint: 'Dots drawn with the probability |ψ|², shown inside the isosurface only. Each dot is the same share of the density; what lies outside is left out', cloud: true, opacity: 1, rough: .8, coat: 0, pos: '#2b6de0', neg: '#e4572e' }),
  L({ id: 'cel', name: 'Cel', hint: 'Three flat tones and an ink outline', fine: true, mode: 2, bands: 3, opacity: 1, outline: .8, molMode: 2, pos: '#4a8fe7', neg: '#f0705a', carbon: '#a9adb2', waist: 0 }),
  L({ id: 'print', name: 'Ink', hint: 'Black and white, survives any photocopier', mode: 2, bands: 2, opacity: .92, outline: 1, molMode: 2, pos: '#6f7680', neg: '#ffffff', pos2: '#3c424a', neg2: '#e3e6ea', carbon: '#3a3f45', waist: 0 }),
  L({ id: 'night', name: 'Night', hint: 'Luminous rims on a dark slide', opacity: .28, rim: 1, rimPow: 1.6, rough: .2, coat: .8, sss: .5, back: .8, bg: '#0e1420', pos: '#4db4ff', neg: '#ff8a4c', pos2: '#b18cff', neg2: '#4fe0a0', carbon: '#7d8794' }),
];

/** Ways to draw the molecule. They replace the part of the look that concerns the atoms and the bonds. */
export type MolStyle = 'ball' | 'stick' | 'wire' | 'none' | 'taper' | 'lamps' | 'bs' | 'flat' | 'etched' | 'charcoal' | 'graphite' | 'pale';
export interface Model { id: MolStyle; name: string; hint: string; group: '3D' | 'Drawing' | 'Journal'; look: Partial<Look>; colors?: Record<string, string>; /** fixed atom radii (angstrom) */ radii?: Record<string, number>; orders?: boolean; /** bonds of hydrogen as thick as the others */ even?: boolean }
// the drawing kind: radii that grow slowly with the covalent radius, so that heavy atoms do not swallow their neighbours
const DRAWN: Record<string, string> = { H: '#ffffff', C: '#a9adb2', N: '#3a5be6', O: '#ee2f26' };
const EL = 'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn'.split(' ');
const table = (s: string, k = 1) => Object.fromEntries(s.split(' ').map((v, i) => [EL[i], +v * k])), tints = (s: string) => Object.fromEntries(s.split(' ').map((v, i) => [EL[i], '#' + v]));
const sized = (f: (cov: number) => number, H: number) => Object.fromEntries(EL.map(e => [e, e === 'H' ? H : f(element(e).cov)]));
const DRAWN_R = sized(c => .62 * c / (c + .55), .19), TAPER_R = sized(c => .4 * c, .184);
// the colours of the old CPK models, as RasMol made them common
export const CLASSIC: Record<string, string> = { ...Object.fromEntries(EL.map(e => [e, '#ff1493'])), ...Object.fromEntries('Al Ca Ti Cr Mn Ag'.split(' ').map(e => [e, '#808090'])), ...Object.fromEntries('Ni Cu Zn Br'.split(' ').map(e => [e, '#a52a2a'])), ...Object.fromEntries('F Si Au'.split(' ').map(e => [e, '#daa520'])), ...Object.fromEntries('P Fe Ba'.split(' ').map(e => [e, '#ffa500'])),
  H: '#ffffff', He: '#ffc0cb', Li: '#b22222', B: '#00e000', C: '#999999', N: '#87ceeb', O: '#f00000', Na: '#0000ff', Mg: '#228b22', S: '#ffe030', Cl: '#00e000', I: '#a020f0' };
// radii (angstrom) and colours of the Two lights style
const LAMPS_R = table('.18 .2 .28 .27 .31 .28 .28 .25 .24 .23 .37 .36 .39 .38 .37 .36 .35 .34 .38 .37 .37 .37 .37 .37 .37 .37 .37 .37 .37 .37 .39 .38 .37 .36 .35 .34 .39 .38 .38 .38 .38 .38 .38 .38 .38 .38 .38 .38 .4 .39 .38 .37 .36 .35 .4 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .39 .41 .4 .39 .38 .37 .36');
export const LAMPS_C: Record<string, string> = tints('a8a8a8 a3bfbf 9960bf 92bf00 ae6a6a 6c6c6c 243cba bf0a0a 6ca83c 86aab8 8045b6 68bf00 8f7d7d b49678 bf6000 bfbf24 17b417 609daa 6b309f 2ebf00 adadad 8f9295 7d7d80 687395 755c95 a84d26 b46c78 3c9c3c 966026 5e6084 926b6b 4d6b6b 8e60aa bf7900 7d1f1f 458a9d 542384 00bf00 6fbfbf 6fa8a8 569297 3f8888 2c7777 1b6b6b 085e69 004f64 909090 bfa36b 7d5856 4d6060 800040 9f5c00 6f006f 327784 41116b 009700 549fbf bfbf95 a3bf95 95bf95 7abf95 6bbf95 49bf95 34bf95 24bf95 17bf95 00bf75 00ad58 009f3e 008f2a 00801b 3a92bf 3a7dbf 196fa1 1d5e80 1d4d7b 113f65 9c9ca8 bf9d1a 8a8a9c 7d3f3a 414349 773b88 804500 583b34 326271');
const ink: Partial<Look> = { molMode: 4, bond: .076, waist: 0, bondColor: '#0d0f12', carbon: '#a9adb2', outline: 0, tint: [1, 1, 0] };
export const MODELS: Model[] = [
  { id: 'taper', name: 'Tapered', hint: 'Bonds thinner half-way, small bright atoms', group: '3D', look: { molMode: 0, bond: .148, mid: .107, carbon: '#999999', bondColor: null }, colors: CLASSIC, radii: TAPER_R, even: true, orders: false },
  { id: 'lamps', name: 'Two lights', hint: 'Deep colours, even bonds, lit from two sides', group: '3D', look: { molMode: 8, bond: .11, molSpec: 1, waist: 0, mid: undefined, carbon: '#6c6c6c', bondColor: null }, colors: LAMPS_C, radii: LAMPS_R, even: true, orders: false },
  { id: 'stick', name: 'Stick', hint: 'Glossy sticks, thinner half-way, on small balls', group: '3D', look: { molMode: 0, atom: .185, bond: .145, mid: .1, carbon: '#9a9a9a', bondColor: null }, colors: { H: '#ffffff', O: '#ee0000' }, orders: false },
  { id: 'ball', name: 'Ball', hint: 'Balls and slender bonds, lit like the orbitals', group: '3D', look: {}, orders: false },
  { id: 'pale', name: 'Pale bonds', hint: 'Round porcelain-like atoms, dark carbons, pale bonds of one colour: made for Softbox', group: '3D', look: { molMode: 1, bond: .088, waist: 0, mid: undefined, carbon: '#2b3640', bondColor: '#d3dde0', molRough: .3, molCoat: .35, atom: .16 }, colors: { H: '#f4f6f6', C: '#2b3640', N: '#2f629c', O: '#c2452f', F: '#7fb069', P: '#d08a3c', S: '#d9b53a', Cl: '#4f9d5b', Br: '#8a4032', I: '#6b4a8c', Te: '#a9814f' }, radii: { ...LAMPS_R, H: .18, C: .24, N: .245, O: .25, F: .235, P: .31, S: .31, Cl: .3, Br: .32, I: .34, Te: .35 }, even: true, orders: false },
  { id: 'wire', name: 'Line', hint: 'Thin lines, to leave the room to the orbitals', group: '3D', look: {}, orders: false },
  { id: 'bs', name: 'Ball & Stick', hint: 'Shaded balls, black bonds and outlines', group: 'Drawing', look: { ...ink, inkA: .058 }, colors: DRAWN, radii: DRAWN_R },
  { id: 'flat', name: 'Flat', hint: 'Plain colours, black bonds and outlines', group: 'Drawing', look: { ...ink, inkA: .058, tint: [0, 0, 0] }, colors: DRAWN, radii: DRAWN_R },
  { id: 'etched', name: 'Etched', hint: 'Pale balls, fine outline, slim black bonds', group: 'Drawing', look: { ...ink, bond: .05, inkA: .022, tint: [.7, .55, 0], carbon: '#dcdfe3' }, colors: { ...DRAWN, C: '#dcdfe3', H: '#fbfbfc', N: '#8a93cf' }, radii: DRAWN_R, orders: false },
  { id: 'charcoal', name: 'Charcoal', hint: 'Charcoal carbons, slim grey bonds, a fine outline', group: 'Journal', look: { molMode: 5, atom: .2, bond: .062, waist: 0, carbon: '#58595b', bondColor: '#a3a5a8', inkA: .008, inkB: .0068 }, colors: { C: '#58595b', H: '#f4f4f4', N: '#4f6ff0', O: '#e01018', F: '#a4ec62', Si: '#f3d6b4', P: '#f6a53a', S: '#f3e736', Cl: '#62d64f', Br: '#a8452f', Te: '#d79043', I: '#8c3fa8' }, orders: false },
  { id: 'graphite', name: 'Graphite', hint: 'Dark carbons, small glossy balls, slim two-colour bonds, often with green and yellow orbitals', group: 'Journal', look: { molMode: 0, atom: .15, bond: .078, waist: 0, mid: undefined, carbon: '#4a4d50', bondColor: null }, colors: { C: '#4a4d50', H: '#f2f2f2', N: '#3a5be8', O: '#e3201b', F: '#7fd84a', Si: '#e5c39a', P: '#f28c28', S: '#f2dc1f', Cl: '#3cc44a', Br: '#9c3a22', Te: '#c07c2c', I: '#7a2ea0' }, orders: false },
  { id: 'none', name: 'Hidden', hint: 'The orbitals alone', group: '3D', look: {} },
];
/** a transparency that shows: thin shells, films, glass. Glaze, clay, rubber, mesh, dots and flat tones have none. own: opacity the look comes with */
export const seeThrough = (k: Look, own = k.opacity) => !k.cloud && !k.mesh && !k.lines && !k.panels && !k.ceramic && (k.mode === 0 || (k.mode === 6 && !!k.vol) || (k.mode === 1 && own < .95));
/** how light plays on a material, whatever the look */
export type Finish = 'look' | 'shiny' | 'satin' | 'matte' | 'very' | 'extra';
export const FINISH: Record<Finish, { orb: Partial<Look>; mol: Partial<Look> }> = {
  look: { orb: {}, mol: {} }, shiny: { orb: { mode: 0, rimPow: 2.2, back: .62 }, mol: { molMode: 0, molSpec: 1 } }, very: { orb: { mode: 0, rimPow: 2.2, back: .62, spec: 1.8 }, mol: { molMode: 0, molSpec: 1.9 } }, extra: { orb: { mode: 0, rimPow: 2.2, back: .62, spec: 2.8 }, mol: { molMode: 0, molSpec: 3 } },
  satin: { orb: { mode: 1, rough: .34, coat: .45 }, mol: { molMode: 1, molRough: .35, molCoat: .5 } }, matte: { orb: { mode: 1, rough: 1, coat: 0 }, mol: { molMode: 1, molRough: 1, molCoat: 0 } },
};
/** the same three finishes on looks made of glass or resin */
export const GLAZE: Record<Finish, Partial<Look>> = { look: {}, shiny: { rough: .05, coat: 1 }, satin: { rough: .34, coat: .7 }, matte: { rough: .8, coat: .12 }, very: { rough: .04, coat: 1 }, extra: { rough: .03, coat: 1 } };
