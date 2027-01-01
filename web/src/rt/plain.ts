import type { Look } from '../render/styles';
/** The plain bodies: Studio (satin), Porcelain (glaze over a pale paste), Matte clay, and Cel as one orbital among others. Their part of the paths, called from PATH_FS.
 *  In the material (uMat): texel 0 .w 1 = nearly opaque, traced like a solid while a little of the way goes on behind; texel 4 .w = BODY below */
export const BODY = { none: 0, satin: 1, clay: 2, ceramic: 3 };
/** from this opacity on, a surface throws light and shade as a solid */
export const DENSE = .8;
/** the three flat tones, with or without the ink */ export const toon = (k: Look) => k.mode === 2 && k.bands === 3;
/** how the rays treat a body lit by the studio; 0: not one of ours */
export const body = (k: Look, opacity = k.opacity) => k.panels || k.glass || k.mode !== 1 || k.sss || k.vol || k.cloud || k.mesh || k.lines || opacity < DENSE ? 0 : k.rough >= .9 && k.coat < .2 ? BODY.clay : k.ceramic ? BODY.ceramic : BODY.satin;
/** the same for the molecule, when the look of the whole has no panels of its own */
export const molBody = (l: Look) => !plainScene(l) || l.molMode !== 1 ? 0 : l.molRough >= .9 && l.molCoat < .2 ? BODY.clay : l.ceramic ? BODY.ceramic : BODY.satin;
/** a whole scene of this kind goes to the path family */
export const plainScene = (l: Look) => !!body(l, 1) && (!!l.lamp || l.opacity >= DENSE);

