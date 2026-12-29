import { MAX_LIGHTS, MAX_SPOT_SHADOWS } from './lights.js';
import { AWAY, BLOCKS, FADE, LEFT, LENT } from './bounce.js';
import { STEPS, REFINE, LONG, DULL, SMOOTH, THICK, EDGE, SLACK, CURVED } from './mirror.js';

/** Shaders for the browser. Every formula here has a twin in shade.js, look.js or post.js. */
export const BONE_ROW = 1024;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArrayShadow;
`;
/** Skeleton matrices live in a texture, so any number of characters is drawn in one go. iMat.w is the first bone plus one, or 0 for a rigid mesh. */
const SKIN = `layout(location=12) in vec4 aJ; layout(location=13) in vec4 aW; uniform highp sampler2D uBones;
mat4 bone(int i){ int t = i*4; ivec2 p = ivec2(t%${BONE_ROW}, t/${BONE_ROW}); return mat4(texelFetch(uBones,p,0), texelFetch(uBones,p+ivec2(1,0),0), texelFetch(uBones,p+ivec2(2,0),0), texelFetch(uBones,p+ivec2(3,0),0)); }
mat4 skin(){ if(iMat.w < .5) return mat4(1.); int b = int(iMat.w+.5)-1; return bone(b+int(aJ.x))*aW.x + bone(b+int(aJ.y))*aW.y + bone(b+int(aJ.z))*aW.z + bone(b+int(aJ.w))*aW.w; }`;
/** Moves a corner by a formula: along the thing's own directions, in metres. */
const shift = (normal) => ` vec3 far = sqrt(max(s,1e-12)); w.xyz += m*(moveOf(aP*far,w.xyz,aT*iTile.xy,normalize(${normal}),vec3(1),0.,0.,iTile.z)/far);`;
/** The shaders of surfaces. p: formulas translated by readPaint, or null. */
export const meshVs = (p) => `${HEAD}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aT; layout(location=3) in vec3 aC;
layout(location=4) in mat4 iM; layout(location=8) in vec4 iC; layout(location=9) in vec4 iUv; layout(location=10) in vec4 iMat; layout(location=11) in vec3 iTile;
${SKIN}
uniform mat4 uVP; out vec3 vW, vN; out vec2 vT; centroid out vec2 vS; out vec4 vC; flat out vec4 vUv, vMat; flat out vec3 vTile;${p ? `out vec3 vL;\n${p.gl}` : ''}
void main(){ mat4 S = skin(); vec4 w = iM*S*vec4(aP,1.); vW = w.xyz; mat3 m = mat3(iM); vec3 s = vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
 vN = m*(mat3(S)*aN/max(s,1e-12)); vT = aT;${p ? ` vL = aP*sqrt(s);${p.js.move ? shift('vN') : ''}` : ''} vS = aT; vC = vec4(aC*aC*iC.rgb, iC.a); vUv = iUv; vMat = iMat; vTile = iTile; gl_Position = uVP*w; }`;
const TONE = `
uniform int uTone; uniform float uExposure, uContrast, uSaturation;
vec3 finish(vec3 c){
 c *= uExposure; if(uContrast != 1.) c = .18*pow(max(c,0.)/.18, vec3(uContrast));
 if(uSaturation != 1.) c = max(vec3(0), mix(vec3(dot(c,vec3(.2126,.7152,.0722))), c, uSaturation));
 if(uTone == 1){ c *= .6; return min(vec3(1), c*(2.51*c+.03)/(c*(2.43*c+.59)+.14)); }
 float p = max(c.r,max(c.g,c.b)); if(uTone == 0 && p > .76){ float t = 1.-.0576/(p-.52), w = 1.-1./(.15*(p-t)+1.); c = mix(c*t/p, vec3(t), w); }
 return c; }`;
const real = (x) => x.toFixed(3);
/** For the pass that adds reflections: follow the mirrored line of sight through the finished picture. Its twin is soft-mirror.js. */
const TRACE = `
uniform sampler2D uPicture; uniform highp sampler2D uFar; uniform mat4 uSceneVP; uniform vec4 uProj; uniform float uPower;
float far(float d){ float z = d*2.-1.; return d>=1. ? 1e9 : uOrtho ? (uProj.w-z)/uProj.z : uProj.w/(z+uProj.z); }
float behind(vec3 P, vec3 R, float t, out vec3 at, out bool gone){ vec3 S = P+R*t; vec4 c = uSceneVP*vec4(S,1.); at = vec3(c.xy/c.w*.5+.5, dot(S-uEye,uFwd)); gone = c.w<=0. || any(lessThanEqual(at.xy,vec2(0))) || any(greaterThanEqual(at.xy,vec2(1)));
 return gone ? 0. : at.z-far(textureLod(uFar,at.xy,0.).r)-.02-(uOrtho ? 0. : .015*abs(at.z)); }
