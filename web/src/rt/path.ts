import { MEDIA_GLSL, MEDIA_INIT, MEDIA_KEEP, MEDIA_STEP } from './media';
import { MOLECULE } from './molecule';
import { PLAIN, PLAIN_HIT } from './plain';
import { RT_LIGHT, RT_SCENE } from './rt_shaders';
import { VEIL_GLSL, VEIL_HIT, VEIL_MISS } from './veil';
import { WALL, WALL_STEP } from './verres';
/** Whole paths, from the eye on: every kind of body in one picture. One single call to closest(): the compiler of Windows copies it at each call.
 *  Each kind of body has its own part, in its own file, switched on by a name (pathParts() in raypass.ts), so a scene compiles only what it needs:
 *  VEIL head lamps (veil.ts) · WALL thin coloured glass (verres.ts) · MEDIA glass, resin, silicone (media.ts) · PLAIN satin, glaze, clay, flat tones (plain.ts) · FINE hairlines and dots (fine.ts) · MOL drawings of the molecule, ink, haze (molecule.ts).
 *  Material, 5 texels a body: colour, 1 = see-through · coat, roughness, strength of the satin mirror, panels · opacity, rim, power of the rim, back · strength of the head lamps, mode · VEIL, pigment and thickness of a wall, kind of PLAIN body */
