export const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
`;
export const MESH_VS = COMMON + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec4 aCol;
uniform mat4 uV, uP; out vec3 vN, vP, vW; out vec3 vC; flat out float vId; flat out float vR; out vec3 vAx; out float vT;
uniform vec3 uColor; uniform float uId;
void main(){ vT=aCol.a-1.; vR=0.; vAx=vec3(0); vec4 p=uV*vec4(aPos,1.); vP=p.xyz; vW=aPos; vN=mat3(uV)*aNor; vC=mix(uColor,aCol.rgb,min(aCol.a,1.)); vId=uId; gl_Position=uP*p; }`;
/** spheres and (waisted) bonds, instanced: aA,aB ends, radius, colour */
export const PRIM_VS = COMMON + `
layout(location=0) in vec3 aPos; layout(location=2) in vec4 iA; layout(location=3) in vec4 iB; layout(location=4) in vec4 iC;
uniform mat4 uV, uP; uniform bool uBond; out vec3 vN, vP, vW; out vec3 vC; flat out float vId; flat out float vR; out vec3 vAx; out float vT;
void main(){ vec3 w,n; vT=-1.; vR=iA.w; vAx=vec3(0,1,0);
 if(uBond){ vec3 a=iA.xyz,b=iB.xyz,d=normalize(b-a),u=normalize(abs(d.y)<.9?cross(d,vec3(0,1,0)):cross(d,vec3(1,0,0))),v=cross(d,u);
  // iB.w: waist; the half bond runs from the atom (t=0) to the middle (t=1)
  float t=aPos.z, k=iB.w, r=iA.w*(1.-k*t*(2.-t)), dr=iA.w*(-k*(2.-2.*t))/max(length(b-a),1e-4);
  vec3 o=u*aPos.x+v*aPos.y; w=mix(a,b,t)+o*r; n=normalize(o-d*dr); vAx=mat3(uV)*d; }
 else { w=iA.xyz+aPos*iA.w; n=aPos; }
 vec4 p=uV*vec4(w,1.); vP=p.xyz; vW=w; vN=mat3(uV)*n; vC=iC.rgb; vId=iC.a; gl_Position=uP*p; }`;