float trace(vec3 P, vec3 R, out vec4 hit){ float last = 0.; vec3 at; bool gone, open = true; hit = vec4(0);
 for(int i=1;i<=${STEPS};i++){ float t = ${real(LONG)}*pow(float(i)/${real(STEPS)},2.), b = behind(P,R,t,at,gone), wide = t-last; if(gone) return 0.;
  if(b>0. && (open || b<${real(THICK)}+wide)){ float lo = last, hi = t; for(int j=0;j<${REFINE};j++){ float m = (lo+hi)*.5; if(behind(P,R,m,at,gone)>0.) hi = m; else lo = m; }
   if(behind(P,R,hi,at,gone)<${real(THICK)}){ hit = vec4(at,hi); vec2 e = min(at.xy,1.-at.xy); return min(1.,min(e.x,e.y)*${real(EDGE)})*(1.-smoothstep(.7,1.,hi/${real(LONG)})); } }
  last = t; open = b<=0.; }
 return 0.; }
vec3 shown(vec3 G, vec3 R, vec3 there, float r, float dist){ float own = dot(vW-uEye,uFwd); vec3 gx = dFdx(G), gy = dFdy(G); float curve = sqrt(max(dot(gx,gx),dot(gy,gy))); vec2 size = vec2(textureSize(uPicture,0));
 if(own>far(texelFetch(uFar,ivec2(gl_FragCoord.xy),0).r)+${real(SLACK)}*fwidth(own)+.004+.0005*abs(own)) discard;
 vec4 hit; float polish = min(1.,(${real(DULL)}-r)/${real(DULL - SMOOTH)}); if(polish<=0.) discard;
 float sure = trace(vW+G*.02,R,hit)*polish*uPower*(1.-smoothstep(${CURVED.map(real)},curve))*(1.-smoothstep(.3,.8,-dot(R,uFwd)))*(uFog.w>0. ? 1.-clamp((dist-uFogR.x)/(uFogR.y-uFogR.x),0.,1.) : 1.); if(sure<=0.) discard;
 float s = min(.05,r*r*hit.w*uProj.y*.35/(uOrtho ? 1. : max(.1,hit.z))); vec2 e = vec2(s*size.y/size.x,s); vec3 c = textureLod(uPicture,hit.xy,0.).rgb;
 for(int i=0;i<4;i++) c += textureLod(uPicture,hit.xy+e*vec2(i%2==0 ? -1. : 1.,i<2 ? -1. : 1.),0.).rgb; return (c*.2-there)*sure; }`;
const SEEN = 'vL,vW,vT*vTile.xy,facing,p_c,edge,away,vTile.z';
/** What formulas change before a surface is lit. */
const paintIt = (js) => ` vec3 facing = normalize(vN)*(gl_FrontFacing ? 1. : -1.), sight = uEye-vW, p_c = sqrt(max(c,vec3(0))); float away = length(sight), edge = 1.-abs(dot(facing,uOrtho ? uFwd : sight/max(away,1e-9)));
${js.color ? ` { vec3 x = max(colorOf(${SEEN}),vec3(0)); c = x*x; }` : ''}${js.opacity ? ` a *= clamp(opacityOf(${SEEN}),0.,1.); if(a<.5 && !uBlend) discard;` : ''}${js.metal ? ` me = clamp(metalOf(${SEEN}),0.,1.);` : ''}${js.rough ? ` r = clamp(roughOf(${SEEN}),0.,1.);` : ''}${js.glow ? ` shines = max(0.,glowOf(${SEEN}));` : ''}${js.glowColor ? ` vec3 glowing = max(glowColorOf(${SEEN}),vec3(0)); glowing *= glowing;` : ''}`;
/** Tilts the light's idea of a surface by how its height changes from one pixel to the next. */
const LUMPS = `vec3 lump(vec3 n, vec3 c, float e, float d){ vec3 a = dFdx(vW), b = dFdy(vW), la = dFdx(vL), lb = dFdy(vL); vec2 U = vT*vTile.xy, ua = dFdx(vT)*vTile.xy, ub = dFdy(vT)*vTile.xy; float k = vTile.z, h = bumpOf(vL,vW,U,n,c,e,d,k);
 vec3 q = cross(b,n), s = cross(n,a); float D = dot(a,q); return normalize((abs(D)+1e-12)*n-(D<0. ? -1. : 1.)*((bumpOf(vL+la,vW+a,U+ua,n,c,e,d,k)-h)*q+(bumpOf(vL+lb,vW+b,U+ub,n,c,e,d,k)-h)*s)); }`;
export const meshFs = (p, mirror = false) => `${HEAD}
in vec3 vW, vN; in vec2 vT; centroid in vec2 vS; in vec4 vC; flat in vec4 vUv, vMat; flat in vec3 vTile; ${p ? 'in vec3 vL; ' : ''}layout(location=0) out vec4 o;
uniform sampler2D uTex, uNormal, uSurface, uGlowMap; uniform bool uHasTex, uHasNormal, uHasSurface, uHasGlowMap, uHasGlowColor, uLit, uSoft, uBlend, uOrtho, uHasSun, uHdr; uniform vec3 uGlowColor;
uniform sampler2DArrayShadow uShadow, uSpots; uniform mat4 uSunVP[3], uSpotVP[${MAX_SPOT_SHADOWS}]; uniform float uSunTexel[3], uSpotTexel[${MAX_SPOT_SHADOWS}]; uniform int uSunMaps;
uniform vec4 uFog; uniform vec2 uFogR; uniform vec3 uEye, uFwd, uSunDir, uSunCol, uSkyT, uSkyB; uniform float uAmb;
uniform highp sampler3D uBounce; uniform vec4 uGrid; uniform vec3 uCells;
uniform int uN; uniform vec4 uLp[${MAX_LIGHTS}], uLd[${MAX_LIGHTS}], uLc[${MAX_LIGHTS}];
${TONE}
vec3 dif, F0, E, N; float A, NV;
vec3 add(vec3 L, vec3 c){ float n = dot(N,L); if(n<=0.) return vec3(0); vec3 h = normalize(L+E); float nh = max(0.,dot(N,h)), eh = max(0.,dot(E,h)), a2 = A*A, d = nh*nh*(a2-1.)+1.;
 vec3 F = F0+(1.-F0)*pow(1.-eh,5.); float s = min(40., a2/(d*d)*.5/(mix(2.*n*NV,n+NV,A)+1e-4)); return c*n*(dif+F*s); }
