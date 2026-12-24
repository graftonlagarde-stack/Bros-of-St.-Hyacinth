// Chrome, Firefox and Edge. These used to be six videos (about 90 MB). The videos
// were recordings of these same small models, so the models are now drawn live with
// the recording's own camera, colour, size and timing: 1080-dot frame, 30 a second.
import { AnimationMixer, Euler, MathUtils, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene } from "three";
import { PR } from "../lib/browser";
import { crossShift, place, square, stageSize } from "./layout";
import { borrowStage, loadModel, returnStage, standardPose } from "./three-kit";

const deg = MathUtils.degToRad;
const REC = 1080, DIST = 802.6;
const lens = (h = 825, x = 110, y = 143.4) => ({ h, x, y });

// crop: the part of the 1080 frame the figure ever reaches
const CLIPS = {
  boards: { crop: [350, 212, 432, 676], parts: [{ url: "/Talking_On_A_Cell_Phone.glb", rot: 5, frames: 1118, lens: lens() }] },
  meet: { crop: [314, 206, 388, 646], parts: [{ url: "/Talking.glb", rot: 5, frames: 145, lens: lens() }] },
  topcharts: { crop: [304, 202, 496, 670], parts: [{ url: "/Warming_Up.glb", rot: 5, frames: 190, lens: lens() }] },
  workout: {
    crop: [340, 254, 412, 656],
    parts: [
      { url: "/Idle_To_Push_Up.glb", rot: -20, frames: 79, once: true, lens: lens(875.8, 103.9, 144.9) },
      { url: "/Push_Up.glb", rot: -20, frames: 48, lens: lens() },
    ],
  },
  audio: { crop: [364, 220, 336, 668], parts: [{ url: "/Praying.glb", rot: -164.7, frames: 90, once: true, speed: 0.5, offset: 0, lens: lens() }] },
};

function cameraFor(l, [x, y, w, h]) {
  const cam = new PerspectiveCamera((2 * Math.atan(l.h / 2 / DIST) * 180) / Math.PI, 1, 1, 5000);
  cam.position.set(l.x, l.y, DIST);
  cam.setViewOffset(REC, REC, x, y, w, h);
  cam.updateMatrixWorld();
  return cam;
}

export function makeVideoLookFigure(host, name, extras = {}) {
  const { crop, parts } = CLIPS[name];
  const material = new MeshBasicMaterial({
    color: 0x00ffff, wireframe: true, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false,
  });
  let ready = null, began = 0, showing = false, renderer = null, box = null;

  const load = () => Promise.all(parts.map(async (p) => {
    const { obj, clip } = await loadModel(p.url);
    standardPose(obj, deg(p.rot), material);
    const scene = new Scene(); scene.add(obj);
    const mixer = new AnimationMixer(obj);
    mixer.clipAction(clip).play();
    return { ...p, obj, scene, mixer, clip, camera: cameraFor(p.lens, crop) };
  })).then((r) => { ready = r; began = performance.now(); extras.onReady?.(r); })
    .catch((e) => { loading = null; console.warn("Figure load:", e); });
  let loading = null;

  const attach = () => {
    renderer = borrowStage(me);
    renderer.setSize(crop[2], crop[3], false);
    host.el.appendChild(renderer.domElement);
    renderer.domElement.style.zIndex = 2;
    renderer.domElement.style.filter = "";
    if (box) { place(renderer.domElement, box); host.reflect(renderer.domElement, box); }
  };

  const me = {
    wanted: () => showing,
    robbed: () => { renderer = null; },
    layout() {
      const mobile = host.isMobile(), size = stageSize(mobile, host.fullH);
      const sq = square(110, 146, 2.75, size, mobile), k = sq.width / REC;
      box = { left: sq.left + crop[0] * k, top: sq.top + crop[1] * k, width: crop[2] * k, height: crop[3] * k };
      if (renderer) { place(renderer.domElement, box); host.reflect(renderer.domElement, box); }
      extras.layout?.(size, mobile);
    },
    prepare: () => (loading ??= load()),
    start() {
      showing = true; began = performance.now();
      // A drawing surface is taken only once there is something to draw on it
      me.prepare().then(() => { if (showing && ready && !renderer) attach(); });
      extras.start?.();
    },
    stop() { showing = false; returnStage(me); renderer = null; extras.stop?.(); },
    draw(now) {
      extras.draw?.(now);
      if (!ready || !renderer) return;
      let frame = Math.max(0, Math.floor(((now - began) / 1000) * 30)), p = ready[0], i = 0;
      while (p.once && frame >= p.frames && ready[i + 1]) { frame -= p.frames; p = ready[++i]; }
      const over = p.once ? frame - (p.frames - 1) : 0;
      frame = p.once ? Math.min(frame, p.frames - 1) : frame % p.frames;
      const t = (frame * (p.speed || 1) + (p.offset ?? 1)) / 30;
      p.mixer.setTime(p.once ? Math.min(t, p.clip.duration - 1e-4) : t % p.clip.duration);
      if (over > 0) extras.after?.(p, over / 30);
      renderer.render(p.scene, p.camera);
    },
    dispose() { returnStage(me); },
  };
  return me;
}

