import type { M4, V3 } from '../render/math';
import { hex } from '../render/math';
import { SHADE_FS } from '../render/shaders';
import type { Look } from '../render/styles';
/** The molecule in the ray pass: every way of drawing it (molMode 0 head lights, 2 cel, 4 ink drawing, 5 print, 8 two lamps; 1 is the studio of PATH_FS itself), its ink, its haze. Bodies 0 (balls) and 1 (rods).
 *  The colours come from the formulas of SHADE_FS, so the picture keeps its identity; the light is real: what the lamps give goes through a shadow ray, what comes from everywhere through a soft ray, and the shine is a mirror that shows lamps and neighbours. */
const cut = (a: string, b: string) => { const i = SHADE_FS.indexOf(a), j = SHADE_FS.indexOf(b, i); if (i < 0 || j < 0) throw new Error('Ray pass: ' + a + ' has moved in SHADE_FS'); return SHADE_FS.slice(i, j); };

/** needs RT_SCENE, RT_LIGHT, srgb, unneutral, mt */
export const MOLECULE = `
uniform vec4 uMolInk, uMolFog; uniform vec3 uMolInkC, uMolLineC, uMolFogC; // ink: width on balls, on rods (angstrom), outline of the whole (pixels), size of a pixel (at depth 1 in perspective)
#define uTone (mt(0,2).xyz)
` + cut('vec3 neutral(', 'vec3 unneutral(') + cut('vec3 drawn(', 'float zv(') + `
/** this body is lit by the lamps of its own drawing, not by the studio */
bool molOwn(int slot){ return slot<2&&int(mt(slot,3).y+.5)!=1; }
vec3 molLamp(int mode, int i){ return mode==0?(i==0?vec3(.4897,.5386,.6856):i==1?vec3(-.4521,-.2210,.8641):vec3(.4187,-.2991,.8574)):mode==8?(i==0?vec3(.57735):vec3(-.8165,.40825,.40825)):mode==5?vec3(-.3812,.5216,.7623):mode==2?vec3(-.3504,.6207,.7008):vec3(-.34,.40,.851); }
/** colour as displayed, without shine. w: share of each lamp in it; the rest comes from everywhere */
vec3 molTone(int mode, bool rod, vec3 col, vec3 N, out vec3 w){ w=vec3(0); vec3 c;
 if(mode==0){ vec3 d=vec3(max(dot(N,molLamp(0,0)),0.),max(dot(N,molLamp(0,1)),0.),max(dot(N,molLamp(0,2)),0.)); w=vec3(1.,.58,.46)*max(.70*pow(d,vec3(.8))-.16*pow(d,vec3(14.)),vec3(0)); float s=w.x+w.y+w.z+.06; c=col*s; w*=.68/s; }
 else if(mode==8){ w.x=.7*max(dot(N,molLamp(8,0)),0.); w.y=.2*max(dot(N,molLamp(8,1)),0.); float s=1.+w.x+w.y; c=col*s; w/=s; }
 else if(mode==5){ w.x=.60*max(dot(N,molLamp(5,0)),0.); float s=.52+w.x; c=col*s; w/=s; }
 else if(mode==2){ float q=floor(clamp((dot(N,molLamp(2,0))*.5+.5)*1.08-.06,0.,.999)*3.)*.5; c=col*mix(.62,1.06,q); w.x=q>0.?1.:0.; }
 else { c=rod||uTone.x<=0.?col:drawn(col,N); w.x=.22*max(dot(N,molLamp(4,0)),0.); }
 return mode==4||mode==2?min(c,vec3(1)):mix(c,1.-.16*exp(-(c-.84)/.16),step(.84,c)); } // the last tones before white keep their shape
/** what the shine mirrors: the lamps as round softboxes, in a dim room. d: in the world */
float disc(vec3 v, vec3 l, float r){ float c=dot(v,l), a=cos(r*1.18), b=cos(r*.80); return smoothstep(a,b,c); }
vec3 molSky(int slot, vec3 d){ vec4 M=mt(slot,1), Q=mt(slot,3); int mode=int(Q.y+.5); vec3 v=mat3(uV)*d; float g=.20+.22*smoothstep(-.5,1.,v.y);
 if(mode==0) g+=Q.x*(30.*disc(v,molLamp(0,0),.21)+9.*disc(v,molLamp(0,1),.19)+6.*disc(v,molLamp(0,2),.19));
 else if(mode==8) g+=Q.x*(17.*disc(v,molLamp(8,0),.40)+5.*disc(v,molLamp(8,1),.36));
 else if(mode==5) g+=15.*disc(v,vec3(-.5095,.6893,.5151),.40);
 return vec3(g)*glaze(M); }
/** the haze of the far atoms as a straight line for each colour, right for black and for the body colour b: light of any order can go through it */
vec3 molVeil(vec3 c, float k){ return show(lin(mix(clamp(srgb(uPlain?c:neutral(c)),0.,1.),uMolFogC,k))); }
struct MolHit { vec3 add, mul, lamp, lit, soft; bool end; }; // add: light at once · mul: what the haze and the ink let through · lamp, lit: shadow ray · soft: light from everywhere
/** first hit of the eye on an atom or a bond */
MolHit molShade(Hit h, int k, vec3 p, vec3 n, vec3 alb, vec3 rd){
 MolHit m=MolHit(vec3(0),vec3(1),vec3(0,0,1),vec3(0),vec3(0),false); vec4 Q=mt(k,3), a=pr(h.prim,0), b=pr(h.prim,1); int mode=int(Q.y+.5); vec3 N=mat3(uV)*n, w=vec3(0), B=alb, disp=srgb(alb); float z=(uV*vec4(p,1.)).z;
 if(mode!=1) B=show(lin(molTone(mode,k==1,disp,N,w)));
 if(uMolFog.x>0.){ float q=clamp((uMolFog.y-1.-z)/uMolFog.z,0.,1.), f=min(uMolFog.x*q*q,uMolFog.w); if(f>0.){ m.add=molVeil(vec3(0),f); vec3 r=max(B,vec3(.02)); m.mul=max((molVeil(r,f)-m.add)/r,vec3(0)); } }
 // ink inside the outline, of one width all along
 float R=b.x, wd=k==0?uMolInk.x:uMolInk.y, px=uMolInk.z>0.?max(uMolInk.z,1.)*uMolInk.w*(uPersp?-z:1.):0.; vec3 v=rd;
 if(k==1){ vec3 x=normalize(b.xyz-a.xyz); v=normalize(rd-x*dot(rd,x)); R=mix(b.w,pr(h.prim,2).x,h.uv.x); }
 float c=dot(gNg,v), in_=R*(1.-sqrt(max(1.-c*c,0.))); // how far inside the outline
 if(in_<wd){ m.add+=m.mul*lin(uMolInkC); m.end=true; return m; }
 if(px>0.){ if(k==1){ vec4 j=texelFetch(uAttr,ivec2((h.prim&511)*3,h.prim>>9),0); if(j.w>0.) in_=min(in_,length(p-j.xyz)-j.w); } if(in_<px){ float d=min(uMolInk.z,1.); m.add+=m.mul*d*lin(uMolLineC); m.mul*=1.-d; m.end=d>.99; if(m.end) return m; } }
 if(mode==1) return m;
 float s=w.x+w.y+w.z; vec3 y=even3(0x77u); float r=y.x*s; int i=r<w.x?0:r<w.x+w.y?1:2; vec3 l=molLamp(mode,i);
 if(mode==2){ vec3 low=min(lin(disp*.62),B); m.lit=B-low; m.soft=low*.30; m.add+=m.mul*low*.70; }
 else { float keep=mode==4?(uTone.x>0.?.42:.55):0.; m.lit=B*s; m.soft=B*(1.-s-keep); m.add+=m.mul*B*keep; }
 vec3 t,u; frame(l,t,u); float q=6.2831853*y.y, e=(mode==2?.02:.17)*sqrt(y.z); l=normalize(l+e*(cos(q)*t+sin(q)*u)); l=transpose(mat3(uV))*l; m.lamp=aside(l); return m; }
/** the same body met by a later ray: no ray of its own any more */
vec3 molFar(int k, vec3 alb, vec3 p, vec3 n){ vec3 w, B=min(show(lin(molTone(int(mt(k,3).y+.5),k==1,srgb(alb),mat3(uV)*n,w))),vec3(1.1)); return B*(.45+.55*4.*max(dot(n,uDomeDir),0.)*sh(uShD,uMD,p,n)); }
`;