float shade9(sampler2DArrayShadow s, vec3 p, float layer, float e){ float k = 0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) k += texture(s, vec4(p.xy+vec2(x,y)*e, layer, p.z)); return k/9.; }
float sunShade(vec3 G, float n){ for(int i=0;i<uSunMaps;i++){ vec3 p = (uSunVP[i]*vec4(vW+G*uSunTexel[i]*(1.2+1.5*(1.-n)),1.)).xyz*.5+.5; if(all(greaterThan(p.xy,vec2(.004)))&&all(lessThan(p.xy,vec2(.996)))) return shade9(uShadow, vec3(p.xy,p.z-.0002), float(i), 1./2048.); } return 1.; }
float spotShade(vec3 G, float n, int i, float D){ vec4 q = uSpotVP[i]*vec4(vW+G*uSpotTexel[i]*D*(1.2+1.5*(1.-n)),1.); vec3 p = q.xyz/q.w*.5+.5; return q.w<=0. ? 1. : shade9(uSpots, vec3(p.xy,p.z-.0001), float(i), 1./1024.); }
vec3 env(vec3 R, float r){ float w = .05+r*.6; vec3 B = uSkyB*uSkyB, T = uSkyT*uSkyT; return mix(B*.35, mix(B,T,sqrt(max(R.y,0.))), smoothstep(-w,w,R.y)); }
${mirror ? TRACE : ''}${p?.gl || ''}
${p?.js.bump ? LUMPS : ''}
vec4 received(vec3 G){ vec3 q = (vW-uGrid.xyz)/uGrid.w+G*${AWAY.toFixed(3)}, e = clamp(min(q,uCells-q)/${FADE.toFixed(1)},0.,1.), t = vec3(q.xy,clamp(q.z,.5,uCells.z-.5))/vec3(uCells.xy,uCells.z*${BLOCKS.toFixed(1)}), up = vec3(0,0,${(1 / BLOCKS).toFixed(4)});
 vec4 a = texture(uBounce,t); float s = 1./max(a.w,${LENT.toFixed(3)}); vec3 X = texture(uBounce,t+up).rgb*s, Y = texture(uBounce,t+up*2.).rgb*s, Z = texture(uBounce,t+up*3.).rgb*s, A = max(vec3(1e-6),a.rgb*s), l = sqrt(X*X+Y*Y+Z*Z)+1e-9, r = min(vec3(1),l/A), k = .5+.5*(X*N.x+Y*N.y+Z*N.z)/l, v = (1.-r)/(1.+r);
 return vec4(A*(v+(1.-v)*(2.+2.*r)*pow(max(k,vec3(0)),1.+2.*r)), e.x*e.y*e.z*${(1 - LEFT).toFixed(3)}); }
