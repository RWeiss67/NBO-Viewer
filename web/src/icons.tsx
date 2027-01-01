import P from './icons.json';
export type IconName = keyof typeof P;
export function Icon({ n, s = 18, w = 1.6 }: { n: IconName; s?: number; w?: number }) {
  return <svg class={'ico i-' + n} width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={w} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[n] }} />;
}
/** the logo with its name; the small one is drawn again with fewer, heavier parts */
export const Logo = ({ h = 34, full }: { h?: number; full?: boolean }) => <img src={full ? 'logo.svg' : 'logo-small.svg'} alt="NBO Viewer" style={{ height: h + 'px', width: 'auto', display: 'block' }} draggable={false} />;
/** the shades of the balls and lobes, once for the whole window */
const SHADE: [string, string, string, string][] = [['pos', '#8fd0c4', '#3b8d82', '#235f56'], ['neg', '#a9c9e4', '#3f7bab', '#254f72'], ['grey', '#ffffff', '#b4bdc4', '#717d87'], ['red', '#f0b3a5', '#cb5f4a', '#883626'], ['green', '#c4e0b4', '#6aa35c', '#3c6b33'], ['gold', '#f6e2ae', '#d9a441', '#96691c']];
export const Shades = () => <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><defs>{SHADE.map(([id, a, b, c]) => <radialGradient id={'ib-' + id} cx=".34" cy=".3" r=".78"><stop offset="0" stop-color={a} /><stop offset=".42" stop-color={b} /><stop offset="1" stop-color={c} /></radialGradient>)}<linearGradient id="ib-scale" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f7bab" /><stop offset=".5" stop-color="#f4f6f8" /><stop offset="1" stop-color="#cb5f4a" /></linearGradient></defs></svg>;
