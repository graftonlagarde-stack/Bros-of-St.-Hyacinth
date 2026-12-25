// Rule page: the glass statue, drifting water light and soap bubbles.
// Safari draws the statue live; other browsers play its small see-through video.
import {
  AdditiveBlending, AmbientLight, CanvasTexture, Color, DirectionalLight, DoubleSide, FrontSide, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { PR, needsCanvasForAlpha } from "../lib/browser";
import { place, square, stageSize } from "./layout";
import { loadModel, makeRenderer, siteCamera, standardPose } from "./three-kit";

const bubbleVert = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormal   = normalize(normalMatrix * normal);
    vViewDir  = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;
const bubbleFrag = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  uniform float uTime;
  uniform float uPhase;
  uniform vec3  uLightDir;
  vec3 iridescence(float f) {
    float h = 0.33 + 0.21 * fract(f * 1.4 + uPhase * 0.12);
    vec3 c = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0)-3.0)-1.0, 0.0, 1.0);
    return c;
  }
  void main() {
    float NdotV   = max(dot(vNormal, vViewDir), 0.0);
    float fresnel = pow(1.0 - NdotV, 3.5);
    vec3 halfV    = normalize(uLightDir + vViewDir);
    float spec    = pow(max(dot(vNormal, halfV), 0.0), 80.0);
    vec3  specColor  = vec3(0.88, 1.0, 0.96) * spec * 2.5;
    float spec2      = pow(max(dot(vNormal, halfV), 0.0), 18.0) * 0.35;
    vec3  specColor2 = vec3(0.72, 1.0, 0.88) * spec2;
    vec3  iriColor   = iridescence(fresnel) * fresnel * 1.4;
    float shadow     = pow(max(-dot(vNormal, uLightDir), 0.0), 2.0) * 0.25;
    vec3  color  = specColor + specColor2 + iriColor * 0.9;
    float alpha  = fresnel * 0.55 + spec * 0.8 + spec2 * 0.3 + shadow * 0.15;
    alpha = clamp(alpha, 0.0, 0.92);
    gl_FragColor = vec4(color, alpha);
  }