export const LINE_VS = COMMON + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec3 aQos; layout(location=3) in vec3 aQor; layout(location=4) in vec2 aEnd; layout(location=5) in vec4 aC;
uniform mat4 uV,uP; uniform vec2 uRes; uniform float uWidth; out vec3 vN,vP,vW; out vec3 vC; flat out float vId; flat out float vR; out vec3 vAx; out float vT; uniform vec3 uColor; uniform float uId;
void main(){ vT=-1.; vR=0.; vAx=vec3(0); vec4 a=uP*uV*vec4(aPos,1.), b=uP*uV*vec4(aQos,1.); vec2 d=(b.xy/b.w-a.xy/a.w)*uRes; d=normalize(d+vec2(1e-6)); vec4 c=mix(a,b,aEnd.x);
 c.xy+=vec2(-d.y,d.x)*aEnd.y*uWidth/uRes*c.w; vec3 w=mix(aPos,aQos,aEnd.x); vP=(uV*vec4(w,1.)).xyz; vW=w; vN=mat3(uV)*mix(aNor,aQor,aEnd.x); vC=mix(uColor,aC.rgb,aC.a); vId=uId; c.z-=.0004*c.w; gl_Position=c; }`;
export const DEPTH_FS = COMMON + `
in vec3 vN,vP,vW; in vec3 vC; flat in float vId; uniform float uKeep; uniform vec2 uSeed;
float h(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
void main(){ if(uKeep<.999 && h(gl_FragCoord.xy+uSeed)>uKeep) discard; }`;
export const SHADE_FS = COMMON + `
in vec3 vN,vP,vW; in vec3 vC; flat in float vId; flat in float vR; in vec3 vAx; in float vT; uniform vec3 uAmb; uniform float uIso, uSpec;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oG; layout(location=2) out vec4 oS; layout(location=3) out vec4 oM;
uniform sampler2D uPrev, uOpaque, uPrevG, uPrevS, uPrevM; uniform float uJit; uniform bool uPeel; uniform vec2 uRes;
uniform int uMode; uniform float uOpacity,uRim,uRimPow,uBack,uRough,uCoat,uSss,uBands,uLines,uGap,uPersp,uScale,uPanels;
uniform vec3 uKeyDir, uDomeDir, uLineCol; uniform float uKey,uDome; uniform bool uShadows;
uniform sampler2DShadow uShK, uShD; uniform mat4 uMK, uMD; uniform mat4 uIV;
uniform bool uBond, uLin, uVol; uniform vec4 uBody; uniform vec3 uPz; uniform vec2 uInkW; uniform vec3 uInkC, uFogC, uTone; uniform vec4 uFog;
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055,vec3(2.4)), step(.04045,c)); }
vec3 srgb(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(0)),vec3(1./2.4))-.055,step(.0031308,c)); }
// the tone curve of the final pass and its inverse: a look drawn in one space can sit in a picture made in the other
vec3 neutral(vec3 c){ float s=.76,d=.15; float x=min(c.r,min(c.g,c.b)); float f=x<.08?x-6.25*x*x:.04; c-=f; float p=max(c.r,max(c.g,c.b)); if(p<s) return c; float k=.24; float n=1.-k*k/(p+k-s); c*=n/p; float g=1.-1./(d*(p-n)+1.); return mix(c,vec3(n),g); }
vec3 unneutral(vec3 c){ float n=max(c.r,max(c.g,c.b)); if(n>.76){ float p=.0576/max(1.-n,.02)-.24+.76; c*=p/n; } float x=min(c.r,min(c.g,c.b)); float f=x<.04?sqrt(max(x,0.)/6.25)-x:.04; return c+f; }
// ball of the drawing kind: a light patch above left, a cool shade opposite. uTone: strength of the light, of the shade
vec3 drawn(vec3 c, vec3 n){ float q=dot(n,vec3(-.420,.460,.782)); vec3 up=mix(c,vec3(1.,.985,.95),.62*uTone.x), low=c*mix(vec3(1.),vec3(.60,.63,.74),uTone.y); return mix(mix(c,up,smoothstep(.52,1.,q)),low,smoothstep(.40,-.55,q)); }
float zv(float d){ float n=d*2.-1.; return uPz.z>.5?-uPz.y/(n+uPz.x):(n-uPz.y)/uPz.x; }
float sh(sampler2DShadow s, mat4 m, vec3 n){ if(!uShadows) return 1.; vec4 q=m*(uIV*vec4(vP+n*.035,1.)); vec3 c=q.xyz*.5+.5; return texture(s,vec3(c.xy,c.z-.0012)); }
// a procedural studio: overhead softbox, side strip, low fill, floor bounce
// a lamp without an edge: its shape cannot be read in a reflection
float box(vec3 d, vec3 c, vec3 u, vec3 v, vec2 s, float b){ float t=dot(d,c); if(t<=0.) return 0.; vec3 p=d/t-c; vec2 w=sqrt(s*s+b*b*.35), q=vec2(dot(p,u),dot(p,v))/w; return exp(-1.7*dot(q,q)); }
// Softbox: three panels with a readable shape and a faint halo, a white room behind the scene. s: half-size, b: width of the halo, a: its strength, k: light left at the lower edge
float panel(vec3 d, vec3 c, vec2 s, float b, float a, float k){ c=normalize(c); float t=dot(d,c); if(t<=.02) return 0.; vec3 u=normalize(cross(vec3(0.,1.,.001),c)), v=cross(c,u), p=d/t-c; vec2 w=vec2(dot(p,u),dot(p,v)), q=w/s, h=w/sqrt(s*s+b*b);
 float e=pow(pow(abs(q.x),2.6)+pow(abs(q.y),2.6),1./2.6); return (1.-smoothstep(.74,1.10,e))*mix(k,1.,clamp(q.y*.5+.5,0.,1.))+.045*a*exp(-1.7*dot(h,h)); }
vec3 softboxes(vec3 d, bool all){ float up=smoothstep(-.2,1.,d.y), low=smoothstep(-.25,-.95,d.y);
 vec3 c=vec3(.16+.45*up+.30*low+.55*smoothstep(.15,-.85,d.z))+vec3(24.)*panel(d,vec3(.12,.88,-.18),vec2(1.05,.30),.34,3.2,.6)+vec3(30.,29.5,28.8)*panel(d,vec3(-.66,.24,.71),vec2(.16,.16),.30,5.,1.);
 return all?c+vec3(13.2,13.7,14.)*panel(d,vec3(.70,-.06,.71),vec2(.62,.12),.26,2.,.8):c; }
