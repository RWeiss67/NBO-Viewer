import { type Calc } from './api';
import { parts, plain, Rich } from './docx';
import * as S from './state';
import { calc, doc } from './state';
import { Btn, Card } from './ui';

export interface Text { cap: string; method: string; refs: string[] }
/** functional and basis, as they are written in a paper */
export const lev = (c: Calc | null) => (c?.report?.method ? c.report.method.split(' ').slice(0, 2).join('/').replace(/^wB97/i, 'ωB97') : 'computed');
export const REF = {
};
/** the program that made the orbitals, as its authors ask to cite it */
export const nboRefs = (c: Calc | null) => {
  const v = (c?.report?.nbo ?? '7').replace(/^NBO\s*/i, '')[0], inst = 'Theoretical Chemistry Institute, University of Wisconsin: Madison, WI';
  return v === '3' ? ['Glendening, E. D.; Reed, A. E.; Carpenter, J. E.; Weinhold, F. NBO Version 3.1.']
    : v === '5' ? [`Glendening, E. D.; Badenhoop, J. K.; Reed, A. E.; Carpenter, J. E.; Bohmann, J. A.; Morales, C. M.; Weinhold, F. NBO ${c!.report!.nbo.replace(/^NBO\s*/i, '')}; ${inst}, 2001.`]
      : v === '6' ? [`Glendening, E. D.; Badenhoop, J. K.; Reed, A. E.; Carpenter, J. E.; Bohmann, J. A.; Morales, C. M.; Landis, C. R.; Weinhold, F. NBO 6.0; ${inst}, 2013.`]
        : [`Glendening, E. D.; Badenhoop, J. K.; Reed, A. E.; Carpenter, J. E.; Bohmann, J. A.; Morales, C. M.; Karafiloglou, P.; Landis, C. R.; Weinhold, F. NBO 7.0; ${inst}, 2018.`, 'Glendening, E. D.; Landis, C. R.; Weinhold, F. J. Comput. Chem. 2019, 40, 2234. https://doi.org/10.1002/jcc.25873'];
};
const ver = () => `NBO Viewer ${S.env.value?.version ?? ''}`.trim();

// ── orbitals ───────────────────────────
const FAM: Record<string, string> = { NBO: 'natural bond orbital', PNBO: 'pre-orthogonal natural bond orbital', NLMO: 'natural localized molecular orbital', PNLMO: 'pre-orthogonal natural localized molecular orbital', NHO: 'natural hybrid orbital', PNHO: 'pre-orthogonal natural hybrid orbital', NAO: 'natural atomic orbital', PNAO: 'pre-orthogonal natural atomic orbital', MO: 'canonical molecular orbital', NO: 'natural orbital' };
/** what a figure of orbitals must say: which orbitals, of which family, at which isovalue, from which calculation */
export function orbReport(): Text | null {
  const c = calc.value, d = doc.value, l = d.layers.filter(x => !x.hidden); if (!c || !l.length) return null; const s = d.style, kinds = [...new Set(l.map(x => x.kind))], hid = Object.values(S.surfaces.value).reduce((a, x) => a + ((x as { hidden?: number }).hidden ?? 0), 0);
  const one = (x: (typeof l)[number]) => `${x.name} (${x.kind} ${x.n ?? x.i})`, iso = (x: (typeof l)[number]) => (x.frac ?? (s.byFrac ? s.frac : 0)) ? `the isovalue that encloses ${Math.round(100 * (x.frac ?? s.frac))} % of |ψ|²` : `|ψ| = ${x.iso ?? s.iso} a.u.`, isos = [...new Set(l.map(iso))];
  const nboFam = kinds.some(k => k !== 'MO'), pre = kinds.some(k => k[0] === 'P');
  return { cap: `${l.map(one).join(', ')} of ${c.title}: ${kinds.map(k => FAM[k] ?? k).join(' and ')}${l.length > 1 || kinds.length > 1 ? 's' : ''}, isosurface${l.length > 1 ? 's' : ''} at ${isos.join(' and ')} (a.u.: bohr^{−3/2}); the two colours mark the sign of the phase, which is arbitrary${l.some(x => x.second) ? ' for each orbital; the phase of the acceptor was chosen for a positive overlap with the donor' : ''}. ${lev(c)}.${!s.inner && hid ? ' The small closed surfaces around the nuclei are not drawn.' : ''}`,
    method: `${nboFam ? `Natural orbitals were obtained with ${('NBO ' + (c.report?.nbo ?? '7').replace(/^NBO\s*/i, '')).trim()} at the ${lev(c)} level and written with the PLOT keyword` : `The molecular orbitals were read from the ${lev(c)} calculation`}. Their amplitudes were evaluated with ${ver()} from the basis functions and coefficients, without intermediate cube files, and the surfaces were placed on the isovalue.${pre ? ' Pre-orthogonal orbitals (PNBO, PNLMO) are not orthogonal between atoms: they are the ones whose overlap illustrates a donor–acceptor interaction, while energies and occupancies are those of the orthogonal NBOs.' : ''}`, refs: nboFam ? nboRefs(c) : [] };
}

const rich = (s: string) => parts(s).map(([x, u]) => { const y = x.replace(/&/g, '&amp;').replace(/</g, '&lt;'); return u === 1 ? `<sup>${y}</sup>` : u ? `<sub>${y}</sub>` : y; }).join('').replace(/\n/g, '<br>');
/** with its indices for Word, and as plain text */
const copy = (t: string, w: string) => void navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([rich(t)], { type: 'text/html' }), 'text/plain': new Blob([plain(t)], { type: 'text/plain' }) })]).then(() => S.say(w + ' copied')).catch(e => S.say((e as Error).message, true));
/** caption, method and references, to be copied */
export function Report({ r }: { r: Text | null }) {
  if (!r) return <p class="hint">Compute it first.</p>; return <><Card title="Caption" icon="caption" right={<Btn icon="copy" text="Copy" kind="rst" label="Copy the caption" side="l" onClick={() => copy(r.cap, 'Caption')} />}><p class="mt"><Rich s={r.cap} /></p></Card>
    <Card title="Method" icon="method" right={<Btn icon="copy" text="Copy" kind="rst" label="Copy the method and its references" side="l" onClick={() => copy(r.method + (r.refs.length ? '\n\n' + r.refs.join('\n') : ''), 'Method')} />}><p class="mt"><Rich s={r.method} /></p>{r.refs.length > 0 && <ol class="refs">{r.refs.map(x => <li>{x}</li>)}</ol>}</Card></>;
}
