import type { Look } from '../render/styles';
import { toon } from './plain';
import { RT_LIGHT, RT_SCENE } from './rt_shaders';
/** Cel: three flat tones, a flat cast shadow, a line of constant width. The raster gives what the camera sees (GBUF_FS), one ray per pixel gives the shadow.
 *  Drawn in display space (Family.display): between black ink and white, the edge must be averaged as the eye sees it, not before the tone curve */
export const celScene = (b: { look: Look; opacity: number; solid: boolean }[], l: Look) => toon(l) && (l.molMode === 2 || l.molMode === 0) && b.every(({ look: k, opacity, solid }) => toon(k) && solid && opacity >= .999);
export const CEL_FS = RT_SCENE + RT_LIGHT + `
uniform vec4 uInk; /* colour as displayed, half-width in pixels */ uniform float uStep; // size of a pixel in the middle of the scene, angstrom
vec3 srgb(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(0)),vec3(1./2.4))-.055,step(.0031308,c)); }
const vec3 TOON=vec3(-.3505,.6208,.7009);
vec3 place(ivec2 p){ vec4 q=uIPV*vec4((vec2(p)+.5)/uRes*2.-1.,texelFetch(uGD,p,0).r*2.-1.,1.); return q.xyz/q.w; }
/** the glossy sticks and balls keep the head lights of their own model */
vec3 gloss(vec3 N, vec3 V, vec3 col, float spec){ vec3 L[3]=vec3[3](normalize(vec3(.5,.55,.70)),normalize(vec3(-.45,-.22,.86)),normalize(vec3(.42,-.30,.86))), c=col*.06; float w[3]=float[3](1.,.58,.46);
 for(int i=0;i<3;i++){ float d=max(dot(N,L[i]),0.), h=max(dot(N,normalize(L[i]+V)),0.); c+=w[i]*(col*.70*pow(d,.8)+vec3(.62*spec)*mix(pow(d,64.),pow(h,110.),.5)-col*.16*pow(d,14.)); } return clamp(c,0.,1.); }
void main(){
 ivec2 px=ivec2(gl_FragCoord.xy), top=ivec2(uRes)-1; vec4 g=texelFetch(uG0,px,0), g1=texelFetch(uG1,px,0); bool on=g.a>.5; vec3 N=on?normalize(g1.xyz):vec3(0), P=on?place(px):vec3(0); float w=uInk.w;
 // the line: is there, w pixels away, something else, a fold or a step? The point looked from wanders inside the pixel from sample to sample, so the average is a line exactly 2 w wide, below one pixel too
 float a=float(uN)*2.39996, line=0.; vec2 c=vec2(px)+uR.xy;
 for(int i=0;i<24&&w>0.;i++){ bool in_=i>=16; if(in_&&w<1.5) break; float f=a+float(i)*(in_?.7854:.3927); ivec2 q=clamp(ivec2(floor(c+w*(in_?.5:1.)*vec2(cos(f),sin(f)))),ivec2(0),top); if(q==px) continue;
  vec4 h=texelFetch(uG0,q,0); if(abs(h.a-g.a)>.5){ line=1.; break; } if(!on) continue;
  vec3 n=normalize(texelFetch(uG1,q,0).xyz), d=place(q)-P; if(dot(n,N)<.3){ line=1.; break; }
  if(min(abs(dot(d,N)),abs(dot(d,n)))>3.*uStep*(1.+w)){ line=1.; break; } }
 if(line>0.){ o=vec4(uInk.rgb,1.); return; } if(!on){ o=vec4(0); return; }
 int slot=int(g.a+.5)-1; vec3 col=srgb(g.rgb), nv=mat3(uV)*N; vec4 Q=texelFetch(uMat,ivec2(slot*5+3,0),0);
 if(slot<2&&Q.y<.5){ o=vec4(gloss(nv,uPersp?normalize(mat3(uV)*(uEye-P)):vec3(0,0,1),col,Q.x),1.); return; }
 float k=floor(clamp((dot(nv,TOON)*.5+.5)*1.08-.06,0.,.999)*3.)*.5;
 if(k>.9){ vec3 l=transpose(mat3(uV))*TOON; if(closest(P+N*g1.w,l).prim>=0) k=.5; } // a cast shadow takes the lightest tone down to the middle one: still three tones
 o=vec4(clamp(col*mix(.62,1.06,k),0.,1.),1.); }`;
