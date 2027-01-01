import { layerColors, look, type Doc } from './state';

/** What is written on a figure: title, note, legend. Every part has a key (data-k) and can be moved. */
export interface Deco { W: number; H: number; d: Doc }
const f1 = (v: number) => (Math.round(v * 10) / 10).toString(), esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export function deco(o: Deco): string {
  const { W, H, d } = o, F = d.fig, T = F.text, fs = W * .0185 * T, bg = look.value.bg, ink = parseInt(bg.slice(1, 3), 16) < 110 ? '#ffffff' : '#17202b', out: string[] = [], at = F.at;
  const halo = `stroke="${bg}" stroke-width="${f1(fs * .3)}" stroke-linejoin="round" paint-order="stroke"`, g = (k: string, x: number, y: number, s: string) => { const p = at[k]; const X = p ? p[0] * W : x, Y = p ? p[1] * H : y; out.push(`<g data-k="${k}" data-x="${X / W}" data-y="${Y / H}" transform="translate(${f1(X)} ${f1(Y)})">${s}</g>`); };
  if (F.legend) { const u = W * .02 * T; g('legend', u * 1.4, H - u * 1.4 - (d.layers.filter(l => !l.hidden).length - 1) * u * 1.7, d.layers.filter(l => !l.hidden).map((l, i) => { const [a, b] = layerColors(l), y = i * u * 1.7; return `<g font-size="${f1(u * .95)}" fill="${ink}"><circle cy="${f1(y)}" r="${f1(u * .42)}" fill="${a}"/><circle cx="${f1(u * 1.05)}" cy="${f1(y)}" r="${f1(u * .42)}" fill="${b}"/><text x="${f1(u * 1.9)}" y="${f1(y)}" dy=".35em">${esc(l.name)}</text></g>`; }).join('')); }
  if (F.title) g('title', W / 2, W * .042 * Math.max(1, T), `<text font-size="${f1(W * .028 * T)}" font-weight="600" text-anchor="middle" fill="${ink}" ${halo}>${esc(F.title)}</text>`);
  if (F.note) g('note', W / 2, H - W * .022, `<text font-size="${f1(fs)}" text-anchor="middle" fill="${ink}" ${halo}>${F.note.split('\n').map((l, i, a) => `<tspan x="0" dy="${i ? '1.2em' : `${-1.2 * (a.length - 1)}em`}">${esc(l)}</tspan>`).join('')}</text>`);
  return out.join('');
}
