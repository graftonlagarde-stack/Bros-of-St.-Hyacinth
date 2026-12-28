// The curved glass over the callers' pictures. The middle of each picture is left alone;
// towards the edge it bends away, and the edge is tinted lime and teal and catches light.
//
// Everyone is drawn on one surface laid over all the bubbles (a surface each, or copying
// from one to another, is several times slower in Safari). The ordinary videos stay on the
// page underneath, unseen, and take over again if a device cannot keep up.

const FRAME_MS = 1000 / 30;
const MAX_DOTS = 2.4e6;   // the most the surface may hold, however large the window
const STILL = 512;        // photos and initials

const VERT = "attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}";
// v runs from -1 to 1 across the bubble, up is up
const FRAG = `precision highp float;
varying vec2 v; uniform sampler2D pic; uniform vec4 crop; uniform float drift, dot1; // dot1: one dot of the screen, as a share of the radius
const float PI = 3.14159265;
const float NEAR = 1. / 1.1;  // how much nearer the middle looks
const float FLAT = .498;      // the bend starts here
const vec3 LIME = vec3(.55, 1., .05), TEAL = vec3(.1, 1., .75);
float r, a;
vec3 at(vec2 q) { return texture2D(pic, crop.xy + (q * vec2(.5, -.5) + .5) * crop.zw).rgb; }
float away(float deg) { return mod(a - radians(deg) + PI, 2. * PI) - PI; }
float glint(float deg, float wide, float at_, float thick) {
  float n = 1. - smoothstep(.25, 1., abs(away(deg)) / radians(wide)), x = (r - at_) / (thick * (.3 + .7 * n));
  return n * exp(-x * x);
}
void main() {
  r = length(v);
  if (r > 1.) discard;
  a = atan(v.y, v.x);
  vec2 d = r > 0. ? v / r : vec2(0.);
  // the bend, with the thinnest fringe of colour
  float e = clamp((r - FLAT) / (1. - FLAT), 0., 1.), e3 = e * e * e;
  float s = min(r * NEAR + (1. - NEAR) * e3, .992), c = .008 * e3;
  vec3 col = vec3(at(d * (s - c)).r, at(d * s).g, at(d * min(s + c, .995)).b);
  // light and shade on the slope
  float slope = e3 * e, lit = dot(d, normalize(vec2(-.6, .8)));
  col *= 1. - .67 * (1.3 * slope * smoothstep(-.1, -1., lit) + .95 * slope * slope);
  col += vec3(.9, 1., .85) * .2 * slope * smoothstep(.35, 1., lit);
  // the tint
  vec3 tint = mix(TEAL, LIME, smoothstep(-.7, .7, v.y));
  float t = smoothstep(.74, 1., r);
  col = mix(col, col * tint * 1.1 + tint * .22, t * t);
  // glints, a faint window, and the rim
  col += .9 * (glint(130. + drift, 32., .945, .0135) + .9 * glint(88. + drift, 6., .945, .0115)
       + vec3(.5, 1., .85) * .62 * glint(-53. + drift * .6, 27., .952, .011));
  float w = degrees(away(133. + drift * .5));
  float pane = smoothstep(.775, .787, r) * (1. - smoothstep(.925, .935, r)) * (1. - smoothstep(26., 27., abs(w))) * smoothstep(1., 1.9, abs(w - 3.));
  col = mix(col, vec3(.96, 1., .97), .15 * pane * mix(.12, .62, smoothstep(.78, .93, r)));
  col = mix(col, vec3(.94, 1., .88), .8 * smoothstep(.976, .988, r));
  gl_FragColor = vec4(col, 1. - smoothstep(1. - 2.2 * dot1, 1. - .2 * dot1, r));
}`;

function program(gl) {
  const p = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("glass: " + gl.getProgramInfoLog(p));
  return p;
}