// Bible page: the cross with its flickering glow, and the kneeling figure, who
// settles and then sways very slightly.
export function makePrayingVideoLook(host) {
  const glow = new Image(), cross = new Image();
  for (const im of [glow, cross]) {
    im.alt = "";
    im.style.cssText = "position:absolute;z-index:1;pointer-events:none";
    host.el.appendChild(im);
  }
  // The glow is drawn once at full strength; only its opacity flickers, which costs
  // nothing. (It used to be recalculated from scratch on every frame.)
  glow.style.filter = "drop-shadow(0 0 10px rgba(180,220,255,1)) drop-shadow(0 0 3px rgba(255,255,255,0.6)) drop-shadow(0 0 24px rgba(180,220,255,0.4))";
  glow.style.willChange = "opacity";
  cross.onload = () => me.layout();
  glow.src = cross.src = PR + "Cross.png";

  let since = 0, posed = false;
  const bones = [];
  const e = new Euler(), q = new Quaternion();
  const rnd = (a, b) => a + Math.random() * b;

  const me = makeVideoLookFigure(host, "audio", {
    onReady([p]) {
      p.obj.traverse((c) => {
        const n = c.name.toLowerCase();
        if (!c.isBone || !/spine|neck|head|shoulder|arm|hand|clavicle/.test(n)) return;
        bones.push({
          bone: c,
          x: [rnd(0, 6.283), rnd(0.31, 0.18), rnd(0, 6.283), rnd(0.71, 0.22), rnd(0.008, 0.006)],
          z: [rnd(0, 6.283), rnd(0.27, 0.15), rnd(0, 6.283), rnd(0.63, 0.19), rnd(0.006, 0.005)],
        });
      });
    },
    // Once he has knelt, remember the pose and sway around it
    after(p, t) {
      if (!posed) { posed = true; for (const b of bones) b.base = b.bone.quaternion.clone(); }
      const w = ([p1, f1, p2, f2, a]) =>
        (Math.sin(t * f1 * 6.283 + p1) - Math.sin(p1)) * a + (Math.sin(t * f2 * 6.283 + p2) - Math.sin(p2)) * a * 0.5;
      for (const b of bones) b.bone.quaternion.copy(b.base).multiply(q.setFromEuler(e.set(w(b.x), 0, w(b.z))));
    },
    layout(size, mobile) {
      const aspect = cross.naturalWidth && cross.naturalHeight ? cross.naturalWidth / cross.naturalHeight : 1;
      const r = mobile ? square(1, 161, 2.9, size, true, aspect) : square(-102 + crossShift(), 153, 2.4, size, false, aspect);
      place(glow, r); place(cross, r);
    },
    start() { since = 0; posed = false; },
    draw(now) {
      since ||= now;
      const t = (now - since) / 1000;
      glow.style.opacity = Math.max(0, Math.min(1, 0.88 + Math.sin(t * 4.1) * 0.08 + Math.sin(t * 11.3) * 0.04 + Math.sin(t * 23.7) * 0.02)).toFixed(3);
    },
  });
  return me;
}
