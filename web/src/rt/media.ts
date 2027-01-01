import type { V3 } from '../render/math';
import { SHADE_FS } from '../render/shaders';
import type { Look } from '../render/styles';
/** Bodies with an inside: Crystal and Opal (glass and resin: light bends, is absorbed along its real way, is scattered by the milk) and Silicone (opaque, but light travels under its skin).
 *  Not a second renderer: these lines are spliced into PATH_FS under #ifdef MEDIA, so that glass, solids, shells and grids live in one picture; scenes without such a body keep the lighter program. */
const from = SHADE_FS.indexOf('float lamp(vec3 d'), to = SHADE_FS.indexOf('float at(sampler2DShadow'); if (from < 0 || to < from) throw new Error('Ray pass: the lamps for glass of SHADE_FS have moved');
/** 0: not a medium · 2 glass or resin · 3 silicone (m0.w in the material) */
export const medium = (k: Look, opacity: number) => k.cloud || k.mesh || k.lines ? 0 : k.mode === 6 && k.vol ? 2 : k.mode === 1 && k.sss > 0 && opacity >= .9 ? 3 : 0;
/** the four texels of a medium: colour, kind · coat, roughness, 0, 0 · extinction per angstrom (absorption rgb, milk) · index, strength of the key lamp and of the room in the milk, share of the light that goes under the skin */
export function mediumTexels(k: Look, c: V3, a: number): number[] {
  if (medium(k, a) === 3) { const m = Math.max(...c, .05); return [...c, 3, k.coat, k.rough, 1, 0, ...c.map(v => 1 / (.62 * (.38 + .92 * v / m))), 0, 1, 1, 1, .62 * k.sss]; }
  const v = k.vol!; return [...c, 2, k.coat, k.rough, 0, 0, ...c.map(x => -Math.log(Math.min(.97, Math.max(.03, x))) * 1.2 * v.dens * a), 1.9 * v.milk ** 2.4 * a, 1 + 1.3 * v.bend, 2.1, 1, 0];
}
export const MEDIA_GLSL = `
${SHADE_FS.slice(from, to)}
float hi3(vec3 c){ return max(c.r,max(c.g,c.b)); } float lo3(vec3 c){ return min(c.r,min(c.g,c.b)); }
/** the body whose matter fills a place: where bodies overlap the first of the list wins, as if the other had been cast around it. Two colours never mix into grey, and a skin hidden inside another body is not seen */
int top(uint m){ return m==0u?-1:int(log2(float(m&(~m+1u)))+.5)+2; }
vec3 milk(int k){ return pow(mt(k,0).rgb,vec3(.55)); }
float skinF(float c){ return .036+.964*pow(1.-clamp(c,0.,1.),5.); }
/** a hit on a skin. p: lifted onto the smooth surface · n: smooth normal, g: normal of the facet, both outwards · k: sum and product of the two curvatures, from the turn of the normal over the triangle */
void rind(Hit h, out vec3 p, out vec3 n, out vec3 g, out vec2 k){ ivec2 q=ivec2((h.prim&511)*3,h.prim>>9); vec3 v0=pr(h.prim,0).xyz, e1=pr(h.prim,1).xyz, e2=pr(h.prim,2).xyz, n0=texelFetch(uAttr,q,0).xyz, n1=texelFetch(uAttr,q+ivec2(1,0),0).xyz, n2=texelFetch(uAttr,q+ivec2(2,0),0).xyz; float w=1.-h.uv.x-h.uv.y;
 n=normalize(w*n0+h.uv.x*n1+h.uv.y*n2); g=normalize(cross(e1,e2)); if(dot(g,n0+n1+n2)<0.) g=-g; p=v0+h.uv.x*e1+h.uv.y*e2; p+=w*max(-dot(p-v0,n0),0.)*n0+h.uv.x*max(-dot(p-v0-e1,n1),0.)*n1+h.uv.y*max(-dot(p-v0-e2,n2),0.)*n2+n*2e-4;
 vec3 d1=n1-n0, d2=n2-n0; float a=dot(e1,e1), b=dot(e1,e2), c=dot(e2,e2), D=a*c-b*b, x=dot(e1,d1), y=dot(e1,d2), z=dot(e2,d1), t=dot(e2,d2); k=D>.003*a*c?vec2(clamp((c*x-b*(y+z)+a*t)/D,-5.,5.),clamp((x*t-y*z)/D,-6.,6.)):vec2(0); }
`;
/** before the loop: which bodies the ray is in (one bit each), the same for the ways that wait */
export const MEDIA_INIT = ` uint in_=0u, qIn[QN]; int l0=0, scat=0, turns=0, skins=0, first=-1; bool bent=false, even=((uN+int(id&1u))&1)==0; float page=0., dB=-1., kB=0.;
#define POP { if(left==0) break; c=q[--left]; in_=qIn[left]; dB=-1.; hop=0; continue; }
`;
/** after closest(): the stretch behind the ray, then the skin in front of it. Ways 4 and 5: from a grain of milk to the key lamp and to the room */
export const MEDIA_STEP = `
  l0=left; int m_=top(in_); vec3 X=vec3(0);
  if(h.prim<0){
   if(c.way==0){ // out to the page: what is left of it, colour by colour; ways bent far aside see the studio instead, so the edges of a lens stand out
    vec3 v=mat3(uV)*c.d; float w=bent?smoothstep(.20,.80,-v.z):1., t=lo3(c.T)*w; page+=t; L+=(c.T*w-t)*uPage; if(w<1.) L+=(1.-w)*c.T*studio(v,.25); POP }
   if(c.way==1&&mt(c.slot,0).w==2.){ vec4 M=mt(c.slot,1); L+=c.T*M.x*studio(mat3(uV)*c.d,M.y); POP }
   if(c.way==4||c.way==5){ L+=c.T*(c.way==4?1.:up((mat3(uV)*c.d).y)); POP }
   in_=0u;
  } else {
   if(m_>=0){ vec4 S=mt(m_,2), G=mt(m_,3); float d=h.t; X=S.rgb+S.a;
    if(c.way==0){ if(first<0) first=m_; else if(first!=m_) X=mix(vec3(lo3(X)),X,.12); // the colour in front keeps its hue: a body of another colour behind it makes it deeper, never grey
     if(S.a>0.&&scat<5&&left<QN-3){ float sg=lo3(X)+.1, z=1.-exp(-sg*d), t=-log(1.-(scat==0?u.z:rnd())*z)/sg; bool key=even==((scat&1)==0); vec3 col=first==m_?milk(m_):mix(milk(first),milk(m_),.12), W=c.T*exp(-X*t)*z/(sg*exp(-sg*t))*S.a*col/(.15+.8*hi3(col)+.7*dot(col,vec3(.21,.72,.07)))*2.*(key?G.y*uKey:G.z*uDome);
      float r=scat==0?1.:min(1.,6.*hi3(W)); if(r>=1.||rnd()<r){ q[left]=Ray(c.o+c.d*t,key?uKeyDir:uDomeDir,W/r,key?4:5,m_); qIn[left++]=in_; l0=left; } scat++; }
     c.T*=exp(-X*d); if(hi3(c.T)<.004) POP }
    else if(c.way<3){ vec4 ms=mt(c.slot,1); L+=min(c.T*milk(m_)*(1.-exp(-X*d))*(S.a/X)*(uKey*.9+uDome*.6)*(c.way==1?glaze(ms)+base(ms):1.),vec3(uClamp)); c.T*=exp(-X*d); }
    else c.T*=exp(-(S.rgb+S.a*(c.way==3?.6:.5))*d); } // the milk throws most of the light forwards
   int k=int(pr(h.prim,0).w)>>2; float kind=mt(k,0).w;
   if(kind>1.5&&kind<3.5){ vec3 p,n,g; vec2 kk; rind(h,p,n,g,kk); bool out_=dot(g,c.d)>0.; uint bit=1u<<uint(k-2), was=in_; vec4 M=mt(k,1), G=mt(k,3); vec3 alb=mt(k,0).rgb, P=c.o+c.d*h.t, side=g*(out_?1e-4:-1e-4), N=out_?-n:n; float cs=dot(N,-c.d); if(cs<.03){ N=normalize(N-c.d*(.03-cs)); cs=.03; }
    if(kind>2.5&&(c.way<3||c.way>5)){ alb*=.92; vec3 sc=pow(alb,vec3(.85)); float b=G.w, F=fres(cs,M); // silicone: some light comes back at once, some goes in and out by another place
     if(c.way>0){ vec4 ms=mt(c.slot,1); float gz=c.way==1?glaze(ms)+base(ms):1., dd=max(dot(N,uDomeDir),0.), sd=sh(uShD,uMD,p,N); vec3 E=mix(alb,sc,b)*(keyLight(p,N)+uDome*2.08*dd*sd*up((mat3(uV)*uDomeDir).y)+.18*b); if(c.way==1) E+=F*mirrorSky(reflect(c.d,N),M)*mix(sd,1.,.4); L+=min(c.T*gz*E,vec3(uClamp)); POP }
     vec3 y=even3(0x91u), x=p+cosine(-N,y.xy)*min(-log(1.-y.z*.98)*.34,1.1); float dk=max(dot(N,uKeyDir),0.); L+=c.T*(alb*uAmb+sc*b*.30*pow(1.-cs,1.6)); // one grain under the skin
     if(even){ q[left]=Ray(x,uKeyDir,c.T*sc*uKey*2.7*b,4,k); qIn[left++]=bit; q[left]=Ray(p,cosine(N,u.zw),c.T*alb*2.*(1.-b),2,k); qIn[left++]=in_; }
     else { q[left]=Ray(x,uDomeDir,c.T*sc*uDome*2.7*b,5,k); qIn[left++]=bit; if(dk>0.){ float r=max(M.y,.045), w=r*r, h2=max(dot(N,normalize(uKeyDir-c.d)),0.); vec3 K=alb*2.04*dk*(1.-b)+(M.y<1.?(1.-smoothstep(.75,1.,M.y))*min(w*w/(PI*pow(h2*h2*(w*w-1.)+1.,2.)),60.)*.05:0.); q[left]=Ray(p,uKeyDir,c.T*K*uKey,3,k); qIn[left++]=in_; } }
     vec3 f=facet(N,-c.d,uCoatR*uCoatR,vec2(u.x*.94,u.y)), d=reflect(c.d,f); float z=dot(d,N); if(z<=0.) d=normalize(d-1.02*z*N+1e-3*N); c=Ray(p,d,c.T*fres(max(dot(-c.d,f),0.),M),1,k); continue; }
    in_=out_?in_&~bit:in_|bit; int b_=top(in_); if(m_==b_){ c.o=P+side; continue; } // a skin hidden inside another body
    if(c.way==4||c.way==5){ if(b_>=0){ c.o=P+side; continue; } float i=mt(m_,3).x, co=max(dot(n,c.d),0.); vec3 E=c.T; // the door by which the light came in
     if(i>1.001){ E*=1.-skinF(co); if(c.way==4){ float a=(i-1.)/i*h.t; E*=co/sqrt(1.-(1.-co*co)/(i*i))*min(1./max(abs(1.-a*kk.x+a*a*kk.y),.12),6.); } } // a curved door is a lens: it gathers the light of the lamp behind it
     L+=min(E*(c.way==4?sh(uShK,uMK,p,n):up((mat3(uV)*c.d).y)*sh(uShD,uMD,p,n)),vec3(uClamp)); POP }
    if(c.way==3){ if(kind<2.5){ c.T*=1.-skinF(abs(dot(n,c.d))); float v=(G.x-1.)*.5*kk.x; if(m_<0){ dB=h.t; kB=(G.x-1.)*.5*kk.x; } else if(b_<0){ float a=1.-h.t*v/G.x; if(dB>=0.) a-=dB*(v+a*kB); c.T*=1./clamp(a*a,.16,3.); dB=-1.; } } c.o=P+side; continue; } // tinted shade, with the light the body gathers (two thin lenses, near the axis)
    if(c.way>0){ if(m_<0){ float F=skinF(cs); vec4 ms=mt(c.slot,1); if(c.way==1) L+=min(c.T*F*M.x*studio(mat3(uV)*reflect(c.d,N),M.y+.05)*(glaze(ms)+base(ms)),vec3(uClamp)); c.T*=1.-F*M.x; } c.o=P+side; continue; } // seen in a mirror or by soft light: straight through
    float i0=m_<0?1.:mt(m_,3).x, i1=b_<0?1.:mt(b_,3).x; vec3 f=abs(i0-i1)<.001?N:facet(N,-c.d,max(.30*M.y*M.y,1e-3),vec2(u.x*.94,u.y)), v=refract(c.d,f,i0/i1), gs=out_?g:-g; // gs: to the side beyond the skin
    if(dot(v,v)<.5){ if(turns<4){ turns++; in_=was; v=reflect(c.d,N); float z=dot(v,gs); if(z>-.01) v=normalize(v-(z+.02)*gs); c.o=P-side; c.d=v; bent=true; continue; } v=c.d; } // total reflection inside, four times at most
    else { float z=dot(v,gs); if(z<.005) v=normalize(v+(.01-z)*gs); }
    if(m_<0){ float F=skinF(cs); L+=c.T*pow(alb,vec3(.6))*.5*F*M.x; if(skins<2&&left<QN-2){ skins++; vec3 d=reflect(c.d,facet(N,-c.d,uCoatR*uCoatR,vec2(u.x*.94,u.y))); float z=dot(d,N); if(z<=0.) d=normalize(d-1.02*z*N+1e-3*N); q[left]=Ray(p,d,c.T*F,1,k); qIn[left++]=was; } else L+=c.T*F*M.x*studio(mat3(uV)*reflect(c.d,N),M.y); c.T*=1.-F*M.x; }
    else if(b_<0){ float F=skinF(dot(v,-N)); L+=min(c.T*F*M.x*.6*exp(-X*h.t*.8)*studio(mat3(uV)*reflect(c.d,N),M.y+.08),vec3(uClamp)); c.T*=1.-F; } // the far wall mirrors the lamps once more, coloured by the way back
    if(abs(i0-i1)>.001) bent=true; c.o=P+side; c.d=v; continue; } }
`;
/** end of the loop: ways that wait remember where they start; inside a body the glaze of an atom hardly shines */
export const MEDIA_KEEP = `  for(int i=l0;i<left;i++) qIn[i]=in_; if(!done&&c.way==1&&in_!=0u) c.T*=.25; if(done){ dB=-1.; if(left>0) in_=qIn[left-1]; }
`;
/** PATH_FS with the lines above switched on */
export const withMedia = (fs: string) => fs.replace('#version 300 es\n', '#version 300 es\n#define MEDIA 1\n');