/** material of the balls (rod false) and of the rods: four texels */
export function molMaterial(l: Look, rod: boolean, panels: number): number[] {
  const s = l.molSpec ?? 1, m = l.molMode; if (m === 1) return [1, 1, 1, 0, l.molCoat * (rod && l.panels ? .3 : 1), l.molRough, 1, l.panels ? panels : 0, 0, 0, 0, 0, 1, 1, 0, 0];
  return [1, 1, 1, 0, m === 0 ? Math.min(1.8, .55 + .45 * s) : m === 8 ? Math.min(1.6, .3 + .5 * s) : m === 5 ? .55 : 0, .1, 0, 0, ...(l.tint ?? [0, 0, 0]), 0, s, m, 0, 0];
}
/** ink and haze of one sample */
export interface MolJob { ink: number[]; inkC: V3; lineC: V3; fog: number[]; fogC: V3 }
export function molJob(l: Look, V: M4, P: M4, persp: boolean, atoms: { pos: V3; hidden?: boolean }[], h: number, bg: string): MolJob {
  let z0 = 1e9, z1 = -1e9; for (const t of atoms) if (!t.hidden) { const d = V[2] * t.pos[0] + V[6] * t.pos[1] + V[10] * t.pos[2] + V[14]; z0 = Math.min(z0, d); z1 = Math.max(z1, d); }
  return { ink: [l.inkA ?? 0, l.inkB ?? 0, l.shell ? 0 : l.outline * h / 700, 2 / (P[5] * h)], inkC: [.05, .055, .065], lineC: hex(l.outlineColor), fog: [l.fog ?? 0, z1, Math.max(7.5, z1 - z0), .7], fogC: hex(bg) };
}
export function molUniforms(gl: WebGL2RenderingContext, u: Record<string, WebGLUniformLocation | null>, j?: MolJob) {
  if (!j || !u.uMolInk) return; gl.uniform4fv(u.uMolInk, j.ink); gl.uniform4fv(u.uMolFog, j.fog); gl.uniform3fv(u.uMolInkC, j.inkC); gl.uniform3fv(u.uMolLineC, j.lineC); gl.uniform3fv(u.uMolFogC, j.fogC);
}
/** which rod starts in which ball, and how round the weld between them may be: 4 + 4 floats per half bond, zeros where there is none */
export function welds(s: ArrayLike<number>, b: ArrayLike<number>): number[][] {
  const cell = 1.2, key = (x: number, y: number, z: number) => Math.round(x / cell) + ',' + Math.round(y / cell) + ',' + Math.round(z / cell), G = new Map<string, number[]>();
  for (let i = 0; i < s.length; i += 12) { const k = key(s[i], s[i + 1], s[i + 2]); if (!G.has(k)) G.set(k, []); G.get(k)!.push(i); }
  const out: number[][] = [];
  for (let i = 0; i < b.length; i += 12) {
    let best = -1, dm = 1e9; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) for (const k of G.get(key(b[i] + x * cell, b[i + 1] + y * cell, b[i + 2] + z * cell)) ?? []) { const d = Math.hypot(s[k] - b[i], s[k + 1] - b[i + 1], s[k + 2] - b[i + 2]) - s[k + 3]; if (d < dm) { dm = d; best = k; } }
    if (best < 0 || dm > 0) { out.push([0, 0, 0, 0, 0, 0, 0, 0]); continue; } const R = s[best + 3], r = b[i + 3]; out.push([s[best], s[best + 1], s[best + 2], R, .42 * r * Math.min(1, Math.max(0, 3 * (R / r - 1.12))), 0, 0, 0]);
  } return out;
}
