// Safari (and every browser on iPhone). It has always drawn the figures live as pale
// green wireframes. Same drawing, same numbers; the difference is that only the part
// of the screen the figure can reach is drawn, on a surface shared between pages.
import {
  AdditiveBlending, AnimationMixer, AnimationUtils, BoxGeometry, CanvasTexture, Euler, Group,
  LoopOnce, MathUtils, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Scene, Vector3,
} from "three";
import { boxOnScreen, crossShift, place, stageSize } from "./layout";
import { borrowStage, loadModel, makeRenderer, returnStage, siteCamera, standardPose } from "./three-kit";

const deg = MathUtils.degToRad;
const wire = (extra) => new MeshBasicMaterial({
  color: 0x00ffcc, wireframe: true, transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, ...extra,
});

// Everything a live figure needs apart from its own movement
function stagedFigure(host, { reach, setup, extra = {} }) {
  const scene = new Scene();
  let renderer = null, crop = null, camera = null, model = null, loading = null, showing = false, lastDraw = 0;
  const attach = () => {
    renderer = borrowStage(me);
    host.el.appendChild(renderer.domElement);
    renderer.domElement.style.zIndex = 2;
    fit();
  };
  const fit = () => {
    if (!renderer || !crop) return;
    const k = host.scale();
    renderer.setSize(crop.width * k, crop.height * k, false);
    place(renderer.domElement, crop); host.reflect(renderer.domElement, crop);
  };
  const me = {
    wanted: () => showing,
    robbed: () => { renderer = null; },
    layout() {
      const mobile = host.isMobile(), size = stageSize(mobile, host.fullH);
      crop = boxOnScreen(reach, size, mobile, host.seen());
      camera = siteCamera(size, mobile, crop);
      model?.turn(mobile);
      fit();
      extra.layout?.(size, mobile);
    },
    prepare: () => (loading ??= setup(scene, host.isMobile())
      .then((m) => { model = m; model.turn(host.isMobile()); lastDraw = 0; model.restart(); })
      .catch((e) => { loading = null; console.warn("Figure load:", e); })),
    start() {
      showing = true; lastDraw = 0;
      me.prepare().then(() => { if (showing && model && !renderer) attach(); });
      if (model) model.restart();
    },
    stop() { showing = false; returnStage(me); renderer = null; },
    draw(now) {
      const dt = lastDraw ? (now - lastDraw) / 1000 : 0;
      lastDraw = now;
      extra.draw?.(now, dt);
      if (!model || !renderer) return;
      model.step(dt, showing);
      renderer.render(scene, camera);
    },
    dispose() { returnStage(me); extra.dispose?.(); },
  };
  return me;
}

export const makeWireFigure = (host, url) => stagedFigure(host, {
  reach: { x: [-110, 330], y: [-110, 420], z: [-200, 200] },
  async setup(scene) {
    const { obj, clip } = await loadModel(url);
    standardPose(obj, 0, wire());
    scene.add(obj);
    const mixer = new AnimationMixer(obj);
    const action = mixer.clipAction(clip);
    return {
      turn: (mobile) => { obj.rotation.y = mobile ? deg(-5) : -Math.PI / 6; },
      restart: () => { mixer.stopAllAction(); action.time = 0; action.play(); },
      step: (dt) => mixer.update(dt),
    };
  },
});

const rootBone = (obj) => {
  let named = null, first = null;
  obj.traverse((c) => {
    if (!c.isBone) return;
    first ??= c;
    if (!named && /hips|pelvis|root|spine/.test(c.name.toLowerCase())) named = c;
  });
  return named || first;
};

export const makeWireWorkout = (host) => stagedFigure(host, {
  reach: { x: [-300, 520], y: [-110, 420], z: [-330, 330] },
  async setup(scene) {
    const [a, b] = await Promise.all([loadModel("/Idle_To_Push_Up.glb"), loadModel("/Push_Up.glb")]);
    const material = wire();
    for (const m of [a, b]) { standardPose(m.obj, 0, material); scene.add(m.obj); }
    const intro = new AnimationMixer(a.obj), loop = new AnimationMixer(b.obj);
    const introAct = intro.clipAction(a.clip); introAct.setLoop(LoopOnce, 1); introAct.clampWhenFinished = true;
    const loopAct = loop.clipAction(b.clip);
    let looping = false, joined = false;

    intro.addEventListener("finished", () => {
      loop.stopAllAction(); loopAct.time = 0; loopAct.play(); loop.update(0);
      if (!joined) {
        // Line the push-up up with exactly where the walk-in ended (first time only, as before)
        joined = true;
        introAct.time = a.clip.duration; intro.update(0);
        const ia = rootBone(a.obj), ib = rootBone(b.obj);
        ia.updateWorldMatrix(true, false); ib.updateWorldMatrix(true, false);
        b.obj.position.add(ia.getWorldPosition(new Vector3()).sub(ib.getWorldPosition(new Vector3())));
      }
      a.obj.visible = false; b.obj.visible = true; looping = true;
    });
    return {
      turn: (mobile) => { a.obj.rotation.y = b.obj.rotation.y = mobile ? deg(-25) : deg(-50); },
      restart: () => {
        looping = false; a.obj.visible = true; b.obj.visible = false;
        intro.stopAllAction(); introAct.reset().play();
      },
      step: (dt) => (looping ? loop : intro).update(Math.min(dt, 0.05)),
    };
  },
});