export const PATH_FS = RT_SCENE + RT_LIGHT + `
vec3 srgb(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(0)),vec3(1./2.4))-.055,step(.0031308,c)); }
vec3 unneutral(vec3 c){ float n=max(c.r,max(c.g,c.b)); if(n>.76){ float p=.0576/max(1.-n,.02)-.24+.76; c*=p/n; } float x=min(c.r,min(c.g,c.b)); float f=x<.04?sqrt(max(x,0.)/6.25)-x:.04; return c+f; }
uniform bool uPlain; uniform vec3 uPage; // the last pass shows light as it is, without the curve neutral() · the page, linear
/** light that the last pass turns into c */ vec3 show(vec3 c){ return uPlain?c:unneutral(c); }
/** three numbers for the first hit of a sample, spread evenly from sample to sample (R3), other steps than uR: half the grain of plain chance */ vec3 even3(uint k){ uint s=mixu(uint(gl_FragCoord.x)+mixu(uint(gl_FragCoord.y)+k)); return fract(vec3(s>>8,mixu(s+1u)>>8,mixu(s+2u)>>8)/16777216.+float(uN+1)*vec3(.8191725134,.6710436067,.5497004779)); }
vec4 mt(int slot,int k){ return texelFetch(uMat,ivec2(slot*5+k,0),0); }
/** opacity of a thin shell: look.x opacity, .y rim, .z power of the rim (see SHADE_FS) */
float veil(vec4 r, float nv){ return r.z<=0.?r.x+(min(1.,r.x/max(nv,r.z<-.5?.1:.06))-r.x)*(r.z<-.5?1.:.4):mix(r.x,r.y,pow(1.-nv,r.z)); }
/** the head lights of Veil, Full veil and Shiny, as in SHADE_FS. N, V: seen from the camera; col: as displayed */
vec3 lamps3(vec3 N, vec3 V, vec3 col, float spec, bool wide){ vec3 c=vec3(0);
 if(wide){ vec3 K[3]=vec3[3](vec3(.5,.5,.7071),vec3(-.433,-.25,.866),vec3(.433,-.25,.866)); float k[3]=float[3](1.,.6,.5); for(int i=0;i<3;i++){ float d=max(dot(N,K[i]),0.), e=1.-d; c+=k[i]*(col*.70*pow(d,.8)+spec*(.83*exp(-e*(64.3+39.8*e))-.34*exp(-e*(15.4+11.5*e)))); } return max(c,vec3(0)); }
 vec3 L[3]=vec3[3](normalize(vec3(.5,.55,.70)),normalize(vec3(-.45,-.22,.86)),normalize(vec3(.42,-.30,.86))); float w[3]=float[3](1.,.58,.46);
 for(int i=0;i<3;i++){ float d=max(dot(N,L[i]),0.), h=max(dot(N,normalize(L[i]+V)),0.), s=mix(pow(d,64.),pow(h,110.),.5); c+=w[i]*(col*.70*pow(d,.8)+vec3(.62*spec)*s-col*.16*pow(d,14.)); } return max(c+col*.06,vec3(0)); }
/** light sent to the eye by a shell; the mirror of its skin apart */
vec3 shell(int slot, vec3 alb, vec3 p, vec3 n, vec3 rd, bool back, out vec3 skin){ skin=vec3(0); vec4 M=mt(slot,1), S=mt(slot,2), Q=mt(slot,3); if(back) alb*=S.w; float nv=max(dot(n,-rd),.02);
 if(Q.y<.5) return show(lin(clamp(lamps3(mat3(uV)*n,mat3(uV)*-rd,srgb(alb),Q.x,S.z<-.5),0.,1.)));
 float dd=max(dot(n,uDomeDir),0.); skin=fres(nv,M)*mirrorSky(reflect(rd,n),M)*(back?.35:1.); return alb*.92*(keyLight(p,n)+uDome*2.08*dd*sh(uShD,uMD,p,n)*up((mat3(uV)*uDomeDir).y)); }
#ifdef FINE
/** ink rather than paint: the colour of the orbital, deepened, moved a little by light and shade */
vec3 hairline(vec3 alb, vec3 p, vec3 n){ return alb*(.52+.42*uKey*max(dot(n,uKeyDir),0.)*sh(uShK,uMK,p,n)+.22*uDome*max(dot(n,uDomeDir),0.)*4.*.5*sh(uShD,uMD,p,n)); }
#endif
#ifdef VEIL
` + VEIL_GLSL + `#endif
#ifdef WALL
` + WALL + `#else
#define sky(d,slot) mirrorSky(d,mt(slot,1))
#endif
#ifdef PLAIN
` + PLAIN + `#endif
#ifdef MOL
` + MOLECULE + `#else
#define molOwn(k) false
#endif
#ifdef MEDIA
#define QN 12
` + MEDIA_GLSL + `#else
#define QN 10
#endif
struct Ray { vec3 o,d,T; int way, slot; }; // way: 0 from the eye, 1 mirror, 2 soft light, 3 key lamp, 4 and 5 from a grain of milk to the key lamp and to the room, 6 soft light after one bounce, 7 mirror of a plain body (its strength is in T; slot 0: lamps of env(), 1: panels, 2: kiln())

void main(){
 ivec2 px=ivec2(gl_FragCoord.xy); vec2 e=(vec2(px)+.5)/uRes*2.-1.; vec4 a=uIPV*vec4(e,-1.,1.), b=uIPV*vec4(e,1.,1.); vec3 ro=a.xyz/a.w;
 uint id=mixu(uint(px.x)+mixu(uint(px.y)+0x51ed27u)); gSeed=mixu(id+uint(uN)*0x9e3779b9u); vec4 u=fract(uR+vec4(mixu(id+1u)>>8,mixu(id+2u)>>8,mixu(id+3u)>>8,mixu(id+4u)>>8)/16777216.);
 Ray q[QN]; vec3 skin; int left=0, hop=0, was=0; Ray c=Ray(ro,normalize(b.xyz/b.w-ro),vec3(1),0,0); vec3 L=vec3(0), L0=vec3(0), Tp=vec3(0); float clear=1.; bool walls=false;
#ifdef MEDIA
` + MEDIA_INIT + `#endif
 for(int step_=0;step_<48;step_++){
  Hit h=closest(c.o,c.d); bool done=true;
#ifdef MEDIA
` + MEDIA_STEP + `#endif
  if(h.prim<0){
#ifdef VEIL
  ` + VEIL_MISS + `
#endif
#ifdef MOL
   if(c.way>0&&c.way<3&&molOwn(c.slot)) L+=c.T*(c.way==1?molSky(c.slot,c.d):vec3(1)); else
#endif
#ifdef PLAIN
   if(c.way==7){ vec3 d=mat3(uV)*c.d; L+=c.T*(c.slot==1?softboxes(d,false):c.slot==2?kiln(d):env(d,.02)); } else
#endif
   if(c.way==0) Tp=c.T; else if(c.way==1) L+=c.T*sky(c.d,c.slot); else if(c.way==2||c.way==6) L+=c.T*uDome*.52*up((mat3(uV)*c.d).y); else if(c.way==3) L+=c.T; }
  else { vec3 p,n,alb; int k; surface(h,c.o,c.d,p,n,alb,k); vec4 m0=mt(k,0), M=mt(k,1); float nv=max(dot(n,-c.d),.02);
#ifdef PLAIN
   float kd=mt(k,4).w; bool flat_=k>1&&abs(mt(k,3).y-2.)<.5&&m0.w<.5;
#endif
#ifdef FINE
   if(gLine){ // a hairline of Mesh. The eye goes on behind it, a little more behind those of the far wall: they come out paler
    if(c.way==3) c.T*=.25; else { float w=gBack?.62:.95; vec3 e_=hairline(alb,p,gBack?-n:n)*(c.way==1?glaze(mt(c.slot,1))+base(mt(c.slot,1)):1.); L+=c.T*w*e_; c.T*=1.-w; if(c.way==0) clear*=1.-w; } c.o+=c.d*(h.t+2.*uLine); done=max(c.T.r,max(c.T.g,c.T.b))<.02; if(c.way==3&&done) c.T=vec3(0); } else
#endif
#ifdef WALL
` + WALL_STEP + `
#endif
#ifdef VEIL
   ` + VEIL_HIT + `
#endif
#ifdef PLAIN
` + PLAIN_HIT + `
#endif
   if(m0.w>.5){ // a shell: some of the way goes on behind it
    float t=veil(mt(k,2),nv); vec3 on=c.o+c.d*(h.t+1.5e-3);
    if(c.way==0){ bool back=gBack; L+=c.T*t*shell(k,alb,p,n,c.d,back,skin); // a lamp mirrored by the skin hides what is behind it, as on real glass
     float s=max(t,clamp(max(skin.r,max(skin.g,skin.b)),0.,1.)); if(!back&&left<5&&glaze(M)+base(M)>=.004){ vec3 f=facet(n,-c.d,uCoatR*uCoatR,vec2(u.x*.94,u.y)), d=reflect(c.d,f); float z=dot(d,n); if(z<=0.) d=normalize(d-1.02*z*n+1e-3*n); q[left++]=Ray(p,d,c.T*fres(max(dot(-c.d,f),0.),M),1,k); } else L+=c.T*skin;
     c.T*=1.-s; clear*=1.-s; c.o=on; done=clear<.01; }
    else if(c.way==3){ c.T*=(1.-.6*t)*mix(vec3(1),alb/max(max(alb.r,max(alb.g,alb.b)),.05),.6*t); c.o=on; done=false; }
    else if(rnd()<t){ vec3 e_=shell(k,alb,p,n,c.d,gBack,skin); L+=min(c.T*(e_+skin),vec3(uClamp)); } else { c.o=on; done=false; } }
   else if(c.way==3) ; // in the shade
   else { bool own=molOwn(k), end=false;
#ifdef MOL
    if(k<2&&c.way==0){ // atoms and bonds: haze, ink, lamps of their own drawing
     MolHit m=molShade(h,k,p,n,alb,c.d); clear=0.; end=m.end; L+=c.T*m.add; c.T*=m.mul; if(!end&&own){ if(max(m.lit.r,max(m.lit.g,m.lit.b))>1e-4) q[left++]=Ray(p,m.lamp,c.T*m.lit,3,k); if(max(m.soft.r,max(m.soft.g,m.soft.b))>1e-4) q[left++]=Ray(p,aside(cosine(n,u.zw)),c.T*m.soft,2,k);
      if(M.x>.004){ vec3 f=facet(n,-c.d,uCoatR*uCoatR,vec2(u.x*.94,u.y)), d=aside(reflect(c.d,f)); c=Ray(p,d,c.T*fres(max(dot(-c.d,f),0.),M),1,k); done=false; } } }
#endif
    alb*=.92; float F=fres(nv,M);
    if(end||(own&&(c.way==0||!done))) ;
    else if(c.way==0){ clear=0.;
#ifdef VEIL
     if(uPlain) L-=c.T*toe(alb);
#endif
     float dk=max(dot(n,uKeyDir),0.); vec3 K=alb*1.02*dk; if(M.w<1.&&M.y<1.){ vec3 H=normalize(uKeyDir-c.d); float r=max(M.y,.045), w=r*r, d=max(dot(n,H),0.); K+=M.z*(1.-smoothstep(.75,1.,M.y))*min(w*w/(PI*pow(d*d*(w*w-1.)+1.,2.)),60.)*.018*(1.-M.w); }
     L+=c.T*alb*uAmb; if(dk>0.) q[left++]=Ray(p,uKeyDir,c.T*K*uKey,3,k); q[left++]=Ray(p,aside(cosine(n,u.zw)),c.T*alb,2,k);
     if(glaze(M)+base(M)>=.004){ vec3 f=facet(n,-c.d,uCoatR*uCoatR,vec2(u.x*.94,u.y)), d=reflect(c.d,f); float z=dot(d,n); if(z<=0.) d=normalize(d-1.02*z*n+1e-3*n); c=Ray(p,d,c.T*fres(max(dot(-c.d,f),0.),M),1,k); done=false; } }
    else { float dd=max(dot(n,uDomeDir),0.), sd=sh(uShD,uMD,p,n); vec3 E=alb*(keyLight(p,n)+uDome*2.08*dd*sd*up((mat3(uV)*uDomeDir).y)); 
#ifdef MOL
     if(own) E=molFar(k,alb/.92,p,n);
#define MIRRORED (own?molSky(k,reflect(c.d,n)):mirrorSky(reflect(c.d,n),M))
#else
#define MIRRORED mirrorSky(reflect(c.d,n),M)
#endif
     if(c.way==1){ vec4 m=mt(c.slot,1); E=E*(glaze(m)+base(m))+F*MIRRORED*mix(sd,1.,.4)*(glaze(m)+base(m)); } else if(c.way==7) E+=F*MIRRORED*mix(sd,1.,.4); L+=min(c.T*E,vec3(uClamp)); } } }
#ifdef MEDIA
` + MEDIA_KEEP + `#endif
  if(done){ if(c.way==0) L0=L; if(left==0) break; c=q[--left]; hop=0; } }
#ifdef MEDIA
 clear=page;
#endif
#ifdef WALL
 if(walls&&top3(Tp)>0.){ o=onPage(L,Tp,min(top3(L-L0),1.)); return; }
#endif
 o=vec4(min(L,vec3(60.)),1.-clear); }`;
/** PATH_FS with some of its parts switched on */
export const withParts = (parts: string[]) => PATH_FS.replace('#version 300 es\n', '#version 300 es\n' + parts.map(p => `#define ${p} 1\n`).join(''));
