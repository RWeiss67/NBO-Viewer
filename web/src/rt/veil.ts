/** Bodies lit by the three lamps beside the head (looks of mode 0: Veil, Full veil, Shiny), as a part of PATH_FS. Material: texel 3 x strength of the lamps · texel 4 x 1: this body is lit so.
 *  Colours keep the values they have in SHADE_FS (display space); rays only say how much of that light arrives, what is mirrored, what shines through. */
export const VEIL_GLSL = `
/** the light that the last pass turns into this displayed colour. With the curve a full, saturated colour does not exist: its peak stops at .9, its hue stays */
vec3 seen(vec3 c){ c=lin(max(c,vec3(0))); if(uPlain) return c; float n=max(c.r,max(c.g,c.b)); if(n>.76){ float q=.76+.14*(1.-exp(-(n-.76)/.14)); c*=q/n; float p=.0576/(1.-q)+.52, g=1.-1./(.15*(p-q)+1.); c=max((c-q*g)/(1.-g),vec3(0))*p/q; } float x=min(c.r,min(c.g,c.b)); return c+(x<.04?sqrt(max(x,0.)/6.25)-x:.04); }
/** what the curve would take off a body of the studio kind, when there is no curve */
float toe(vec3 a){ float x=.02+.75*min(a.r,min(a.g,a.b)); return x<.08?x-6.25*x*x:.04; }
// the lamps, seen from the camera
vec3 spot(int i, bool wide){ return i==0?vec3(.4896,.5386,.6855):i==1?vec3(-.4521,-.2210,.8641):vec3(.4188,-.2991,.8574); }
float power(int i, bool wide){ return i==0?1.:i==1?.58:.46; }
/** soft light of the three lamps on the slope N, as a factor of the displayed colour */
float glow(vec3 N, bool wide){ float s=wide?0.:.06; for(int i=0;i<3;i++){ float d=max(dot(N,spot(i,wide)),0.); s+=power(i,wide)*((wide?.72:.70)*pow(d,.8)-(wide?0.:.16*pow(d,14.))); } return max(s,0.); }
/** Full veil: the faint dark ring around each light, which gives its colours their depth */
float ring(vec3 N){ float s=0.; for(int i=0;i<3;i++){ float e=1.-max(dot(N,spot(i,true)),0.); s+=power(i,true)*.30*exp(-17.*e); } return s; }
/** the soft shine around the lamps that makes these looks luminous: half of what SHADE_FS draws, the crisp lamps bring the rest */
float sheen(vec3 N, bool wide){ float s=0.; for(int i=0;i<3;i++){ float d=max(dot(N,spot(i,wide)),0.), e=1.-d; s+=power(i,wide)*(wide?.39*exp(-68.*e):.16*pow(d,48.)); } return s; }
/** a lamp with a crisp yet soft edge. h: the slope that mirrors it; s: half-size around and along the slope */
float pane(vec3 h, vec3 c, vec2 s, float e){ c=normalize(c); float t=dot(h,c); if(t<=.2) return 0.; vec3 u=normalize(vec3(-c.y,c.x,0.)), v=cross(c,u), p=h/t-c; vec2 q=vec2(dot(p,u),dot(p,v)); q.y+=.55*q.x*q.x; q/=s; float r=pow(pow(abs(q.x),2.6)+pow(abs(q.y),2.6),1./2.6);
 return (1.-smoothstep(1.-e,1.+e,r))*mix(.72,1.,clamp(.5-.5*q.y,0.,1.))+.06*exp(-1.1*r*r); }
/** what the skin mirrors when nothing stands in the way; 1/.04: the skin gives back 4 % */
vec3 lampsky(vec3 d, bool wide, float spec){ d=mat3(uV)*d; vec3 h=normalize(d+vec3(0,0,1.0001)); float e=wide?.42:.16;
 float s=wide?pane(h,vec3(.40,.42,.82),vec2(.27,.155),e)+.60*pane(h,vec3(-.36,-.21,.91),vec2(.105,.105),e)+.45*pane(h,vec3(.36,-.21,.91),vec2(.12,.08),e)
  :pane(h,vec3(.375,.41,.83),vec2(.25,.095),e)+.62*pane(h,vec3(-.33,-.16,.93),vec2(.062,.062),e)+.50*pane(h,vec3(.34,-.235,.91),vec2(.10,.038),e);
 return vec3(17.*spec*s)+.06+.09*smoothstep(-.2,1.,d.y); }
float skinV(float c){ c=1.-clamp(c,0.,1.); float q=c*c; return .04+.26*q*q*c; }
/** a wall has a thickness: at the edge the way through it grows, then falls to nothing. x: light, y: bright line at the very edge */
vec2 wall(float nv){ float d=smoothstep(.62,.24,nv), l=smoothstep(.20,.07,nv); return vec2(1.-.14*d*(1.-l),l); }
`;
/** a ray that met nothing */
export const VEIL_MISS = `if(c.way>0&&mt(c.slot,4).x>.5){ vec4 S=mt(c.slot,2); if(c.way==1) L+=c.T*lampsky(c.d,S.z<-.5,mt(c.slot,3).x); else if(c.way==2) L+=c.T*(1.+.22*(mat3(uV)*c.d).y); else L+=c.T; }
  else `;
