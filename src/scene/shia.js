// The easter egg's picture: a hologram of Shia in the figure's place on the platform.
// When he comes, which film, and the sound are lib/egg.js's business; this only draws.
import { needsCanvasForAlpha } from "../lib/browser";
import { place, square } from "./layout";
import { reflect } from "./platform";

const VW = 1024, VH = 576, DROP = 114; // he is filmed to the shins; the light below stands in for his feet
const TALL = VH + DROP, SCALE = 0.675;            // film pixels → world, so he is as tall as the other figures
const LEAVE_MS = 450;
const FADES = [0.38, 0.75, 0.38, 0.5, 0.25, 0]; // seconds each film takes to fade itself in: undone, as he has his own way of arriving
// Where his legs are, eight times a second (thousandths of the film's width), so the light stays under him
const STANDS = [[364,360,357,357,355,354,356,359,363,366,368,369,368,369,372,377,384,393,403,414,423,431,435,435,432,427,418,407,396,386,378,371,366,363,362,362,361,359,354,347,338,329,318,309,303,300,299,300,301,303,304,304,303,302,301,300,300,299,299,299,300,302,306,311,318,328,340,358,366,374,384],[398,414,427,439,460,483,502,514,523,529,533,536,537,537,534,529,522,512,497,479,461,445,433,422,415,412,412,412,412,413,412,413,414,414,415,415,416,416,415,415,414,414,415,416,417,417,417,417,417,417,419,426,436,449,464,478,491,501,506,508,509,508,507,507,508,508,506,502,497,492,486,479,473,465,457,446,442,436,430],[304,292,278,265,243,221,203,190,180,176,179,187,199,214,234,257,284,312,339,364,389,409,425,434,438,439,436,430,424,418,414,411,409,409,411,412,413,415,415,416,415,414,412,412,413,415,416,416,416,415,412,407,402,396,392,388,384,378,373,369,364,359,353,348,346,346,347,351,358,368,382,389,396,403],[525,533,538,540,546,549,544,536,524,510,497,484,473,463,454,446,439,432,428,424,421,419,419,420,420,420,420,420,420,419,419,418,417,417,417,418,419,420,421,422,422,423,424,426,430,433,437,442,445,447,447,446,445,443,439,435,430,423,415,407,399,393,388,385,385,388,393,401,410,420,430,440,451,460,467,474,479,484,487,493,499,504,511,521,531,542,549,553,554,557,557,554],[490,477,467,460,449,440,436,439,445,451,457,462,465,467,468,470,472,473,474,475,476,477,477,478,479,482,483,482,480,474,465,451,434,418,401,386,374,365,359,354,350,347,343,340,338,337,335,334,333,332,331,332,333,337,342,349,358,370,383,403,410,419,429],[675,685,693,700,715,724,731,734,733,727,717,704,688,669,650,630,610,589,568,551,535,523,515,512,515,521,528,533,537,538,538,536,535,533,533,533,534,534,534,534,534,534,534,533,533,533,533,533,533,532,532,532,532,532,532,532,532,532,532,532,531,531,531,531,531,531,531,531,530,529,526,522,518,515,514,514,514,515,516,516,516,515,513,510,509,508,508,508,508,508,509,510,513,518,525,534,545,557,570,582,592,598,603,608]];