// A caller with the camera off: their photo, or their initials, as one square picture
function stillPicture({ photo, letters }, done) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), css = getComputedStyle(document.documentElement);
  c.width = c.height = STILL;
  const plain = (text) => {
    x.fillStyle = css.getPropertyValue("--surface2").trim() || "#041206"; x.fillRect(0, 0, STILL, STILL);
    if (!text) return;
    x.fillStyle = css.getPropertyValue("--accent").trim() || "#88ff00";
    x.font = `900 ${STILL * 0.28}px Orbitron, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(text, STILL / 2, STILL / 2);
  };
  const initials = () => { plain(letters); done(); };
  if (!photo) {
    initials();
    document.fonts?.load(`900 40px Orbitron`).then(initials).catch(() => {});
    return c;
  }
  plain();
  const im = new Image();
  im.crossOrigin = "anonymous";
  im.onload = () => {
    const w = im.naturalWidth, h = im.naturalHeight, m = Math.min(w, h);
    x.drawImage(im, (w - m) / 2, (h - m) / 2, m, m, 0, 0, STILL, STILL);
    done();
  };
  im.onerror = initials;
  im.src = photo;
  return c;
}

// canvas: laid over the bubbles. onGiveUp: go back to the ordinary videos.
export function createGlass(canvas, onGiveUp) {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: false, antialias: false });
  if (!gl) throw new Error("glass: no WebGL");
  const prog = program(gl);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const uCrop = gl.getUniformLocation(prog, "crop"), uDrift = gl.getUniformLocation(prog, "drift"), uDot = gl.getUniformLocation(prog, "dot1");

  const bubbles = new Map();
  let raf = 0, last = 0, over = false, dirty = true, seen = false, measuredAt = -1e9, still = false, movingTill = performance.now() + 700;

  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([4, 18, 6, 255]));
    return t;
  };

  // Where the bubbles are on the surface, and whether any of it can be seen (a call goes on
  // while the member looks at another page, or at the menu on a phone)
  const measure = (now) => {
    measuredAt = now;
    const r = canvas.getBoundingClientRect();
    seen = r.width > 0 && r.right > 0 && r.left < window.innerWidth && getComputedStyle(canvas).visibility !== "hidden";
    if (!seen) return;
    let k = Math.min(window.devicePixelRatio || 1, 2);
    k *= Math.min(1, Math.sqrt(MAX_DOTS / (r.width * r.height * k * k)));
    const W = Math.round(r.width * k), H = Math.round(r.height * k);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; dirty = true; }
    for (const b of bubbles.values()) {
      const q = b.box.getBoundingClientRect(), size = Math.round((q.width / r.width) * W);
      const spot = [Math.round(((q.left - r.left) / r.width) * W), H - Math.round(((q.top - r.top) / r.height) * H) - size, size, size];
      if (String(spot) !== String(b.spot)) { b.spot = spot; dirty = true; }
    }
  };

  const load = (b, now) => {
    const v = b.video;
    if (v && v.readyState >= 2 && v.videoWidth) {
      const had = b.fresh || !b.playing || (now - b.loadedAt > 400 && v.currentTime !== b.time);
      if (!had) return;
      const w = v.videoWidth, h = v.videoHeight, m = Math.min(w, h);
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      b.crop = [(w - m) / 2 / w, (h - m) / 2 / h, m / w, m / h];
      b.fresh = false; b.playing = true; b.time = v.currentTime; b.loadedAt = now;
      dirty = true;
    } else if (b.still && (b.stillNew || (b.playing && !v))) {
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b.still);
      b.crop = [0, 0, 1, 1]; b.stillNew = false; b.playing = false;
      dirty = true;
    }
  };

  // The safety net. Every three seconds: is the glass taking too much of the page's time, or
  // is the screen falling behind? Twice running, and the light stops drifting; five times more,
  // and the ordinary videos come back. (One busy moment is not enough to lose the glass for a
  // whole call; and a phone saving power draws 30 a second, which is fine.)
  let since = 0, frames = 0, spent = 0, bad = 0;
  const watch = (now) => {
    if (!since || now - since > 6000) { since = now; frames = spent = 0; return; }
    if (now - since < 3000) return;
    const secs = (now - since) / 1000;
    bad = spent / secs > 300 || frames / secs < 24 ? bad + 1 : 0;
    since = now; frames = spent = 0;
    if (bad < (still ? 5 : 2)) return;
    bad = 0;
    if (!still) still = true; else giveUp("too slow here");
  };

  const giveUp = (why) => { if (over) return; console.warn("Glass off:", why); api.destroy(); onGiveUp(); };

  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    frames++;
    const moving = now < movingTill;
    if (!moving && now - last < FRAME_MS - 2) return;
    last = now;
    if (moving || now - measuredAt > 500) measure(now);
    if (moving) measuredAt = -1e9;
    if (!seen || !bubbles.size) { since = 0; return; }
    const t0 = performance.now();
    try {
      for (const b of bubbles.values()) load(b, now);
      if (dirty || !still) {
        dirty = false;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(uDrift, still ? 0 : 30 * Math.sin(now / 1900));
        for (const b of bubbles.values()) {
          if (!b.spot) continue;
          gl.viewport(...b.spot);
          gl.bindTexture(gl.TEXTURE_2D, b.tex);
          gl.uniform4f(uCrop, ...b.crop); gl.uniform1f(uDot, 2 / b.spot[2]);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      }
    } catch (e) { giveUp(e.message); return; }
    spent += performance.now() - t0;
    watch(now);
  };

  const onLost = (e) => { e.preventDefault(); giveUp("graphics were reset"); };
  canvas.addEventListener("webglcontextlost", onLost);
  const resized = new ResizeObserver(() => { measuredAt = -1e9; });
  resized.observe(canvas);

  const api = {
    // One caller: the round box they sit in, their video if the camera is on, and what to show if not
    set(id, { box, video, photo, letters }) {
      if (over) return;
      let b = bubbles.get(id);
      if (!b) bubbles.set(id, (b = { tex: texture(), crop: [0, 0, 1, 1], spot: null, still: null, stillNew: false, playing: false, fresh: false, time: 0, loadedAt: 0 }));
      b.box = box;
      const key = (photo || "") + "|" + letters;
      if (b.key !== key) { b.key = key; b.still = stillPicture({ photo, letters }, () => { b.stillNew = true; }); }
      if (b.video !== video) {
        b.video = video;
        const next = () => { if (over || b.video !== video || bubbles.get(id) !== b) return; b.fresh = true; video.requestVideoFrameCallback(next); };
        if (video?.requestVideoFrameCallback) video.requestVideoFrameCallback(next);
      }
      measuredAt = -1e9; dirty = true;
    },
    // The bubbles are gliding: follow them on every frame until they are there
    move(ms) { movingTill = Math.max(movingTill, performance.now() + ms + 50); },
    remove(id) {
      const b = bubbles.get(id);
      if (!b) return;
      gl.deleteTexture(b.tex); bubbles.delete(id); dirty = true; measuredAt = -1e9;
    },
    destroy() {
      if (over) return;
      over = true;
      cancelAnimationFrame(raf); resized.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      bubbles.clear();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
  raf = requestAnimationFrame(tick);
  return api;
}
