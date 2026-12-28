// The orb's two lights, drawn as one small picture (light has no fine detail to lose), 30 times
// a second, and only while something shows:
//  - the corona that streams out from behind the orb while the Bible plays, rising and sinking
//    with the narrator's words. It leaves the orb and its disc clear;
//  - one light for each brother on a call, up to four, in orbit round the orb.
const HALF = 2.5, DISC = 110, SIDE = HALF * DISC * 2, RES = 0.55; // HALF: its reach, in disc radiuses
const PHONE = "(max-width: 768px)";

const VERT = "attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}";
const FRAG = `precision highp float; varying vec2 v; uniform float t,gas,on[4];
const vec3 LIME=vec3(.62,1.,.05), JADE=vec3(0.,1.,.42), AQUA=vec3(0.,.62,1.);
float hash(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
// Each brother's path: a tilted circle in three dimensions. It crosses in front of the orb and
// goes out of sight behind it; the big disc is only a backdrop. A little quicker at the sides.
mat3 turn(float x,float y){float a=cos(x),b=sin(x),c=cos(y),d=sin(y);return mat3(c,0.,-d,0.,1.,0.,d,0.,c)*mat3(1.,0.,0.,0.,a,b,0.,-b,a);}
mat3 path(int i){return i==0?turn(.5,.35):i==1?turn(-.8,-.3):i==2?turn(1.08,.55):turn(-.3,.2);}
vec3 ring(float f,float s){float a=s*1.05+f*1.5708; a+=.28*sin(2.*a); return vec3(cos(a),0.,sin(a))*(1.22+.06*f);}
vec3 tint(int i){return i==0?JADE:i==1?AQUA:i==2?LIME:vec3(.1,1.,.85);}
void main(){
 vec2 uv=v*${HALF.toFixed(1)}; 
 vec3 ro=vec3(0.,0.,7.), rd=normalize(vec3(uv,0.)-ro), col=vec3(0.);
 float b=dot(ro,rd), q=b*b-(dot(ro,ro)-1.), hit=q>0.?-b-sqrt(q):1e3, fres=pow(1.-max(dot(normalize(ro+rd*hit),-rd),0.),2.5);
 vec3 L0=normalize(vec3(.35+.6*sin(t*.5),1.,.5*cos(t*.43))),L1=normalize(vec3(.35+.6*cos(t*.4),-1.,.5*sin(t*.47))),L2=normalize(vec3(1.,.55*sin(t*.6),.55*cos(t*.37)));
 float dz=hit<1e2?(hit-4.75)/26.:.19, veil=hit<1e2?.06+.6*fres:1., j=hit<1e2?0.:hash(vec3(gl_FragCoord.xy,1.))*dz;
 if(gas>.004&&dot(uv,uv)>.96) for(int i=0;i<27;i++){ // step through the glowing gas, from the front to the back
  float d=4.75+j+float(i)*dz; if(d>hit) break;
  vec3 p=ro+rd*d; float r=length(p); if(r>2.45) continue; vec3 n=p/r;
  float f=.65*noise(n*2.3+vec3(0.,-t*.35,t*.2)+vec3(r*1.1-t*.9))+.35*noise(n*5.2+vec3(r*2.6-t*1.9));
  float reach=.14+1.1*smoothstep(.34,.86,f); // tongues of different lengths
  float g=max(0.,1.-(r-1.)/(reach*(.2+.8*gas))); g*=g;
  vec3 c=LIME*pow(max(dot(n,L0)*.5+.5,0.),3.)+JADE*pow(max(dot(n,L1)*.5+.5,0.),3.)+AQUA*1.7*pow(max(dot(n,L2)*.5+.5,0.),3.);
  col+=c*g*(.35+f)*dz*1.9*veil*min(1.35,.1+gas*1.25);
 }
 col*=smoothstep(${HALF.toFixed(1)},1.9,length(uv))*smoothstep(.985,1.05,length(uv)); // the corona leaves the orb and its disc clear
 float qb=b*b-(dot(ro,ro)-.49), orb=qb>0.?-b-sqrt(qb):1e3; vec3 sum=vec3(0.); // where the orb itself blocks the view (it is .7 of the disc)
 for(int i=0;i<4;i++){ // a light, and the tail behind it
  if(on[i]<.01) continue; float far=1.+(1.-on[i])*.8; vec3 c=tint(i)*on[i]; mat3 way=path(i);
  for(int k=0;k<26;k++){ float u=float(k)/26.; vec3 p=way*ring(float(i),t-u*.85)*far; float d=dot(p-ro,rd); if(d>orb) continue;
   float near=.8+.2*p.z, e=length(ro+rd*d-p)/near, w=mix(.1,.06,u), glow=w*w/(e*e+w*w*.35)*(1.-u)*(1.-u);
   float over=smoothstep(.1,.5,p.z)*(1.-smoothstep(.65,1.,length(p.xy))); // small and crisp while it crosses the orb
   sum+=(c*glow*mix(.55,.3,over)+(k==0?vec3(on[i])*w*w*.5/(e*e+w*w*.25)+c*mix(.13,.03,over)/(e*e+.1):vec3(0.)))*near*near*smoothstep(1.3,.2,e); }
 }
 col+=sum*smoothstep(${HALF.toFixed(1)},1.9,length(uv)); col=1.-exp(-col*1.35);
 gl_FragColor=vec4(col,max(col.r,max(col.g,col.b))); }`;