vec3 env(vec3 d, float r){ float b=.04+r*1.3; float g=.30+.34*smoothstep(-.6,1.,d.y);
 vec3 c1=normalize(vec3(-.42,.75,.62)); vec3 u1=normalize(cross(vec3(0,1,0),c1)), v1=cross(c1,u1);
 vec3 c2=normalize(vec3(.95,.12,.42)); vec3 u2=normalize(cross(vec3(0,1,0),c2)), v2=cross(c2,u2);
 float k=1./(1.+7.*r);
 return vec3(g)+vec3(2.6)*k*box(d,c1,u1,v1,vec2(.40),b)+vec3(.80)*k*box(d,c2,u2,v2,vec2(.26,.62),b); }
// lamps for glass: a very large softbox above left, brighter towards its top; tall strips right and behind; the rest of the room stays dim, so that edges stand out on white paper
float lamp(vec3 d, vec3 c, vec2 s, float round_, float b, float grade){ float t=dot(d,c); if(t<=0.) return 0.; vec3 u=normalize(cross(vec3(0,1,0),c)), v=cross(c,u), p=d/t-c; vec2 w=vec2(dot(p,u),dot(p,v)), q=w/sqrt(s*s*(1.+round_)+b*b*.35); return exp(-1.5*dot(q,q))*mix(1.,smoothstep(-1.4,1.4,w.y/s.y),grade); }
vec3 studio(vec3 d, float r){ float b=.05+r*.9, k=1./(1.+4.*r); float sky=.08+.60*smoothstep(-.1,1.,d.y)+.20*smoothstep(-.2,-1.,d.y); vec3 c=normalize(vec3(-.50,.82,.66)); float h=max(dot(d,c),0.); h*=h; h*=h; h*=h; h*=h;
 return vec3(sky)+vec3(1.,.985,.96)*k*(13.*lamp(d,c,vec2(.66,.46),.26,b+.04,1.)+24.*h*h*h)+vec3(.95,.98,1.)*7.*k*lamp(d,normalize(vec3(1.05,.12,.22)),vec2(.10,1.0),.1,b,.5)+vec3(.97,.99,1.)*4.*k*lamp(d,normalize(vec3(-1.,-.1,-.30)),vec2(.10,1.0),.1,b,0.); }
