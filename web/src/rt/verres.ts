/** Film and Glass: thin shells of real glass. Light goes through the wall and takes its colour there (nothing is drawn at random: no grain where a shell cuts an atom),
 *  both faces mirror the lamps and the bodies around, the edge is a longer way through the wall: darker, bent, more of a mirror. Text for PATH_FS, see path.ts */

/** functions. Material, 5th texel: y pigment (share of light the wall scatters, the rest goes through coloured), z thickness of the wall, in radii; 0: not one of these */
export const WALL = `
uniform float uRoom; // 1 Film, 2 Glass: the room around the whole scene
float top3(vec3 c){ return max(c.r,max(c.g,c.b)); }
/** the lamps of env(), at the same places, but as bright as real ones and with a shape: a window above left, a strip on the right, for Glass one more behind */
vec3 room(vec3 d, float kind){ float g=.30+.34*smoothstep(-.6,1.,d.y); vec3 c=vec3(kind>1.5?g*1.1:g*.85);
 c+=vec3(15.,14.8,14.4)*panel(d,vec3(-.42,.75,.62),vec2(.44,.36),.30,2.,.55)+vec3(5.6,5.8,6.)*panel(d,vec3(.95,.12,.42),vec2(.11,.60),.26,1.6,.5);
 return kind>1.5?c+vec3(4.4,4.5,4.6)*panel(d,vec3(-.96,-.20,.10),vec2(.10,.62),.22,1.4,1.):c; }
/** what a mirror ray brings from the lamps of the scene to the body of this slot */
vec3 sky(vec3 d, int slot){ vec4 m=mt(slot,1), Q=mt(slot,4); if(m.w>0.||(uRoom<.5&&Q.z<=0.)) return mirrorSky(d,m); d=mat3(uV)*d; return glaze(m)*room(d,uRoom>.5?uRoom:Q.z>.05?2.:1.)+base(m)*env(d,max(m.y,.045)); }
/** 0 inside, 1 where the way never leaves the wall: the inner face is out of reach, the wall is a lens and a mirror */
float rimline(float nv, float w){ float e=sqrt(max(2.*w-w*w,1e-4)); return 1.-smoothstep(e*.45,e*1.35,nv); }
/** T: what goes through the wall · G: what its pigment sends back. No sharp shade here: a film is lit from both sides, and the shade of another see-through body is no shade */
void wall(int slot, vec3 alb, vec3 p, vec3 n, vec3 rd, bool back, out vec3 T, out vec3 G){ vec4 A=mt(slot,2), Q=mt(slot,4); float nv=max(dot(n,-rd),.02), t=veil(A,nv), r=rimline(nv,Q.z), a=clamp(t*mix(1.,Q.y,dot(uPage,vec3(.3333))),0.,.995);
 vec3 c=srgb(alb); float x=t*.62+r*(Q.z>.05?.60:.95), l=max(top3(c),.05); T=(1.-a)*lin(mix(vec3(1),c/l*sqrt(l),1.-exp(-2.6*x))); // mixed as the eye sees it: deeper, never another hue
 float kd=dot(n,uKeyDir), dd=dot(n,uDomeDir); kd=.80*max(kd,0.)+.30*max(-kd,0.); dd=.85*max(dd,0.)+.25*max(-dd,0.);
 G=(back?A.w:1.)*alb*.92*a*(uKey*1.02*kd+uDome*2.08*dd*mix(1.,sh(uShD,uMD,p,n),.75)*up((mat3(uV)*uDomeDir).y)+.05); }
/** a wall is a lens: weak in the middle, strong at the rim. Entering or leaving, the way always turns outwards */
vec3 lensed(vec3 rd, vec3 out_, float nv, float w){ float s=sqrt(max(1.-nv*nv,0.)), z=min(s/(1.-w),.995), k=asin(z)-asin(z/1.5)-asin(min(s,.995))+asin(s/1.5); return normalize(rd+out_*clamp(k,0.,.30)/max(s,.2)); }
/** a pixel where the page is seen through these walls: the colour it must have on this page, then the least cover that gives it, with the lamps in the walls opaque (hi). So the picture is right on the page and still good on another one */
vec4 onPage(vec3 L, vec3 T, float hi){ vec3 P=srgb(uPage), Y=L+T*uPage; float y=top3(Y); if(y>1.) Y=mix(Y/y,vec3(1),1.-1./(1.+.45*(y-1.))); vec3 D=min(srgb(Y),vec3(1));
 float a=clamp(max(max(top3((P-D)/max(P,vec3(.004))),top3((D-P)/max(1.-P,vec3(.004)))),max(1.-top3(T),hi)),0.,1.); return vec4(a*unneutral(lin(clamp((D-P*(1.-a))/max(a,1e-4),0.,.96))),a); }
`;

/** one step of the way at such a wall; stands in main() of PATH_FS, before the other shells */
export const WALL_STEP = `
   if(m0.w>.5&&mt(k,4).z>0.){ bool back=gBack; vec3 T,G, on=c.d; float w=mt(k,4).z; wall(k,alb,p,n,c.d,back,T,G); done=false; if(c.way!=was){ hop=0; was=c.way; }
    T=pow(max(T,vec3(1e-4)),vec3(1./(1.+.6*float(max(hop-1,0))))); // near a heavy atom the shells sit one inside the other: each further one takes less, or the atom would be lost
    if(c.way==0){ float F=fres(nv,M); F=2.*F/(1.+F)*(1.-.45*rimline(nv,w)); // two faces; at the very edge the colour of the wall wins over its mirror
     vec3 d=reflect(c.d,n); skin=F*sky(d,k); L+=c.T*skin*(back?0.:.5); L+=c.T*G; bool ray=left<5&&glaze(M)+base(M)>=.004&&(!back||left<3&&nv<.98);
     if(ray&&!back){ vec3 f=facet(n,-c.d,uCoatR*uCoatR,vec2(u.x*.94,u.y)); d=reflect(c.d,f); float z=dot(d,n); if(z<=0.) d=normalize(d-1.02*z*n+1e-3*n); q[left++]=Ray(p,d,c.T*F*.5,1,k); } /* half of the mirror shows the lamps alone: what stands in front of them is hinted at, not a scratch */
     else if(ray){ if((uN&1)==0) q[left++]=Ray(p,d,c.T*F*(1.-F)*1.1,1,k); } // the far wall mirrors too, one sample in two; its light comes back through a wall
     else L+=c.T*skin*(back?.35:.3);
     T*=1.-F; on=lensed(c.d,back?-n:n,nv,w); c.T*=T; hop++; walls=true; if(top3(c.T)<.004){ done=true; clear=0.; } }
    else if(c.way==1){ vec4 m=mt(c.slot,1); float S=glaze(m)+base(m); L+=min(c.T*S*G,vec3(uClamp)); c.T*=T; if(++hop>2){ L+=c.T*sky(c.d,c.slot); done=true; } }
    else if(c.way==2){ L+=c.T*G*.5; c.T*=T; if(++hop>3) { L+=c.T*uDome*.52*up((mat3(uV)*c.d).y); done=true; } }
    else { c.T*=mix(vec3(1),T,.8); hop++; }
    c.o=c.o+c.d*(h.t+1.5e-3); c.d=on; }
   else`;
