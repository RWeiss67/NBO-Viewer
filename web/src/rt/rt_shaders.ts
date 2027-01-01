import { COMMON, SHADE_FS } from '../render/shaders';
import { FINE_GLSL } from './fine';
/** Ray pass of the Softbox look. Its lamps are cut out of SHADE_FS (box, panel, softboxes, env), so both looks always share the same studio. */
const from = SHADE_FS.indexOf('float box('), to = SHADE_FS.indexOf('// lamps for glass'); if (from < 0 || to < from) throw new Error('Ray pass: the lamps of SHADE_FS have moved');
export const LIGHTS = SHADE_FS.slice(from, to);
/** What the camera sees, before any light: same vertex shaders, same matrices, same jitter as the raster look.
 *  0: linear colour, material + 1 · 1: normal in the world, how far a ray must start from the facet */
export const GBUF_FS = COMMON + `
in vec3 vN,vP,vW; in vec3 vC; flat in float vId; flat in float vR; in vec3 vAx; in float vT;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oG;
uniform mat4 uIV; uniform vec2 uRes; uniform float uPersp, uBack, uSlot, uEdge; uniform bool uBond;
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055,vec3(2.4)), step(.04045,c)); }
void main(){ vec3 V=uPersp>.5?normalize(-vP):vec3(0,0,1), N=normalize(vN);
 // the mesh lies under the true surface by about edge^2 * curvature / 4: start above it, and the smooth normal never meets its own facets
 vec3 a=dFdx(vP), b=dFdy(vP); float k=sqrt(max(dot(dFdx(vN),dFdx(vN))/max(dot(a,a),1e-12), dot(dFdy(vN),dFdy(vN))/max(dot(b,b),1e-12)));
 float off=vR>0.?.0012+.006*vR:clamp(.0015+.45*uEdge*uEdge*k,.0015,.25*uEdge+.0015);
 vec3 c=lin(vC); if(dot(N,V)<0.){ N=-N; c*=uBack; }
 oC=vec4(c,uSlot+(uBond?2.:1.)); oG=vec4(mat3(uIV)*N,off); }`;

