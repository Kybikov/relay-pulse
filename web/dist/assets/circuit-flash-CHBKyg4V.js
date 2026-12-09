import{j as Ee,c as Uo}from"./index-DAtGweJk.js";import{a as j}from"./icons-D3F2ILyI.js";import{W as Ho,L as $o,a as Vo,N as ro,R as xn,U as Mn,D as co,S as io,V as it,G as uo,b as Ot,B as jo,F as Ko,M as Zo,c as Jo,C as Qo,d as fo,e as zo,f as ta}from"./three-Bnulxefs.js";import"./react-BZA4qlWi.js";const re=["#96E4CB","#88E7EA"],se=[.62,.44],bt=8192,ea=640,na=64,oa=46,gn=230,yn=.045,ho=Math.exp(-3.2),bn=2.4,aa=9e6,bo=Math.PI*2/16777216,po='ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',vo=`
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,sa=`
uint scramble(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

float slopeDot(uvec2 c, uint seed, vec2 d) {
  uint h = scramble(c.x * 0x9e3779b1u ^ scramble(c.y ^ seed));
  float a = float(h >> 8u) * ${bo.toExponential(10)};
  return cos(a) * d.x + sin(a) * d.y;
}

float wave(vec2 p, uint seed) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  uvec2 c = uvec2(ivec2(i) + 32768);
  float a = slopeDot(c, seed, f);
  float b = slopeDot(c + uvec2(1u, 0u), seed, f - vec2(1.0, 0.0));
  float d = slopeDot(c + uvec2(0u, 1u), seed, f - vec2(0.0, 1.0));
  float e = slopeDot(c + uvec2(1u, 1u), seed, f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y) * 1.41421356;
}

float terrain(vec2 q, float t, uint seed) {
  vec2 bend = vec2(wave(q * 0.6 + vec2(t * 0.031, 4.7), seed), wave(q * 0.6 + vec2(9.2, -t * 0.027), seed));
  q += 0.7 * bend;
  return 0.6 * wave(q + vec2(t * 0.045, -t * 0.018), seed) + 0.28 * wave(q * 2.07 + vec2(13.1 - t * 0.07, t * 0.05), seed) + 0.12 * wave(q * 4.23 + vec2(t * 0.11, 27.3 + t * 0.09), seed);
}

float speck(uvec2 cell, uint lane) {
  return float(scramble(cell.x * 0x85ebca6bu ^ scramble(cell.y * 0xc2b2ae35u ^ lane)) >> 8u) / 16777216.0;
}
`,la=`
uniform vec2 uOriginCss;
uniform vec2 uPitchCss;
uniform float uFreq;
uniform float uTime;
uniform float uThreshold;
uniform float uSeed;

out vec4 fragColor;
${sa}
void main() {
  uvec2 cell = uvec2(gl_FragCoord.xy);
  uint seed = uint(uSeed);
  vec2 q = (uOriginCss + (vec2(cell) + 0.5) * uPitchCss) * uFreq;
  float f = terrain(q, uTime, seed);
  float fine = wave(q * 5.3 + vec2(31.7, -uTime * 0.05), seed) * 0.5 + 0.5;
  float density = smoothstep(uThreshold - 0.08, uThreshold + 0.14, f) * (0.8 + 0.2 * fine) * 1.12;
  float pick = speck(cell, seed + 101u);
  float presence = smoothstep(pick - 0.06, pick + 0.06, density);
  float heat = smoothstep(uThreshold, uThreshold + 0.35, f);
  float bright = (0.45 + 0.55 * heat) * (0.55 + 0.8 * speck(cell, seed + 202u)) * (0.76 + 0.48 * fine);
  fragColor = vec4(presence, clamp(bright / 1.8, 0.0, 1.0), heat, 1.0);
}
`,ra=`
uniform vec2 uSize;
uniform vec2 uPitch;
uniform vec2 uOrigin;
uniform ivec2 uCells;
uniform ivec2 uGridStep;
uniform ivec2 uGridShift;
uniform sampler2D uField;
uniform sampler2D uSpark;
uniform vec3 uBase;
uniform vec3 uTint;
uniform vec3 uSparkA;
uniform vec3 uSparkB;
uniform vec3 uHot;
uniform vec3 uLine;
uniform float uLevel;
uniform vec2 uCellExtent;
uniform vec2 uBarExtent;
uniform float uBarWiden;
uniform int uShape;
uniform float uGlow;
uniform float uInk;
uniform float uGridAlpha;
uniform vec3 uScan;
uniform float uScanBand;
uniform float uGrain;
uniform float uTick;

out vec4 fragColor;

const mat3 LAB_TO_CONE = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.291485548);
const mat3 CONE_TO_RGB = mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.707614701);

vec3 toLight(vec3 lab) {
  vec3 cone = LAB_TO_CONE * lab;
  return CONE_TO_RGB * (cone * cone * cone);
}

