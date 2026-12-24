// Safari's live 3D orb, exactly as it has always been drawn there.
import {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, AnimationMixer, Box3, Clock, Color, DoubleSide, EdgesGeometry, LineBasicMaterial, LineSegments, MeshStandardMaterial, PerspectiveCamera, PointLight, SRGBColorSpace, Scene, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export function startOrb(canvas) {
  const parent = canvas.parentElement;
  const W = parent.offsetWidth || 220, H = parent.offsetHeight || 220;
  let animId = 0, stopped = false, renderer = null;

  renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(W, H);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 3.5;

  const scene = new Scene();
  const cam = new PerspectiveCamera(42, W / H, 0.1, 1000);
  cam.position.set(0, 0, 3.2);

  // Ambient — warm yellow-green tint
  const ambLight = new AmbientLight(0xccff44, 0.12);
  scene.add(ambLight);
  // Key — bright yellow-lime from top-front-right
  const keyLight = new PointLight(0xeeff44, 10.0, 20);
  keyLight.position.set(2, 3, 4);
  scene.add(keyLight);
  // Fill — deep green
  const fillLight = new PointLight(0x44cc00, 1.2, 20);
  fillLight.position.set(-2, -1, 2);
  scene.add(fillLight);
  // Rim — yellow-green from behind for edge shine
  const rimLight = new PointLight(0x88cc00, 1.5, 20);
  rimLight.position.set(0, -3, -3);
  scene.add(rimLight);
  // Top highlight — bright specular for Xbox orb top-left shine
  const topLight = new PointLight(0xffffff, 2.0, 10);
  topLight.position.set(-1, 4, 3);
  scene.add(topLight);

  const clock = new Clock();
  const loader = new GLTFLoader();
  loader.load("/Hyacinth_Sphere.glb", (gltf) => {
    const model = gltf.scene;
    const box = new Box3().setFromObject(model);
    const centre = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    model.position.sub(centre);
    model.scale.setScalar(2.0 / maxDim);
    model.rotation.set(0, -Math.PI / 2, 0);

    model.traverse(child => {
      if (!child.isMesh) return;
      const orig = child.material;
      const isTrans = orig && orig.name === 'Material.002';

      if (isTrans) {
        // Outer shell — increased opacity, still transparent
        child.material = new MeshStandardMaterial({
          color:             new Color(0.55, 0.95, 0.05),
          emissive:          new Color(0.18, 0.45, 0.0),
          emissiveIntensity: 0.6,
          metalness:         0.1,
          roughness:         0.02,
          transparent:       true,
          opacity:           0.35,
          side:              DoubleSide,
          depthWrite:        false,
        });
        // EdgesGeometry — hard edges only (cross contours), blurred via CSS
        const edgesGeo = new EdgesGeometry(child.geometry, 15);
        const edgesMat = new LineBasicMaterial({
          color:       0xccff00,
          transparent: true,
          opacity:     0.75,
          blending:    AdditiveBlending,
          depthWrite:  false,
          linewidth:   2,
        });
        const edgesMesh = new LineSegments(edgesGeo, edgesMat);
        child.add(edgesMesh);
      } else {
        // Inner orb — restored to reference values
        child.material = new MeshStandardMaterial({
          color:             new Color(0.30, 0.80, 0.0),
          emissive:          new Color(0.05, 0.20, 0.0),
          emissiveIntensity: 0.3,
          metalness:         0.1,
          roughness:         0.02,
          transparent:       false,
          opacity:           1.0,
          side:              DoubleSide,
        });
      }
    });

    scene.add(model);

    let mixer = null;
    if (gltf.animations && gltf.animations.length) {
      mixer = new AnimationMixer(model);
      gltf.animations.forEach(clip => mixer.clipAction(clip).play());
    }
    const FRAME_MS = 1000 / 30;
    let last = 0;
    // The orb's box changes size only when the menu folds or the window changes
    let room = [W, H];
    const watch = new ResizeObserver(() => { room = [parent.offsetWidth, parent.offsetHeight]; });
    watch.observe(parent);
    function animate(now) {
      if (stopped) { watch.disconnect(); return; }
      animId = requestAnimationFrame(animate);
      const [cW, cH] = room;
      if (cW > 0 && cH > 0 && cam.aspect !== cW / cH) {
        renderer.setSize(cW, cH);
        cam.aspect = cW / cH;
        cam.updateProjectionMatrix();
      }
      if (now - last < FRAME_MS) return;
      last = now - ((now - last) % FRAME_MS);
      const dt = clock.getDelta();
      if (mixer) mixer.update(dt);
      model.position.y = Math.sin(clock.elapsedTime * 0.9) * 0.06;
      renderer.render(scene, cam);
    }
    if (!stopped) animate(0);
  }, undefined, (err) => console.warn("Orb load:", err));

  return () => { stopped = true; cancelAnimationFrame(animId); renderer.dispose(); };
}