function prepare(gl) {
  const program = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, "a"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  return { t: gl.getUniformLocation(program, "t"), gas: gl.getUniformLocation(program, "gas"), on: gl.getUniformLocation(program, "on") };
}

// Turns word times (hundredths of a second) into a level from 0 to 1 that swells with each
// word and sinks softly after it, never a flash. Without word times it holds a steady light.
function follower() {
  let level = 0;
  return (words, at, dt) => {
    let aim = 0.4;
    if (words) {
      let lo = 0, hi = words.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (words[m] <= at * 100) lo = m + 1; else hi = m; }
      const since = lo ? at - words[lo - 1] / 100 : 9;
      const long = lo && lo < words.length ? Math.min(0.7, (words[lo] - words[lo - 1]) / 100) : 0.3;
      aim = since < Math.max(0.1, long * 0.45) ? 0.55 + Math.min(0.45, long * 0.8) : since < 0.8 ? 0.25 : 0.08;
    }
    level += (aim - level) * (1 - Math.exp(-dt / (aim > level ? 0.07 : 0.2)));
    return level;
  };
}

// time() is the recording's place in seconds. Returns null where the light can't be drawn cheaply.
export function makeOrbLight(wrap, time) {
  const n = Math.round(SIDE * RES), front = document.createElement("canvas"), under = document.createElement("canvas");
  front.width = front.height = under.width = under.height = n;
  const gl = front.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
  let at = gl && prepare(gl);
  if (!at) return null;

  // The same picture twice: around the orb, and, on computers, beneath the menu, which
  // stands in front of the light. styles.css fades one into the other.
  const holder = document.createElement("div"), copy = under.getContext("2d");
  holder.className = "corona-under"; holder.appendChild(under); wrap.parentElement.appendChild(holder);
  under.className = "corona"; front.className = "corona front"; wrap.appendChild(front);

  const phone = window.matchMedia(PHONE), level = follower();
  let raf = 0, last = 0, t = 3, gas = 0, playing = false, words = null, count = 0, place = -1, moved = 0;
  const on = new Float32Array(4);
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - last < 28) return;
    const dt = Math.min(0.1, (now - last) / 1000), s = time(); last = now;
    if (s !== place) { place = s; moved = now; }
    const heard = playing && now - moved < 400; // not while the recording is still loading
    const l = level(words, s, dt), aim = heard ? 0.3 + 0.7 * l : 0;
    gas += (aim - gas) * (1 - Math.exp(-dt / (aim > gas ? 0.08 : 0.28)));
    if (gas < 0.005 && !heard) gas = 0;
    let any = gas > 0;
    for (let i = 0; i < 4; i++) { const w = i < count ? 1 : 0; on[i] += (w - on[i]) * (1 - Math.exp(-dt / 0.6)); if (!w && on[i] < 0.01) on[i] = 0; any ||= on[i] > 0; }
    t += dt * 0.8;
    if (at && !gl.isContextLost()) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (any) { gl.uniform1fv(at.on, on); gl.uniform1f(at.t, t); gl.uniform1f(at.gas, gas); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      if (!phone.matches) { copy.clearRect(0, 0, n, n); if (any) copy.drawImage(front, 0, 0); }
    }
    if (!any && !playing && !count) { cancelAnimationFrame(raf); raf = 0; } // faded out: no more work until the next play
  };
  // Phones may take the drawing surface back while the site is in the background
  const lost = (e) => { e.preventDefault(); at = null; }, back = () => { at = prepare(gl); };
  front.addEventListener("webglcontextlost", lost); front.addEventListener("webglcontextrestored", back);

  return {
    play(on) { playing = on; if (on && !raf) { place = time(); moved = -1e9; last = performance.now(); raf = requestAnimationFrame(tick); } },
    setCount(n) { count = n; if (n && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); } },
    setWords(w) { words = w; },
    stop() {
      cancelAnimationFrame(raf);
      front.removeEventListener("webglcontextlost", lost); front.removeEventListener("webglcontextrestored", back);
      holder.remove(); front.remove(); gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