// ── Bible page: glittering cross and the kneeling figure ─────────────────────
function makeCross(host) {
  const renderer = makeRenderer(false);
  const el = renderer.domElement;
  // (in a holder of its own, so the colour split leaves its glow alone)
  const holder = document.createElement("div");
  holder.style.cssText = "position:absolute;inset:0;z-index:1";
  el.style.filter = "drop-shadow(0 0 10px rgba(180,220,255,0.88)) drop-shadow(0 0 3px rgba(255,255,255,0.75))";
  holder.appendChild(el);
  host.el.appendChild(holder);

  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d"), tex = new CanvasTexture(cv);
  const rng = (s) => { const x = Math.sin(s) * 43758.5453; return x - Math.floor(x); };
  const glitter = (time) => {
    g.clearRect(0, 0, 128, 128);
    const grd = g.createLinearGradient(0, 0, 128, 128);
    grd.addColorStop(0, "#e8eef2"); grd.addColorStop(0.4, "#ffffff"); grd.addColorStop(0.7, "#d4e4f0"); grd.addColorStop(1, "#f0f4f8");
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 60; i++) {
      const tx = time * 0.7 + i * 1.3;
      const x = rng(tx) * 128, y = rng(tx + 99) * 128, r = rng(tx + 17) * 3 + 0.5;
      const a = (Math.sin(time * (2 + rng(i) * 4) + i) * 0.5 + 0.5) * 0.9 + 0.1;
      const s = g.createRadialGradient(x, y, 0, x, y, r * 4);
      s.addColorStop(0, `rgba(255,255,255,${a})`); s.addColorStop(0.3, `rgba(210,230,245,${a * 0.5})`); s.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = s; g.beginPath(); g.arc(x, y, r * 4, 0, Math.PI * 2); g.fill();
    }
    tex.needsUpdate = true;
  };

  const material = new MeshBasicMaterial({ map: tex, transparent: true, opacity: 1, blending: AdditiveBlending, depthWrite: false });
  const scene = new Scene();
  let group = null, camera = null, groundY = null, elapsed = 0, dims = null;

  const build = (size, mobile) => {
    dims = { size, mobile };
    if (group) scene.remove(group);
    group = new Group();
    const h = mobile ? 279 : 230, w = mobile ? 153 : 125, t = mobile ? 30 : 23;
    const up = new Mesh(new BoxGeometry(t, h, t), material); up.position.y = h / 2;
    const across = new Mesh(new BoxGeometry(w, t, t), material.clone()); across.position.y = h * 0.7;
    group.add(up, across);
    const x = mobile ? 0 : crossShift() - 160 * ((2 * Math.tan(deg(20)) * 660) / size.W), y = groundY ?? 110;
    group.position.set(x, y, 0);
    scene.add(group);
    const crop = boxOnScreen({ x: [x - w / 2 - t, x + w / 2 + t], y: [y - 4, y + h + 4], z: [-w / 2 - t, w / 2 + t] }, size, mobile, host.seen());
    camera = siteCamera(size, mobile, crop);
    group.rotation.y = Math.atan2(camera.position.x - x, camera.position.z);
    renderer.setSize(crop.width * host.scale(), crop.height * host.scale(), false);
    place(el, crop);
  };
  return {
    layout: build,
    ground(y) { groundY = y + 180; if (dims) build(dims.size, dims.mobile); },
    draw(_, dt) {
      if (groundY === null) return;
      elapsed += Math.min(dt, 0.05);
      glitter(elapsed);
      material.opacity = 0.88 + Math.sin(elapsed * 4.1) * 0.08 + Math.sin(elapsed * 11.3) * 0.04;
      renderer.render(scene, camera);
    },
    dispose() { renderer.dispose(); },
  };
}

export function makeWirePraying(host) {
  const cross = makeCross(host);
  return stagedFigure(host, {
    reach: { x: [-110, 330], y: [-110, 420], z: [-200, 200] },
    extra: cross,
    async setup(scene, mobile) {
      const { obj, clip } = await loadModel("/Praying.glb");
      standardPose(obj, 0, wire({ depthTest: !mobile }));
      scene.add(obj);
      cross.ground(obj.position.y);
      return prayingMotion(obj, clip);
    },
  });
}