const VERT = `attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;
const FRAG = `precision highp float;varying vec2 v;uniform sampler2D f;uniform float t,on,mid,left,calm,lift;
float h(float n){n=fract(n*.1031);n*=n+33.33;n*=n+n;return fract(n);}
float h2(vec2 q){vec3 k=fract(vec3(q.xyx)*.1031);k+=dot(k,k.yzx+33.33);return fract((k.x+k.y)*k.z);}
vec4 film(vec2 p){float y=p.y*${(TALL / VH).toFixed(4)};if(y>.995||y<0.||p.x<left||p.x>1.)return vec4(0.);return min(texture2D(f,vec2(p.x,y))*lift,1.);}
void main(){
  float broken=1.-on, row=floor(v.y*38.), beat=floor(t*14.);
  float jump=(h(row+beat*7.)-.5)*broken*.16*step(.35,h(row*3.+beat))*(1.-calm);
  vec2 p=v+vec2(jump,0.); float off=.0012+broken*.013;
  vec4 c=film(p); float aL=film(p+vec2(off,0.)).a, aR=film(p-vec2(off,0.)).a;
  float a=smoothstep(.12,.88,c.a); vec3 rgb=c.rgb/max(c.a,.001);
  // light from the orb on his left, cool light from the open floor on his right, green from the ring below
  float inL=0.,inR=0.; for(int i=1;i<=4;i++){float d=float(i)*.0026; inL+=1.-film(p-vec2(d,d*.7)).a; inR+=1.-film(p+vec2(d,-d*.7)).a;}
  inL=pow(inL*.25,1.7); inR=pow(inR*.25,1.7);
  float l=dot(rgb,vec3(.3,.59,.11)), g=pow(l,.60);
  float lx=dot(film(p+vec2(.004,0.)).rgb-film(p-vec2(.004,0.)).rgb,vec3(.33));
  float ly=dot(film(p+vec2(0.,.006)).rgb-film(p-vec2(0.,.006)).rgb,vec3(.33));
  float fold=clamp((abs(lx)+abs(ly))*3.2,0.,1.);
  vec3 holo=mix(vec3(0.,.13,.12),vec3(.55,1.,.80),smoothstep(.10,.92,g));
  vec3 col=mix(holo,pow(rgb,vec3(.70))*vec3(.95,1.12,1.0),.40);
  col=max(mix(vec3(dot(col,vec3(.3,.59,.11))),col,1.4),0.);
  col+=vec3(.10,.75,.62)*fold*.55*(1.-g*.6);
  col+=vec3(.55,1.,.12)*inL*.62+vec3(.05,.72,.85)*inR*.50;
  float up=smoothstep(.30,.80,v.y); col+=vec3(.12,.62,.26)*up*up*.42;
  col*=.91+.09*sin(v.y*${TALL.toFixed(1)}*2.0944);
  col+=vec3(.08,.42,.34)*smoothstep(.018,.0,abs(fract(v.y-t*.11)-.5))*.45;
  vec2 bit=floor(vec2(v.x*512.,(v.y+t*.03)*345.));
  float thin=smoothstep(.61,.822,v.y), legs=(1.-thin*.55)*step(thin*1.06,h2(bit)+.04)*(1.-smoothstep(.79,.83,v.y));
  float A=a*legs*.93; vec3 outc=col*A;
  outc+=vec3(.53,1.,0.)*max(aL-a,0.)*.55*legs+vec3(0.,.67,1.)*max(aR-a,0.)*.55*legs;
  float halo=0.; for(int i=0;i<8;i++){float r=float(i)*.785;halo+=film(p+vec2(cos(r)*.020,sin(r)*.030)).a;}
  outc+=vec3(.05,.55,.36)*halo*.125*(1.-a)*.34*legs;
  float down=smoothstep(.62,.99,v.y), wd=mix(.045,.115,down), dx=(v.x-mid)/wd;
  float beam=exp(-dx*dx)*smoothstep(.54,.86,v.y)*(1.-smoothstep(.955,1.,v.y));
  float cell=floor((v.x-mid)/mix(.8,1.25,down)*330.), rise=h(cell+400.)*.10+.07;
  float dust=step(.955,h2(vec2(cell+400.,floor((v.y+t*rise)*225.))));
  outc+=(vec3(.10,.85,.55)*.30+vec3(.72,1.,.62)*dust*.80*(.4+.6*h(cell+400.+beat)))*beam;
  float show=on*(broken>.02&&calm<.5?.75+.25*step(.4,h(beat)):1.);
  outc*=show; float al=clamp(max(A*show,max(outc.g,max(outc.r,outc.b))),0.,1.);
  gl_FragColor=vec4(min(outc,vec3(al)),al);
}`;

function makeSurface() {
  const canvas = document.createElement("canvas");
  canvas.width = VW; canvas.height = TALL; canvas.className = "shia-figure";
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0; // no jumping about
  const at = (n) => gl.getUniformLocation(prog, n), u = { t: at("t"), on: at("on"), mid: at("mid"), left: at("left"), calm: at("calm"), lift: at("lift") };
  // Safari loses a film's see-through part on the way into WebGL (a box shows behind him),
  // but keeps it by way of a plain canvas
  const flat = needsCanvasForAlpha ? Object.assign(document.createElement("canvas"), { width: VW, height: VH }).getContext("2d") : null;
  let had = -1;
  return {
    canvas,
    draw(video, t, on, mid, left, lift) {
      const picture = Math.floor(video.currentTime * 48); // the films have 24 a second: no need to fetch each one again and again
      if (picture !== had) {
        had = picture;
        if (flat) { flat.clearRect(0, 0, VW, VH); flat.drawImage(video, 0, 0, VW, VH); }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flat ? flat.canvas : video);
      }
      gl.uniform1f(u.t, t); gl.uniform1f(u.on, on); gl.uniform1f(u.mid, mid); gl.uniform1f(u.left, left); gl.uniform1f(u.calm, calm); gl.uniform1f(u.lift, lift);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    free() { canvas.remove(); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

// el: the current figure's layer;  video: the film, already playing
export function makeShia(el, video) {
  const surface = makeSurface(); if (!surface) return null;
  let stands, home, b, n, cut = 0, leaving = 0, began = 0;
  const legs = () => {
    const f = Math.max(0, video.currentTime * 8), i = Math.min(stands.length - 1, Math.floor(f)), j = Math.min(stands.length - 1, i + 1);
    return (stands[i] + (stands[j] - stands[i]) * (f % 1)) / 1000;
  };
  const me = {
    here: false, // false while his film is on its way: only the ring is lit
    layout(size, mobile) {
      if (!n) return;
      b = square(110 + (VW / 2 - home * VW) * SCALE, -70.5 + (TALL * SCALE) / 2, (TALL * SCALE) / 300, size, mobile, VW / TALL);
      place(surface.canvas, b); reflect(surface.canvas, b, size, mobile);
    },
    // This film comes on, cutting in on any other
    film(clip, size, mobile) {
      if (!me.here) { me.here = true; began = performance.now(); el.appendChild(surface.canvas); el.classList.add("shia"); document.body.classList.add("shia-here"); }
      n = clip; stands = STANDS[n - 1]; home = [...stands].sort((x, y) => x - y)[stands.length >> 1] / 1000;
      cut = performance.now(); leaving = 0; me.layout(size, mobile);
    },
    draw(now) {
      if (video.readyState < 2) return; // between films the last picture stays
      const out = leaving ? 1 - (now - leaving) / LEAVE_MS : (video.duration - video.currentTime) / 0.55;
      const on = Math.max(0, Math.min(1, (now - began) / 700, 0.25 + (now - cut) / 420, out)), x = legs();
      // the ring stays put: he is kept over it, all but a little of the sway
      surface.canvas.style.transform = `translateX(${((home - x) * b.width * 0.8).toFixed(1)}px)`;
      surface.draw(video, (now - began) / 1000, on, x, n === 6 ? 0.1 : 0, 1 / Math.max(0.2, Math.min(1, video.currentTime / (FADES[n - 1] || 0.01))));
    },
    leave() { if (!leaving) leaving = performance.now(); },
    gone() { surface.free(); el.classList.remove("shia", "shia-soon"); document.body.classList.remove("shia-here"); },
  };
  el.classList.add("shia-soon");
  return me;
}