`;

function caustics(scene, phaseOffset, speed) {
  const SIZE = 256, cv = document.createElement("canvas");
  cv.width = cv.height = SIZE;
  // (drawn by the processor: it is tiny, and fetching it back from the graphics chip is slow)
  const ctx = cv.getContext("2d", { willReadFrequently: true }), tex = new CanvasTexture(cv);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(2.2, 2.2);
  const mat = new MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.13, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const mesh = new Mesh(new PlaneGeometry(700, 700), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 420;
  scene.add(mesh);
  return {
    mat, mesh,
    update(time) {
      ctx.clearRect(0, 0, SIZE, SIZE);
      const tt = time * speed;
      for (let i = 0; i < 10; i++) {
        const phase = (i / 10) * Math.PI * 2 + phaseOffset;
        const cx = SIZE * (0.5 + 0.4 * Math.sin(tt * 0.65 + phase) * Math.cos(tt * 0.28 + phase * 0.6));
        const cy = SIZE * (0.5 + 0.25 * Math.cos(tt * 0.48 + phase * 1.2));
        const rx = Math.max(1, 16 + 13 * Math.sin(tt * 0.85 + phase * 0.55));
        const ry = Math.max(0.5, 7 + 5 * Math.cos(tt * 0.58 + phase * 0.75));
        const al = 0.28 + 0.16 * Math.sin(tt * 1.05 + phase);
        const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
        grd.addColorStop(0, `rgba(200,230,255,${al})`);
        grd.addColorStop(0.4, `rgba(160,210,255,${al * 0.55})`);
        grd.addColorStop(1, "rgba(0,0,0,0)");
        ctx.save();
        ctx.translate(cx, cy); ctx.scale(1, ry / rx); ctx.translate(-cx, -cy);
        ctx.beginPath(); ctx.arc(cx, cy, rx, 0, Math.PI * 2);
        ctx.fillStyle = grd; ctx.fill();
        ctx.restore();
      }
      tex.needsUpdate = true;
    },
  };
}

function makeBubbles(scene) {
  const light = new Vector3(-0.4, 0.8, 0.6).normalize();
  const geo = new SphereGeometry(1, 32, 24), R = Math.random, TAU = Math.PI * 2;
  return Array.from({ length: 14 }, (_, i) => {
    const mesh = new Mesh(geo, new ShaderMaterial({
      vertexShader: bubbleVert, fragmentShader: bubbleFrag,
      uniforms: { uTime: { value: 0 }, uPhase: { value: R() * TAU }, uLightDir: { value: light } },
      transparent: true, depthWrite: false, side: FrontSide,
    }));
    mesh.scale.setScalar(6 + R() * 18);
    const behind = needsCanvasForAlpha && i >= 7;
    mesh.position.set(40 + (R() - 0.5) * 420, -80 + R() * 710, behind ? -(80 + R() * 160) : 20 + R() * 140);
    mesh.userData = {
      driftX: (R() - 0.5) * 0.9, driftZ: (R() - 0.5) * 0.5, wobble: 0.3 + R() * 0.5,
      phase: R() * TAU, phaseZ: R() * TAU, resetY: -90 - R() * 20, topY: 640 + R() * 80,
    };
    scene.add(mesh);
    return mesh;
  });
}

// The bubbles bob in place. (They were written to rise as well, but never did.)
function bob(b, t) {
  const u = b.userData, p = b.position;
  b.material.uniforms.uTime.value = t;
  p.y += Math.sin(t * 0.4 + u.phase) * u.wobble * 0.3 + Math.sin(t * 0.9 + u.phaseZ) * u.wobble * 0.15;
  p.x += Math.sin(t * 0.22 + u.phase) * u.driftX + Math.cos(t * 0.37 + u.phase) * u.wobble * 0.35 + Math.sin(t * 0.61 + u.phaseZ) * u.driftX * 0.2;
  p.z += Math.cos(t * 0.18 + u.phaseZ) * u.driftZ + Math.sin(t * 0.31 + u.phaseZ) * u.wobble * 0.2;
  if (p.y > u.topY) { p.y = u.resetY; u.phase = Math.random() * Math.PI * 2; u.phaseZ = Math.random() * Math.PI * 2; }
}

function liveStatue(scene, renderer, el) {
  el.style.filter = [
    "drop-shadow(0 0 8px rgba(0,255,204,0.6))", "drop-shadow(0 0 22px rgba(0,255,204,0.38))",
    "drop-shadow(0 0 50px rgba(0,220,180,0.22))", "drop-shadow(0 0 100px rgba(0,180,150,0.1))",
  ].join(" ");
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromScene(new RoomEnvironment()).texture;
  scene.environment = envMap;
  pmrem.dispose();
  const lamp = (color, power, x, y, z) => { const l = new DirectionalLight(color, power); l.position.set(x, y, z); scene.add(l); return l; };
  const keyLight = lamp(0x99ccff, 4.5, 0, 800, 300);
  const keyLight2 = lamp(0xaaddff, 3.0, 200, 600, 100);
  const fillLight = lamp(0x4488cc, 1.2, -400, 200, 400);
  lamp(0x002244, 0.4, 200, 100, -500);
  scene.add(new AmbientLight(0x112233, 0.8));
  const glass = new MeshPhysicalMaterial({
    color: new Color(0x00ffcc), metalness: 0, roughness: 0.04, transmission: 0.98, thickness: 4, envMap, envMapIntensity: 4,
    transparent: true, opacity: 0.97, emissive: new Color(0x00ffcc), emissiveIntensity: 0.06, side: FrontSide,
  });
  let obj = null, angle = 0;
  const turn = () => { if (obj) obj.rotation.y = angle; };
  const loaded = loadModel("/Mary_Statue.glb").then((m) => { obj = standardPose(m.obj, 0, glass); turn(); scene.add(obj); });
  return {
    loaded,
    // Mobile: turned 10 degrees. Computers: turned by however much shows her to the viewer
    // at that same angle, since the camera there stands to one side (further on wide windows).
    turn(mobile, camera) {
      const seenFrom = (x, z) => Math.atan2(x - 110, z); // she stands at x = 110
      angle = -Math.PI / 18 + (mobile ? 0 : seenFrom(camera.position.x, camera.position.z) - seenFrom(0, 1200));
      turn();
    },
    shimmer(t) {
      // Dancing light — faster frequencies, wider swings
      keyLight.position.x  = Math.sin(t * 0.4) * 450 + Math.sin(t * 1.1) * 120;
      keyLight.position.z  = 300 + Math.cos(t * 0.35) * 300 + Math.cos(t * 0.9) * 80;
      // Math.abs() ensures each term only adds light, never subtracts — no dark flicker
      keyLight.intensity    = 2.5
                            + 5.0 * Math.abs(Math.sin(t * 1.1))
                            + 4.5 * Math.abs(Math.sin(t * 3.7))
                            + 4.0 * Math.abs(Math.sin(t * 7.3))
                            + 3.5 * Math.abs(Math.sin(t * 13.1))
                            + 3.0 * Math.abs(Math.sin(t * 23.7))
                            + 2.5 * Math.abs(Math.sin(t * 41.9))
                            + 2.0 * Math.abs(Math.sin(t * 67.3))
                            + 1.5 * Math.abs(Math.sin(t * 103.7))
                            + 1.1 * Math.abs(Math.sin(t * 157.3))
                            + 0.8 * Math.abs(Math.sin(t * 229.1))
                            + 0.5 * Math.abs(Math.sin(t * 331.7))
                            + 0.3 * Math.abs(Math.sin(t * 479.3))
                            + 0.2 * Math.abs(Math.sin(t * 691.1))
                            + 0.1 * Math.abs(Math.sin(t * 997.3))
                            + 0.05 * Math.abs(Math.sin(t * 1439.7));
      keyLight2.position.x = Math.sin(t * 0.38 + 1.4) * 380 + Math.cos(t * 1.0) * 100;
      keyLight2.position.z = 100 + Math.cos(t * 0.31 + 0.8) * 280 + Math.sin(t * 0.85) * 70;
      keyLight2.intensity   = 2.0
                            + 4.8 * Math.abs(Math.cos(t * 0.95 + 0.6))
                            + 4.2 * Math.abs(Math.cos(t * 4.2  + 0.9))
                            + 3.7 * Math.abs(Math.sin(t * 8.7  + 0.4))
                            + 3.2 * Math.abs(Math.sin(t * 16.4 + 1.1))
                            + 2.7 * Math.abs(Math.sin(t * 29.8 + 0.7))
                            + 2.2 * Math.abs(Math.cos(t * 53.1 + 1.5))
                            + 1.7 * Math.abs(Math.sin(t * 89.4 + 0.3))
                            + 1.3 * Math.abs(Math.cos(t * 131.7 + 0.9))
                            + 1.0 * Math.abs(Math.sin(t * 199.3 + 1.7))
                            + 0.7 * Math.abs(Math.cos(t * 283.1 + 0.5))
                            + 0.5 * Math.abs(Math.sin(t * 409.7 + 1.3))
                            + 0.3 * Math.abs(Math.cos(t * 593.3 + 0.8))
                            + 0.2 * Math.abs(Math.sin(t * 857.9 + 2.1))
                            + 0.1 * Math.abs(Math.cos(t * 1237.1 + 1.6))
                            + 0.05 * Math.abs(Math.sin(t * 1783.3 + 0.4));
      fillLight.intensity   = 1.2
                            + 2.0 * Math.abs(Math.sin(t * 2.3  + 0.5))
                            + 1.8 * Math.abs(Math.sin(t * 7.8  + 1.8))
                            + 1.5 * Math.abs(Math.sin(t * 19.2 + 0.9))
                            + 1.2 * Math.abs(Math.cos(t * 38.5 + 1.2))
                            + 0.9 * Math.abs(Math.sin(t * 71.3 + 0.4))
                            + 0.6 * Math.abs(Math.cos(t * 113.9 + 2.1))
                            + 0.4 * Math.abs(Math.sin(t * 173.7 + 0.7))
                            + 0.2 * Math.abs(Math.cos(t * 251.3 + 1.4))
                            + 0.1 * Math.abs(Math.sin(t * 367.1 + 0.9));
    },
  };
}

export function makeRule(host) {
  let renderer = null, scene = null, statue = null, bubbles = null, a = null, b = null, camera = null, ready = false, began = 0;
  let halo = null, video = null, screen = null, shown = -1;

  const build = () => {
    renderer = makeRenderer(false);
    renderer.domElement.style.zIndex = 3;
    host.el.appendChild(renderer.domElement);
    scene = new Scene();
    if (needsCanvasForAlpha) statue = liveStatue(scene, renderer, renderer.domElement);
    a = caustics(scene, 0, 1);
    b = caustics(scene, Math.PI * 0.7, 0.65);
    bubbles = makeBubbles(scene);
    if (statue) statue.loaded.then(() => { ready = true; }).catch((e) => console.warn("Statue load:", e));
    else ready = true;
  };

  if (!needsCanvasForAlpha) {
    halo = new Image(); halo.alt = ""; halo.src = PR + "statue_halo.png";
    halo.style.cssText = "position:absolute;z-index:1;pointer-events:none";
    video = document.createElement("video");
    Object.assign(video, { muted: true, loop: true, playsInline: true, preload: "auto", src: PR + "Mary_Statue_trim.webm" });
    // The video itself stays off the page and is painted onto a canvas: with this one and
    // the orb's both on the page, Chrome drops the whole screen to 30 frames a second.
    screen = document.createElement("canvas"); screen.width = 256; screen.height = 576;
    screen.style.cssText = "position:absolute;z-index:2";
    host.el.append(halo, screen);
  }

  const me = {
    layout() {
      const mobile = host.isMobile(), size = stageSize(mobile, true);
      if (halo) {
        const r = square(110, 146, 2.75, size, mobile), k = r.width / 1080;
        place(halo, r);
        // The video holds just the statue's part of the original 1080 frame
        const box = { left: r.left + 416 * k, top: r.top + 262 * k, width: 256 * k, height: 576 * k };
        place(screen, box); host.reflect(screen, box);
      }
      // everything the window can show of the scene, wherever she has moved to
      const s = host.seen(), crop = { left: s.left, top: 0, width: s.right - s.left, height: s.bottom };
      camera = siteCamera(size, mobile, crop);
      statue?.turn(mobile, camera);
      if (renderer) {
        renderer.setSize(crop.width * host.scale(), crop.height * host.scale(), false);
        place(renderer.domElement, crop);
      }
    },
    start() {
      if (!renderer) { build(); me.layout(); }
      if (video) { video.currentTime = 0; video.play().catch(() => {}); }
    },
    stop() { video?.pause(); },
    draw(now) {
      if (video && video.readyState >= 2 && video.currentTime !== shown) {
        shown = video.currentTime;
        const c = screen.getContext("2d");
        c.clearRect(0, 0, 256, 576);
        c.drawImage(video, 0, 0, 256, 576);
      }
      if (!ready) return;
      began ||= now;
      const t = (now - began) / 1000;
      a.update(t); b.update(t);
      a.mat.opacity = 0.11 + 0.05 * Math.sin(t * 0.75);
      b.mat.opacity = a.mat.opacity * 0.85;
      b.mesh.rotation.z = Math.PI * 0.08 + t * 0.015;
      statue?.shimmer(t);
      for (const x of bubbles) bob(x, t);
      renderer.render(scene, camera);
    },
    dispose() { renderer?.dispose(); },
  };
  return me;
}
