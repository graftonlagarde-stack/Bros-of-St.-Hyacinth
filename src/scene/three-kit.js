// Shared 3D plumbing: model loading, the figures' standard size, and the few
// drawing surfaces every page takes turns with (instead of one per page).
import {
  Box3, MathUtils, NoToneMapping, PerspectiveCamera, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { needsCanvasForAlpha } from "../lib/browser";
import { cameraSpot } from "./layout";

const files = {};
// One download per file; each caller gets its own copy of the model
export async function loadModel(url) {
  files[url] ??= fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); })
    .catch((e) => { delete files[url]; throw e; });
  const gltf = await new GLTFLoader().parseAsync(await files[url], "/");
  return { obj: gltf.scene, clip: gltf.animations[0] };
}

export function preloadModels(safari) {
  const list = ["/Idle_To_Push_Up.glb", "/Push_Up.glb", "/Warming_Up.glb", "/Talking_On_A_Cell_Phone.glb", "/Talking.glb", "/Praying.glb"];
  if (safari) list.push("/Mary_Statue.glb");
  return list.reduce((p, url) => p.then(() => {
    files[url] ??= fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); }).catch((e) => { delete files[url]; throw e; });
    return files[url].catch(() => {});
  }), Promise.resolve());
}

// The size and footing every figure on the site shares
export function standardPose(obj, rotationY, material) {
  obj.traverse((c) => { if (c.isMesh) { c.material = material; c.frustumCulled = false; } });
  const size = new Box3().setFromObject(obj).getSize(new Vector3());
  const worldH = 2 * Math.tan(MathUtils.degToRad(20)) * 600;
  const s1 = (worldH * 0.65) / size.y, s2 = s1 * 1.495;
  obj.scale.setScalar(s2);
  const box = new Box3().setFromObject(obj);
  obj.position.set(110, -box.min.y - size.y * (s2 - s1) + 70, 0);
  obj.rotation.y = rotationY;
  return obj;
}

export function siteCamera({ W, H }, isMobile, crop) {
  const cam = new PerspectiveCamera(40, W / H, 0.1, 5000);
  const c = cameraSpot(W, isMobile);
  cam.position.set(c.x, c.y, c.z);
  cam.lookAt(0, 160, 0);
  if (crop) cam.setViewOffset(W, H, crop.left, crop.top, crop.width, crop.height);
  cam.updateMatrixWorld();
  return cam;
}

export function makeRenderer(antialias) {
  const r = new WebGLRenderer({ alpha: true, antialias });
  r.setPixelRatio(1);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = SRGBColorSpace;
  r.toneMapping = NoToneMapping;
  r.domElement.style.cssText = "position:absolute;pointer-events:none";
  return r;
}

// Two surfaces for the figures: one for the page arriving, one for the page fading out
const pool = [];
export function borrowStage(owner) {
  let s = pool.find((p) => p.owner === owner) || pool.find((p) => !p.owner && p.was === owner) || pool.find((p) => !p.owner);
  if (!s && pool.length < 2) pool.push((s = { renderer: makeRenderer(!needsCanvasForAlpha) }));
  if (!s) { s = pool.find((p) => p.owner !== owner && !p.owner.wanted()) || pool[0]; s.owner.robbed(); }
  s.owner = owner; s.was = owner;
  return s.renderer;
}
export function returnStage(owner) {
  const s = pool.find((p) => p.owner === owner);
  if (!s) return;
  s.owner = null;
  s.renderer.domElement.remove();
}