vec3 bump(vec3 n, vec2 t){ vec3 a = dFdx(vW), b = dFdy(vW), x = cross(b,n), y = cross(n,a); vec2 u = dFdx(vT), w = dFdy(vT); vec3 X = x*u.x+y*w.x, Y = x*u.y+y*w.y; float k = inversesqrt(max(max(dot(X,X),dot(Y,Y)),1e-20)); vec3 m = texture(uNormal,vec2(t.x,1.-t.y)).xyz*2.-1.; return normalize(X*k*m.x+Y*k*m.y+n*m.z); }
void main(){ vec3 c = vC.rgb; float a = vC.a; vec2 t = vT*vTile.xy+vUv.xy;
 if(uHasTex){ vec2 k = vec2(vUv.z-vUv.x, -1.), gx = dFdx(t)*k, gy = dFdy(t)*k, s = vS*vTile.xy, w = s-floor(min(s, vTile.xy-1e-5)); // vS stays inside the triangle at its edges, so a sprite never shows its far side
  vec4 x = textureGrad(uTex, vec2(mix(vUv.x,vUv.z,w.x), 1.-w.y-vUv.y), gx, gy); if(x.a<.5 && !uBlend) discard; a *= x.a; c *= x.rgb*x.rgb; }
 if(uSoft){ float k = 1.-length(vT-.5)*2.; if(k<=0.) discard; a *= min(1.,k*2.5); }
 float shy = 0., me = vMat.x, r = vMat.y, shines = vMat.z;
${p ? paintIt(p.js) : ''}
 if(uLit){ vec3 G = normalize(vN); if(!gl_FrontFacing) G = -G; N = uHasNormal ? bump(G,t) : G;${p?.js.bump ? ' N = lump(N,p_c,edge,away);' : ''} vec3 d = uEye-vW; float dist = length(d); E = uOrtho ? -uFwd : d/dist; NV = max(1e-3,dot(N,E));
  float up = N.y*.5+.5; if(uHasSurface){ vec3 s = texture(uSurface,vec2(t.x,1.-t.y)).rgb; r *= s.g; me *= s.b; } r = max(.08,r); A = r*r;
  F0 = mix(vec3(.04), c, me); dif = c*(1.-me);
  vec4 q = r*vec4(-1,-.0275,-.572,.022)+vec4(1,.0425,1.04,-.04); float z = min(q.x*q.x, exp2(-9.28*NV))*q.x+q.y; vec2 ab = vec2(-1.04,1.04)*z+q.zw;
  vec3 all = (uSkyB*.55*(1.-up)+uSkyT*up+.35)*uAmb; float clear = 1.;
  if(uGrid.w>0.){ vec4 R = received(G); if(R.w>0.){ clear = 1.-R.w+R.w*min(1.,(R.r+R.g+R.b)/(all.r+all.g+all.b+1e-6)); all = mix(all,R.rgb,R.w); } }
  vec3 back = env(reflect(-E,N),r)*min(1.,uAmb*2.)*clear, part = F0*ab.x+ab.y, amb = dif*all + back*part, sum = amb;
${mirror ? '  o = vec4(shown(G,reflect(-E,N),back,r,dist)*part*a,1.); return;' : ''}
  if(uHasSun){ float n = -dot(N,uSunDir), g = -dot(G,uSunDir); if(n>0. && g>0.) sum += add(-uSunDir, uSunCol*sunShade(G,g)); }
  for(int i=0;i<uN;i++){ vec3 l = uLp[i].xyz-vW; float D = length(l); if(D>uLp[i].w) continue; l /= D; float k = pow(1.-D/uLp[i].w,2.)/(1.+D*D*.08); if(uLd[i].w>-1.){ float co = -dot(l,uLd[i].xyz); if(co<uLd[i].w) continue; k *= min(1.,(co-uLd[i].w)/(1.-uLd[i].w)*4.); }
   int m = int(uLc[i].w); if(m>=0){ float g = dot(G,l); if(g<=0.) continue; k *= spotShade(G,g,m,D); } sum += add(l, uLc[i].rgb*k); }
  vec3 shine = ${p?.js.glowColor ? 'glowing' : '(uHasGlowColor ? uGlowColor : c)'}*shines; if(uHasGlowMap){ vec3 x = texture(uGlowMap,vec2(t.x,1.-t.y)).rgb; shine = ${p?.js.glowColor ? 'glowing' : '(uHasGlowColor ? uGlowColor : vec3(1))'}*x*x*shines; }
  c = sum+shine; shy = max(amb.r,max(amb.g,amb.b))/max(1e-4,max(c.r,max(c.g,c.b)));
  if(uFog.w>0.){ float k = clamp((dist-uFogR.x)/(uFogR.y-uFogR.x),0.,1.); c = mix(c, uFog.rgb, k); shy *= 1.-k; } }
 else c *= max(1.,shines);
 if(uHdr) o = vec4(min(c,vec3(200)), uBlend ? a : shy); else o = vec4(sqrt(finish(c)), a); }`;
export const depthVs = (p) => `${HEAD}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aT; layout(location=4) in mat4 iM; layout(location=10) in vec4 iMat; layout(location=11) in vec3 iTile;
${SKIN}
uniform mat4 uVP; ${p?.gl || ''}
void main(){ mat4 S = skin(); vec4 w = iM*S*vec4(aP,1.);${p ? ` mat3 m = mat3(iM); vec3 s = vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));${shift('m*(mat3(S)*aN/max(s,1e-12))')}` : ''} gl_Position = uVP*w; }`;
export const DEPTH_FS = `#version 300 es
precision mediump float; void main(){}`;
export const FULL_VS = `#version 300 es
out highp vec2 uv; void main(){ uv = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(uv*2.-1.,1.,1.); }`;
export const SKY_FS = `${HEAD}
in vec2 uv; out vec4 o; uniform vec3 uT, uB, uRight, uUp, uAhead, uSunDir, uSunCol, uCloud; uniform vec4 uFog, uSky; uniform bool uFlat, uHdr; uniform float uDrift;
${TONE}
float cell(int x, int y){ uint h = uint(x)*374761393u+uint(y)*668265263u; h = (h^(h>>13u))*1274126177u; return float(h^(h>>16u))/4294967296.; }
float noise(vec2 p){ vec2 i = floor(p), f = p-i; f = f*f*(3.-2.*f); int x = int(i.x), y = int(i.y); return mix(mix(cell(x,y),cell(x+1,y),f.x), mix(cell(x,y+1),cell(x+1,y+1),f.x), f.y); }
void main(){ vec3 c;
 if(uFlat) c = mix(uT,uB,min(1.,(1.-uv.y)*1.15));
 else { vec2 n = uv*2.-1.; vec3 d = normalize(uAhead+uRight*n.x+uUp*n.y); float y = d.y;
  c = mix(uB,uT,sqrt(max(y,0.)))*(1.-.45*smoothstep(0.,.3,-y));
  if(uSky.z>0. && y>0.){ vec2 p = d.xz/(1.+y)*60.; ivec2 i = ivec2(floor(p)); if(cell(i.x,i.y)<uSky.z*.25){ float s = length(p-vec2(i)-.2-.6*vec2(cell(i.x+71,i.y),cell(i.x,i.y+37))); c += (1.-smoothstep(.03,.1,s))*cell(i.x+13,i.y+5)*smoothstep(0.,.2,y); } }
  if(uSky.x>0.){ float s = -dot(d,uSunDir); if(s>0.) c += uSunCol*min(12.,smoothstep(.9994,.9997,s)*12.+pow(s,400.)*.6+pow(s,16.)*.1)*smoothstep(-.05,.02,y); }
  if(uSky.y>0. && y>.01){ vec2 p = d.xz/(y+.12)*1.4+vec2(uDrift,0.); float s = 0., a = .5; for(int k=0;k<4;k++){ s += a*noise(p); p = p*2.03+vec2(17,31); a *= .5; } float q = smoothstep(.75-uSky.y*.55,1.05-uSky.y*.55,s)*smoothstep(.01,.25,y); c += (uCloud*(1.-.35*q*q)-c)*q*.9; }
  if(uFog.w>0.) c = mix(uFog.rgb,c,smoothstep(0.,.22,y)); }
 o = vec4(uHdr ? c : sqrt(finish(c)), 0.); }`;
/** Shrink by half. The first step keeps only what is brighter than white. */
export const DOWN_FS = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform bool uBright;
vec3 tap(vec2 d){ vec3 c = texture(uTex,uv+d*uPx).rgb; if(uBright){ float p = max(c.r,max(c.g,c.b)); c *= max(0.,p-1.)/max(p,1e-4); c /= 1.+max(c.r,max(c.g,c.b))*.05; } return c; }
void main(){ o = vec4((tap(vec2(-.5,-.5))+tap(vec2(.5,-.5))+tap(vec2(-.5,.5))+tap(vec2(.5,.5)))*.25,1.); }`;
export const UP_FS = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main(){ vec3 c = texture(uTex,uv).rgb*4.; for(int i=0;i<4;i++){ vec2 d = vec2(i<2 ? -1. : 1., i%2==0 ? -1. : 1.); c += texture(uTex,uv+d*uPx).rgb; c += texture(uTex,uv+(i<2 ? vec2(d.y,0) : vec2(0,d.y))*uPx).rgb*2.; } o = vec4(c/16.,1.); }`;
const PLACE = `uniform vec4 uProj; uniform bool uOrtho;
float far(float d){ float z = d*2.-1.; return uOrtho ? (uProj.w-z)/uProj.z : uProj.w/(z+uProj.z); }
vec3 place(vec2 u, float z){ vec2 n = u*2.-1.; return vec3(n/uProj.xy*(uOrtho ? 1. : z), -z); }`;
/** How much of the light from all around each point is blocked by what is close to it. */
export const AO_FS = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uDepth; uniform vec2 uSize; uniform float uReach;
${PLACE}
void main(){ float d = texture(uDepth,uv).r; if(d>=1.){ o = vec4(1,1e4,0,1); return; } float z = far(d), deep = uOrtho ? 0. : z; vec3 P = place(uv,z); vec2 e = 1./uSize;
 vec3 a = place(uv+vec2(e.x,0),far(texture(uDepth,uv+vec2(e.x,0)).r))-P, a2 = P-place(uv-vec2(e.x,0),far(texture(uDepth,uv-vec2(e.x,0)).r)), b = place(uv+vec2(0,e.y),far(texture(uDepth,uv+vec2(0,e.y)).r))-P, b2 = P-place(uv-vec2(0,e.y),far(texture(uDepth,uv-vec2(0,e.y)).r));
 vec3 N = normalize(cross(abs(a.z)<abs(a2.z)?a:a2, abs(b.z)<abs(b2.z)?b:b2)); float R = uReach, px = min(.12, R*uProj.y*.5/(uOrtho ? 1. : z)), spin = 6.2831853*fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))), sum = 0.;
 for(int i=0;i<12;i++){ float k = (float(i)+.5)/12., t = spin+float(i)*2.3999632; vec2 q = uv+vec2(cos(t)*uSize.y/uSize.x,sin(t))*px*sqrt(k); vec3 v = place(q,far(texture(uDepth,q).r))-P; float vv = dot(v,v), f = max(0.,1.-vv/(R*R)); sum += f*f*max(0.,dot(v,N)-.02-deep*.0015)/(sqrt(vv)+.01); }
 o = vec4(1.-min(.95,sum/12.*2.6)*(1.-smoothstep(50.,90.,deep)), z, 0, 1); }`;