/** a ray that met a body lit by the head lamps: see-through (m0.w) or solid */
export const VEIL_HIT = `if(mt(k,4).x>.5){ vec4 S=mt(k,2); bool back=gBack, wide=S.z<-.5, thin=m0.w>.5; float spec=mt(k,3).x, t=thin?veil(S,nv):1.; vec3 on=c.o+c.d*(h.t+1.5e-3), C=srgb(alb)*(back?S.w:1.), Nc=mat3(uV)*n;
    if(c.way==0){ vec2 w=thin?wall(nv):vec2(1.,0.); vec3 E=seen(max(C*glow(Nc,wide)+spec*(sheen(Nc,wide)-(wide?ring(Nc):0.)),C*.12)*w.x)+alb*w.y*.30, W=c.T*t*E; float F=skinV(nv), g=max(c.T.r,max(c.T.g,c.T.b)); vec3 sk=vec3(0);
     if(g>.12&&left<6){ // is this place in the light? one look: at a lamp, or anywhere around. What stands there gives its colour instead
      L+=W*VEIL_A; float a[3]; float s=0.; for(int i=0;i<3;i++){ a[i]=power(i,wide)*pow(max(dot(Nc,spot(i,wide)),0.),.8); s+=a[i]; }
      if(s>.02&&(back||u.z<.5)){ float r=(back?u.z:u.z*2.)*s; int i=r<a[0]?0:r<a[0]+a[1]?1:2; vec3 l=spot(i,wide), x,y; frame(l,x,y); float f=2.*PI*u.w, j=.26*sqrt(rnd()); l=normalize(l+j*(cos(f)*x+sin(f)*y))*mat3(uV); if(dot(l,n)<.02) l=normalize(l+(.02-dot(l,n))*n); q[left++]=Ray(p,l,W*VEIL_B,3,k); }
      else q[left++]=Ray(p,cosine(n,vec2(s>.02?u.z*2.-1.:u.z,u.w)),W*VEIL_B,2,k); }
     else L+=W;
     vec3 f=facet(n,-c.d,wide?.006:.0025,vec2(u.x*.94,u.y)), d=reflect(c.d,f); float z=dot(d,n); if(z<=0.) d=normalize(d-1.02*z*n+1e-3*n); sk=F*lampsky(d,wide,spec);
     if(!back&&g>.25&&left<7) q[left++]=Ray(p,d,c.T*F,1,k); else { sk*=back?.45:1.; L+=c.T*sk; }
     float s=1.-(1.-t)*(1.-.85*clamp(sk.g-.06,0.,1.)); // a lamp mirrored by the skin hides what is behind it
     c.T*=1.-s; clear*=1.-s; c.o=on; done=clear<.01; }
    else if(c.way==3){ if(!thin) c.T=vec3(0); else if(k!=c.slot) c.T*=(1.-.45*t)*mix(vec3(1),alb/max(max(alb.r,max(alb.g,alb.b)),.05),.65*t); c.o=on; done=!thin; } // light goes through and takes the colour along
    else if(rnd()<t){ vec4 m=mt(c.slot,1); float z=c.way==1&&mt(c.slot,4).x<.5?glaze(m)+base(m):1.; L+=min(c.T*z*seen(C*mix(.62,1.,clamp(glow(Nc,wide),0.,1.)))*VEIL_G,vec3(uClamp)); } else { c.o=on; done=false; } }
   else `.replace(/VEIL_A/g, '.34').replace(/VEIL_B/g, '.78').replace(/VEIL_G/g, '1.');