float at(sampler2DShadow s, mat4 m, vec3 p){ if(!uShadows) return 1.; vec3 c=(m*(uIV*vec4(p,1.))).xyz*.5+.5; return texture(s,vec3(c.xy,c.z-.004)); }
// way of the light inside the body, from the skin to the point u (unit ball: exact for a sphere, close for a lobe)
float way(vec3 u, vec3 l){ float q=dot(u,l); return sqrt(max(q*q+1.-dot(u,u),0.))-q; }
// the stretch between the surface before (normal n0) and this one (n1), both turned to the eye: takes light out (S.rgb: optical depth so far; S.a: how much the bent way is longer, minus when the surface before lies inside another body: then n0 is not its normal but the place reached, in the unit ball), gives back what the milk scatters. inner: this surface is met inside a body
vec3 stretch(inout vec4 S, vec4 M, vec3 V, vec3 n0, vec3 n1, float z0, float z1, float ze, bool inner, out vec3 end){ end=-n1*.5;
 float k=1./max(V.z,.2), full=max(z0-z1,0.)*k, d=max(z0-ze,0.)*k; if(M.a<=0.||d<=0.) return vec3(0);
 float one=1.7*uBody.y*uOpacity; M/=max(M.a/max(one,1e-3),1.); // where bodies overlap the colours mix, the glass gets no denser
 vec3 a=n0, b=-n1; float R=clamp(full/max(length(a-b),.08),.05,2.5); if(inner){ R=1.1; b=a-V*full/R; b/=max(length(b),1.); end=b; }
 float e=d*abs(S.a);
 vec3 tau=(M.rgb+M.a)*e, alb=exp(-M.rgb/max(uBody.x*uOpacity,1e-3)), col=pow(alb,vec3(mix(.80,.36,uBody.y))), ext=M.rgb*1.2+M.a*(.80-.55*uBody.y), fall=mix(vec3(1.5),vec3(.65),alb/max(alb.r,max(alb.g,alb.b))), sum=vec3(0); float ex=1./(.15+.8*max(col.r,max(col.g,col.b))+.7*dot(col,vec3(.21,.72,.07))); /* a pale body needs less light than a dark one */
 float r=uJit<0.?.5:uJit, up=.42+.58*smoothstep(-1.,1.,uDomeDir.y); vec3 far=normalize(V*1.15-uKeyDir);
 for(int i=0;i<2;i++){ float t=(float(i)+r)*.5, z=mix(z0,ze,t); vec3 p=uPersp>.5?vP*(z/vP.z):vec3(vP.xy,z), u=mix(a,b,t*d/max(full,1e-4));
  float q=dot(u,uKeyDir), wk=way(u,uKeyDir), wd=way(u,uDomeDir), li=.02+.98*clamp(q+wk,0.,1.); vec3 lit=pow(vec3(li),fall); // light comes in by the cosine at its door, and its own colour goes furthest round into the shade...
  float foc=max(dot(u,far),0.); foc*=foc; foc*=foc*foc; // ...and a ball gathers it on the far side, which bent sight brings into view
  vec3 E=vec3(1.03,1.,.95)*uKey*3.35*at(uShK,uMK,p)*(lit*exp(-ext*R*wk)+1.5*foc*exp(-ext*R*.6))+vec3(.95,.98,1.04)*uDome*.60*up*at(uShD,uMD,p)*(.25+.75*clamp(dot(u,uDomeDir)+wd,0.,1.))*exp(-ext*R*wd);
  sum+=E*exp(-tau*float(i)*.5); }
 vec3 c=col*sum*ex*M.a*e*(1.-exp(-tau*.5))/max(tau,1e-4); float m=max(c.r,max(c.g,c.b)); c*=(1.-exp(-(1.05+.85*uBody.y)*m))/max(m,1e-4)*exp(-S.rgb); /* full light saturates softly and keeps its hue */ S.rgb+=tau; return c; }