/** needs RT_SCENE, RT_LIGHT, srgb, unneutral */
export const PLAIN = `
const vec3 TOON=vec3(-.3505,.6208,.7009); // the lamp of the flat tones, seen from the camera
/** one of three tones of a colour. q: 0, .5, 1 */
vec3 tone(vec3 alb, float q){ return show(lin(min(srgb(alb)*mix(.62,1.06,q),vec3(.985)))); }
float band(vec3 n){ float d=dot(mat3(uV)*n,TOON)*.5+.5; return floor(clamp(d*1.08-.06,0.,.999)*3.)*.5; }
/** clay: a rough skin sends light back to where it came from, so a ball looks flatter than Lambert's (Oren and Nayar 1994, in the form of Fujii). sigma .5 */
float dusty(float nl, float nv, float lv){ float s=lv-nl*nv; return nl*(.874+.437*s/(s>0.?max(max(nl,nv),.05):1.)); }
/** lamps of the glaze: those of env(), smaller and with an edge one can read. A round white lamp above, a thin window on the right, a pale room; never as strong as the panels of Softbox */
float oval(vec3 d, vec3 c, vec2 s, float soft){ c=normalize(c); float t=dot(d,c); if(t<=.02) return 0.; vec3 u=normalize(cross(vec3(0,1,0),c)), v=cross(c,u), p=d/t-c; return 1.-smoothstep(1.-soft,1.+soft,length(vec2(dot(p,u),dot(p,v))/s)); }
vec3 kiln(vec3 d){ return vec3(.34+.40*smoothstep(-.6,1.,d.y)+.25*smoothstep(-.35,-1.,d.y))+vec3(9.)*oval(d,vec3(-.42,.75,.62),vec2(.36),.26)+vec3(1.4)*oval(d,vec3(-.42,.75,.62),vec2(.62),.6)+vec3(3.6)*oval(d,vec3(.95,.16,.42),vec2(.11,.62),.35); }
/** what one lobe of facets lets through towards l (Smith) */
float smith(float c, float a){ return 2.*c/(c+sqrt(a*a+(1.-a*a)*c*c)); }
/** the key lamp on a body: light sent to the eye if nothing stands in the way; d: where to look for what does */
vec3 keyOn(float kind, vec4 M, vec3 alb, vec3 n, vec3 v, out vec3 d){ float c=dot(n,uKeyDir), k=max(c,0.); d=uKeyDir; vec3 K;
 if(kind>1.5&&kind<2.5) K=alb*1.02*dusty(k,max(dot(n,v),0.),dot(uKeyDir,v));
 else if(kind>2.5){ // under the glaze light creeps a little way round the edge of the shade, its own colour furthest
  vec3 w=.10+.16*alb/max(max(alb.r,max(alb.g,alb.b)),.05); K=alb*1.02*max((c+w)/(1.+w),vec3(0))/(1.+.5*w); if(c<.05) d=normalize(uKeyDir+(.05-c)*n); }
 else K=alb*1.02*k;
 if(k>0.&&M.y<1.){ vec3 H=normalize(uKeyDir+v); float r=max(M.y,.045), w=r*r, h=max(dot(n,H),0.); K+=M.z*(1.-smoothstep(.75,1.,M.y))*min(w*w/(PI*pow(h*h*(w*w-1.)+1.,2.)),60.)*.018*(1.-M.w); }
 return K*uKey; }
`;
/** a hit on such a body; stands in main() of PATH_FS */
export const PLAIN_HIT = `
   if(kd>.5||flat_){ // plain bodies, see plain.ts
    if(gBack&&m0.w>.5&&c.way>0){ c.T*=.75*mix(vec3(1),alb/max(max(alb.r,max(alb.g,alb.b)),.05),.5); c.o+=c.d*(h.t+1.5e-3); done=false; } // light enters a nearly opaque lobe from behind: what it holds is not in the dark
    else if(c.way==3) ;
    else if(flat_&&c.way!=2&&c.way!=6){ float tn=band(n); vec3 C=tone(alb,tn); if(c.way==0){ clear=0.; if(tn>.9){ vec3 D=tone(alb,.5); q[left++]=Ray(p,transpose(mat3(uV))*TOON,c.T*max(C-D,vec3(0)),3,k); C=D; } } L+=c.T*C; } // a cast shadow takes the lightest tone down to the middle one
    else if(c.way==0){ float t=m0.w>.5?veil(mt(k,2),nv):1.;
     if(gBack||clear<.3) L+=c.T*t*(shell(k,alb,p,n,c.d,gBack,skin)+skin); // seen through what is nearly opaque: no rays for so little
     else { alb*=.92; 
#ifdef MOL
      if(k<2){ MolHit m=molShade(h,k,p,n,alb/.92,c.d); L+=c.T*m.add; c.T*=m.end?vec3(0):m.mul; } // ink and haze
#endif
#ifdef VEIL
      if(uPlain) L-=c.T*t*toe(alb);
#endif
      vec3 T=c.T*t, v=-c.d, d, K=keyOn(kd,M,alb,n,v,d); L+=T*alb*uAmb;
      if(max(K.r,max(K.g,K.b))>1e-4) q[left++]=Ray(p,d,T*K,3,k); q[left++]=Ray(p,cosine(n,u.zw),T*alb,2,k);
      float gl=glaze(M), ba=base(M); bool two=gl>.004&&ba>.004, coat=gl>.004&&(!two||((px.x+px.y+uN)&1)==0); // the sharp mirror and the satin one take turns
      if(gl+ba>=.004){ float a=coat?uCoatR*uCoatR:max(M.y,.045)*max(M.y,.045); vec3 f=facet(n,v,a,vec2(u.x*(coat?.94:.985),u.y)), r=reflect(c.d,f); float z=dot(r,n); if(coat&&z<=0.){ r=normalize(r-1.02*z*n+1e-3*n); z=1e-3; }
       if(z>0.) q[left++]=Ray(p,r,T*(two?2.:1.)*(coat?gl:ba*smith(z,a))*fres(max(dot(v,f),0.),M),7,!coat?0:M.w>0.?1:kd>2.5?2:0); } }
     c.T*=1.-t; clear*=1.-t; c.o+=c.d*(h.t+1.5e-3); done=clear<.01; }
    else { alb*=.92; bool more=c.way==2&&mt(c.slot,4).w>.5; float dd=max(dot(n,uDomeDir),0.), sd=sh(uShD,uMD,p,n); vec3 E=alb*keyLight(p,n);
     if(!more) E+=alb*uDome*2.08*dd*sd*up((mat3(uV)*uDomeDir).y); if(c.way==1||c.way==7) E+=fres(nv,M)*mirrorSky(reflect(c.d,n),M)*mix(sd,1.,.4); if(c.way==1){ vec4 m=mt(c.slot,1); E*=glaze(m)+base(m); }
     L+=min(c.T*E,vec3(uClamp)); if(more){ vec2 w=fract(vec2(mixu(id+5u)>>8,mixu(id+6u)>>8)/16777216.+float(uN+1)*vec2(.8191725134,.6710436067)); c=Ray(p,cosine(n,w),c.T*alb,6,k); done=false; } /* regular too, on other steps than uR: half the grain of plain chance */ } }
   else`;