/** the scene and how rays meet it: uniforms, random numbers, tree, hits. Shared by every family */
export const RT_SCENE = COMMON + LIGHTS + `
layout(location=0) out vec4 o;
uniform highp sampler2D uG0,uG1,uGD, uNode,uPrim,uAttr,uMat; uniform sampler2DShadow uShK,uShD;
uniform mat4 uIPV,uV,uMK,uMD; uniform vec3 uEye,uFwd; uniform bool uPersp; uniform vec2 uRes;
uniform vec3 uKeyDir,uDomeDir; uniform float uKey,uDome,uAmb,uClamp,uCoatR; uniform vec4 uR; uniform int uN,uBounces;
const float FAR=1e6, PI=3.14159265;
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055,vec3(2.4)), step(.04045,c)); }
vec3 unpack(float f){ float r=floor(f/65536.), g=floor((f-r*65536.)/256.); return lin(vec3(r,g,f-r*65536.-g*256.)/255.); }
uint mixu(uint x){ x^=x>>16; x*=0x85ebca6bu; x^=x>>13; x*=0xc2b2ae35u; return x^(x>>16); }
uint gSeed; float rnd(){ gSeed+=0x9e3779b9u; return float(mixu(gSeed)>>8)*(1./16777216.); }

// ---------- the scene: 4 texels per node (512 nodes a row), 3 per primitive (512 a row)
struct Hit { float t; int prim; vec2 uv; };
vec4 pr(int p,int k){ return texelFetch(uPrim,ivec2((p&511)*3+k,p>>9),0); }
float slab(vec3 lo, vec3 hi, vec3 ro, vec3 inv, float tm){ vec3 a=(lo-ro)*inv, b=(hi-ro)*inv, n=min(a,b), f=max(a,b); float t0=max(max(n.x,n.y),max(n.z,0.)), t1=min(min(f.x,f.y),min(f.z,tm))*1.0000004; return t0<=t1?t0:FAR; }
void tri(int p, vec4 a, vec3 ro, vec3 rd, inout Hit h){ // Moller-Trumbore
 vec3 e1=pr(p,1).xyz, e2=pr(p,2).xyz, q=cross(rd,e2); float d=dot(e1,q); if(abs(d)<1e-12) return; d=1./d;
 vec3 s=ro-a.xyz; float u=dot(s,q)*d; if(u<0.||u>1.) return; vec3 r=cross(s,e1); float v=dot(rd,r)*d; if(v<0.||u+v>1.) return; float t=dot(e2,r)*d; if(t>0.&&t<h.t) h=Hit(t,p,vec2(u,v)); }
void ball(int p, vec4 a, vec3 ro, vec3 rd, inout Hit h){ // from outside only: a body can never shade itself by a rounding error
 float r=pr(p,1).x; vec3 s=ro-a.xyz; float b=dot(s,rd); if(b>=0.) return; vec3 l=s-b*rd; float q=r*r-dot(l,l); if(q<=0.) return; float t=-b-sqrt(q); if(t>0.&&t<h.t) h=Hit(t,p,vec2(0)); }
void cone(int p, vec4 a, vec3 ro, vec3 rd, inout Hit h){ // open cylinder or cone; uv.x: way along the axis
 vec4 b=pr(p,1); float r0=b.w, r1=pr(p,2).x; vec3 d=b.xyz-a.xyz; float L=length(d); d/=L; float m=(r1-r0)/L;
 vec3 s=ro-a.xyz; float y=dot(s,d), z=dot(rd,d); vec3 P=s-y*d, D=rd-z*d; float R=r0+m*y, A=dot(D,D)-m*m*z*z, B=dot(P,D)-m*z*R, C=dot(P,P)-R*R;
 if(abs(A)<1e-9||(C<=0.&&(R>0.||A>0.))||(A>0.&&B>=0.)) return; /* A<0: looking down a steep cone, perhaps from beyond its tip */ float q=B*B-A*C; if(q<=0.) return; float t=(-B-sqrt(q))/A, w=(y+t*z)/L; if(t>0.&&t<h.t&&w>=0.&&w<=1.) h=Hit(t,p,vec2(w,m)); }
bool gBack; // the last surface() was met from inside
bool gLine; // the last surface() was a hairline of Mesh; its n is that of the surface it lies on, never turned to the eye
#ifdef FINE
`+FINE_GLSL+`#endif
Hit closest(vec3 ro, vec3 rd){
 Hit h=Hit(FAR,-1,vec2(0)); vec3 g=mix(rd,vec3(1e-9),lessThan(abs(rd),vec3(1e-9))), inv=1./g; int stack[32]; int sp=0, cur=0;
 for(int it=0;it<1500;it++){ // never more: a driver must get the hand back whatever happens
  bool pop=true;
  if(cur<0){ int c=-cur, p=c>>3, n=c&7; vec4 a=pr(p,0); int kind=int(a.w)&3; /* one primitive a turn, no loop of n turns: inside main() the compiler of Windows made of that loop a tree where nothing is ever hit (seen on an Intel UHD) */ 
#ifdef FINE
   if(a.w>=1024.) fine(p,a,ro,rd,h); else
#endif
   if(kind==0) tri(p,a,ro,rd,h); else if(kind==1) ball(p,a,ro,rd,h); else cone(p,a,ro,rd,h);
   if(n>1){ cur=-(8*p+7+n); pop=false; } }
  else { ivec2 n=ivec2((cur&511)*4,cur>>9); vec4 a0=texelFetch(uNode,n,0), b0=texelFetch(uNode,n+ivec2(1,0),0), a1=texelFetch(uNode,n+ivec2(2,0),0), b1=texelFetch(uNode,n+ivec2(3,0),0);
   float t0=slab(a0.xyz,b0.xyz,ro,inv,h.t), t1=slab(a1.xyz,b1.xyz,ro,inv,h.t); int c0=int(a0.w), c1=int(a1.w); bool h0=t0<FAR, h1=t1<FAR;
   if(h0&&h1){ bool s=t1<t0; if(sp<32) stack[sp++]=s?c0:c1; cur=s?c1:c0; pop=false; } else if(h0){ cur=c0; pop=false; } else if(h1){ cur=c1; pop=false; } }
  if(pop){ if(sp==0) break; cur=stack[--sp]; } }
 return h; }
vec3 gNg; // its true normal, where n is rounded into a weld
/** a direction on the free side of the last surface() */ vec3 aside(vec3 d){ return d-2.*min(dot(d,gNg),0.)*gNg; }
/** place, normal, colour of a hit; the place is lifted onto the smooth surface (Hanika 2021), so no facet shows at the edge of a shade */
void surface(Hit h, vec3 ro, vec3 rd, out vec3 p, out vec3 n, out vec3 alb, out int slot){
 vec4 a=pr(h.prim,0), b=pr(h.prim,1), c=pr(h.prim,2); int tag=int(a.w), kind=tag&3; slot=(tag>>2)&255; gBack=gLine=false; p=ro+rd*h.t;
#ifdef FINE
 if(tag>=1024){ fineAt(h,a,b,c,rd,p,n,alb,slot); gNg=n; return; }
#endif
 if(kind==0){ ivec2 q=ivec2((h.prim&511)*3,h.prim>>9); vec4 n0=texelFetch(uAttr,q,0), n1=texelFetch(uAttr,q+ivec2(1,0),0), n2=texelFetch(uAttr,q+ivec2(2,0),0); float w=1.-h.uv.x-h.uv.y; vec3 v0=a.xyz, v1=v0+b.xyz, v2=v0+c.xyz; p=w*v0+h.uv.x*v1+h.uv.y*v2;
  n=normalize(w*n0.xyz+h.uv.x*n1.xyz+h.uv.y*n2.xyz); alb=n0.w<0.?texelFetch(uMat,ivec2(slot*5,0),0).rgb:w*unpack(n0.w)+h.uv.x*unpack(n1.w)+h.uv.y*unpack(n2.w); gBack=dot(n,rd)>0.; float s=gBack?-1.:1.; n*=s;
  p+=w*max(-dot(p-v0,n0.xyz*s),0.)*n0.xyz*s+h.uv.x*max(-dot(p-v1,n1.xyz*s),0.)*n1.xyz*s+h.uv.y*max(-dot(p-v2,n2.xyz*s),0.)*n2.xyz*s+n*2e-4; }
 else { if(kind==1) n=normalize(p-a.xyz); else { vec3 d=normalize(b.xyz-a.xyz), q=p-a.xyz; q-=d*dot(q,d); n=normalize(normalize(q)-d*mix(c.y,c.z,h.uv.x)); /* the slope of the true profile: a waisted rod shows no crease */ } alb=unpack(c.w); p+=n*2e-4; gNg=n;
  if(kind==2&&slot==1){ ivec2 q=ivec2((h.prim&511)*3,h.prim>>9); float f=texelFetch(uAttr,q+ivec2(1,0),0).x; if(f>0.){ vec4 j=texelFetch(uAttr,q,0); vec3 e=p-j.xyz; float l=length(e), w=(l-j.w)/f; if(w<1.) n=normalize(mix(e/l,n,smoothstep(-.15,1.,w))); } } return; } // a rod runs into its ball by a small round weld
 gNg=n; }

`;
/** light helpers: shadow maps of this sample, Fresnel, GGX facets, what a mirror ray brings from the studio */
export const RT_LIGHT = `// ---------- light
float sh(sampler2DShadow s, mat4 m, vec3 p, vec3 n){ vec3 c=(m*vec4(p+n*.018,1.)).xyz*.5+.5; return texture(s,vec3(c.xy,c.z-.0008)); }
float up(float y){ return .42+.58*smoothstep(-1.,1.,y); }
float fres(float c, vec4 m){ c=clamp(1.-c,0.,1.); float q=c*c, f=.05+.95*q*q*c; return m.w>0.?min(f,.45):f; } // the same ceiling as in SHADE_FS
void frame(vec3 n, out vec3 t, out vec3 b){ float s=n.z>=0.?1.:-1., a=-1./(s+n.z), c=n.x*n.y*a; t=vec3(1.+s*n.x*n.x*a,s*c,-s*n.x); b=vec3(c,s+n.y*n.y*a,-n.y); }
vec3 cosine(vec3 n, vec2 u){ vec3 t,b; frame(n,t,b); float r=sqrt(u.x), f=2.*PI*u.y; return normalize(t*r*cos(f)+b*r*sin(f)+n*sqrt(max(1.-u.x,0.))); }
/** a facet of the coat, among those the eye sees (GGX, visible normals by a spherical cap) */
vec3 facet(vec3 n, vec3 v, float a, vec2 u){ vec3 t,b; frame(n,t,b); vec3 w=normalize(vec3(a*dot(v,t),a*dot(v,b),dot(v,n))); float z=(1.-u.x)*(1.+w.z)-w.z, s=sqrt(clamp(1.-z*z,0.,1.)), f=2.*PI*u.y; vec3 h=vec3(s*cos(f),s*sin(f),z)+w; h=normalize(vec3(a*h.xy,max(h.z,1e-4))); return t*h.x+b*h.y+n*h.z; }
/** material: x coat · y roughness of the base · z strength of the base · w panels. What a mirror ray brings when nothing stands in its way */
float glaze(vec4 m){ return m.x*(m.w>0.?1.:.9); }
float base(vec4 m){ return m.z*(1.-smoothstep(.75,1.,m.y))*.75*(1.-.75*m.w); }
vec3 mirrorSky(vec3 d, vec4 m){ d=mat3(uV)*d; return glaze(m)*(m.w>0.?softboxes(d,m.w>.8):env(d,.02))+base(m)*env(d,max(m.y,.045)); }
vec3 keyLight(vec3 p, vec3 n){ return vec3(uKey*1.02*max(dot(n,uKeyDir),0.)*sh(uShK,uMK,p,n)+uAmb); }

`;
/** solid glossy bodies: Softbox */
export const SOLID_FS = RT_SCENE + RT_LIGHT + `
void main(){
 ivec2 px=ivec2(gl_FragCoord.xy); vec4 g=texelFetch(uG0,px,0); o=vec4(0); if(g.a<.5) return;
 vec4 g1=texelFetch(uG1,px,0); vec4 q=uIPV*vec4((vec2(px)+.5)/uRes*2.-1.,texelFetch(uGD,px,0).r*2.-1.,1.); vec3 P=q.xyz/q.w, N=normalize(g1.xyz), V=uPersp?normalize(uEye-P):uFwd; int slot=int(g.a+.5)-1;
 vec4 M=texelFetch(uMat,ivec2(slot*5+1,0),0); float nv=dot(N,V); if(nv<.02) N=normalize(N+V*(.02-nv)); nv=max(dot(N,V),.02);
 uint id=mixu(uint(px.x)+mixu(uint(px.y)+0x51ed27u)); gSeed=mixu(id+uint(uN)*0x9e3779b9u);
 vec4 u=fract(uR+vec4(mixu(id+1u)>>8,mixu(id+2u)>>8,mixu(id+3u)>>8,mixu(id+4u)>>8)/16777216.); // one regular sequence, shifted for each pixel
 vec3 L=g.rgb*.92*keyLight(P,N);
 if(M.w<1.&&M.y<1.){ vec3 H=normalize(uKeyDir+V); float r=max(M.y,.045), a=r*r, c=max(dot(N,H),0.), D=a*a/(PI*pow(c*c*(a*a-1.)+1.,2.)); L+=M.z*(1.-smoothstep(.75,1.,M.y))*min(D,60.)*.018*sh(uShK,uMK,P,N)*uKey*(1.-M.w); }
 // two ways from here: the mirror of the coat, and the soft light around. One single call to closest(): the compiler of Windows copies it at each call
 for(int way=0;way<2;way++){
  bool mir=way==0; if(mir&&glaze(M)+base(M)<.004) continue; vec3 ro=P+N*g1.w, rd, T; vec4 m=M; // T: what the way lets through; for a mirror the strength is in m
  if(mir){ float a=uCoatR; /* the far tail of the facets is cut: it only brings stray bright dots */ vec3 h=facet(N,V,a*a,vec2(u.x*.94,u.y)); rd=reflect(-V,h); float c=dot(rd,N); if(c<=0.) rd=normalize(rd-1.02*c*N+1e-3*N); T=vec3(fres(max(dot(V,h),0.),M)); }
  else { rd=cosine(N,u.zw); T=g.rgb*.92; }
  for(int b=0;b<uBounces;b++){
   Hit h=closest(ro,rd);
   if(h.prim<0){ vec3 s=mir?mirrorSky(rd,m):vec3(uDome*.52*up((mat3(uV)*rd).y)); s*=T; L+=b>0?min(s,vec3(uClamp)):s; break; }
   vec3 p,n,alb; int k; surface(h,ro,rd,p,n,alb,k); if(mir) T*=glaze(m)+base(m); m=texelFetch(uMat,ivec2(k*5+1,0),0); alb*=.92; float cv=max(dot(n,-rd),.02), F=fres(cv,m), S=glaze(m)+base(m);
   vec3 E=alb*keyLight(p,n);
   if(b==uBounces-1){ // the end of the way: the shadow maps of this sample stand for the rays not traced
    float dd=max(dot(n,uDomeDir),0.), sd=sh(uShD,uMD,p,n); E+=alb*uDome*2.08*dd*sd*up((mat3(uV)*uDomeDir).y);
    if(mir) E+=F*mirrorSky(reflect(rd,n),m)*mix(sd,1.,.4); L+=min(T*E,vec3(uClamp)); break; }
   L+=min(T*E,vec3(uClamp)); float pm=mir&&S>.004?clamp(F*S*4.,.15,.7):0.; // soft light does not look into mirrors: no stray bright dots
   if(rnd()<pm){ T*=F/pm; rd=reflect(rd,n); } else { T*=alb/(1.-pm); mir=false; rd=cosine(n,vec2(rnd(),rnd())); }
   ro=p; }
 }
 o=vec4(min(L,vec3(60.)),1.); }`;