void main(){
 vec2 uv=gl_FragCoord.xy/uRes; float z=gl_FragCoord.z;
 float zp=0., zo=1.; if(uPeel){ zp=texture(uPrev,uv).r; zo=texture(uOpaque,uv).r; if(z<=zp+1e-6) discard; if((uVol&&uMode==6?zp:z)>=zo) discard; }
 vec3 V=uPersp>.5?normalize(-vP):vec3(0,0,1); vec3 N=normalize(vN); bool back=dot(N,V)<0.; if(back) N=-N; float nv=clamp(dot(N,V),0.,1.);
 vec3 c; float a=1.;
 if(uPeel) a=uRimPow<=0.?uOpacity+(min(1.,uOpacity/max(nv,uRimPow<-.5?.1:.06))-uOpacity)*(uRimPow<-.5?1.:.4):mix(uOpacity,uRim,pow(1.-nv,uRimPow));
 if(uMode==0){
  // three fixed head lights, soft diffuse, broad dark ring around a tight highlight
  vec3 L[3]=vec3[3](normalize(vec3(.5,.55,.70)),normalize(vec3(-.45,-.22,.86)),normalize(vec3(.42,-.30,.86))); float w[3]=float[3](1.,.58,.46);
  vec3 col=vC*(back?uBack:1.); c=vec3(0);
  for(int i=0;i<3;i++){ float d=max(dot(N,L[i]),0.); float h=max(dot(N,normalize(L[i]+V)),0.); float s=mix(pow(d,64.),pow(h,110.),.5); c+=w[i]*(col*.70*pow(d,.8)+vec3(.62*uSpec)*s-col*.16*pow(d,14.)); }
  c+=col*.06; c=max(c,vec3(0));
  if(uRimPow<-.5){ // the same three lamps, with a wider light and a faint dark ring around it
   c=vec3(0);
   for(int i=0;i<3;i++){ float d=max(dot(N,L[i]),0.), e=1.-d; c+=w[i]*(col*.72*pow(d,.8)+uSpec*(.80*exp(-68.*e)-.30*exp(-17.*e))); } c=max(c,vec3(0));
  }
 } else if(uMode==1){
  vec3 alb=lin(vC); if(back) alb*=uBack; 
  vec3 Lk=uKeyDir, Ld=uDomeDir; float sk=sh(uShK,uMK,N), sd=sh(uShD,uMD,N);
  float wrap=uSss*.55; float dk=max((dot(N,Lk)+wrap)/(1.+wrap),0.), dd=max(dot(N,Ld),0.);
  float up=.42+.58*smoothstep(-1.,1.,Ld.y);
  vec3 E=vec3(uKey*1.02*dk*mix(sk,1.,uSss*.35)+uDome*4.*.52*dd*sd*up)+vec3(.05);
  c=alb*E*.92;
  if(uSss>0.){ vec3 s=pow(alb,vec3(.75)); c+=s*uSss*(.30*pow(1.-nv,1.6)+.22*pow(max(dot(-N,Lk),0.),1.)+.07); }
  float r=max(uRough,.045); vec3 R=reflect(-V,N); float F=.04+.96*pow(1.-nv,5.);
  float spec=mix(1.,.0,smoothstep(.75,1.,uRough));
  vec3 H=normalize(Lk+V); float al=r*r, nh=max(dot(N,H),0.); float D=al*al/(3.14159*pow(nh*nh*(al*al-1.)+1.,2.));
  float occ=mix(1.,sd,.35);
  c+=spec*(vec3(min(D,60.)*.018*sk*uKey*(1.-uPanels))+env(R,r)*F*.75*occ*(1.-.75*uPanels));
  if(uCoat>0.){ if(uPanels>0.){ // what stands in the way of a reflection hides it: each sample looks in one direction, the ones near the mirror direction count
    float w=uShadows?12.*pow(max(dot(Ld,R),0.),5.)*(1.-sd):0.; c+=uCoat*(uBond?.3:1.)*(softboxes(R,uPanels>.8)*(1.-w)+w*alb*.55)*min(.05+.95*pow(1.-nv,5.),.45); }
   else c+=uCoat*env(R,.02)*(.05+.95*pow(1.-nv,5.))*occ*.9; }
  if(uPeel){ float hl=clamp(max(max(c.r,c.g),c.b)-1.,0.,1.); float rf=uCoat*box(R,normalize(vec3(-.42,.75,.62)),normalize(cross(vec3(0,1,0),normalize(vec3(-.42,.75,.62)))),cross(normalize(vec3(-.42,.75,.62)),normalize(cross(vec3(0,1,0),normalize(vec3(-.42,.75,.62))))),vec2(.40),.08); a=max(a,max(hl,rf*.45)); }
 } else if(uMode==2){
  float d=dot(N,normalize(vec3(-.35,.62,.70)))*.5+.5; float q=floor(clamp(d*1.08-.06,0.,.999)*uBands)/max(uBands-1.,1.); c=vC*mix(.62,1.06,q); if(back) c*=uBack; 
 } else if(uMode==6){
  // glass and resin: light is followed from surface to surface. The skin mirrors the lamps, the stretch behind it absorbs and scatters
  vec3 alb=lin(vC); bool hid=z>=zo; vec4 S=vec4(0),M=vec4(0); vec3 n0=N, end=N; c=vec3(0); float d=0.;
  if(zp>0.){ S=texture(uPrevS,uv); M=texture(uPrevM,uv); n0=texture(uPrevG,uv).xyz*2.-1.; if(S.a>=0.) n0=normalize(n0); float z0=zv(zp); d=max(z0-vP.z,0.); c=stretch(S,M,V,n0,N,z0,vP.z,hid?max(zv(zo),vP.z):vP.z,!back&&M.a>0.,end); }
  if(!hid){ bool in2=back?M.a>uOpacity*uBody.y*1.7+.01:M.a>0.; float r=max(uRough,.03), co=uCoat*(in2?.25:1.); vec3 T=exp(-S.rgb), R=reflect(-V,N); float sk=sh(uShK,uMK,N); // no mirror where one body runs into another
   if(!back){ float F=.036+.964*pow(1.-nv,5.); c+=T*(studio(R,r)*mix(.6,1.,sk)+pow(alb,vec3(.6))*.5)*F*co; S.rgb-=log(max(1.-F*co,.05)); }
   else { // the far wall from inside: mirrors the lamps once more, upside down, coloured by the way back
    float F=.05+.55*smoothstep(.62,.1,nv); c+=T*studio(R*vec3(-1.,-1.,1.),r+.10)*F*co*exp(-M.rgb*d*.8)*pow(alb,vec3(.3))*.55; } }
  if(M.a<=0.) S.a=clamp(sqrt(1.-(1.-nv*nv)/2.1)/max(nv,.10),1.,5.); else S.a=-abs(S.a); // light bends as it enters: the edge of a lens is never thin
  vec4 m=vec4(-log(clamp(alb,.03,.97))*uBody.x,1.7*uBody.y)*uOpacity; M=max(M+(gl_FrontFacing?m:-m),vec4(0)); if(M.a<1e-3) M=vec4(0);
  oC=vec4(min(c,vec3(60.)),0.); oG=vec4((S.a<0.?end:N)*.5+.5,hid?.5:vId); oS=S; oM=M; return;
 } else if(uMode==4){ c=uBond||uTone.x<=0.?vC:drawn(vC,N);
 } else if(uMode==7){ // lights of the display kind: the colour that carries a number stays readable
  vec3 cc=vC*(back?uBack:1.); float sk=sh(uShK,uMK,N), sd=uShadows?sh(uShD,uMD,N):1.; float dd=uShadows?4.*max(dot(N,uDomeDir),0.)*sd:.72+.28*nv; float dk=max(dot(N,uKeyDir),0.), h=pow(max(dot(N,normalize(uKeyDir+V)),0.),38.);
  c=cc*(uAmb.x*dd+uAmb.y*dk*sk)+vec3(uAmb.z)*h*sk;
 } else if(uMode==8){ // two lamps: (1,1,1) and (-2,1,1)
  vec3 A=normalize(vec3(1.)), B=normalize(vec3(-2.,1.,1.)); float d=max(dot(N,A),0.), e=max(dot(N,B),0.), h=pow(max(dot(N,normalize(A+V)),0.),30.), g=pow(max(dot(N,normalize(B+V)),0.),30.);
  c=vC*(1.+.7*d+.2*e)+vec3(.3*uSpec)*(1.7*h+.7*g);
 } else if(uMode==5){ // soft print shading, as in many journal figures
  float d=max(dot(N,normalize(vec3(-.38,.52,.76))),0.), h=pow(max(dot(N,normalize(vec3(-.34,.46,1.05))),0.),26.); c=vC*(uPeel?.66+.40*d:.52+.60*d)+vec3(uPeel?.20:.24)*h; if(back) c*=uBack;
 } else { c=vC*(back?uBack:1.); }
 if(uIso>0.&&vT>=0.){ float t=vT*uIso, w=fwidth(t); if(vT>.0005&&vT<.9995){ float l=1.-smoothstep(w*.55,w*1.25,abs(fract(t-.5)-.5)); c=mix(c,vC*.18,l*.85); a=mix(a,1.,l*.85); } }
 if(uLin&&uMode!=1) c=unneutral(lin(clamp(c,0.,1.))); if(!uLin&&uMode==1) c=srgb(neutral(c));
 if(!uPeel){ // ink inside the silhouette, then haze
  float w=uBond?uInkW.y:uInkW.x; if(w>0.&&vR>0.){ vec3 v=V; if(uBond){ vec3 x=normalize(vAx); v=normalize(V-x*dot(V,x)); } float n2=clamp(dot(N,v),0.,1.), e=sqrt(1.-n2*n2), f=max(fwidth(e),1e-4); c=mix(c,uLin?lin(uInkC):uInkC,smoothstep(-f,f,e-(1.-w/vR))); }
  if(uFog.x>0.){ float q=clamp((uFog.y-1.-vP.z)/uFog.z,0.,1.); float k=min(uFog.x*q*q,uFog.w); if(k>0.) c=uLin?unneutral(lin(mix(clamp(srgb(neutral(c)),0.,1.),uFogC,k))):mix(c,uFogC,k); /* mixed as the eye sees it, so that every finish fades alike */ } }
 if(uLines>.5){ vec3 q=vW/uGap; vec3 dir=vec3(uIV[1]); float t=dot(vW,normalize(dir))/uGap; float w=fwidth(t); float l=1.-smoothstep(w*.55,w*1.35,abs(fract(t-.5)-.5)); if(w>.6) l=.35; float t2=l; a=mix(a,1.,t2); c=mix(c,uMode==1?lin(vC)*.85:vC,t2); }
 oS=vec4(0); oM=vec4(0); if(uPeel&&uVol){ vec4 S=vec4(0),M=vec4(0); vec3 e=vec3(0),q; if(zp>0.){ S=texture(uPrevS,uv); M=texture(uPrevM,uv); e=stretch(S,M,V,normalize(texture(uPrevG,uv).xyz*2.-1.),N,zv(zp),vP.z,vP.z,false,q); } oC=vec4(c*a*exp(-S.rgb)+e,a); oG=vec4(N*.5+.5,vId); oS=S; oM=M; return; }
 oC=vec4(c*a,a); oG=vec4(N*.5+.5, vId);
}`;
export const QUAD_VS = COMMON + `out vec2 vUv; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); vUv=p*.5+.5; gl_Position=vec4(p,0,1); }`;
export const COPY_FS = COMMON + `in vec2 vUv; out vec4 o; uniform sampler2D uT; void main(){ o=texture(uT,vUv); }`;
/** one peeled layer of glass onto the ones before: its light, and the optical depth it adds */
export const LAYER_FS = COMMON + `in vec2 vUv; layout(location=0) out vec4 o; layout(location=1) out vec4 oT; uniform sampler2D uC,uG,uS,uS0; void main(){ o=texture(uC,vUv); oT=vec4(texture(uG,vUv).a>0.?max(texture(uS,vUv).rgb-texture(uS0,vUv).rgb,0.):vec3(0),0.); }`;
export const RESOLVE_FS = COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uFront,uOpaqueC,uOpaqueG,uOpaqueD,uFrontG,uFrontD,uAcc; uniform float uN,uOutline,uNear,uPersp; uniform vec2 uRes; uniform vec3 uInk; uniform bool uLinear,uGlassInk,uShell;
uniform sampler2D uThick; uniform bool uFine; uniform vec3 uPz; uniform vec4 uBody; uniform bool uVol; uniform vec3 uBgL; uniform float uHalf;
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055,vec3(2.4)), step(.04045,c)); }
float edge(sampler2D G, sampler2D D, vec2 uv, float w){ float k=min(1.,w); vec2 e=max(w,1.)/uRes; vec4 g0=texture(G,uv); float d0=texture(D,uv).r; float m=0.;
 for(int i=0;i<8;i++){ float a=float(i)*.7854; vec2 q=uv+vec2(cos(a),sin(a))*e; vec4 g=texture(G,q); float d=texture(D,q).r;
  if(abs(g.a-g0.a)>.0005) m=max(m,d0<=d?1.:1.); else if(g0.a>0. && dot(g.xyz-.5,g0.xyz-.5)*4.<.15 ) m=max(m,.9); } return m*k; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float zv(float d){ float n=d*2.-1.; return uPz.z>.5?-uPz.y/(n+uPz.x):(n-uPz.y)/uPz.x; }
void main(){ vec4 f=texture(uFront,vUv), b;
 if(uVol){ vec3 th=texture(uThick,vUv).rgb; vec4 g=texture(uFrontG,vUv); float t=min(th.r,min(th.g,th.b))/max(1.7*uBody.y,.05); vec3 T=exp(-th); vec2 w=vec2(0); if(t>.002&&g.a>.8){ vec3 n=g.xyz*2.-1.; w=-n.xy*uBody.z*(1.-exp(-1.6*t)); float q=6.2832*hash(gl_FragCoord.xy+uN*7.13); if(uFine) w+=max(uBody.y-.45,0.)*.30*(1.-exp(-.5*t))*sqrt(hash(gl_FragCoord.yx+uN*3.71))*vec2(cos(q),sin(q)); w*=.5/uHalf*vec2(uRes.y/uRes.x,1.); }
  vec4 bb[3]; for(int i=0;i<3;i++){ vec2 u=vUv+w*(1.+.05*float(i-1)); if(w!=vec2(0)&&texture(uOpaqueD,u).r<texture(uFrontD,vUv).r) u=vUv; bb[i]=texture(uOpaqueC,u); }
  b=vec4(bb[0].r,bb[1].g,bb[2].b,0.); vec3 clear=vec3(1.-bb[0].a,1.-bb[1].a,1.-bb[2].a); // what is still seen of the page, per colour
  b.rgb*=T; clear*=T; float m=min(clear.r,min(clear.g,clear.b)); b=vec4(b.rgb+(clear-m)*uBgL,1.-m);
  // where lobes and atoms meet, each takes light from the other: one look around per sample
  if(uFine){ float q=6.2832*hash(gl_FragCoord.xy+uN*5.37+9.), r=.55*sqrt(hash(gl_FragCoord.yx+uN*2.93+4.)); vec2 u=vUv+r*vec2(cos(q),sin(q))*.5/uHalf*vec2(uRes.y/uRes.x,1.); float a0=texture(uOpaqueD,vUv).r, f0=g.a>.8?texture(uFrontD,vUv).r:1., a1=texture(uOpaqueD,u).r, f1=texture(uFrontG,u).a>.8?texture(uFrontD,u).r:1.;
   if(f0<a0&&a1<1.){ float h=zv(a1)-zv(f0); if(h>0.) f.rgb*=1.-.75*exp(-1.5*h); } else if(a0<f0&&f1<1.){ float h=zv(f1)-zv(a0); if(h>0.) b.rgb*=1.-.45*exp(-1.5*h); } }
  // bloom: one look per sample at a neighbour, only what is brighter than paper spreads
  if(uFine){ float r=.014*sqrt(-log(1.-fract(uN*.61803399+.21)*.98)), q=uN*2.39996; vec2 u=vUv+r*vec2(cos(q)*uRes.y/uRes.x,sin(q)); f.rgb+=min(max(texture(uFront,u).rgb-.75,0.),2.)*.30*b.a; }
 } else { b=texture(uOpaqueC,vUv); }
 if(uOutline>0.){ float e=uShell?0.:edge(uOpaqueG,uOpaqueD,vUv,uOutline*.5); b=mix(b,vec4(uLinear?lin(uInk):uInk,1.),e*(b.a>.5||e>0.?1.:0.)); float e2=edge(uFrontG,uFrontD,vUv,uOutline*.5); f=mix(f,vec4(uLinear?lin(uInk):uInk,1.),e2); }
 vec4 c=f+(1.-f.a)*b; vec4 p=texture(uAcc,vUv); o=uN<.5?c:mix(p,c,1./(uN+1.)); }`;
