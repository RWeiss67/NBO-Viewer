export interface Atom { z: number; symbol: string; pos: [number, number, number]; npa?: number }
export interface Link { a: number; b: number; order: number; weak?: boolean; w?: number }
export interface Hybrid { atom: number; w: number; coef: number; spdf: [number, number, number, number]; /** ratios to s, as NBO prints them */ sp?: [number, number, number, number] }
export interface Nbo { i: number; type: string; kind: number; atoms: number[]; occ: number; e: number | null; unit: number; hyb?: Hybrid[]; spin?: string }
export interface E2 { d: number; a: number; e: number; de: number; f: number; inter?: boolean; spin?: string; /** α and β interactions of the same two groups, summed for the map */ of?: E2[] }
export interface Npa { q: number; core: number; val: number; ryd: number; tot: number; spin?: number; conf?: string }
export interface Report { program: string; method: string; nbo: string; charge: number | null; mult: number | null; energy: number | null; finished: boolean; open: boolean; nbos: Nbo[] | null; e2: E2[] | null; e2min: number; npa: Npa[] | null; wiberg: { a: number; b: number; w: number }[] | null; lewis: number; notes: string[] | null; nlmos?: Nlmo[]; net?: { a: number; b: number; w: number }[]; mayer?: { a: number; b: number; w: number }[]; bends?: { i: number; d1: number | null; d2: number | null }[] }
export interface Nlmo { i: number; type: string; kind: number; atoms: number[]; pct: number; on: [number, number][] }
export interface Calc { id: string; path: string; dir: string; title: string; atoms: Atom[]; links: Link[]; families: { kind: string; name: string; file: string }[]; report: Report | null; notes: string[]; files: Record<string, string>; nbasis: number }
export interface Orb { i: number; /** its number among the orbitals of its spin */ n?: number; name: string; type?: string; atoms?: number[]; occ?: number; e?: number; unit?: number; hyb?: Hybrid[]; spin?: string }
export interface Entry { name: string; path: string; dir?: boolean; nbo?: boolean; mo?: boolean; out?: boolean; sub?: string; time?: number }
export interface Project { root: string; name: string; calcs: Entry[] }
export interface Mesh { pos: Float32Array; nor: Float32Array; idx: Uint32Array }
export interface Surface { iso: number; hidden: number; ms: number; pos: Mesh; neg: Mesh; cloud: [Float32Array, Float32Array] }

async function fail(r: Response): Promise<never> { let m = `Error ${r.status}`; try { m = (await r.json()).error ?? m; } catch { /* keep the status */ } throw new Error(m); }
export async function get<T>(u: string, q: Record<string, string | number | undefined> = {}, signal?: AbortSignal): Promise<T> {
  const p = new URLSearchParams(); for (const k in q) if (q[k] !== undefined) p.set(k, String(q[k]));
  const r = await fetch(`/api/${u}?${p}`, { signal }); if (!r.ok) return fail(r); return r.json();
}
export async function post<T>(u: string, body: unknown): Promise<T> { const r = await fetch(`/api/${u}`, { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) return fail(r); return r.json(); }
export async function raw(u: string, q: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<{ head: any; f: (n: number) => Float32Array; i: (n: number) => Uint32Array }> {
  const p = new URLSearchParams(); for (const k in q) if (q[k] !== undefined) p.set(k, String(q[k]));
  const r = await fetch(`/api/${u}?${p}`, { signal }); if (!r.ok) return fail(r); const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true); let o = 4 + n;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
  return { head, f: k => { const a = new Float32Array(b, o, k); o += 4 * k; return a; }, i: k => { const a = new Uint32Array(b, o, k); o += 4 * k; return a; } };
}
export async function surface(q: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<Surface> {
  const { head, f, i } = await raw('surface', q, signal), n = head.n as number[];
  const pos = { pos: f(n[0]), nor: f(n[0]), idx: i(n[1]) }, neg = { pos: f(n[2]), nor: f(n[2]), idx: i(n[3]) }; return { iso: head.iso, hidden: head.hidden, ms: head.ms, pos, neg, cloud: [f(n[4]), f(n[5])] };
}
/** hands a file to the person: native Save dialog, or the Downloads folder */
export async function save(name: string, data: Blob | string): Promise<string> { const r = await fetch('/api/save?name=' + encodeURIComponent(name), { method: 'POST', body: data }); if (!r.ok) return fail(r); return (await r.json()).path; }