vec3 toDisplay(vec3 v) {
  return mix(v * 12.92, 1.055 * pow(max(v, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float diamond(vec2 p, vec2 extent) {
  vec2 e = max(extent, vec2(0.001));
  vec2 q = abs(p) / e;
  return (q.x + q.y - 1.0) / length(1.0 / e);
}

float box(vec2 p, vec2 extent, float radius) {
  vec2 q = abs(p) - extent + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float rest(vec2 p, vec2 extent) {
  if (uShape == 2) return length(p) - extent.x;
  if (uShape == 3) {
    float bevel = 0.24 * min(extent.x, extent.y);
    return diamond(p, extent - bevel) - bevel;
  }
  return box(p, extent, 0.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 rel = p - uOrigin;
  vec2 slot = floor(rel / uPitch);
  ivec2 cell = clamp(ivec2(slot), ivec2(0), uCells - 1);
  vec2 centre = uOrigin + (slot + 0.5) * uPitch;
  vec2 local = p - centre;
  vec4 field = texelFetch(uField, cell, 0);
  vec4 spark = texelFetch(uSpark, cell, 0);

  float shown = 1.0;
  float front = 0.0;
  if (uScan.z < 100000.0) {
    float d = distance(centre, uScan.xy);
    shown = smoothstep(uScan.z, uScan.z - uScanBand, d);
    float x = (d - uScan.z + uScanBand * 0.6) / (uScanBand * 0.45);
    front = exp(-x * x);
  }
  float presence = field.r * shown;
  float bright = field.g * 1.8;
  float level = spark.r;
  float hue = clamp(spark.g / max(level, 0.004), 0.0, 1.0);
  float hot = clamp(spark.b / max(level, 0.004), 0.0, 1.0);
  float boot = front * presence * 0.42;
  float booting = step(level, boot);
  level = max(level, boot);
  hue *= 1.0 - booting;
  hot *= 1.0 - booting;

  ivec2 lane = (ivec2(slot) + uGridStep - uGridShift) % uGridStep;
  float edgeX = float(lane.x == 0) * step(local.x, 1.0 - 0.5 * uPitch.x);
  float edgeY = float(lane.y == 0) * step(local.y, 1.0 - 0.5 * uPitch.y);
  vec3 lab = mix(uBase, uLine, uGridAlpha * max(edgeX, edgeY) * shown);

  float grow = mix(0.4, 1.0, smoothstep(0.0, 1.0, presence));
  float morph = smoothstep(0.05, 0.2, level);
  float dist = mix(rest(local, uCellExtent * grow), box(local, vec2(uBarExtent.x + uBarWiden * hot, uBarExtent.y), 0.0), morph);
  float cover = clamp(0.5 - dist, 0.0, 1.0) * max(step(0.002, presence), morph);

  vec3 still = mix(uBase, uTint, clamp(uLevel * presence * bright, 0.0, 1.0));
  vec3 sparkColor = mix(mix(uSparkA, uSparkB, hue), uHot, hot * smoothstep(0.5, 1.0, level));
  lab = mix(lab, mix(still, sparkColor, smoothstep(0.0, 0.8, level)), cover);

  vec2 texel = 1.0 / vec2(uCells);
  vec4 halo = texture(uSpark, rel / uPitch * texel);
  float glow = halo.r * halo.r * uGlow * (1.0 - 0.7 * cover);
  vec3 glowColor = mix(uSparkA, uSparkB, clamp(halo.g / max(halo.r, 0.004), 0.0, 1.0));
  lab = mix(lab, glowColor, glow * 0.16 * uInk);

  vec3 light = max(toLight(lab), 0.0) + max(toLight(glowColor), 0.0) * glow * 0.2 * (1.0 - uInk);
  light /= max(max(light.r, max(light.g, light.b)), 1.0);
  vec3 color = toDisplay(light);
  float mask = clamp(distance(lab, uBase) * 6.0 + glow * 4.0, 0.0, 1.0);
  color += (hash12(gl_FragCoord.xy + fract(uTick * 13.0) * 911.0) - 0.5) * uGrain * 0.1 * mask;
  color += (hash12(gl_FragCoord.xy * 1.7 + 3.1) - 0.5) / 255.0 * mask;
  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`,x=(r,l,c)=>Math.min(c,Math.max(l,r)),G=(r,l)=>typeof r=="number"&&Number.isFinite(r)?r:l,Be=(r,l,c)=>{const d=x((c-r)/(l-r),0,1);return d*d*(3-2*d)},mo=r=>{const l=x(r,0,1);return l*l*l*(l*(l*6-15)+10)},wt=(r,l,c,d,i)=>{const M=r-c,T=l+d*M,B=Math.exp(-d*i);return[c+(M+T*i)*B,(l-d*T*i)*B]},ca=r=>{const l=window.matchMedia("(prefers-reduced-motion: reduce)");return l.addEventListener("change",r),()=>l.removeEventListener("change",r)},ia=()=>typeof window<"u"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,wo=r=>{let l=Math.floor(r*2654435761)>>>0||1;return()=>(l^=l<<13,l^=l>>>17,l^=l<<5,(l>>>0)%1e5/1e5)},Oe=r=>{let l=r>>>0;return l=(l^l>>>16)>>>0,l=Math.imul(l,2146121005)>>>0,l=(l^l>>>15)>>>0,l=Math.imul(l,2221713035)>>>0,(l^l>>>16)>>>0},Le=(r,l,c,d,i)=>{const M=(Oe(Math.imul(r,2654435761)^Oe(l^c))>>>8)*bo;return Math.cos(M)*d+Math.sin(M)*i},Nt=(r,l,c)=>{const d=Math.floor(r),i=Math.floor(l),M=r-d,T=l-i,B=M*M*M*(M*(M*6-15)+10),Y=T*T*T*(T*(T*6-15)+10),Q=d+32768>>>0,Mt=i+32768>>>0,Gt=Le(Q,Mt,c,M,T),Ut=Le(Q+1,Mt,c,M-1,T),It=Le(Q,Mt+1,c,M,T-1),Ht=Le(Q+1,Mt+1,c,M-1,T-1),Pt=Gt+(Ut-Gt)*B;return(Pt+(It+(Ht-It)*B-Pt)*Y)*1.41421356},ko=(r,l,c,d)=>{const i=r+.7*Nt(r*.6+c*.031,l*.6+4.7,d),M=l+.7*Nt(r*.6+9.2,l*.6-c*.027,d);return .6*Nt(i+c*.045,M-c*.018,d)+.28*Nt(i*2.07+13.1-c*.07,M*2.07+c*.05,d)+.12*Nt(i*4.23+c*.11,M*4.23+27.3+c*.09,d)},ua=(r,l,c)=>(Oe(Math.imul(r,2246822507)^Oe(Math.imul(l,3266489909)^c))>>>8)/16777216;let wn=null;const fa=()=>{if(wn)return wn;const r=wo(7),l=4e3,c=new Float32Array(l);for(let i=0;i<l;i+=1)c[i]=ko(r()*300+40,r()*300+40,r()*200,0);c.sort();const d=new Float32Array(101);for(let i=0;i<=100;i+=1)d[i]=c[Math.min(l-1,Math.round(i/100*(l-1)))];return wn=d,d},ha=r=>{const l=fa(),c=x(1-r,0,1)*100,d=Math.min(99,Math.floor(c));return l[d]+(l[d+1]-l[d])*(c-d)},kn=r=>r<=.04045?r/12.92:((r+.055)/1.055)**2.4,da=r=>r<=.0031308?12.92*r:1.055*r**(1/2.4)-.055,Sn=(r,l)=>{const c=new zo(l);try{c.set(r)}catch{c.set(l)}const d=c.getRGB({r:0,g:0,b:0},ta),i=kn(d.r),M=kn(d.g),T=kn(d.b),B=Math.cbrt(.4122214708*i+.5363325363*M+.0514459929*T),Y=Math.cbrt(.2119034982*i+.6806995451*M+.1073969566*T),Q=Math.cbrt(.0883024619*i+.2817188376*M+.6299787005*T);return[.2104542553*B+.793617785*Y-.0040720468*Q,1.9779984951*B-2.428592205*Y+.4505937099*Q,.0259040371*B+.7827717662*Y-.808675766*Q]},So=([r,l,c])=>{const d=(r+.3963377774*l+.2158037573*c)**3,i=(r-.1055613458*l-.0638541728*c)**3,M=(r-.0894841775*l-1.291485548*c)**3;return[4.0767416621*d-3.3077115913*i+.2309699292*M,-1.2684380046*d+2.6097574011*i-.3413193965*M,-.0041960863*d-.7034186147*i+1.707614701*M]},xo=r=>{const[l,c,d]=So(r);return Math.min(l,c,d)>-5e-4&&Math.max(l,c,d)<1.0005},Mo=([r,l,c])=>({L:r,C:Math.hypot(l,c),h:Math.atan2(c,l)*180/Math.PI}),Fe=(r,l,c)=>[r,l*Math.cos(c*Math.PI/180),l*Math.sin(c*Math.PI/180)],H=(r,l,c)=>{const d=x(r,0,1);let i=0,M=Math.max(0,l);if(xo(Fe(d,M,c)))return Fe(d,M,c);for(let T=0;T<20;T+=1){const B=(i+M)/2;xo(Fe(d,B,c))?i=B:M=B}return Fe(d,i,c)},kt=(r,l,c)=>[r[0]+(l[0]-r[0])*c,r[1]+(l[1]-r[1])*c,r[2]+(l[2]-r[2])*c],le=r=>So(r).map(l=>Math.round(x(da(x(l,0,1)),0,1)*255)),pa=(r,l,c)=>{const d=Sn(c,"#0A0A0A"),i=Mo(Sn(r,re[0])),M=Mo(Sn(l,re[1])),T=Be(.5,.72,d[0]),B={tint:H(i.L,i.C,i.h),sparkA:H(Math.max(i.L,.8),i.C,i.h),sparkB:H(Math.max(M.L,.78),M.C,M.h),hot:H(.97,Math.min(i.C,.12)*.3,i.h),line:H(.9,.012,i.h),mark:H(.86,Math.min(i.C,.1)*.55,i.h),aim:H(Math.max(i.L,.82),i.C,i.h),focus:H(Math.max(M.L,.84),M.C,M.h)},Y={tint:H(Math.min(i.L,.56),i.C*1.05,i.h),sparkA:H(x(i.L,.46,.6),i.C*1.25,i.h),sparkB:H(x(M.L,.44,.58),M.C*1.25,M.h),hot:H(.32,i.C*.85,i.h),line:H(.26,.012,i.h),mark:H(.36,Math.min(i.C,.1)*.7,i.h),aim:H(.48,i.C*1.2,i.h),focus:H(.5,M.C*1.2,M.h)};return{base:d,ink:T,tint:kt(B.tint,Y.tint,T),sparkA:kt(B.sparkA,Y.sparkA,T),sparkB:kt(B.sparkB,Y.sparkB,T),hot:kt(B.hot,Y.hot,T),line:kt(B.line,Y.line,T),mark:kt(B.mark,Y.mark,T),aim:kt(B.aim,Y.aim,T),focus:kt(B.focus,Y.focus,T)}},Dt=(r,l)=>{const c=l%2,d=Math.round((r-c)/2)*2+c;return Math.max(c||2,d)},go=r=>String(Math.max(0,Math.round(r))).padStart(3,"0"),va=()=>({mode:0,wait:0,x:0,y:0,vx:0,vy:0,life:0,check:0,alpha:0,scale:1,spin:0,focus:0,focusGoal:0,focusUntil:0,glint:0,filled:!1,group:-1,labelled:!1,labelAt:0,labelOut:-1,corner:0}),yo=()=>({l:0,t:0,r:0,b:0,vl:0,vt:0,vr:0,vb:0,alpha:0}),ma=j.forwardRef(function({colors:l=re,backgroundColor:c="#0A0A0A",cellSize:d=9,cellAspect:i=1.33,shape:M="rect",coverage:T=.66,scale:B=1,drift:Y=1,brightness:Q=1,twinkle:Mt=1,signals:Gt=1,traceLength:Ut=7,points:It=24,labels:Ht=6,rays:Pt=1,target:ce=se,focus:Ge=1,regions:Ie=!0,status:Pe=!0,grid:Xe=1,glow:qe=1,grain:Ye=0,speed:We=1,seed:_e=0,interactive:De=!0,intro:Cn=!0,paused:Ne=!1,className:Co,style:Ao,children:An},To){const Tn=j.useRef(null),Rn=j.useRef(null),En=j.useRef(null),Ue=j.useRef(()=>{}),He=j.useRef(()=>{}),$e=j.useRef(()=>{}),Ln=j.useRef(!1),gt=j.useSyncExternalStore(ca,ia,()=>!1),Ve=Array.isArray(l)&&typeof l[0]=="string"?l[0]:re[0],je=Array.isArray(l)&&typeof l[1]=="string"?l[1]:re[1],Ke=Array.isArray(ce)?G(ce[0],se[0]):se[0],Ze=Array.isArray(ce)?G(ce[1],se[1]):se[1],D=j.useRef({first:Ve,second:je,backgroundColor:c,cellSize:d,cellAspect:i,shape:M,coverage:T,scale:B,drift:Y,brightness:Q,twinkle:Mt,signals:Gt,traceLength:Ut,points:It,labels:Ht,rays:Pt,targetX:Ke,targetY:Ze,focus:Ge,regions:Ie,status:Pe,grid:Xe,glow:qe,grain:Ye,speed:We,seed:_e,interactive:De,paused:Ne});return j.useEffect(()=>{D.current={first:Ve,second:je,backgroundColor:c,cellSize:d,cellAspect:i,shape:M,coverage:T,scale:B,drift:Y,brightness:Q,twinkle:Mt,signals:Gt,traceLength:Ut,points:It,labels:Ht,rays:Pt,targetX:Ke,targetY:Ze,focus:Ge,regions:Ie,status:Pe,grid:Xe,glow:qe,grain:Ye,speed:We,seed:_e,interactive:De,paused:Ne}}),j.useImperativeHandle(To,()=>({replay:()=>Ue.current(),flash:(at,ie)=>He.current(at,ie)}),[]),j.useEffect(()=>{const at=Tn.current,ie=Rn.current,Xt=En.current;if(!at||!ie||!Xt)return;const k=Xt.getContext("2d");if(!k)return;const tt=at.ownerDocument,ue=tt.defaultView??window;let ut;try{ut=new Ho({canvas:ie,antialias:!1,alpha:!1,depth:!1,stencil:!1,powerPreference:"high-performance"})}catch{return}ut.outputColorSpace=$o,ut.setPixelRatio(1);const $t=new Vo(1,1,{type:Mn,format:xn,minFilter:ro,magFilter:ro,generateMipmaps:!1,depthBuffer:!1,stencilBuffer:!1});let et=new Uint8Array(4),nt=new co(et,1,1,xn,Mn);const St={uOriginCss:{value:new it},uPitchCss:{value:new it(9,12)},uFreq:{value:1/gn},uTime:{value:0},uThreshold:{value:0},uSeed:{value:0}},E={uSize:{value:new it(1,1)},uPitch:{value:new it(18,24)},uOrigin:{value:new it},uCells:{value:new it(1,1)},uGridStep:{value:new it(10,8)},uGridShift:{value:new it},uField:{value:$t.texture},uSpark:{value:nt},uBase:{value:new Ot},uTint:{value:new Ot},uSparkA:{value:new Ot},uSparkB:{value:new Ot},uHot:{value:new Ot},uLine:{value:new Ot},uLevel:{value:.3},uCellExtent:{value:new it(6,9)},uBarExtent:{value:new it(3,9)},uBarWiden:{value:2},uShape:{value:0},uGlow:{value:1},uInk:{value:0},uGridAlpha:{value:.06},uScan:{value:new Ot(0,0,1e6)},uScanBand:{value:60},uGrain:{value:0},uTick:{value:0}},Fn=new io({glslVersion:uo,vertexShader:vo,fragmentShader:la,uniforms:St,depthTest:!1,depthWrite:!1}),Je=new io({glslVersion:uo,vertexShader:vo,fragmentShader:ra,uniforms:E,depthTest:!1,depthWrite:!1}),Qe=new jo;Qe.setAttribute("position",new Ko([-1,-1,0,3,-1,0,-1,3,0],3));const fe=new Zo(Qe,Je);fe.frustumCulled=!1;const ze=new Jo;ze.add(fe);const Bn=new Qo,v=wo(G(D.current.seed,0)+3.7),Ct=[];let I=[];const ft=[yo(),yo()],$={x:0,y:0,inside:!1,tapUntil:-1},o={x:0,y:0,vx:0,vy:0,gx:0,gy:0,gliding:!1,fromX:0,fromY:0,toX:0,toY:0,at:0,dur:1,dwellUntil:0,still:0,locked:!1,alpha:0,scale:1,spin:0,tagAt:0,placed:!1},he=[v()*6.28,v()*6.28,v()*6.28,v()*6.28];let O=1,P=1,y=1,V=1,K=1,q=18,N=24,F=0,st=0,ht=0,dt=0,At=0,qt=0,Tt=0,Rt=0,Et=new Int32Array(1).fill(-1);const Yt=new Int32Array(bt),de=new Float32Array(bt),Lt=new Float32Array(bt),Vt=new Float32Array(bt),pe=new Float32Array(bt),ve=new Float32Array(bt),me=new Float32Array(bt);let U=0,xe=!0,R=0,Me=v()*400,jt=0,Kt=0,tn=1.2,Wt=0,ge=1/gn,Zt=0,ye=9,On=1,Z=19,en=[10,10,10],pt=[226,230,229],Gn=[180,220,205],In=[150,228,203],Pn=[136,231,234],J=Cn&&!gt&&!Ln.current,nn=0,lt=0,rt=0,Jt=0,Xn=1,vt=1e6,mt=60,z=20,on=12,be=3,Qt=0,an=!1,zt=0,we=!0,sn=!1;const ln={value:0,heat:0},_t={r:0,b:0},qn=(t,n)=>t-Z<_t.r&&n-Z<_t.b,ke=(t,n)=>{const a=(ht+(t+.5)*q)/y*ge,e=(dt+(n+.5)*N)/y*ge,s=ko(a,e,Me,Zt),u=Nt(a*5.3+31.7,e*5.3-Me*.05,Zt)*.5+.5,g=Be(Wt-.08,Wt+.14,s)*(.8+.2*u)*1.12,p=ua(t,n,Zt+101>>>0);return ln.value=Be(p-.06,p+.06,g),ln.heat=Be(Wt,Wt+.35,s),ln},te=t=>x(Math.round((t*y-ht)/q-.5),At,qt),ee=t=>x(Math.round((t*y-dt)/N-.5),Tt,Rt),rn=t=>(ht+(t%F+.5)*q)/y,cn=t=>(dt+(Math.floor(t/F)+.5)*N)/y,Yn=(t,n)=>Math.hypot(t*y-lt,n*y-rt),Wn=t=>!J||Yn(rn(t),cn(t))<vt-mt,_n=()=>{for(let t=0;t<U;t+=1)Et[Yt[t]]=-1;U=0,et.fill(0),xe=!0,Ct.length=0},Dn=t=>{const n=R-de[t];if(n<yn)return Lt[t]+(Vt[t]-Lt[t])*mo(n/yn);const a=(n-yn)/me[t];return a>=1?-1:Vt[t]*(Math.exp(-3.2*a)-ho)/(1-ho)},Se=(t,n,a,e,s)=>{if(t<0||t>=Et.length)return;let u=Et[t];if(u<0){if(U>=bt)return;u=U,U+=1,Et[t]=u,Yt[u]=t,Lt[u]=0}else Lt[u]=Math.max(0,Dn(u));de[u]=R,Vt[u]=Math.max(n,Lt[u]),pe[u]=a,ve[u]=e,me[u]=s},Nn=t=>{for(let n=0;n<10;n+=1){const a=At+Math.floor(v()*(qt-At+1)),e=Tt+Math.floor(v()*(Rt-Tt+1)),s=e*F+a;if(!Wn(s))continue;const u=ke(a,e);if(u.value>t&&v()<.35+.65*u.heat)return s}return-1},Un=(t,n,a,e,s,u)=>{if(Ct.length>=ea||t.length===0)return;const g=[],p=[],b=[];for(let S=0;S<t.length;S+=1){const A=v()<n?1:0;g.push(A?1:u+v()*(1-u)),p.push(v()<a?1:0),b.push(A)}Ct.push({cells:t,peaks:g,hues:p,hots:b,start:R,rate:e,decay:s,head:0})},Ro=()=>{const t=Nn(.3);if(t<0)return;let n=t%F,a=Math.floor(t/F);const e=v(),s=e<.42?1:e<.84?2:3,u=v()<.18,g=v()<.5?-1:1,p=[t];for(let b=1;b<s&&(u?a+=1:n+=g,!(n<At||n>qt||a>Rt));b+=1)p.push(a*F+n);Un(p,.1,.06,140,.32+v()*.3,.5)},ne=(t,n,a,e)=>{const s=t>=0?t:Nn(.5);if(s<0)return;const u=x(Math.round(x(G(D.current.traceLength,7),1,40)*a*(.55+v()*.9)),2,64),g=n||(v()<.5?-1:1);let p=s%F,b=Math.floor(s/F),S=!0;const A=[s];for(let X=1;X<u;X+=1){if(!S&&v()<.16){const f=b+(v()<.5?-1:1);if(f<Tt||f>Rt)break;b=f,S=!0}else p+=g,S=!1;if(p<At||p>qt)break;const L=b*F+p;if(!e&&(!Wn(L)||ke(p,b).value<.15))break;A.push(L)}A.length<2&&!e||Un(A,e?.3:.15,e?.35:.12,oa*(.8+v()*.4),.75,.55)},Eo=t=>O*(t===0?.24+.05*Math.sin(R*.07+he[0]):.77+.05*Math.sin(R*.06+he[2])),Lo=t=>P*(t===0?.66+.06*Math.cos(R*.05+he[1]):.3+.06*Math.cos(R*.08+he[3])),Fo=()=>{let t=0;for(const n of I)n.labelled&&n.labelOut<0&&(t+=1);return t},Bo=t=>{const n=D.current,a=v(),e=n.regions?a<.32?0:a<.64?1:-1:-1,s=.085*Math.min(O,P),u=Math.max(Z,.03*Math.min(O,P)),g=(2.3*Z)**2;for(let p=0;p<14;p+=1){let b,S;if(e>=0){const w=v()*Math.PI*2,W=s*Math.sqrt(-2*Math.log(1-v()*.98))*.75;b=Eo(e)+Math.cos(w)*W,S=Lo(e)+Math.sin(w)*W}else b=u+v()*(O-2*u),S=u+v()*(P-2*u);if(b<u||b>O-u||S<u||S>P-u)continue;const A=te(b),X=ee(S),L=X*F+A,f=rn(L),m=cn(L);if(J){const w=Yn(f,m);if(w>vt-mt||w<vt-3.2*mt)continue}if(ke(A,X).value<.55||qn(f,m)||Math.abs(f-o.x)<4*Z&&Math.abs(m-o.y)<3*Z)continue;let h=!1;for(const w of I)if(!(w===t||w.mode!==1)&&(w.x-f)**2+(w.y-m)**2<g){h=!0;break}if(h)continue;t.mode=1,t.x=f,t.y=m,t.vx=0,t.vy=0,t.life=8+v()*12,t.check=.3,t.alpha=0,t.scale=2,t.spin=0,t.focus=0,t.focusGoal=0,t.filled=v()<.38,t.group=e;const C=Math.round(x(G(n.labels,6),0,16));return t.labelled=Fo()<C,t.labelAt=R+.16,t.labelOut=-1,Se(L,.95,0,.5,.5),!0}return!1},Oo=t=>{t.mode=2,t.focusGoal=0,t.labelled&&t.labelOut<0&&(t.labelOut=R)},Hn=(t,n)=>{t.focusGoal=1,t.focusUntil=R+n,t.glint=R},$n=(t,n,a)=>{let e=null,s=a;for(const u of I){if(u.mode!==1||u.alpha<.8)continue;const g=Math.hypot(u.x-t,u.y-n);g<s&&(s=g,e=u)}e&&Hn(e,1.6+v()*.6)},Go=t=>{const n=Z*(1+t.focus)/2-2,a=te(t.x-n),e=te(t.x+n),s=ee(t.y-n),u=ee(t.y+n);for(let g=s;g<=u;g+=1)for(let p=a;p<=e;p+=1){const b=g*F+p,S=rn(b),A=cn(b);Math.abs(S-t.x)>n||Math.abs(A-t.y)>n||v()<.18||Se(b,.8+v()*.2,1,v()<.14?1:0,.42)}},Io=()=>{const t=D.current,n=x(t.targetX,.1,.9)*O,a=x(t.targetY,.1,.9)*P,e=v()*Math.PI*2,s=.35+.65*v();return{x:x(n+Math.cos(e)*s*.2*O,.12*O,.88*O),y:x(a+Math.sin(e)*s*.18*P,.14*P,.86*P)}},Vn=()=>{const t=D.current;o.x=o.gx=o.fromX=o.toX=x(t.targetX,.05,.95)*O,o.y=o.gy=o.fromY=o.toY=x(t.targetY,.05,.95)*P,o.vx=0,o.vy=0,o.gliding=!1,o.dwellUntil=R+2.6,o.placed=!0},Po=t=>{const n=t%F,a=Math.floor(t/F);Se(t,1,1,1,.8),ne(t,1,1.35,!0),ne(t,-1,1.35,!0),a-1>=Tt&&ne((a-1)*F+n,1,.8,!0),a+1<=Rt&&ne((a+1)*F+n,-1,.8,!0)},un=()=>{const t=D.current,n=pa(t.first,t.second,t.backgroundColor);E.uBase.value.set(...n.base),E.uTint.value.set(...n.tint),E.uSparkA.value.set(...n.sparkA),E.uSparkB.value.set(...n.sparkB),E.uHot.value.set(...n.hot),E.uLine.value.set(...n.line),E.uInk.value=n.ink,E.uLevel.value=(.34+.03*n.ink)*x(G(t.brightness,1),0,3),E.uGlow.value=x(G(t.glow,1),0,3),E.uGridAlpha.value=(.07+.02*n.ink)*x(G(t.grid,1),0,4),E.uGrain.value=x(G(t.grain,0),0,1),E.uShape.value=Math.max(0,["rect","square","dot","diamond"].indexOf(t.shape)),en=le(n.base),pt=le(n.line),Gn=le(n.mark),In=le(n.aim),Pn=le(n.focus),Wt=ha(x(G(t.coverage,.66),0,1)),St.uThreshold.value=Wt,ge=1/(gn*x(G(t.scale,1),.2,6)),St.uFreq.value=ge,Zt=Math.floor(Math.abs(G(t.seed,0)))*7919%16777216,St.uSeed.value=Zt;const a=Math.round(x(G(t.points,24),0,na)*x(Math.sqrt(O*P/(1280*720)),.5,1.5));for(;I.length<a;){const e=va();e.wait=J?.25+I.length/Math.max(1,a)*bn*.8:.1+v()*1.2,I.push(e)}I.length>a&&(I=I.slice(0,a))},fn=()=>{const t=D.current;O=Math.max(1,at.clientWidth),P=Math.max(1,at.clientHeight);const n=ue.devicePixelRatio||1;y=x(Math.min(n,3,Math.sqrt(aa/(O*P))),.75,3),V=Math.max(1,Math.round(O*y)),K=Math.max(1,Math.round(P*y)),ut.setSize(V,K,!1),Xt.width!==V&&(Xt.width=V),Xt.height!==K&&(Xt.height=K);const a=x(G(t.cellSize,9),4,48),e=x(G(t.cellAspect,1.33),.6,2.5);ye=a;const s=Math.max(3,Math.round(a*y)),u=Math.max(3,Math.round(a*e*y)),g=Math.ceil(V/s)+1,p=Math.ceil(K/u)+1,b=Math.floor((V-g*s)/2),S=Math.floor((K-p*u)/2),A=s!==q||u!==N||g!==F||p!==st||b!==ht||S!==dt;q=s,N=u,ht=b,dt=S,g!==F||p!==st?(F=g,st=p,$t.setSize(F,st),nt.dispose(),et=new Uint8Array(F*st*4),nt=new co(et,F,st,xn,Mn),nt.minFilter=fo,nt.magFilter=fo,nt.generateMipmaps=!1,nt.needsUpdate=!0,E.uSpark.value=nt,Et=new Int32Array(F*st).fill(-1),U=0,Ct.length=0):A&&_n(),At=Math.max(0,Math.ceil(-ht/q-.5)),qt=Math.min(F-1,Math.floor((V-ht)/q-.5)),Tt=Math.max(0,Math.ceil(-dt/N-.5)),Rt=Math.min(st-1,Math.floor((K-dt)/N-.5)),E.uSize.value.set(V,K),E.uPitch.value.set(q,N),E.uOrigin.value.set(ht,dt),E.uCells.value.set(F,st);const X=Math.max(2,Math.round(96/a)),L=Math.max(2,Math.round(96/(a*e)));E.uGridStep.value.set(X,L),E.uGridShift.value.set(Math.floor(F/2)%X,Math.floor(st/2)%L),St.uOriginCss.value.set(ht/y,dt/y),St.uPitchCss.value.set(q/y,N/y);const f=Math.max(0,["rect","square","dot","diamond"].indexOf(t.shape));if(f===1){const _=Dt(.56*Math.min(q,N),q);E.uCellExtent.value.set(_/2,_/2)}else if(f===2){const _=.3*Math.min(q,N);E.uCellExtent.value.set(_,_)}else f===3?E.uCellExtent.value.set(.4*q,.42*N):E.uCellExtent.value.set(Dt(.56*q,q)/2,Dt(.64*N,N)/2);const m=Dt(.34*q,q),h=Dt(.76*N,N),C=Dt(.52*q,q);E.uBarExtent.value.set(m/2,h/2),E.uBarWiden.value=Math.max(0,(C-m)/2),On=x(a/9,.8,1.6),Z=x(2.1*a,14,44),z=Math.max(8,Math.round(12*On*x(O/720,.84,1)*y)),k.font=`${z}px ${po}`,on=k.measureText("0").width,be=Math.round(z*.16),o.placed||Vn(),lt=o.x*y,rt=o.y*y;const w=x(lt,0,V),W=x(rt,0,K);Jt=Math.hypot(lt-w,rt-W),Xn=Math.max(Math.hypot(lt,rt),Math.hypot(lt-V,rt),Math.hypot(lt,rt-K),Math.hypot(lt-V,rt-K)),mt=3.2*Math.max(q,N)},Xo=()=>{for(let t=Ct.length-1;t>=0;t-=1){const n=Ct[t],a=Math.min(n.cells.length,Math.floor((R-n.start)*n.rate)+1);for(;n.head<a;){const e=n.head;Se(n.cells[e],n.peaks[e],n.hues[e],n.hots[e],n.decay),n.head+=1}n.head>=n.cells.length&&Ct.splice(t,1)}for(let t=U-1;t>=0;t-=1){const n=Yt[t],a=Dn(t),e=n*4;if(a<0)et[e]=0,et[e+1]=0,et[e+2]=0,Et[n]=-1,U-=1,t!==U&&(Yt[t]=Yt[U],de[t]=de[U],Lt[t]=Lt[U],Vt[t]=Vt[U],pe[t]=pe[U],ve[t]=ve[U],me[t]=me[U],Et[Yt[t]]=t);else{const s=x(a,0,1)*255;et[e]=s,et[e+1]=s*pe[t],et[e+2]=s*ve[t],et[e+3]=255}xe=!0}},qo=t=>{const n=Math.max(Z,.03*Math.min(O,P));for(const e of I){if(e.mode===0)e.wait-=t,e.wait<=0&&!Bo(e)&&(e.wait=J?.05:.25);else if(e.mode===1){e.life-=t;const s=4.2*Math.sqrt(t);e.vx+=-e.vx/2.4*t+(v()+v()+v()-1.5)*2*s,e.vy+=-e.vy/2.4*t+(v()+v()+v()-1.5)*2*s,e.x+=e.vx*t,e.y+=e.vy*t,(e.x<n&&e.vx<0||e.x>O-n&&e.vx>0)&&(e.vx*=-1),(e.y<n&&e.vy<0||e.y>P-n&&e.vy>0)&&(e.vy*=-1),e.check-=t,e.check<=0&&(e.check=.3,(ke(te(e.x),ee(e.y)).value<.1||qn(e.x,e.y))&&(e.life=Math.min(e.life,.4))),e.focusGoal>0&&R>e.focusUntil&&(e.focusGoal=0),e.focus>.3&&R>=e.glint&&(Go(e),e.glint=R+.11+v()*.07),e.life<=0&&Oo(e)}else e.alpha<.01&&(e.mode=0,e.alpha=0,e.labelled=!1,e.wait=.3+v()*1.4);[e.scale,e.spin]=wt(e.scale,e.spin,e.mode===2?1.35:1,14,t),e.alpha+=((e.mode===1?1:0)-e.alpha)*(1-Math.exp(-t/(e.mode===1?.12:.22))),e.focus+=(e.focusGoal-e.focus)*(1-Math.exp(-t/.16)),e.labelled&&e.labelOut>=0&&R-e.labelOut>.2&&(e.labelled=!1,e.labelOut=-1)}const a=x(G(D.current.focus,1),0,4);if(a>0&&!J&&(tn-=t,tn<=0)){tn=(1.3+v()*1.5)/a;const e=I.filter(s=>s.mode===1&&s.alpha>.9&&s.focus<.1);e.length>0&&Hn(e[Math.floor(v()*e.length)],1.1+v()*.8)}},Yo=(t,n)=>{const a=D.current,e=a.interactive&&!a.paused&&!gt&&($.inside||$.tapUntil>R);if(e)o.gx=$.x,o.gy=$.y,o.gliding=!1,o.dwellUntil=R+2.4;else if(n>0){if(o.gliding){const p=(R-o.at)/o.dur,b=mo(p);o.gx=o.fromX+(o.toX-o.fromX)*b,o.gy=o.fromY+(o.toY-o.fromY)*b,p>=1&&(o.gliding=!1,o.dwellUntil=R+3+v()*2.6)}else if(R>o.dwellUntil&&!J){const p=Io();o.fromX=o.gx,o.fromY=o.gy,o.toX=p.x,o.toY=p.y,o.at=R,o.dur=1.5+v()*.9,o.gliding=!0}}const s=Math.min(t,.05),u=e?11:20;[o.x,o.vx]=wt(o.x,o.vx,o.gx,u,s),[o.y,o.vy]=wt(o.y,o.vy,o.gy,u,s);const g=Math.hypot(o.vx,o.vy);o.still=g<14?o.still+s:0,!o.locked&&o.still>.45?(o.locked=!0,o.tagAt=R,o.scale=Math.max(o.scale,1.18),n>0&&$n(o.x,o.y,6*Z)):o.locked&&g>60&&(o.locked=!1,o.tagAt=R),[o.scale,o.spin]=wt(o.scale,o.spin,1,15,s),o.alpha+=(1-o.alpha)*(1-Math.exp(-s/.2))},Wo=t=>{const n=D.current,a=Z/2,e=1.5*ye;ft.forEach((s,u)=>{let g=0,p=1/0,b=1/0,S=-1/0,A=-1/0;for(const L of I)L.mode!==1||L.group!==u||L.alpha<.6||(g+=1,p=Math.min(p,L.x-a),b=Math.min(b,L.y-a),S=Math.max(S,L.x+a),A=Math.max(A,L.y+a));const X=n.regions&&g>=2?1:0;X>0&&(p-=e,b-=e,S+=e,A+=e,s.alpha<.02&&(s.l=p-2*e,s.t=b-2*e,s.r=S+2*e,s.b=A+2*e,s.vl=s.vt=s.vr=s.vb=0),[s.l,s.vl]=wt(s.l,s.vl,p,3.2,t),[s.t,s.vt]=wt(s.t,s.vt,b,3.2,t),[s.r,s.vr]=wt(s.r,s.vr,S,3.2,t),[s.b,s.vb]=wt(s.b,s.vb,A,3.2,t)),s.alpha+=(X-s.alpha)*(1-Math.exp(-t/.35))})},jn=t=>{const n=Math.max(1,(qt-At+1)*(Rt-Tt+1));return t*x(G(D.current.coverage,.66),.05,1)*.75*n},Kn=t=>{const n=D.current;if(R+=t,Me+=t*x(G(n.drift,1),0,6),J){nn+=t;const s=x(nn/bn,0,1);vt=Jt-mt+(Xn-Jt+2*mt)*(1-(1-s)**3),s>=1&&(J=!1,vt=1e6)}const a=jn(.13*x(G(n.twinkle,1),0,4));if(a>0){jt-=t;let s=0;for(;jt<=0&&s<40;)Ro(),jt+=-Math.log(1-v()*.999)/a,s+=1;jt<0&&(jt=0)}const e=jn(x(G(n.signals,1),0,4)/1100);if(e>0){Kt-=t;let s=0;for(;Kt<=0&&s<8;)ne(-1,0,1,!1),Kt+=-Math.log(1-v()*.999)/e,s+=1;Kt<0&&(Kt=0)}Xo(),qo(t),Wo(t)},Ce=t=>{const n=D.current,a=!gt&&!n.paused,e=a?t*x(G(n.speed,1),0,4):0;return e>0&&Kn(e),Yo(t,e),St.uTime.value=Me,E.uScan.value.set(lt,rt,J?vt:1e6),E.uScanBand.value=mt,E.uTick.value=R*24%1e3,xe&&(nt.needsUpdate=!0,xe=!1),a},ct=(t,n)=>`rgba(${t[0]},${t[1]},${t[2]},${x(n,0,1).toFixed(3)})`,hn=t=>t.length*(on+be)-be,Zn=(t,n,a,e,s)=>{const u=on+be;for(let g=0;g<e;g+=1){let p=t[g];s&&g>=e-2&&p>="0"&&p<="9"&&(p=String(Math.floor(v()*10))),k.fillText(p,n+g*u,a)}},Jn=(t,n)=>x(Math.floor((R-n)/.026),0,t.length),dn=(t,n,a,e,s,u)=>{const g=Jn(t,e),p=Math.round(z*.55),b=Math.round(z*1.75),S=Math.round(hn(t)+2*p),A=Math.max(1,Math.round(y)),X=Math.round(n),L=Math.round(a);return k.fillStyle=ct(en,.82*s),k.fillRect(X,L,S,b),k.strokeStyle=ct(pt,.5*s),k.lineWidth=A,k.strokeRect(X+A/2,L+A/2,S-A,b-A),k.fillStyle=ct(u,.92*s),Zn(t,X+p,L+b/2,g,g<t.length),{w:S,h:b}},_o=(t,n,a,e,s)=>{const u=o.x*y,g=o.y*y,{left:p,top:b,size:S}=Ae(t),A=p+S/2-u,X=b+S/2-g,L=Math.abs(A),f=Math.abs(X);if(L+f<1)return;const m=Math.min(L>1e-6?e/2/L:1/0,f>1e-6?s/2/f:1/0),h=1-S/2/Math.max(L,f);if(h-m<=.02)return;const C=u+A*m,w=g+X*m,W=u+A*h,_=g+X*h,ot=k.createLinearGradient(C,w,W,_);ot.addColorStop(0,ct(pt,n*.3)),ot.addColorStop(1,ct(pt,n)),k.strokeStyle=ot,k.lineWidth=a,k.beginPath(),k.moveTo(C,w),k.lineTo(W,_),k.stroke()},Ae=t=>{const n=Z*t.scale*(1+t.focus)*y,a=Math.round(t.x*y-n/2),e=Math.round(t.y*y-n/2);return{left:a,top:e,size:Math.round(n)}},Do=()=>{k.setTransform(1,0,0,1,0,0),k.clearRect(0,0,V,K);const t=D.current;k.font=`${z}px ${po}`,k.textBaseline="middle",k.textAlign="left";const n=Math.max(1,Math.round(y)),a=6*y,e=.42*x(G(t.rays,1),0,3),s=Math.max(1,Math.round(y*.5)),u=Math.round(5*ye*y*o.scale),g=Math.round(3.2*ye*y*o.scale),p=x(G(t.labels,6),0,16),b=Math.round(z*1.75),S=[],A=(f,m,h,C)=>{S.push(f,m,h,C)},X=(f,m,h,C)=>{if(f<a||m<a||h>V-a||C>K-a)return!1;for(let w=0;w<S.length;w+=4)if(f<S[w+2]&&h>S[w]&&m<S[w+3]&&C>S[w+1])return!1;return!0};for(const f of I){if(f.alpha<.01||!f.filled)continue;const{left:m,top:h,size:C}=Ae(f);k.fillStyle=ct(en,.62*f.alpha*(1-f.focus)),k.fillRect(m,h,C,C)}if(e>0)for(const f of I)f.alpha>.01&&_o(f,e*f.alpha*o.alpha,s,u,g);const L=[];if(t.regions){const f=ft[0].alpha>.01&&ft[1].alpha>.01,m=h=>{const C=(ft[h].l+ft[h].r)/2;if(!f)return C<O/2?"L":"R";const w=(ft[1-h].l+ft[1-h].r)/2;return C<=w?"L":"R"};ft.forEach((h,C)=>{if(h.alpha<.01)return;const w=Math.round(h.l*y),W=Math.round(h.t*y),_=Math.round(h.r*y),ot=Math.round(h.b*y);k.strokeStyle=ct(pt,.38*h.alpha),k.lineWidth=n,k.strokeRect(w+n/2,W+n/2,_-w-n,ot-W-n),p>0&&L.push({text:`SECTOR ${m(C)}`,x:w,y:W-b-Math.round(4*y),alpha:h.alpha})})}for(const f of I){if(f.alpha<.01)continue;const{left:m,top:h,size:C}=Ae(f),w=f.focus>.5?Pn:Gn;k.strokeStyle=ct(w,(.82+.18*f.focus)*f.alpha),k.lineWidth=n,k.strokeRect(m+n/2,h+n/2,C-n,C-n),A(m-n,h-n,m+C+n,h+C+n)}for(const f of L){const m=dn(f.text,f.x,f.y,-10,f.alpha,pt);A(f.x,f.y,f.x+m.w,f.y+m.h)}if(o.alpha>.01){const f=u,m=g,h=Math.round(o.x*y-f/2),C=Math.round(o.y*y-m/2),w=n;k.strokeStyle=ct(In,.82*o.alpha),k.lineWidth=w,k.strokeRect(h+w/2,C+w/2,f-w,m-w);const W=Math.round(m*.24),_=C+Math.round(m/2)+w%2/2;if(k.beginPath(),k.moveTo(h-W,_),k.lineTo(h,_),k.moveTo(h+f,_),k.lineTo(h+f+W,_),k.stroke(),A(h-W,C,h+f+W,C+m),p>0){const ot=o.locked?"LOCK":"TARGET",oe=hn(ot)+2*Math.round(z*.55);let xt=h+f+Math.round(z*.8);xt+oe>V-a&&(xt=h-Math.round(z*.8)-oe);const yt=Math.max(a,C-Math.round(b*.75)),Bt=dn(ot,xt,yt,o.tagAt,o.alpha,pt);A(xt,yt,xt+Bt.w,yt+Bt.h)}}if(t.status){let f=0;for(const C of I)C.mode===1&&C.alpha>.5&&(f+=1);const m=Math.round(Math.max(16,.028*Math.min(O,P))*y),h=dn(`TRACKING ${f} POINTS`,m,m,-10,1,pt);A(m,m,m+h.w,m+h.h),_t.r=(m+h.w)/y,_t.b=(m+h.h)/y}else _t.r=0,_t.b=0;if(p>0){const f=Math.round(z*.45),m=Math.round(z*.62);for(const h of I){if(!h.labelled||h.alpha<.01)continue;const C=`X ${go(h.x)} Y ${go(h.y)}`,w=Jn(C,h.labelAt);if(w<=0)continue;const W=h.labelOut>=0?1-x((R-h.labelOut)/.2,0,1):1,{left:_,top:ot,size:oe}=Ae(h),xt=hn(C);let yt=-1,Bt=0,Re=0;for(let pn=0;pn<4&&yt<0;pn+=1){const ae=(h.corner+pn)%4,vn=ae===0||ae===1?_+oe+f:_-f-xt,mn=ae===0||ae===2?ot-m:ot+oe+m;X(vn-2,mn-m,vn+xt+2,mn+m)&&(yt=ae,Bt=vn,Re=mn)}yt<0||(h.corner=yt,A(Bt-2,Re-m,Bt+xt+2,Re+m),k.fillStyle=ct(pt,.86*h.alpha*W),Zn(C,Math.round(Bt),Math.round(Re),w,w<C.length))}}},Te=()=>{fe.material=Fn,ut.setRenderTarget($t),ut.render(ze,Bn),ut.setRenderTarget(null),fe.material=Je,E.uField.value=$t.texture,ut.render(ze,Bn),Do()},Qn=t=>{Qt=0,an=!0;const n=zt?t-zt:0,a=Math.min(.05,zt?n/1e3:1/60);zt=t;const e=Ce(a);Te(),an=!1;const s=$.inside||Math.hypot(o.vx,o.vy)>.5;(e||s)&&we&&!tt.hidden&&!sn?Qt=ue.requestAnimationFrame(Qn):zt=0},Ft=()=>{Qt||an||sn||!we||tt.hidden||(Qt=ue.requestAnimationFrame(Qn))},zn=(t,n)=>{const a=at.getBoundingClientRect();if(t<a.left||t>a.right||n<a.top||n>a.bottom||a.width<=0)return null;const e=a.width/Math.max(1,at.clientWidth);return{x:(t-a.left)/e,y:(n-a.top)/e}},to=t=>{if(t.pointerType==="touch")return;const n=zn(t.clientX,t.clientY);if(!n){$.inside=!1;return}$.x=n.x,$.y=n.y,$.inside||($.inside=!0,Ft())},eo=()=>{$.inside=!1},no=(t,n)=>{const a=D.current;gt||a.paused||F<=0||(Po(ee(n)*F+te(t)),o.scale=Math.max(o.scale,1.3),$n(t,n,8*Z),Ft())},oo=t=>{if(!D.current.interactive||gt)return;const n=zn(t.clientX,t.clientY);n&&($.inside||($.x=n.x,$.y=n.y,$.tapUntil=R+3.2),no(n.x,n.y))},No=()=>{J=!1,vt=1e6;for(let t=0;t<300;t+=1)Kn(1/60);for(const t of I)t.labelAt=-10,t.alpha=t.mode===1?1:0,t.scale=1;o.alpha=1,o.locked=!0,o.tagAt=-10,nt.needsUpdate=!0};Ue.current=()=>{gt||(_n(),J=!0,nn=0,o.alpha=0,o.scale=1.6,o.locked=!1,o.tagAt=R,Vn(),lt=o.x*y,rt=o.y*y,vt=Jt-mt,I.forEach((t,n)=>{t.mode=0,t.alpha=0,t.focus=0,t.focusGoal=0,t.labelled=!1,t.wait=.25+n/Math.max(1,I.length)*bn*.8}),ft.forEach(t=>{t.alpha=0}),Ft())},He.current=(t=.5,n=.5)=>{no(x(t,0,1)*O,x(n,0,1)*P)},$e.current=()=>{fn(),un(),Ce(0),Te(),Ft()},fn(),un(),J?(vt=Jt-mt,o.alpha=0,o.scale=1.6,o.tagAt=.3):o.alpha=1,gt&&No(),Ce(0),Te();const ao=new ResizeObserver(()=>{const t=O,n=P;if(fn(),t>1&&n>1&&(t!==O||n!==P)){const a=O/t,e=P/n;o.x*=a,o.gx*=a,o.toX*=a,o.fromX*=a,o.y*=e,o.gy*=e,o.toY*=e,o.fromY*=e;for(const s of I)s.x*=a,s.y*=e}un(),Ce(0),Te()});ao.observe(at);const so=new IntersectionObserver(t=>{we=t.some(n=>n.isIntersecting),we&&(J&&(Ln.current=!0),Ft())});so.observe(at);const lo=()=>Ft();return tt.addEventListener("visibilitychange",lo),tt.addEventListener("pointermove",to,{passive:!0}),tt.addEventListener("click",oo,{passive:!0}),tt.documentElement.addEventListener("pointerleave",eo),Ft(),()=>{sn=!0,ue.cancelAnimationFrame(Qt),ao.disconnect(),so.disconnect(),tt.removeEventListener("visibilitychange",lo),tt.removeEventListener("pointermove",to),tt.removeEventListener("click",oo),tt.documentElement.removeEventListener("pointerleave",eo),Ue.current=()=>{},He.current=()=>{},$e.current=()=>{},Qe.dispose(),Je.dispose(),Fn.dispose(),$t.dispose(),nt.dispose(),ut.dispose()}},[Cn,gt]),j.useEffect(()=>{$e.current()},[Ve,je,c,d,i,M,T,B,Y,Q,Mt,Gt,Ut,It,Ht,Pt,Ke,Ze,Ge,Ie,Pe,Xe,qe,Ye,We,_e,De,Ne]),Ee.jsxs("div",{ref:Tn,className:Uo("relative isolate h-full min-h-[240px] w-full overflow-hidden",Co),style:{background:c,...Ao},children:[Ee.jsx("canvas",{ref:Rn,"aria-hidden":"true",style:{position:"absolute",inset:0,width:"100%",height:"100%",display:"block"}}),Ee.jsx("canvas",{ref:En,"aria-hidden":"true",style:{position:"absolute",inset:0,width:"100%",height:"100%",display:"block",pointerEvents:"none"}}),An&&Ee.jsx("div",{className:"relative z-10 h-full w-full",children:An})]})});ma.displayName="CircuitFlash";export{ma as CircuitFlash,ma as default};