// Kneels at half speed, settles with a small spring, then sways. Same steps as always.
function prayingMotion(obj, clip) {
  const mixer = new AnimationMixer(obj);
  const action = mixer.clipAction(AnimationUtils.subclip(clip, "intro", 0, 45, 30));
  action.setLoop(LoopOnce, 1); action.clampWhenFinished = true; action.timeScale = 0.5;

  const pick = (re, not) => { const r = []; obj.traverse((c) => { const n = c.name.toLowerCase(); if (c.isBone && re.test(n) && !(not && not.test(n))) r.push(c); }); return r; };
  const feet = pick(/foot|toe|ankle/).map((bone) => ({ bone, spot: new Vector3() }));
  const lean = pick(/spine|chest|thigh|upleg/).map((bone) => ({ bone, base: bone.quaternion.clone() }));
  const arms = pick(/arm|shoulder|elbow|hand/).map((bone) => ({ bone, base: new Quaternion(), x: 0, y: 0, vx: 0, vy: 0 }));
  const rnd = (a, b) => a + Math.random() * b, TAU = Math.PI * 2;
  const idle = pick(/spine|neck|head|shoulder|arm|hand|clavicle/, /knee|foot|toe|ankle|leg|thigh/).map((bone) => ({
    bone, base: new Quaternion(),
    x: [rnd(0, TAU), rnd(0.31, 0.18), rnd(0, TAU), rnd(0.71, 0.22), rnd(0.008, 0.006)],
    z: [rnd(0, TAU), rnd(0.27, 0.15), rnd(0, TAU), rnd(0.63, 0.19), rnd(0.006, 0.005)],
  }));
  const lower = pick(/knee|foot|toe|ankle/).map((bone) => ({ bone, spot: new Vector3() }));

  const restY = obj.position.y, STIFF = 90, DAMP = 18, KICK = 44;
  const q = new Quaternion(), e = new Euler(), xAxis = new Vector3(1, 0, 0), inv = new Matrix4(), v = new Vector3();
  let phase = "intro", vel = 0, disp = 0, bounceT = 0, breathT = 0, introT = 0;

  const remember = (list) => list.forEach((f) => { f.bone.updateWorldMatrix(true, false); f.bone.getWorldPosition(f.spot); });
  const pin = (list) => list.forEach((f) => {
    const p = f.bone.parent; if (!p) return;
    p.updateWorldMatrix(true, false);
    f.bone.position.copy(v.copy(f.spot).applyMatrix4(inv.copy(p.matrixWorld).invert()));
  });
  const wave = ([p1, f1, p2, f2, a], t) =>
    (Math.sin(t * f1 * TAU + p1) - Math.sin(p1)) * a + (Math.sin(t * f2 * TAU + p2) - Math.sin(p2)) * a * 0.5;

  const settle = () => {
    if (phase !== "intro") return;
    phase = "bounce"; vel = KICK; disp = 0; bounceT = 0;
    remember(feet);
    lean.forEach((l) => l.base.copy(l.bone.quaternion));
    arms.forEach((a) => { a.base.copy(a.bone.quaternion); a.x = a.y = a.vx = a.vy = 0; });
  };
  mixer.addEventListener("finished", settle);

  return {
    turn: (mobile) => { obj.rotation.y = mobile ? deg(-170) : deg(-195); },
    restart() {
      mixer.stopAllAction(); action.reset(); action.timeScale = 0.5; action.play();
      phase = "intro"; vel = disp = bounceT = breathT = introT = 0; obj.position.y = restY;
    },
    step(dt, showing) {
      dt = Math.min(dt, 0.05);
      mixer.update(dt);
      if (!showing) return;
      if (phase === "intro" && (introT += dt) >= 3) settle();
      if (phase === "bounce") {
        bounceT += dt;
        const force = -STIFF * disp - DAMP * vel;
        vel += force * dt; disp += vel * dt; obj.position.y = restY + disp;
        const t = Math.min(bounceT / 1.2, 1);
        q.setFromAxisAngle(xAxis, (disp / KICK) * 0.07 * (1 - t * t));
        lean.forEach((l) => l.bone.quaternion.copy(l.base).multiply(q));
        arms.forEach((a) => {
          const push = force * 0.004;
          a.vx += (-8 * a.x - 2.5 * a.vx + push) * dt; a.x += a.vx * dt;
          a.vy += (-8 * a.y - 2.5 * a.vy + push * 0.5) * dt; a.y += a.vy * dt;
          a.bone.quaternion.copy(a.base).multiply(q.setFromEuler(e.set(a.x * (1 - t) * 0.35, a.y * (1 - t) * 0.2, 0)));
        });
        pin(feet);
        if (Math.abs(disp) < 0.8 && Math.abs(vel) < 0.8) {
          obj.position.y = restY;
          idle.forEach((i) => i.base.copy(i.bone.quaternion));
          remember(lower);
          lean.forEach((l) => l.bone.quaternion.copy(l.base));
          disp = vel = breathT = 0; phase = "breathing";
        }
      }
      if (phase === "breathing") {
        breathT += dt;
        idle.forEach((i) => i.bone.quaternion.copy(i.base).multiply(q.setFromEuler(e.set(wave(i.x, breathT), 0, wave(i.z, breathT)))));
        pin(lower);
      }
    },
  };
}