export const FINAL_FS = COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform bool uLinear,uAlpha,uVol,uDeep,uPlain; uniform vec3 uBg;
vec3 neutral(vec3 c){ float s=.8-.04,d=.15; float x=min(c.r,min(c.g,c.b)); float f=x<.08?x-6.25*x*x:.04; if(uDeep) f*=.35; c-=f; float p=max(c.r,max(c.g,c.b)); if(p<s) return c; float k=1.-s; float n=1.-k*k/(p+k-s); c*=n/p; float g=1.-1./(d*(p-n)+1.); return mix(c,vec3(n),g); }
vec3 srgb(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(0)),vec3(1./2.4))-.055,step(.0031308,c)); }
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055,vec3(2.4)), step(.04045,c)); }
// white stays white; what is brighter turns to white without changing hue at once
vec3 shoulder(vec3 c){ float p=max(c.r,max(c.g,c.b)); return p<=1.?c:mix(c/p,vec3(1),1.-1./(1.+.45*(p-1.))); }
// a little more depth in the shadows and body in the mid-tones; black, white and the page itself do not move
vec3 film(vec3 c, float k){ c=clamp(srgb(shoulder(c)),0.,1.); return mix(c,c*c*(3.-2.*c),.22*k); }
void main(){ vec4 c=texture(uT,vUv); vec3 q=c.a>1e-4?c.rgb/c.a:vec3(0); if(uVol&&!uAlpha){ q=film(c.rgb+(1.-c.a)*lin(uBg),smoothstep(0.,.6,c.a)); float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))/255.-.5/255.; o=vec4(q+n*step(q.r,.998),1.); return; } q=uVol?film(q,smoothstep(0.,.6,c.a)):uPlain?clamp(srgb(max(q,vec3(0))),0.,1.):uLinear?srgb(neutral(max(q,vec3(0)))):clamp(q,0.,1.); if(uDeep) q=mix(q,q*q*(3.-2.*q),.10);
 float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))/255.-.5/255.;
 if(uAlpha) o=vec4(clamp(q*c.a+n,0.,c.a),c.a); else o=vec4(mix(uBg,q,c.a)+n,1.); }`;