export const BLUR_FS = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx;
void main(){ vec2 c = texture(uTex,uv).rg; float s = 0., w = 0.; for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){ vec2 t = texture(uTex,uv+(vec2(x,y)+.5)*uPx).rg; float k = max(0.,1.-abs(t.g-c.g)/(abs(c.g)*.04+.05))+1e-3; s += t.r*k; w += k; } o = vec4(s/w,c.g,0,1); }`;
export const FINAL_FS = `${HEAD}
in vec2 uv; out vec4 o; uniform sampler2D uTex, uBloomTex, uAoTex, uMirrorTex; uniform bool uMirrors; uniform bool uHdr; uniform float uBloom, uAo, uVignette;
${TONE}
void main(){ vec4 x = texture(uTex,uv); vec3 c = x.rgb;
 if(uHdr){ if(uAo>0.) c *= max(0.,1.-(1.-texture(uAoTex,uv).r)*clamp(x.a,0.,1.)*uAo); if(uMirrors) c = max(vec3(0),c+texture(uMirrorTex,uv).rgb); if(uBloom>0.) c += texture(uBloomTex,uv).rgb*uBloom; c = sqrt(finish(c)); }
 vec2 d = uv-.5; c *= 1.-uVignette*smoothstep(.15,.75,dot(d,d)*2.); o = vec4(c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255., 1.); }`;
