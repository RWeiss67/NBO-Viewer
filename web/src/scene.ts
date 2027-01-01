import type { Atom, Link } from './api';
import { dotR } from './rt/fine';
import { toon } from './rt/plain';
import { drawRadius, element } from './render/elements';
import { add, cross, dot, mix, mul, norm, qfrom, sub, type Q, type V3 } from './render/math';
export { mix };
import type { SceneAtom, SceneBond, SceneSurface } from './render/renderer';
import { MODELS, type Look } from './render/styles';
import { ELEMENTS } from './palettes';
import { calc, layerColors, look, lookOf, surfaces, type Doc, type Region } from './state';

export const chargeColor = (q: number, m = .8) => { const t = Math.min(1, Math.abs(q) / m) ** .75; return q > 0 ? mix('#f1f2f4', '#2454d6', t) : mix('#f1f2f4', '#d8432f', t); };
export const polarH = (links: Link[], atoms: Atom[], i: number) => links.some(l => (l.a === i || l.b === i) && !l.weak && atoms[l.a === i ? l.b : l.a].symbol !== 'C');
export const hiddenH = (d: Doc, atoms: Atom[], links: Link[], i: number, h = d.style.mol.h) => atoms[i].symbol === 'H' && (h === 'none' || (h === 'polar' && !polarH(links, atoms, i)));

export const modelOf = (d: Doc) => MODELS.find(m => m.id === d.style.mol.style) ?? MODELS[0];
export const atomColor = (d: Doc, sym: string) => (d.style.elements === 'usual' ? modelOf(d).colors?.[sym] : ELEMENTS.find(e => e.id === d.style.elements)?.c[sym]) ?? element(sym).color;
export function molecule(d: Doc, atoms: Atom[], links: Link[], regions: Map<number, Region>, l: Look, bg: string): { atoms: SceneAtom[]; bonds: SceneBond[] } {
  const m = d.style.mol, M = modelOf(d), out = atoms.map((a, i): SceneAtom => {
    const r = regions.get(i), st = r?.style ?? m.style; let color = atomColor(d, a.symbol);
    if (m.byCharge && a.npa !== undefined) color = chargeColor(a.npa); if (r?.color) color = r.color; if (r?.fade) color = mix(color === 'C' ? l.carbon : color, bg, .74);
    const s: SceneAtom = { pos: a.pos, r: drawRadius(a.symbol) * m.atom, color, bond: m.bond }; if (hiddenH(d, atoms, links, i) || st === 'none') s.hidden = true;
    s.small = a.symbol === 'H' && !M.even; if (M.radii && !r?.style) s.abs = (M.radii[a.symbol] ?? .4) * m.atom;
    if (r?.style === 'stick') s.abs = l.bond * m.bond * 1.02; if (st === 'wire') { s.bond = .4 * m.bond; s.abs = l.bond * .4 * m.bond; } return s;
  });
  const bonds = links.filter(b => m.weak || !b.weak).map((b): SceneBond => ({ a: b.a, b: b.b, order: m.orders ? b.order : 1, dashed: b.weak })); return { atoms: out, bonds };
}
/** pictures averaged before a view is finished */
export const passes = () => { const l = look.peek(); return l.panels || l.mode === 0 || l.lamp || l.glass || l.mesh || l.cloud ? 240 : toon(l) ? 160 : [1, 6, 7].includes(l.mode) ? 192 : 96; };
export function surfaceList(d: Doc): SceneSurface[] {
  const out: SceneSurface[] = [], S = surfaces.value;
  for (const l of d.layers) {
    const s = S[l.id]; if (!s || l.hidden) continue; const k = l.look ? lookOf(l.look) : undefined, [p, n] = layerColors(l);
    for (const [g, m, c, cl] of [[1, s.pos, p, s.cloud[0]], [-1, s.neg, n, s.cloud[1]]] as const) out.push({ id: l.id + (g > 0 ? '+' : '-'), pos: m.pos, nor: m.nor, idx: m.idx, color: c, sign: (l.flip ? -g : g) as 1 | -1, look: k, opacity: l.opacity, cloud: (k ?? look.value).cloud ? { pos: cl, r: dotR(s.pos, s.neg) } : undefined });
  } return out;
}
/** view in which the scene spreads most across the screen */
export function bestView(points: { p: V3; w: number }[]): Q {
  let W = 0, c: V3 = [0, 0, 0]; for (const { p, w } of points) { c = add(c, mul(p, w)); W += w; } c = mul(c, 1 / W); const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const { p, w } of points) { const d = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += w * d[i] * d[j]; }
  const pow = (o?: V3): V3 => { let v: V3 = [.61, .37, .7]; for (let k = 0; k < 80; k++) { if (o) v = sub(v, mul(o, dot(v, o))); v = norm([0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as V3); } return v; };
  const x = pow(), y = pow(x), z = norm(cross(x, y)), t = .22; /* a slight tilt gives depth */ const y2 = norm(add(mul(y, Math.cos(t)), mul(z, Math.sin(t)))), z2 = cross(x, y2); return qfrom([x, y2, z2]);
}
export const atomPoints = () => (calc.value?.atoms ?? []).map(a => a.pos);
