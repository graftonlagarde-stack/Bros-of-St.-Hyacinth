import { useCallback, useEffect, useRef, useState } from "react";
import { PR, needsCanvasForAlpha } from "../lib/browser";
import { pauseIfHidden, useVisibilityChange } from "../lib/hooks";

// Renders the correct single source for the current browser.
export function VideoSource({ name }) {
  return needsCanvasForAlpha
    ? <source src={PR + name + ".mov"} type='video/mp4; codecs="hvc1"' />
    : <source src={PR + name + ".webm"} type="video/webm" />;
}

// For Safari (MOV path): drives a canvas that draws from an opacity:0 video element.
// The video must be visible in the DOM (opacity:0, not display:none) for Safari to
// continue decoding frames. The canvas receives the correctly composited output.
// For non-Safari (WebM path): no-op — the video element renders correctly on its own.
export function useVideoCanvas(videoRef, canvasRef, { circular = false, visibleRef = null } = {}) {
  useEffect(() => {
    if (!needsCanvasForAlpha) return;
    let cancelled = false;
    let rafId;
    let sizeSet = false;

    const drawFrame = () => {
      if (cancelled) return;
      const vid = videoRef.current;
      const cvs = canvasRef.current;
      if (!vid || !cvs || vid.readyState < 2) return;
      if (visibleRef && !visibleRef.current) {
        if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(drawFrame);
        return;
      }
      const ctx = cvs.getContext("2d");
      if (!sizeSet || cvs.width !== vid.videoWidth || cvs.height !== vid.videoHeight) {
        cvs.width = vid.videoWidth;
        cvs.height = vid.videoHeight;
        sizeSet = true;
      }
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      if (circular) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cvs.width/2, cvs.height/2, Math.min(cvs.width, cvs.height)/2, 0, Math.PI*2);
        ctx.clip();
      }
      ctx.drawImage(vid, 0, 0, cvs.width, cvs.height);
      if (circular) ctx.restore();
      if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(drawFrame);
    };

    const start = () => {
      if (cancelled) return;
      const vid = videoRef.current;
      const cvs = canvasRef.current;
      if (!vid || !cvs) { rafId = requestAnimationFrame(start); return; }
      if (vid.requestVideoFrameCallback) {
        vid.requestVideoFrameCallback(drawFrame);
      } else {
        const rafLoop = () => {
          if (cancelled) return;
          rafId = requestAnimationFrame(rafLoop);
          drawFrame();
        };
        rafLoop();
      }
    };
    rafId = requestAnimationFrame(start);
    return () => { cancelled = true; cancelAnimationFrame(rafId); };
  }, []);
}

// Shared video backdrop. Positions a <video> by projecting world-space coordinates
// through the exact same Three.js camera the original GLB component used.
export function VideoBackdrop({ visible, isMobile, fullH = false, src, worldX, worldY, worldZ,
                         scale, containerStyle, extraStyle, videoRef: extVideoRef, children,
                         onMetadata }) {
  const [opacity, setOpacity] = useState(0);
  const [pos, setPos]         = useState(null);
  const internalRef           = useRef(null);
  const videoRef              = extVideoRef || internalRef;
  const canvasRef             = useRef(null);
  const visibleRef            = useRef(visible);

  useVideoCanvas(videoRef, canvasRef, { visibleRef });

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  // Restart from frame 0 each time the page opens, pause when it closes
  useVisibilityChange(visible,
    () => { const vid = videoRef.current; if (vid) { vid.currentTime = 0; vid.play().catch(() => {}); } },
    () => { const vid = videoRef.current; if (vid) vid.pause(); });

  const calcPos = useCallback(() => {
    const vid = videoRef.current;
    const aspect = (vid?.videoWidth && vid?.videoHeight)
      ? vid.videoWidth / vid.videoHeight : 1;
    projectWithThree(worldX, worldY, worldZ, 300, scale, isMobile, fullH).then(r => {
      const h = r.projH;
      const w = h * aspect;
      setPos({ left: r.cssLeft - w/2, top: r.cssTop - h/2, width: w, height: h });
    });
  }, [worldX, worldY, worldZ, scale, isMobile, fullH]);

  useEffect(() => {
    calcPos();
    window.addEventListener("resize", calcPos);
    return () => window.removeEventListener("resize", calcPos);
  }, [calcPos]);

  // Shared style for both the video (opacity:0 in Safari) and the canvas overlay
  const elStyle = pos ? {
    position: "absolute",
    left: pos.left, top: pos.top, width: pos.width, height: pos.height,
    ...extraStyle,
  } : null;

  return (
    <div style={{
      position: "fixed",
      pointerEvents: "none",
      zIndex: -1,
      opacity,
      transition: "opacity 0.5s ease",
      ...containerStyle,
    }}>
      {elStyle && (<>
        <video
          ref={videoRef}
          autoPlay muted loop playsInline preload="auto"
          onPlay={pauseIfHidden(visibleRef)}
          onLoadedMetadata={() => { calcPos(); onMetadata?.(); }}
          style={{
            ...elStyle,
            // Safari: keep in DOM for frame decoding but invisible — canvas draws instead
            opacity: !needsCanvasForAlpha ? 1 : 0,
          }}
        >
          <VideoSource name={src.replace(PR,"").replace(".webm","")} />
        </video>
        {/* Safari canvas overlay — draws video frames with correct alpha */}
        {!!needsCanvasForAlpha && (
          <canvas ref={canvasRef} style={{...elStyle, pointerEvents:"none"}} />
        )}
      </>)}
      {children}
    </div>
  );
}
// This is the only way to guarantee the result matches the original Three.js rendering.
// Three.js is already in the bundle (used by the cross and original GLB components),
// so the lazy import just retrieves the cached module — no extra download.
export let _threeCache = null;
export function projectWithThree(worldX, worldY, worldZ, worldH, scale, isMobile, fullH) {
  const load = _threeCache
    ? Promise.resolve(_threeCache)
    : import("three").then(m => { _threeCache = m; return m; });

  return load.then(THREE => {
    // Canvas dimensions — identical to what each original component used
    const W = isMobile ? window.innerWidth : (window.innerWidth - 224);
    const H = isMobile
      ? window.innerHeight
      : (fullH ? window.innerHeight : window.innerHeight - 70);

    const camX = isMobile ? 0 : (-W * 0.32);
    const camZ = isMobile ? 1200 : 660;

    const cam = new THREE.PerspectiveCamera(40, W / H, 0.1, 5000);
    cam.position.set(camX, 160, camZ);
    cam.lookAt(new THREE.Vector3(0, 160, 0));
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();

    // Project the center point
    const center = new THREE.Vector3(worldX, worldY, worldZ).project(cam);
    const cssLeft = (center.x + 1) / 2 * W;
    const cssTop  = (1 - center.y) / 2 * H;

    // Project a point half-height above center to get projected height in pixels
    const topPt = new THREE.Vector3(worldX, worldY + (300 * scale) / 2, worldZ).project(cam);
    const topY  = (1 - topPt.y) / 2 * H;
    const projH = 2 * Math.abs(cssTop - topY);

    return { cssLeft, cssTop, projH, W, H };
  });
}

export const FIGURE_CONTAINER = (isMobile) => ({ left: isMobile ? 0 : 224, top: 0, right: 0, bottom: isMobile ? 0 : 70 });

export function FigureBackdropPR({ variant = "boards", visible = false, isMobile = false }) {
  const src = {
    boards:    PR+"Talking_On_A_Cell_Phone.webm",
    meet:      PR+"Talking.webm",
    topcharts: PR+"Warming_Up.webm",
  }[variant];
  return (
    <VideoBackdrop
      visible={visible} isMobile={isMobile}
      src={src}
      worldX={110} worldY={146} worldZ={0} scale={2.75}
      containerStyle={FIGURE_CONTAINER(isMobile)}
    />
  );
}


export function RuleBackdropPR({ visible = false, isMobile = false }) {
  const [opacity, setOpacity] = useState(0);
  const [pos, setPos]         = useState(null);
  const containerRef          = useRef(null);
  const videoRef              = useRef(null);
  const bubbleMountRef        = useRef(null);
  const visibleRef            = useRef(visible);

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  // Restart statue video from frame 0 on page re-open, pause on close
  useVisibilityChange(visible,
    () => { const vid = videoRef.current; if (vid) { vid.currentTime = 0; vid.play().catch(() => {}); } },
    () => { const vid = videoRef.current; if (vid) vid.pause(); });

  const calcPos = useCallback(() => {
    const vid = videoRef.current;
    const aspect = (vid?.videoWidth && vid?.videoHeight) ? vid.videoWidth / vid.videoHeight : 1;
    projectWithThree(110, 146, 0, 300, 2.75, isMobile, true).then(r => {
      const h = r.projH, w = h * aspect;
      setPos({ left: r.cssLeft - w/2, top: r.cssTop - h/2, width: w, height: h });
    });
  }, [isMobile]);

  useEffect(() => {
    calcPos();
    window.addEventListener("resize", calcPos);
    return () => window.removeEventListener("resize", calcPos);
  }, [calcPos]);

  // Bubble canvas — Three.js scene on top of the video (Option A)
  useEffect(() => {
    const el = bubbleMountRef.current;
    if (!el) return;
    let animId = null;
    let rendererInst = null;
    let cancelled = false;

    Promise.all([
      import("three"),
      import("three/examples/jsm/environments/RoomEnvironment"),
    ]).then(([THREE, { RoomEnvironment }]) => {
      if (cancelled) return;

      const w = isMobile ? window.innerWidth : (window.innerWidth - 224);
      const h = window.innerHeight;

      const scene  = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 5000);
      camera.position.set(isMobile ? 0 : (-w * 0.32), 160, isMobile ? 1200 : 660);
      camera.lookAt(0, 160, 0);

      const renderer = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: false });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h);
      renderer.setClearColor(0x000000, 0);
      rendererInst = renderer;

      const makeCausticLayer = (phaseOffset, speedMult) => {
        const SIZE = 256;
        const cvs  = document.createElement("canvas");
        cvs.width = cvs.height = SIZE;
        const ctx  = cvs.getContext("2d");
        const tex  = new THREE.CanvasTexture(cvs);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2.2, 2.2);
        const update = (t) => {
          ctx.clearRect(0, 0, SIZE, SIZE);
          const tt = t * speedMult;
          for (let i = 0; i < 10; i++) {
            const phase = (i / 10) * Math.PI * 2 + phaseOffset;
            const cx = SIZE * (0.5 + 0.4  * Math.sin(tt * 0.65 + phase) * Math.cos(tt * 0.28 + phase * 0.6));
            const cy = SIZE * (0.5 + 0.25 * Math.cos(tt * 0.48 + phase * 1.2));
            const rx = Math.max(1, 16 + 13 * Math.sin(tt * 0.85 + phase * 0.55));
            const ry = Math.max(0.5, 7 + 5 * Math.cos(tt * 0.58 + phase * 0.75));
            const al = 0.28 + 0.16 * Math.sin(tt * 1.05 + phase);
            const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
            grd.addColorStop(0,   `rgba(200,230,255,${al})`);
            grd.addColorStop(0.4, `rgba(160,210,255,${al * 0.55})`);
            grd.addColorStop(1,   "rgba(0,0,0,0)");
            ctx.save(); ctx.translate(cx, cy); ctx.scale(1, ry / rx); ctx.translate(-cx, -cy);
            ctx.beginPath(); ctx.arc(cx, cy, rx, 0, Math.PI * 2);
            ctx.fillStyle = grd; ctx.fill(); ctx.restore();
          }
          tex.needsUpdate = true;
        };
        const mat  = new THREE.MeshBasicMaterial({
          map: tex, transparent: true, opacity: 0.13,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = 420;
        scene.add(mesh);
        return { update, mat, mesh };
      };
      const causticA = makeCausticLayer(0, 1.0);
      const causticB = makeCausticLayer(Math.PI * 0.7, 0.65);
      causticB.mesh.rotation.z = Math.PI * 0.08;

      const bubbleLightDir = new THREE.Vector3(-0.4, 0.8, 0.6).normalize();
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

      const bubbleGeo = new THREE.SphereGeometry(1, 32, 24);
      const bubbles = [];
      for (let i = 0; i < 14; i++) {
        const r   = 6 + Math.random() * 18;
        const mat = new THREE.ShaderMaterial({
          vertexShader: bubbleVert, fragmentShader: bubbleFrag,
          uniforms: {
            uTime:     { value: 0 },
            uPhase:    { value: Math.random() * Math.PI * 2 },
            uLightDir: { value: bubbleLightDir },
          },
          transparent: true, depthWrite: false, side: THREE.FrontSide,
        });
        const mesh = new THREE.Mesh(bubbleGeo, mat);
        mesh.scale.setScalar(r);
        const zBase = 20 + Math.random() * 140;
        mesh.position.set(
          40 + (Math.random() - 0.5) * 420,
          -80 + Math.random() * 710,
          zBase
        );
        mesh.userData.speed  = 8  + Math.random() * 12;
        mesh.userData.driftX = (Math.random() - 0.5) * 0.9;
        mesh.userData.driftZ = (Math.random() - 0.5) * 0.5;
        mesh.userData.wobble = 0.3 + Math.random() * 0.5;
        mesh.userData.phase  = Math.random() * Math.PI * 2;
        mesh.userData.phaseZ = Math.random() * Math.PI * 2;
        mesh.userData.resetY = -90  - Math.random() * 20;
        mesh.userData.topY   = 640  + Math.random() * 80;
        scene.add(mesh);
        bubbles.push(mesh);
      }

      const clock    = new THREE.Clock();
      const FRAME_MS = 1000 / 30;
      const FADE_MS  = 500;
      let lastFrame  = 0;
      let hiddenAt   = visibleRef.current ? Infinity : 0;
      let wasVisible = visibleRef.current;

      const animate = (now) => {
        animId = requestAnimationFrame(animate);
        const isVisible = visibleRef.current;
        if (isVisible && !wasVisible) { lastFrame = now; hiddenAt = Infinity; }
        if (!isVisible && wasVisible) hiddenAt = now;
        wasVisible = isVisible;
        const fadingOut = !isVisible && (now - hiddenAt < FADE_MS);
        if (!isVisible && !fadingOut) return;
        if (now - lastFrame < FRAME_MS) return;
        lastFrame = now - ((now - lastFrame) % FRAME_MS);

        const t  = clock.getElapsedTime();
        const dt = clock.getDelta();

        causticA.update(t);
        causticB.update(t);
        const baseOp = 0.11 + 0.05 * Math.sin(t * 0.75);
        causticA.mat.opacity = baseOp;
        causticB.mat.opacity = baseOp * 0.85;
        causticB.mesh.rotation.z = Math.PI * 0.08 + t * 0.015;

        for (const b of bubbles) {
          b.material.uniforms.uTime.value = t;
          b.position.y += b.userData.speed * dt
                        + Math.sin(t * 0.4  + b.userData.phase)  * b.userData.wobble * 0.3
                        + Math.sin(t * 0.9  + b.userData.phaseZ) * b.userData.wobble * 0.15;
          b.position.x += Math.sin(t * 0.22 + b.userData.phase)  * b.userData.driftX
                        + Math.cos(t * 0.37 + b.userData.phase)  * b.userData.wobble * 0.35
                        + Math.sin(t * 0.61 + b.userData.phaseZ) * b.userData.driftX * 0.2;
          b.position.z += Math.cos(t * 0.18 + b.userData.phaseZ) * b.userData.driftZ
                        + Math.sin(t * 0.31 + b.userData.phaseZ) * b.userData.wobble * 0.2;
          if (b.position.y > b.userData.topY) {
            b.position.y = b.userData.resetY;
            b.userData.phase  = Math.random() * Math.PI * 2;
            b.userData.phaseZ = Math.random() * Math.PI * 2;
          }
        }

        renderer.render(scene, camera);
      };
      animate(0);
    }).catch(e => console.warn("RuleBackdrop bubble error:", e));

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (rendererInst) rendererInst.dispose();
    };
  }, []);

  const statueCvsRef = useRef(null);
  useVideoCanvas(videoRef, statueCvsRef, { visibleRef });

  return (
    <div ref={containerRef} style={{
      position: "fixed", left: isMobile ? 0 : 224, top: 0, right: 0, bottom: 0,
      pointerEvents: "none", zIndex: -1, opacity, transition: "opacity 0.5s ease",
    }}>
      {pos && <>
        <img src={PR+"statue_halo.png"} alt=""
          style={{ position:"absolute", left:pos.left, top:pos.top, width:pos.width, height:pos.height, zIndex:1, pointerEvents:"none" }} />
        <video ref={videoRef} autoPlay muted loop playsInline preload="auto" onPlay={pauseIfHidden(visibleRef)} onLoadedMetadata={calcPos}
          style={{ position:"absolute", left:pos.left, top:pos.top, width:pos.width, height:pos.height, zIndex:2, opacity: !needsCanvasForAlpha ? 1 : 0 }}>
          <VideoSource name="Mary_Statue" />
        </video>
        {!!needsCanvasForAlpha && (
          <canvas ref={statueCvsRef}
            style={{ position:"absolute", left:pos.left, top:pos.top, width:pos.width, height:pos.height, zIndex:2, pointerEvents:"none" }} />
        )}
      </>}
      <canvas ref={bubbleMountRef} style={{ position:"absolute", inset:0, zIndex:3, pointerEvents:"none" }} />
    </div>
  );
}

export function AudioFigureBackdropPR({ visible = false, isMobile = false }) {
  const crossMountRef = useRef(null);
  const containerDivRef = useRef(null);
  const visibleRef    = useRef(visible);
  const [opacity, setOpacity] = useState(0);
  const [pos, setPos] = useState(null);
  // Use refs for playback state — mirrors the original 3D wasVisible pattern,
  // avoiding React re-render races that caused "already on loop" / "revert flicker" bugs.
  const introRef      = useRef(null);
  const idleRef       = useRef(null);
  const swappedRef    = useRef(false); // true once intro has finished and loop is active

  // Only opacity is driven by React — playback is driven by the visibleRef + refs pattern
  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  // When page re-opens, restart intro; pause when it closes
  useVisibilityChange(visible,
    () => {
      // Page just opened — restart from intro
      swappedRef.current = false;
      if (introRef.current) {
        introRef.current.style.display = "block";
        introRef.current.currentTime = 0;
        introRef.current.play().catch(() => {});
      }
      if (idleRef.current) {
        idleRef.current.style.display = "none";
        idleRef.current.pause();
        idleRef.current.currentTime = 0;
      }
    },
    () => {
      // Page closed — pause both to stop decoding
      if (introRef.current) introRef.current.pause();
      if (idleRef.current) idleRef.current.pause();
    });


  // Cross — Three.js only runs on Safari (GLB path). On WebM path the cross PNG handles it.
  useEffect(() => {
    if (!needsCanvasForAlpha) return;
    if (!crossMountRef.current) return;
    const crossEl = crossMountRef.current;
    let animId = null;
    let crossRendererInst = null;
    let cancelled = false;

    Promise.all([import("three"), import("three/examples/jsm/loaders/GLTFLoader.js")])
      .then(([THREE, { GLTFLoader }]) => {
      if (cancelled) return;
      const w = isMobile ? window.innerWidth : (window.innerWidth - 224);
      const h = isMobile ? window.innerHeight : (window.innerHeight - 70);

      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 5000);
      camera.position.set(isMobile ? 0 : (-w * 0.32), 160, isMobile ? 1200 : 660);
      camera.lookAt(0, 160, 0);

      const crossScene    = new THREE.Scene();
      const crossRenderer = new THREE.WebGLRenderer({ canvas: crossEl, alpha: true, antialias: false });
      crossRenderer.setPixelRatio(1);
      crossRenderer.setSize(w, h);
      crossRenderer.setClearColor(0x000000, 0);
      crossRendererInst = crossRenderer;

      const glitterCanvas = document.createElement("canvas");
      glitterCanvas.width = glitterCanvas.height = 128;
      const gCtx = glitterCanvas.getContext("2d");
      const glitterTex = new THREE.CanvasTexture(glitterCanvas);

      const updateGlitter = (time) => {
        gCtx.clearRect(0, 0, 128, 128);
        const grd = gCtx.createLinearGradient(0, 0, 128, 128);
        grd.addColorStop(0,   "#e8eef2");
        grd.addColorStop(0.4, "#ffffff");
        grd.addColorStop(0.7, "#d4e4f0");
        grd.addColorStop(1,   "#f0f4f8");
        gCtx.fillStyle = grd;
        gCtx.fillRect(0, 0, 128, 128);
        const rng = (s) => { let x = Math.sin(s) * 43758.5453; return x - Math.floor(x); };
        for (let i = 0; i < 60; i++) {
          const tx = time * 0.7 + i * 1.3;
          const x  = rng(tx) * 128;
          const y  = rng(tx + 99) * 128;
          const r  = rng(tx + 17) * 3 + 0.5;
          const br = Math.sin(time * (2 + rng(i) * 4) + i) * 0.5 + 0.5;
          const a  = br * 0.9 + 0.1;
          const spark = gCtx.createRadialGradient(x, y, 0, x, y, r * 4);
          spark.addColorStop(0,   `rgba(255,255,255,${a})`);
          spark.addColorStop(0.3, `rgba(210,230,245,${a * 0.5})`);
          spark.addColorStop(1,   "rgba(255,255,255,0)");
          gCtx.fillStyle = spark;
          gCtx.beginPath(); gCtx.arc(x, y, r * 4, 0, Math.PI * 2); gCtx.fill();
        }
        glitterTex.needsUpdate = true;
      };

      const crossMat = new THREE.MeshBasicMaterial({
        map: glitterTex, transparent: true, opacity: 1.0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const crossGroup = new THREE.Group();
      const crossH = isMobile ? 279 : 230, crossW = isMobile ? 153 : 125, barThick = isMobile ? 30 : 23;
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(barThick, crossH, barThick), crossMat);
      vBar.position.y = crossH / 2;
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(crossW, barThick, barThick), crossMat.clone());
      hBar.position.y = crossH * 0.70;
      crossGroup.add(vBar, hBar);
      const crossCamDist    = isMobile ? 1200 : 660;
      const crossFovRad     = (40 * Math.PI) / 180;
      const crossWorldPerPx = 2 * Math.tan(crossFovRad / 2) * crossCamDist / w;
      const crossCenterX    = isMobile ? 0 : (-160 * crossWorldPerPx);
      crossGroup.position.set(crossCenterX, 0, 0);
      // Load the Praying GLB to get the exact world Y the original code used for the cross.
      // Original formula: crossGroup.position.y = obj.position.y + 180,
      // where obj.position.y = -box2.min.y - extraH + 70.
      new GLTFLoader().load("/Praying.glb", (gltf) => {
        if (cancelled) return;
        const obj = gltf.scene;
        const box = new THREE.Box3().setFromObject(obj);
        const size = box.getSize(new THREE.Vector3());
        const fovRad = (40 * Math.PI) / 180;
        const worldH2 = 2 * Math.tan(fovRad / 2) * 600;
        const s1 = (worldH2 * 0.65) / size.y;
        const s2 = s1 * 1.495;
        obj.scale.setScalar(s2);
        const box2 = new THREE.Box3().setFromObject(obj);
        const extraH = size.y * (s2 - s1);
        crossGroup.position.y = (-box2.min.y - extraH + 70) + 180;
      }, undefined, () => {
        // Fallback if GLB unavailable
        crossGroup.position.y = 110;
      });
      crossScene.add(crossGroup);

      let lastFrame = 0;
      const FRAME_MS = 1000 / 30;
      let elapsed = 0;
      let lastTime = performance.now();
      const animate = (now) => {
        animId = requestAnimationFrame(animate);
        if (!visibleRef.current) return;
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;
        elapsed += dt;
        if (now - lastFrame < FRAME_MS) return;
        lastFrame = now - ((now - lastFrame) % FRAME_MS);
        const toCamX = camera.position.x - crossGroup.position.x;
        const toCamZ = camera.position.z - crossGroup.position.z;
        crossGroup.rotation.set(0, Math.atan2(toCamX, toCamZ), 0);
        updateGlitter(elapsed);
        crossMat.opacity = 0.88 + Math.sin(elapsed * 4.1) * 0.08 + Math.sin(elapsed * 11.3) * 0.04;
        crossRenderer.render(crossScene, camera);
      };
      animate(performance.now());
    }).catch(e => console.warn("AudioFigure cross error:", e));

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (crossRendererInst) crossRendererInst.dispose();
    };
  }, []);

  const calcPos = useCallback(() => {
    const vid = introRef.current;
    const aspect = (vid?.videoWidth && vid?.videoHeight) ? vid.videoWidth / vid.videoHeight : 1;
    projectWithThree(110, 146, 0, 300, 2.75, isMobile, false).then(r => {
      const h = r.projH, w = h * aspect;
      setPos({ left: r.cssLeft - w/2, top: r.cssTop - h/2, width: w, height: h });
    });
  }, [isMobile]);

  useEffect(() => {
    calcPos();
    window.addEventListener("resize", calcPos);
    return () => window.removeEventListener("resize", calcPos);
  }, [calcPos]);

  const handleIntroEnded = useCallback(() => {
    if (swappedRef.current) return;
    swappedRef.current = true;
    if (introRef.current) introRef.current.style.display = "none";
    if (idleRef.current) {
      idleRef.current.style.display = "block";
      idleRef.current.currentTime = 0;
      idleRef.current.play().catch(() => {});
    }
  }, []);

  const AUDIO_VID_STYLE = pos ? {
    position: "absolute",
    left: pos.left, top: pos.top, width: pos.width, height: pos.height,
    zIndex: 2,
  } : null;

  // Cross PNG — positioned like a billboard, flickering drop-shadow simulates glitter
  const crossImgRef = useRef(null);
  const [crossPos, setCrossPos] = useState(null);

  const calcCrossPos = useCallback(() => {
    const img = crossImgRef.current;
    const aspect = (img?.naturalWidth && img?.naturalHeight) ? img.naturalWidth / img.naturalHeight : 1;
    const cx = isMobile ? 1 : -102;
    const cy = isMobile ? 161 : 153;
    const sc = isMobile ? 2.9 : 2.4;
    projectWithThree(cx, cy, 0, 300, sc, isMobile, false).then(r => {
      const h = r.projH, w = h * aspect;
      setCrossPos({ left: r.cssLeft - w/2, top: r.cssTop - h/2, width: w, height: h });
    });
  }, [isMobile]);

  useEffect(() => {
    calcCrossPos();
    window.addEventListener("resize", calcCrossPos);
    return () => window.removeEventListener("resize", calcCrossPos);
  }, [calcCrossPos]);

  // Flickering drop-shadow — mirrors the original glitter opacity animation.
  // Fully suspends (no RAF) when page is not visible, restarts on re-entry.
  const flickerRef = useRef({ rafId: null, start: null, running: false });
  useEffect(() => {
    const f = flickerRef.current;
    if (!visible || f.running) return;

    const tick = (now) => {
      if (!visibleRef.current) { f.rafId = null; f.running = false; return; }
      f.rafId = requestAnimationFrame(tick);
      if (!f.start) f.start = now;
      const start = f.start;
      const t = (now - start) / 1000;
      const intensity = 0.88
        + Math.sin(t * 4.1)  * 0.08
        + Math.sin(t * 11.3) * 0.04
        + Math.sin(t * 23.7) * 0.02;
      const a1 = Math.max(0, Math.min(1, intensity));
      const a2 = a1 * 0.6;
      const el = crossImgRef.current;
      if (el) {
        el.style.filter = [
          `drop-shadow(0 0 10px rgba(180,220,255,${a1.toFixed(2)}))`,
          `drop-shadow(0 0 3px rgba(255,255,255,${a2.toFixed(2)}))`,
          `drop-shadow(0 0 24px rgba(180,220,255,${(a1 * 0.4).toFixed(2)}))`,
        ].join(' ');
      }
    };

    // Page opened (or visible on mount) — start the flicker loop; it stops itself when hidden
    f.running = true;
    f.start = null;
    f.rafId = requestAnimationFrame(tick);
  }, [visible]);
  useEffect(() => () => {
    if (flickerRef.current.rafId) cancelAnimationFrame(flickerRef.current.rafId);
  }, []);

  // Safari canvas — draws from whichever video is currently active
  const audioCvsRef = useRef(null);
  useEffect(() => {
    if (!needsCanvasForAlpha) return;
    let cancelled = false, rafId, sizeSet = false;

    const drawFrame = () => {
      if (cancelled) return;
      const cvs = audioCvsRef.current;
      const vid = swappedRef.current ? idleRef.current : introRef.current;
      if (!cvs || !vid || vid.readyState < 2) return;
      if (!visibleRef.current) { if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(drawFrame); return; }
      const ctx = cvs.getContext("2d");
      if (!sizeSet || cvs.width !== vid.videoWidth || cvs.height !== vid.videoHeight) {
        cvs.width = vid.videoWidth; cvs.height = vid.videoHeight; sizeSet = true;
      }
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      ctx.drawImage(vid, 0, 0, cvs.width, cvs.height);
      if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(drawFrame);
    };

    const start = () => {
      if (cancelled) return;
      const vid = swappedRef.current ? idleRef.current : introRef.current;
      const cvs = audioCvsRef.current;
      if (!vid || !cvs) { rafId = requestAnimationFrame(start); return; }
      if (vid.requestVideoFrameCallback) { vid.requestVideoFrameCallback(drawFrame); }
      else { const loop = () => { if (!cancelled) { rafId = requestAnimationFrame(loop); drawFrame(); } }; loop(); }
    };
    rafId = requestAnimationFrame(start);
    return () => { cancelled = true; cancelAnimationFrame(rafId); };
  }, []);

  return (
    <div ref={containerDivRef} style={{
      position: "fixed", left: isMobile ? 0 : 224, top: 0, right: 0, bottom: isMobile ? 0 : 70,
      pointerEvents: "none", zIndex: -1, opacity, transition: "opacity 0.5s ease",
    }}>
      {/* Pre-rendered cross PNG — zIndex 1, behind the praying figure */}
      {crossPos && (
        <img ref={crossImgRef} src={PR+"Cross.png"} alt=""
          onLoad={calcCrossPos}
          style={{
            position: "absolute",
            left: crossPos.left, top: crossPos.top,
            width: crossPos.width, height: crossPos.height,
            zIndex: 1, pointerEvents: "none",
          }} />
      )}
      {AUDIO_VID_STYLE && <>
        <video ref={introRef} autoPlay muted playsInline preload="auto" onPlay={pauseIfHidden(visibleRef)}
          onLoadedMetadata={calcPos} onEnded={handleIntroEnded}
          style={{...AUDIO_VID_STYLE, display: "block", opacity: !needsCanvasForAlpha ? 1 : 0}}>
          <VideoSource name="Praying_Intro" />
        </video>
        <video ref={idleRef} muted loop playsInline preload="auto" onPlay={pauseIfHidden(visibleRef)}
          onLoadedMetadata={calcPos}
          style={{...AUDIO_VID_STYLE, display: "none", opacity: !needsCanvasForAlpha ? 1 : 0}}>
          <VideoSource name="Praying_Idle" />
        </video>
        {!!needsCanvasForAlpha && (
          <canvas ref={audioCvsRef} style={{...AUDIO_VID_STYLE, pointerEvents:"none"}} />
        )}
      </>}
    </div>
  );
}


// ─── WORKOUT FIGURE BACKDROP ──────────────────────────────────────────────────
export function WorkoutFigureBackdropPR({ visible = false, isMobile = false }) {
  const [opacity, setOpacity] = useState(0);
  const [pos, setPos]         = useState(null);
  const visibleRef            = useRef(visible);
  const introRef              = useRef(null);
  const loopRef               = useRef(null);
  const swappedRef            = useRef(false);

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  // Restart intro on page re-entry, pause on close
  useVisibilityChange(visible,
    () => {
      swappedRef.current = false;
      if (introRef.current) {
        introRef.current.style.display = "block";
        introRef.current.currentTime = 0;
        introRef.current.play().catch(() => {});
      }
      if (loopRef.current) {
        loopRef.current.style.display = "none";
        loopRef.current.pause();
        loopRef.current.currentTime = 0;
      }
    },
    () => {
      if (introRef.current) introRef.current.pause();
      if (loopRef.current) loopRef.current.pause();
    });

  const calcPos = useCallback(() => {
    const vid = introRef.current;
    const aspect = (vid?.videoWidth && vid?.videoHeight) ? vid.videoWidth / vid.videoHeight : 1;
    projectWithThree(110, 146, 0, 300, 2.75, isMobile, true).then(r => {
      const h = r.projH, w = h * aspect;
      setPos({ left: r.cssLeft - w/2, top: r.cssTop - h/2, width: w, height: h });
    });
  }, [isMobile]);

  useEffect(() => {
    calcPos();
    window.addEventListener("resize", calcPos);
    return () => window.removeEventListener("resize", calcPos);
  }, [calcPos]);

  const handleIntroEnded = useCallback(() => {
    if (swappedRef.current) return;
    swappedRef.current = true;
    if (introRef.current) introRef.current.style.display = "none";
    if (loopRef.current) {
      loopRef.current.style.display = "block";
      loopRef.current.currentTime = 0;
      loopRef.current.play().catch(() => {});
    }
  }, []);

  const VID_STYLE = pos ? {
    position: "absolute",
    left: pos.left, top: pos.top, width: pos.width, height: pos.height,
    zIndex: 1,
  } : null;

  // Safari canvas — draws from whichever video is currently active
  const workoutCvsRef = useRef(null);
  useEffect(() => {
    if (!needsCanvasForAlpha) return;
    let cancelled = false, rafId, sizeSet = false;

    const drawFrame = () => {
      if (cancelled) return;
      const cvs = workoutCvsRef.current;
      const vid = swappedRef.current ? loopRef.current : introRef.current;
      if (!cvs || !vid || vid.readyState < 2) return;
      if (!visibleRef.current) { if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(drawFrame); return; }
      const ctx = cvs.getContext("2d");
      if (!sizeSet || cvs.width !== vid.videoWidth || cvs.height !== vid.videoHeight) {
        cvs.width = vid.videoWidth; cvs.height = vid.videoHeight; sizeSet = true;
      }
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      ctx.drawImage(vid, 0, 0, cvs.width, cvs.height);
      if (vid.requestVideoFrameCallback) vid.requestVideoFrameCallback(drawFrame);
    };

    const start = () => {
      if (cancelled) return;
      const vid = swappedRef.current ? loopRef.current : introRef.current;
      const cvs = workoutCvsRef.current;
      if (!vid || !cvs) { rafId = requestAnimationFrame(start); return; }
      if (vid.requestVideoFrameCallback) { vid.requestVideoFrameCallback(drawFrame); }
      else { const loop = () => { if (!cancelled) { rafId = requestAnimationFrame(loop); drawFrame(); } }; loop(); }
    };
    rafId = requestAnimationFrame(start);
    return () => { cancelled = true; cancelAnimationFrame(rafId); };
  }, []);

  return (
    <div style={{
      position: "fixed", left: isMobile ? 0 : 224, top: 0, right: 0, bottom: 0,
      pointerEvents: "none", zIndex: -1, opacity, transition: "opacity 0.5s ease",
    }}>
      {VID_STYLE && <>
        <video ref={introRef} autoPlay muted playsInline preload="auto" onPlay={pauseIfHidden(visibleRef)}
          onLoadedMetadata={calcPos} onEnded={handleIntroEnded}
          style={{...VID_STYLE, display: "block", opacity: !needsCanvasForAlpha ? 1 : 0}}>
          <VideoSource name="Idle_To_Push_Up" />
        </video>
        <video ref={loopRef} muted loop playsInline preload="auto" onPlay={pauseIfHidden(visibleRef)}
          onLoadedMetadata={calcPos}
          style={{...VID_STYLE, display: "none", opacity: !needsCanvasForAlpha ? 1 : 0}}>
          <VideoSource name="Push_Up" />
        </video>
        {!!needsCanvasForAlpha && (
          <canvas ref={workoutCvsRef} style={{...VID_STYLE, pointerEvents:"none"}} />
        )}
      </>}
    </div>
  );
}



export const BACKDROP_MODELS_GLB = {
  boards:    "/Talking_On_A_Cell_Phone.glb",
  meet:      "/Talking.glb",
  workout:   null,
  audio:     "/Talking_On_A_Cell_Phone.glb",
  topcharts: "/Warming_Up.glb",
};

export function FigureBackdropGLB({ variant = "workout", visible = false, isMobile = false }) {
  const mountRef  = useRef(null);
  const fbxFile   = BACKDROP_MODELS_GLB[variant];
  const visibleRef = useRef(visible);

  const [opacity, setOpacity] = useState(0);

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (!fbxFile || !mountRef.current) return;
    const el = mountRef.current;
    let animId = null;
    let rendererInst = null;
    let cancelled = false;

    Promise.all([
      import("three"),
      import("three/examples/jsm/loaders/GLTFLoader.js"),
    ]).then(([THREE, { GLTFLoader }]) => {
      if (cancelled) return;
      const w = isMobile ? window.innerWidth : (window.innerWidth - 224);
      const h = isMobile ? window.innerHeight : (window.innerHeight - 70);

      const scene  = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 2000);
      // Desktop: camera offset left so figure at x=110 appears at screen-right-third
      // Mobile: camera centered, pulled back for portrait aspect
      camera.position.set(isMobile ? 0 : (-w * 0.32), 160, isMobile ? 1200 : 660);
      camera.lookAt(0, 160, 0);

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h);
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.cssText="position:absolute;top:0;left:0;"; el.appendChild(renderer.domElement);
      rendererInst = renderer;

      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x00ffcc, wireframe: true,
        transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });

      let mixer = null;
      const clock = new THREE.Clock();

      new GLTFLoader().load(fbxFile, (gltf) => {
        const obj = gltf.scene;
        obj.animations = gltf.animations;
        if (cancelled) return;
        obj.traverse(c => {
          if (c.isMesh) { c.material = wireMat; c.castShadow = c.receiveShadow = false; }
        });
        const box    = new THREE.Box3().setFromObject(obj);
        const size   = box.getSize(new THREE.Vector3());
        const fovRad = (40 * Math.PI) / 180;
        const worldH = 2 * Math.tan(fovRad / 2) * 600;
        const scale  = (worldH * 0.65) / size.y;
        const newScale = scale * 1.495;
        obj.scale.setScalar(newScale);
        const box2   = new THREE.Box3().setFromObject(obj);
        const extraH = size.y * (newScale - scale);
        // Same x position on mobile as desktop — camera centered so 110 puts figure right-of-center
        obj.position.set(110, -box2.min.y - extraH + 70, 0);
        obj.rotation.y = isMobile ? (-Math.PI * 5 / 180) : -Math.PI / 6;  // mobile: -5°, desktop: -30°
        scene.add(obj);
        if (obj.animations?.length) {
          mixer = new THREE.AnimationMixer(obj);
          const a = mixer.clipAction(obj.animations[0]);
          a.setLoop(THREE.LoopRepeat, Infinity);
          a.play();
        }

        let wasVisible = visibleRef.current;
        let hiddenAt = wasVisible ? Infinity : 0;
        const FADE_MS = 500;
        const FRAME_MS = 1000 / 30;
        let lastFrame = 0;
        const animate = (now) => {
          animId = requestAnimationFrame(animate);
          const isVisible = visibleRef.current;
          if (isVisible && !wasVisible && mixer && obj.animations?.length) {
            mixer.stopAllAction();
            const a = mixer.clipAction(obj.animations[0]);
            a.setLoop(THREE.LoopRepeat, Infinity);
            a.time = 0;
            a.play();
            clock.start();
            lastFrame = now;
            hiddenAt = Infinity;
          }
          if (!isVisible && wasVisible) hiddenAt = now;
          wasVisible = isVisible;
          const fadingOut = !isVisible && (now - hiddenAt < FADE_MS);
          if (!isVisible && !fadingOut) return;
          if (now - lastFrame < FRAME_MS) return;
          lastFrame = now - ((now - lastFrame) % FRAME_MS);
          if (mixer) mixer.update(clock.getDelta());
          renderer.render(scene, camera);
        };
        animate(0);
      }, undefined, e => console.warn("FBX load error:", e));
    }).catch(e => console.warn("Three.js import error:", e));

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (rendererInst) {
        rendererInst.dispose();
        if (el.contains(rendererInst.domElement)) el.removeChild(rendererInst.domElement);
      }
    };
  }, [fbxFile]);

  return (
    <div ref={mountRef} style={{
      position: "fixed",
      left: isMobile ? 0 : 224,
      top: 0,
      right: 0,
      bottom: isMobile ? 0 : 70,
      pointerEvents: "none",
      zIndex: -1,
      opacity: fbxFile ? opacity : 0,
      transition: "opacity 0.5s ease",
      }} />
  );
}


export function RuleBackdropGLB({ visible = false, isMobile = false }) {
  const mountRef   = useRef(null);
  const visibleRef = useRef(visible);
  const [opacity, setOpacity] = useState(0);

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let animId = null;
    let rendererInst = null;
    let cancelled = false;

    Promise.all([
      import("three"),
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/environments/RoomEnvironment"),
    ]).then(([THREE, { GLTFLoader }, { RoomEnvironment }]) => {
      if (cancelled) return;

      const w = isMobile ? window.innerWidth : (window.innerWidth - 224);
      const h = window.innerHeight; // full height so bubbles exit at screen bottom

      const scene  = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 5000);
      camera.position.set(isMobile ? 0 : (-w * 0.32), 160, isMobile ? 1200 : 660);
      camera.lookAt(0, 160, 0);

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h);
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.cssText="position:absolute;top:0;left:0;"; el.appendChild(renderer.domElement);
      rendererInst = renderer;

      const pmrem  = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const envTex = pmrem.fromScene(new RoomEnvironment()).texture;
      scene.environment = envTex;
      pmrem.dispose();

      // ── Lighting ────────────────────────────────────────────────────────────
      const keyLight = new THREE.DirectionalLight(0x99ccff, 4.5);
      keyLight.position.set(0, 800, 300);
      scene.add(keyLight);
      const keyLight2 = new THREE.DirectionalLight(0xaaddff, 3.0);
      keyLight2.position.set(200, 600, 100);
      scene.add(keyLight2);
      const fillLight = new THREE.DirectionalLight(0x4488cc, 1.2);
      fillLight.position.set(-400, 200, 400);
      scene.add(fillLight);
      const rimLight = new THREE.DirectionalLight(0x002244, 0.4);
      rimLight.position.set(200, 100, -500);
      scene.add(rimLight);
      scene.add(new THREE.AmbientLight(0x112233, 0.8));

      // ── Dual caustic planes ──────────────────────────────────────────────────
      const makeCausticLayer = (phaseOffset, speedMult) => {
        const SIZE = 256;
        const cvs  = document.createElement("canvas");
        cvs.width = cvs.height = SIZE;
        const ctx  = cvs.getContext("2d");
        const tex  = new THREE.CanvasTexture(cvs);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2.2, 2.2);
        const update = (t) => {
          ctx.clearRect(0, 0, SIZE, SIZE);
          const tt = t * speedMult;
          for (let i = 0; i < 10; i++) {
            const phase = (i / 10) * Math.PI * 2 + phaseOffset;
            const cx = SIZE * (0.5 + 0.4  * Math.sin(tt * 0.65 + phase) * Math.cos(tt * 0.28 + phase * 0.6));
            const cy = SIZE * (0.5 + 0.25 * Math.cos(tt * 0.48 + phase * 1.2));
            const rx = Math.max(1, 16 + 13 * Math.sin(tt * 0.85 + phase * 0.55));
            const ry = Math.max(0.5, 7 + 5 * Math.cos(tt * 0.58 + phase * 0.75));
            const al = 0.28 + 0.16 * Math.sin(tt * 1.05 + phase);
            const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
            grd.addColorStop(0,   `rgba(200,230,255,${al})`);
            grd.addColorStop(0.4, `rgba(160,210,255,${al * 0.55})`);
            grd.addColorStop(1,   "rgba(0,0,0,0)");
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(1, ry / rx);
            ctx.translate(-cx, -cy);
            ctx.beginPath();
            ctx.arc(cx, cy, rx, 0, Math.PI * 2);
            ctx.fillStyle = grd;
            ctx.fill();
            ctx.restore();
          }
          tex.needsUpdate = true;
        };
        const mat  = new THREE.MeshBasicMaterial({
          map: tex, transparent: true, opacity: 0.13,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = 420;
        scene.add(mesh);
        return { update, mat, mesh };
      };
      const causticA = makeCausticLayer(0, 1.0);
      const causticB = makeCausticLayer(Math.PI * 0.7, 0.65);
      causticB.mesh.rotation.z = Math.PI * 0.08;

      // ── Bubbles — custom shader: Frutiger Aero soap bubble look ─────────────
      // MeshPhysicalMaterial transmission needs a background to refract, which we
      // don't have (transparent canvas). Instead we fake the classic bubble look
      // with a ShaderMaterial: bright specular highlight, iridescent rim, inner shadow.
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

        // Iridescence biased to app colors: cyan (#00ffcc) to green (#88ff00)
        vec3 iridescence(float f) {
          // Map f to 0.33–0.54 hue range (green → cyan), oscillating
          float h = 0.33 + 0.21 * fract(f * 1.4 + uPhase * 0.12);
          // hue to rgb
          vec3 c = clamp(abs(mod(h*6.0 + vec3(0,4,2), 6.0)-3.0)-1.0, 0.0, 1.0);
          return c;
        }

        void main() {
          float NdotV  = max(dot(vNormal, vViewDir), 0.0);
          float fresnel = pow(1.0 - NdotV, 3.5); // strong at edges

          // Primary specular highlight — sun spot
          vec3 halfV = normalize(uLightDir + vViewDir);
          float spec = pow(max(dot(vNormal, halfV), 0.0), 80.0);
          vec3  specColor = vec3(0.88, 1.0, 0.96) * spec * 2.5; // cyan-white

          // Secondary softer highlight
          float spec2 = pow(max(dot(vNormal, halfV), 0.0), 18.0) * 0.35;
          vec3 specColor2 = vec3(0.72, 1.0, 0.88) * spec2; // green-cyan tint

          // Iridescent rim — rainbow at edges
          vec3 iriColor = iridescence(fresnel) * fresnel * 1.4;

          // Inner shadow crescent (opposite to light)
          float shadow = pow(max(-dot(vNormal, uLightDir), 0.0), 2.0) * 0.25;

          // Combine: mostly transparent, rim + specular visible
          vec3  color   = specColor + specColor2 + iriColor * 0.9;
          float alpha   = fresnel * 0.55 + spec * 0.8 + spec2 * 0.3 + shadow * 0.15;
          alpha = clamp(alpha, 0.0, 0.92);

          gl_FragColor = vec4(color, alpha);
        }
      `;

      const bubbleGeo = new THREE.SphereGeometry(1, 32, 24);
      const bubbles = [];
      const bubbleLightDir = new THREE.Vector3(-0.4, 0.8, 0.6).normalize();

      for (let i = 0; i < 14; i++) {
        const r      = 6 + Math.random() * 18;
        const behind = i >= 7;
        const mat = new THREE.ShaderMaterial({
          vertexShader:   bubbleVert,
          fragmentShader: bubbleFrag,
          uniforms: {
            uTime:     { value: 0 },
            uPhase:    { value: Math.random() * Math.PI * 2 },
            uLightDir: { value: bubbleLightDir },
          },
          transparent: true,
          depthWrite:  false,
          side:        THREE.FrontSide,
        });
        const mesh = new THREE.Mesh(bubbleGeo, mat);
        mesh.scale.setScalar(r);
        const zBase = behind ? -(80 + Math.random() * 160) : (20 + Math.random() * 140);
        // Spawn across the full vertical range including off-screen above and below
        const spawnY = -80 + Math.random() * 710; // -80 (screen bottom) to 630 (above)
        mesh.position.set(
          40 + (Math.random() - 0.5) * 420,
          spawnY,
          zBase
        );
        mesh.userData.speed   = 8 + Math.random() * 12;
        mesh.userData.driftX  = (Math.random() - 0.5) * 0.9;
        mesh.userData.driftZ  = (Math.random() - 0.5) * 0.5;
        mesh.userData.wobble  = 0.3 + Math.random() * 0.5;
        mesh.userData.phase   = Math.random() * Math.PI * 2;
        mesh.userData.phaseZ  = Math.random() * Math.PI * 2;
        mesh.userData.resetY  = -90 - Math.random() * 20;  // reset at screen bottom
        mesh.userData.topY    = 640 + Math.random() * 80;  // disappear well above screen
        scene.add(mesh);
        bubbles.push(mesh);
      }

      // ── Statue ───────────────────────────────────────────────────────────────
      const glassMat = new THREE.MeshPhysicalMaterial({
        color:            new THREE.Color(0x00ffcc),
        metalness:        0.0,
        roughness:        0.04,
        transmission:     0.98,
        thickness:        4.0,
        envMap:           envTex,
        envMapIntensity:  4.0,
        transparent:      true,
        opacity:          0.97,
        emissive:         new THREE.Color(0x00ffcc),
        emissiveIntensity: 0.06,
        side:             THREE.FrontSide,
      });

      new GLTFLoader().load("/Mary_Statue.glb", (gltf) => {
        const obj = gltf.scene;
        if (cancelled) return;
        obj.traverse(c => {
          if (c.isMesh) { c.material = glassMat; c.castShadow = c.receiveShadow = false; }
        });
        const box    = new THREE.Box3().setFromObject(obj);
        const size   = box.getSize(new THREE.Vector3());
        const fovRad = (40 * Math.PI) / 180;
        const worldH = 2 * Math.tan(fovRad / 2) * 600;
        const scale  = (worldH * 0.65) / size.y;
        const newScale = scale * 1.495;
        obj.scale.setScalar(newScale);
        const box2  = new THREE.Box3().setFromObject(obj);
        const extraH = size.y * (newScale - scale);
        obj.position.set(110, -box2.min.y - extraH + 70, 0);
        obj.rotation.y = isMobile ? -(Math.PI * 10 / 180) : -(Math.PI * 30 / 180);
        scene.add(obj);

        const clock    = new THREE.Clock();
        const FRAME_MS = 1000 / 30;
        let lastFrame  = 0;
        let wasVisible = visibleRef.current;
        let hiddenAt   = wasVisible ? Infinity : 0;
        const FADE_MS  = 500;

        const animate = (now) => {
          animId = requestAnimationFrame(animate);
          const isVisible = visibleRef.current;
          if (isVisible && !wasVisible) { lastFrame = now; hiddenAt = Infinity; }
          if (!isVisible && wasVisible) hiddenAt = now;
          wasVisible = isVisible;
          const fadingOut = !isVisible && (now - hiddenAt < FADE_MS);
          if (!isVisible && !fadingOut) return;
          if (now - lastFrame < FRAME_MS) return;
          lastFrame = now - ((now - lastFrame) % FRAME_MS);

          const t  = clock.getElapsedTime();
          const dt = clock.getDelta();

          causticA.update(t);
          causticB.update(t);
          const baseOp = 0.11 + 0.05 * Math.sin(t * 0.75);
          causticA.mat.opacity = baseOp;
          causticB.mat.opacity = baseOp * 0.85;
          causticB.mesh.rotation.z = Math.PI * 0.08 + t * 0.015;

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

          // Update bubble shader time + animate positions
          for (const b of bubbles) {
            b.material.uniforms.uTime.value = t;
            b.position.y += b.userData.speed * dt
                          + Math.sin(t * 0.4  + b.userData.phase)  * b.userData.wobble * 0.3
                          + Math.sin(t * 0.9  + b.userData.phaseZ) * b.userData.wobble * 0.15;
            b.position.x += Math.sin(t * 0.22 + b.userData.phase)   * b.userData.driftX
                          + Math.cos(t * 0.37 + b.userData.phase)   * b.userData.wobble * 0.35
                          + Math.sin(t * 0.61 + b.userData.phaseZ)  * b.userData.driftX * 0.2;
            b.position.z += Math.cos(t * 0.18 + b.userData.phaseZ) * b.userData.driftZ
                          + Math.sin(t * 0.31 + b.userData.phaseZ)  * b.userData.wobble * 0.2;
            if (b.position.y > b.userData.topY) {
              b.position.y = b.userData.resetY; // reset below screen, not mid-view
              // Randomise X/Z on reset so they don't retrace the same path
              b.userData.phase  = Math.random() * Math.PI * 2;
              b.userData.phaseZ = Math.random() * Math.PI * 2;
            }
          }

          renderer.render(scene, camera);
        };
        animate(0);
      }, undefined, e => console.warn("RuleBackdrop GLB error:", e));
    }).catch(e => console.warn("RuleBackdrop import error:", e));

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (rendererInst) {
        rendererInst.dispose();
        if (el.contains(rendererInst.domElement)) el.removeChild(rendererInst.domElement);
      }
    };
  }, []);

  return (
    <div ref={mountRef} style={{
      position: "fixed",
      left: isMobile ? 0 : 224,
      top: 0, right: 0,
      bottom: 0,
      pointerEvents: "none",
      zIndex: -1,
      opacity,
      transition: "opacity 0.5s ease",
      filter: [
        "drop-shadow(0 0 8px rgba(0,255,204,0.6))",
        "drop-shadow(0 0 22px rgba(0,255,204,0.38))",
        "drop-shadow(0 0 50px rgba(0,220,180,0.22))",
        "drop-shadow(0 0 100px rgba(0,180,150,0.1))",
      ].join(" "),
    }} />
  );
}


export function AudioFigureBackdropGLB({ visible = false, isMobile = false }) {
  const crossMountRef  = useRef(null);
  const figureMountRef = useRef(null);
  const visibleRef     = useRef(visible);
  const [opacity, setOpacity] = useState(0);

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (!crossMountRef.current || !figureMountRef.current) return;
    const crossEl  = crossMountRef.current;
    const figureEl = figureMountRef.current;
    let animId = null;
    let crossRendererInst  = null;
    let figureRendererInst = null;
    let cancelled = false;

    Promise.all([
      import("three"),
      import("three/examples/jsm/loaders/GLTFLoader.js"),
    ]).then(([THREE, { GLTFLoader }]) => {
      if (cancelled) return;
      const w = isMobile ? window.innerWidth : (window.innerWidth - 224);
      const h = isMobile ? window.innerHeight : (window.innerHeight - 70);

      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 5000);
      camera.position.set(isMobile ? 0 : (-w * 0.32), 160, isMobile ? 1200 : 660);
      camera.lookAt(0, 160, 0);

      const crossScene    = new THREE.Scene();
      const crossRenderer = new THREE.WebGLRenderer({ canvas: crossEl, alpha: true, antialias: false });
      crossRenderer.setPixelRatio(1);
      crossRenderer.setSize(w, h);
      crossRenderer.setClearColor(0x000000, 0);
      crossRendererInst = crossRenderer;

      const glitterCanvas = document.createElement("canvas");
      glitterCanvas.width = glitterCanvas.height = 128;
      const gCtx = glitterCanvas.getContext("2d");
      const glitterTex = new THREE.CanvasTexture(glitterCanvas);

      const updateGlitter = (time) => {
        gCtx.clearRect(0, 0, 128, 128);
        const grd = gCtx.createLinearGradient(0, 0, 128, 128);
        grd.addColorStop(0,   "#e8eef2");
        grd.addColorStop(0.4, "#ffffff");
        grd.addColorStop(0.7, "#d4e4f0");
        grd.addColorStop(1,   "#f0f4f8");
        gCtx.fillStyle = grd;
        gCtx.fillRect(0, 0, 128, 128);
        const rng = (s) => { let x = Math.sin(s) * 43758.5453; return x - Math.floor(x); };
        for (let i = 0; i < 60; i++) {
          const tx = time * 0.7 + i * 1.3;
          const x  = rng(tx) * 128;
          const y  = rng(tx + 99) * 128;
          const r  = rng(tx + 17) * 3 + 0.5;
          const br = Math.sin(time * (2 + rng(i) * 4) + i) * 0.5 + 0.5;
          const a  = br * 0.9 + 0.1;
          const spark = gCtx.createRadialGradient(x, y, 0, x, y, r * 4);
          spark.addColorStop(0,   `rgba(255,255,255,${a})`);
          spark.addColorStop(0.3, `rgba(210,230,245,${a * 0.5})`);
          spark.addColorStop(1,   "rgba(255,255,255,0)");
          gCtx.fillStyle = spark;
          gCtx.beginPath(); gCtx.arc(x, y, r * 4, 0, Math.PI * 2); gCtx.fill();
        }
        glitterTex.needsUpdate = true;
      };

      const crossMat = new THREE.MeshBasicMaterial({
        map: glitterTex, transparent: true, opacity: 1.0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const crossGroup = new THREE.Group();
      const crossH = isMobile ? 279 : 230, crossW = isMobile ? 153 : 125, barThick = isMobile ? 30 : 23;
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(barThick, crossH, barThick), crossMat);
      vBar.position.y = crossH / 2;
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(crossW, barThick, barThick), crossMat.clone());
      hBar.position.y = crossH * 0.70;
      crossGroup.add(vBar, hBar);
      const crossCamDist    = isMobile ? 1200 : 660;
      const crossFovRad     = (40 * Math.PI) / 180;
      const crossWorldPerPx = 2 * Math.tan(crossFovRad / 2) * crossCamDist / w;
      const crossCenterX    = isMobile ? 0 : (-160 * crossWorldPerPx);
      crossGroup.position.set(crossCenterX, 0, 0);
      crossScene.add(crossGroup);

      const figureScene    = new THREE.Scene();
      const figureRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
      figureRenderer.setPixelRatio(1);
      figureRenderer.setSize(w, h);
      figureRenderer.setClearColor(0x000000, 0);
      figureEl.appendChild(figureRenderer.domElement);
      figureRendererInst = figureRenderer;

      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x00ffcc, wireframe: true,
        transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, depthWrite: false,
        depthTest: !isMobile,
      });

      let mixer = null;
      const clock = new THREE.Clock();

      new GLTFLoader().load("/Praying.glb", (gltf) => {
        const obj = gltf.scene;
        obj.animations = gltf.animations;
        if (cancelled) return;
        obj.traverse(c => {
          if (c.isMesh) { c.material = wireMat; c.castShadow = c.receiveShadow = false; }
        });
        const box    = new THREE.Box3().setFromObject(obj);
        const size   = box.getSize(new THREE.Vector3());
        const fovRad = (40 * Math.PI) / 180;
        const worldH = 2 * Math.tan(fovRad / 2) * 600;
        const scale  = (worldH * 0.65) / size.y;
        const newScale = scale * 1.495;
        obj.scale.setScalar(newScale);
        const box2   = new THREE.Box3().setFromObject(obj);
        const extraH = size.y * (newScale - scale);
        // Same x position as desktop — camera centered on mobile so 110 places figure right-of-center
        obj.position.set(110, -box2.min.y - extraH + 70, 0);
        // Same rotation as desktop adjusted 20° CCW on mobile
        obj.rotation.y = isMobile ? -(Math.PI * 170) / 180 : -(Math.PI * 195) / 180;
        figureScene.add(obj);

        // Align cross base to figure's ground level.
        // On mobile, crossH was reduced by 31 (310→279), so shift y up by 31 to keep top at same position.
        crossGroup.position.y = -box2.min.y - extraH + 70 + 180 + (isMobile ? 0 : 0);

        if (obj.animations?.length) {
          const clip = obj.animations[0];
          const fps  = 30;
          mixer = new THREE.AnimationMixer(obj);

          // Intro: play frames 0–45 once at 0.4x speed
          const intro = THREE.AnimationUtils.subclip(clip, "intro", 0, 45, fps);
          const introAction = mixer.clipAction(intro);
          introAction.setLoop(THREE.LoopOnce, 1);
          introAction.clampWhenFinished = true;
          introAction.timeScale = 0.5;
          introAction.play();

          // Phase tracking: "intro" → "bounce" → "breathing"
          let phase = "intro";
          let breathTime = 0;
          let bounceTime = 0;

          // Physics bounce — upward kick, 1.5x faster than before
          const restY     = obj.position.y;
          let   vel       = 0;
          let   disp      = 0;
          const stiffness = 90;
          const damping   = 18.0;
          const kickVel   = 44;   // upward, modest

          // Collect foot bones
          const footBones = [];
          obj.traverse(c => {
            if (c.isBone && (c.name.toLowerCase().includes("foot") ||
                             c.name.toLowerCase().includes("toe") ||
                             c.name.toLowerCase().includes("ankle"))) {
              footBones.push({ bone: c, worldPos: new THREE.Vector3() });
            }
          });
          let footPositionsLocked = false;

          // Collect torso/thigh bones for forward lean
          const leanBones = [];
          obj.traverse(c => {
            if (c.isBone && (c.name.toLowerCase().includes("spine") ||
                             c.name.toLowerCase().includes("chest") ||
                             c.name.toLowerCase().includes("thigh") ||
                             c.name.toLowerCase().includes("upleg"))) {
              leanBones.push({ bone: c, baseRot: c.quaternion.clone() });
            }
          });

          // Collect arm bones for ragdoll
          const armBones = [];
          obj.traverse(c => {
            if (c.isBone && (c.name.toLowerCase().includes("arm") ||
                             c.name.toLowerCase().includes("forearm") ||
                             c.name.toLowerCase().includes("shoulder") ||
                             c.name.toLowerCase().includes("elbow") ||
                             c.name.toLowerCase().includes("hand"))) {
              armBones.push({ bone: c, baseRot: null, dispX: 0, dispY: 0, velX: 0, velY: 0 });
            }
          });

          // Estimate bounce duration for normalizing t (stiffness/damping gives ~settle time)
          const bounceDuration = 1.2; // seconds estimate

          const triggerBounce = () => {
            if (phase !== "intro") return;
            phase = "bounce";
            vel   = kickVel;
            disp  = 0;
            bounceTime = 0;
            footBones.forEach(fb => {
              fb.bone.updateWorldMatrix(true, false);
              fb.worldPos = new THREE.Vector3();
              fb.bone.getWorldPosition(fb.worldPos);
            });
            footPositionsLocked = true;
            leanBones.forEach(lb => { lb.baseRot = lb.bone.quaternion.clone(); });
            armBones.forEach(ab => {
              ab.baseRot = ab.bone.quaternion.clone();
              ab.dispX = 0; ab.dispY = 0; ab.velX = 0; ab.velY = 0;
            });
          };

          mixer.addEventListener("finished", () => { triggerBounce(); });

          const breathBones = [];
          obj.traverse(c => {
            if (c.isBone && (c.name === "mixamorig:Spine" ||
                             c.name === "mixamorig:Spine1" ||
                             c.name === "mixamorig:Spine2" ||
                             c.name === "mixamorig:Neck")) {
              breathBones.push({ bone: c, baseScale: c.scale.clone() });
            }
          });

          // Idle sway — upper body bones only (no knees/feet/ankles/toes)
          const idleBones = [];
          obj.traverse(c => {
            if (!c.isBone) return;
            const n = c.name.toLowerCase();
            const isUpper = n.includes("spine") || n.includes("neck") ||
                            n.includes("head")  || n.includes("shoulder") ||
                            n.includes("arm")   || n.includes("forearm") ||
                            n.includes("hand")  || n.includes("clavicle");
            const isLower = n.includes("knee") || n.includes("foot") ||
                            n.includes("toe")  || n.includes("ankle") ||
                            n.includes("leg")  || n.includes("thigh") || n.includes("upleg");
            if (isUpper && !isLower) {
              // Each bone gets unique phase offsets for organic, non-repeating feel
              idleBones.push({
                bone:   c,
                baseRot: null, // snapshotted when breathing starts
                // Sway frequencies and phases — all slightly irrational for aperiodic motion
                phX1: Math.random() * Math.PI * 2, frX1: 0.31 + Math.random() * 0.18,
                phX2: Math.random() * Math.PI * 2, frX2: 0.71 + Math.random() * 0.22,
                phZ1: Math.random() * Math.PI * 2, frZ1: 0.27 + Math.random() * 0.15,
                phZ2: Math.random() * Math.PI * 2, frZ2: 0.63 + Math.random() * 0.19,
                ampX: 0.008 + Math.random() * 0.006,
                ampZ: 0.006 + Math.random() * 0.005,
              });
            }
          });

          // Lower leg / foot bones to keep locked during idle
          const lowerLockBones = [];
          obj.traverse(c => {
            if (!c.isBone) return;
            const n = c.name.toLowerCase();
            if (n.includes("knee") || n.includes("foot") ||
                n.includes("toe")  || n.includes("ankle")) {
              lowerLockBones.push({ bone: c, worldPos: null });
            }
          });

          // introDuration: subclip is 45 frames at 30fps = 1.5s, played at 0.5x = 3s wall time
          const introDuration = (45 / fps) / 0.5;

          const tmpQ  = new THREE.Quaternion();
          const leanQ = new THREE.Quaternion();

          // Restart function: resets mixer and all phase state to beginning
          const restartAnimation = () => {
            mixer.stopAllAction();
            const restartIntro = THREE.AnimationUtils.subclip(clip, "intro", 0, 45, fps);
            const restartAction = mixer.clipAction(restartIntro);
            restartAction.setLoop(THREE.LoopOnce, 1);
            restartAction.clampWhenFinished = true;
            restartAction.timeScale = 0.5;
            restartAction.reset().play();
            phase = "intro";
            vel = 0; disp = 0; bounceTime = 0; breathTime = 0;
            introElapsed = 0;
            footPositionsLocked = false;
            obj.position.y = restY;
            clock.start();
          };

          const FRAME_MS = 1000 / 30;
          const FADE_MS = 500;
          let lastFrame = 0;
          let introElapsed = 0;
          let hiddenAt = visibleRef.current ? Infinity : 0;
          let wasVisible = visibleRef.current;
          const animateWithBreath = (now) => {
            animId = requestAnimationFrame(animateWithBreath);
            const isVisible = visibleRef.current;
            if (isVisible && !wasVisible) { restartAnimation(); lastFrame = now; introElapsed = 0; hiddenAt = Infinity; }
            if (!isVisible && wasVisible) hiddenAt = now;
            wasVisible = isVisible;
            const fadingOut = !isVisible && (now - hiddenAt < FADE_MS);
            if (!isVisible && !fadingOut) return;
            if (now - lastFrame < FRAME_MS) return;
            lastFrame = now - ((now - lastFrame) % FRAME_MS);
            const dt = Math.min(clock.getDelta(), 0.05);
            if (!isVisible) { if (mixer) mixer.update(dt); crossRenderer.render(crossScene, camera); figureRenderer.render(figureScene, camera); return; }
            if (mixer) mixer.update(dt);

            // Manual intro end detection as fallback in case finished event doesn't fire
            if (phase === "intro") {
              introElapsed += dt;
              if (introElapsed >= introDuration) triggerBounce();
            }

            const toCamX = camera.position.x - crossGroup.position.x;
            const toCamZ = camera.position.z - crossGroup.position.z;
            const camAngle = Math.atan2(toCamX, toCamZ);
            crossGroup.rotation.set(0, camAngle, 0);
            updateGlitter(clock.elapsedTime);
            crossMat.opacity = 0.88 + Math.sin(clock.elapsedTime * 4.1) * 0.08 + Math.sin(clock.elapsedTime * 11.3) * 0.04;

            if (phase === "bounce") {
              bounceTime += dt;
              const force = -stiffness * disp - damping * vel;
              vel  += force * dt;
              disp += vel   * dt;
              obj.position.y = restY + disp;

              // t: 0→1 over bounce duration, clamped, used to blend back to base
              const t = Math.min(bounceTime / bounceDuration, 1.0);

              // Torso/thigh: slight forward lean peaking at bounce apex, fades with t
              // Max lean ~4° forward (positive x rotation in local space)
              const leanAmt = (disp / kickVel) * 0.07 * (1 - t * t);
              leanBones.forEach(lb => {
                leanQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), leanAmt);
                lb.bone.quaternion.copy(lb.baseRot).multiply(leanQ);
              });

              // Arm ragdoll: each arm bone driven by figure's vertical acceleration
              const armStiff = 8, armDamp = 2.5;
              const accel = force; // reuse spring force as proxy for acceleration
              armBones.forEach(ab => {
                if (!ab.baseRot) return;
                const extForce = accel * 0.004;
                const fx = -armStiff * ab.dispX - armDamp * ab.velX + extForce;
                const fy = -armStiff * ab.dispY - armDamp * ab.velY + extForce * 0.5;
                ab.velX += fx * dt; ab.dispX += ab.velX * dt;
                ab.velY += fy * dt; ab.dispY += ab.velY * dt;
                const blend = 1 - t;
                const rx = ab.dispX * blend * 0.35;
                const ry = ab.dispY * blend * 0.20;
                tmpQ.setFromEuler(new THREE.Euler(rx, ry, 0));
                ab.bone.quaternion.copy(ab.baseRot).multiply(tmpQ);
              });

              // Foot locking
              if (footPositionsLocked) {
                footBones.forEach(fb => {
                  if (!fb.worldPos) return;
                  const parent = fb.bone.parent;
                  if (parent) {
                    parent.updateWorldMatrix(true, false);
                    const invParent = new THREE.Matrix4().copy(parent.matrixWorld).invert();
                    const localTarget = fb.worldPos.clone().applyMatrix4(invParent);
                    fb.bone.position.copy(localTarget);
                  }
                });
              }

              if (Math.abs(disp) < 0.8 && Math.abs(vel) < 0.8) {
                obj.position.y = restY;

                // Snapshot every idle bone's current world quaternion BEFORE any resets
                // so idle starts exactly where bounce left off
                idleBones.forEach(ib => {
                  ib.bone.updateWorldMatrix(true, false);
                  // Store world-space quat; we'll apply relative to parent each frame
                  const worldQ = new THREE.Quaternion();
                  ib.bone.getWorldQuaternion(worldQ);
                  ib.worldBaseQ = worldQ;
                  // Also store local quat as-is right now
                  ib.baseRot = ib.bone.quaternion.clone();
                });

                // Snapshot lower-leg world positions before any movement
                lowerLockBones.forEach(lb => {
                  lb.bone.updateWorldMatrix(true, false);
                  lb.worldPos = new THREE.Vector3();
                  lb.bone.getWorldPosition(lb.worldPos);
                });

                leanBones.forEach(lb => { lb.bone.quaternion.copy(lb.baseRot); });
                // Arms stay where they landed — no reset
                disp = 0; vel = 0;
                breathTime = 0;
                phase = "breathing";
              }
            }

            if (phase === "breathing") {
              breathTime += dt;

              // Subtle upper-body idle sway — aperiodic, zero displacement at t=0
              const eq = new THREE.Euler();
              const qq = new THREE.Quaternion();
              idleBones.forEach(ib => {
                if (!ib.baseRot) return;
                // Subtract the t=0 value so displacement starts exactly at zero
                const rx = (Math.sin(breathTime * ib.frX1 * Math.PI * 2 + ib.phX1) - Math.sin(ib.phX1)) * ib.ampX
                         + (Math.sin(breathTime * ib.frX2 * Math.PI * 2 + ib.phX2) - Math.sin(ib.phX2)) * ib.ampX * 0.5;
                const rz = (Math.sin(breathTime * ib.frZ1 * Math.PI * 2 + ib.phZ1) - Math.sin(ib.phZ1)) * ib.ampZ
                         + (Math.sin(breathTime * ib.frZ2 * Math.PI * 2 + ib.phZ2) - Math.sin(ib.phZ2)) * ib.ampZ * 0.5;
                eq.set(rx, 0, rz);
                qq.setFromEuler(eq);
                // Apply on top of snapshotted pose — starts exactly where bounce ended
                ib.bone.quaternion.copy(ib.baseRot).multiply(qq);
              });

              // Keep knees and feet world-locked
              lowerLockBones.forEach(lb => {
                if (!lb.worldPos) return;
                const parent = lb.bone.parent;
                if (parent) {
                  parent.updateWorldMatrix(true, false);
                  const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
                  lb.bone.position.copy(lb.worldPos.clone().applyMatrix4(inv));
                }
              });
            }

            crossRenderer.render(crossScene, camera);
            figureRenderer.render(figureScene, camera);
          };
          animId = requestAnimationFrame(animateWithBreath);
        }
      }, undefined, e => console.warn("Audio FBX load error:", e));

      // Default fallback animate — only runs if FBX fails to load
      setTimeout(() => {
        if (!animId) {
          const animate = () => {
            animId = requestAnimationFrame(animate);
            const toCamX = camera.position.x - crossGroup.position.x;
            const toCamZ = camera.position.z - crossGroup.position.z;
            crossGroup.rotation.y = Math.atan2(toCamX, toCamZ);
            crossRenderer.render(crossScene, camera);
            figureRenderer.render(figureScene, camera);
          };
          animate();
        }
      }, 3000);
    }).catch(e => console.warn("Three.js import error:", e));

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (crossRendererInst) {
        crossRendererInst.dispose();
      }
      if (figureRendererInst) {
        figureRendererInst.dispose();
        if (figureEl.contains(figureRendererInst.domElement)) figureEl.removeChild(figureRendererInst.domElement);
      }
    };
  }, []);

  return (
    <div style={{
      position: "fixed", left: isMobile ? 0 : 224, top: 0, right: 0, bottom: isMobile ? 0 : 70,
      pointerEvents: "none", zIndex: -1, opacity,
      transition: "opacity 0.5s ease",
    }}>
      {needsCanvasForAlpha && (
        <canvas ref={crossMountRef} style={{ position: "absolute", inset: 0, zIndex: 1, filter: "drop-shadow(0 0 10px rgba(180,220,255,0.88)) drop-shadow(0 0 3px rgba(255,255,255,0.75))" }} />
      )}
      <div ref={figureMountRef} style={{ position: "absolute", inset: 0, zIndex: 2 }} />
    </div>
  );
}
// ─── WORKOUT FIGURE BACKDROP ──────────────────────────────────────────────────
export function WorkoutFigureBackdropGLB({ visible = false, isMobile = false }) {
  const mountRef   = useRef(null);
  const visibleRef = useRef(visible);
  const [opacity, setOpacity] = useState(0);

  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) { setOpacity(0); return; }
    const t = setTimeout(() => setOpacity(0.85), 250);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (!mountRef.current) return;
    const el = mountRef.current;
    let animId = null;
    let rendererInst = null;
    let cancelled = false;

    Promise.all([
      import("three"),
      import("three/examples/jsm/loaders/GLTFLoader.js"),
    ]).then(([THREE, { GLTFLoader }]) => {
      if (cancelled) return;
      const w = isMobile ? window.innerWidth : (window.innerWidth - 224);
      const h = isMobile ? window.innerHeight : window.innerHeight; // full height — prevents figure clipping at bottom

      const scene  = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 2000);
      camera.position.set(isMobile ? 0 : (-w * 0.32), 160, isMobile ? 1200 : 660);
      camera.lookAt(0, 160, 0);

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
      renderer.setPixelRatio(1);
      renderer.setSize(w, h);
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.style.cssText="position:absolute;top:0;left:0;"; el.appendChild(renderer.domElement);
      rendererInst = renderer;

      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x00ffcc, wireframe: true,
        transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });

      const clock = new THREE.Clock();
      // Desktop: -(30° + 20°) = -50°, matching reference. Mobile: -25°
      const ROTATION_Y = isMobile ? -(Math.PI * 25 / 180) : -(Math.PI / 6) - (20 * Math.PI / 180);

      const applyTransform = (THREE, obj) => {
        obj.traverse(c => {
          if (c.isMesh) { c.material = wireMat; c.castShadow = c.receiveShadow = false; }
        });
        const box    = new THREE.Box3().setFromObject(obj);
        const size   = box.getSize(new THREE.Vector3());
        const fovRad = (40 * Math.PI) / 180;
        // Use hardcoded 600 (desktop camera Z) so scale matches the other two backdrops
        const worldH   = 2 * Math.tan(fovRad / 2) * 600;
        const scale    = (worldH * 0.65) / size.y;
        const newScale = scale * 1.495;
        obj.scale.setScalar(newScale);
        const box2   = new THREE.Box3().setFromObject(obj);
        const extraH = size.y * (newScale - scale);
        obj.position.set(110, -box2.min.y - extraH + 70, 0);
        obj.rotation.y = ROTATION_Y;
        return { savedScale: obj.scale.clone(), savedPos: obj.position.clone() };
      };

      // Preload both FBX files simultaneously so loop is ready instantly
      Promise.all([
        new Promise((res, rej) => new GLTFLoader().load("/Idle_To_Push_Up.glb", res, undefined, rej)),
        new Promise((res, rej) => new GLTFLoader().load("/Push_Up.glb",         res, undefined, rej)),
      ]).then(([introGltf, loopGltf]) => {
        if (cancelled) return;
        const introObj = introGltf.scene; introObj.animations = introGltf.animations;
        const loopObj  = loopGltf.scene;  loopObj.animations  = loopGltf.animations;

        const { savedScale, savedPos } = applyTransform(THREE, introObj);
        applyTransform(THREE, loopObj);

        // Keep loop hidden until needed
        loopObj.visible = false;
        scene.add(introObj);
        scene.add(loopObj);

        let activeMixer = new THREE.AnimationMixer(introObj);
        let loopMixer   = null;

        // Pre-build loop mixer so it's ready with no load delay
        if (loopObj.animations?.length) {
          loopMixer = new THREE.AnimationMixer(loopObj);
          const loopAction = loopMixer.clipAction(loopObj.animations[0]);
          loopAction.setLoop(THREE.LoopRepeat, Infinity);
          loopAction.play();
          loopMixer.update(0); // prime first frame
        }

        if (introObj.animations?.length) {
          const introAction = activeMixer.clipAction(introObj.animations[0]);
          introAction.setLoop(THREE.LoopOnce, 1);
          introAction.clampWhenFinished = true;
          introAction.play();
        }

        let swapped = false;
        activeMixer.addEventListener("finished", () => {
          if (cancelled || swapped) return;
          swapped = true;

          // Reset loop to frame 0 first so bone positions are at start pose
          if (loopMixer && loopObj.animations?.length) {
            loopMixer.stopAllAction();
            const loopAction = loopMixer.clipAction(loopObj.animations[0]);
            loopAction.setLoop(THREE.LoopRepeat, Infinity);
            loopAction.time = 0;
            loopAction.play();
            loopMixer.update(0);
          }

          // Pin intro to its exact last frame before measuring — prevents overshoot
          // from clock.getDelta() causing a different bone position each time
          if (introObj.animations?.length) {
            const introAction = activeMixer.clipAction(introObj.animations[0]);
            introAction.time = introObj.animations[0].duration;
            activeMixer.update(0);
          }

          // Find the root/hips bone in each skeleton
          let introBone = null, loopBone = null;
          const rootNames = ["hips", "pelvis", "root", "spine"];
          introObj.traverse(c => {
            if (!introBone && c.isBone) {
              const n = c.name.toLowerCase();
              if (rootNames.some(r => n.includes(r))) introBone = c;
            }
          });
          loopObj.traverse(c => {
            if (!loopBone && c.isBone) {
              const n = c.name.toLowerCase();
              if (rootNames.some(r => n.includes(r))) loopBone = c;
            }
          });
          // Fallback: use first bone found
          if (!introBone) introObj.traverse(c => { if (!introBone && c.isBone) introBone = c; });
          if (!loopBone)  loopObj.traverse(c  => { if (!loopBone  && c.isBone) loopBone  = c; });

          if (introBone && loopBone) {
            // Get world positions of both root bones
            introBone.updateWorldMatrix(true, false);
            loopBone.updateWorldMatrix(true, false);
            const introWorldPos = new THREE.Vector3();
            const loopWorldPos  = new THREE.Vector3();
            introBone.getWorldPosition(introWorldPos);
            loopBone.getWorldPosition(loopWorldPos);

            // Shift loop object so its root bone lands exactly where intro's root bone is
            loopObj.position.x += introWorldPos.x - loopWorldPos.x;
            loopObj.position.y += introWorldPos.y - loopWorldPos.y;
            loopObj.position.z += introWorldPos.z - loopWorldPos.z;
          } else {
            // Fallback: match bounding box bottoms
            const introBox = new THREE.Box3().setFromObject(introObj);
            const loopBox  = new THREE.Box3().setFromObject(loopObj);
            loopObj.position.y += introBox.min.y - loopBox.min.y;
          }

          // Swap visibility
          introObj.visible = false;
          loopObj.visible  = true;
          activeMixer      = loopMixer;
        });

        const FRAME_MS = 1000 / 30;
        const FADE_MS = 500;
        let lastFrame = 0;
        let hiddenAt = visibleRef.current ? Infinity : 0;
        let wasVisible = visibleRef.current;
        const animate = (now) => {
          animId = requestAnimationFrame(animate);
          const isVisible = visibleRef.current;
          if (isVisible && !wasVisible) {
            // Restart: reset to intro animation from frame 0
            swapped = false;
            introObj.visible = true;
            loopObj.visible  = false;
            activeMixer = new THREE.AnimationMixer(introObj);
            if (introObj.animations?.length) {
              const introAction = activeMixer.clipAction(introObj.animations[0]);
              introAction.setLoop(THREE.LoopOnce, 1);
              introAction.clampWhenFinished = true;
              introAction.reset().play();
            }
            activeMixer.addEventListener("finished", () => {
              if (cancelled || swapped) return;
              swapped = true;
              if (loopMixer && loopObj.animations?.length) {
                loopMixer.stopAllAction();
                const loopAction = loopMixer.clipAction(loopObj.animations[0]);
                loopAction.setLoop(THREE.LoopRepeat, Infinity);
                loopAction.time = 0;
                loopAction.play();
                loopMixer.update(0);
              }
              introObj.visible = false;
              loopObj.visible  = true;
              activeMixer      = loopMixer;
            });
            clock.start();
            lastFrame = now;
            hiddenAt = Infinity;
          }
          if (!isVisible && wasVisible) hiddenAt = now;
          wasVisible = isVisible;
          const fadingOut = !isVisible && (now - hiddenAt < FADE_MS);
          if (!isVisible && !fadingOut) return;
          if (now - lastFrame < FRAME_MS) return;
          lastFrame = now - ((now - lastFrame) % FRAME_MS);
          const dt = Math.min(clock.getDelta(), 0.05);
          if (activeMixer) activeMixer.update(dt);
          renderer.render(scene, camera);
        };
        animate(0);
      }).catch(e => console.warn("Workout FBX load error:", e));
    }).catch(e => console.warn("Three.js import error:", e));

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (rendererInst) {
        rendererInst.dispose();
        if (el.contains(rendererInst.domElement)) el.removeChild(rendererInst.domElement);
      }
    };
  }, []);

  return (
    <div ref={mountRef} style={{
      position: "fixed",
      left: isMobile ? 0 : 224, top: 0, right: 0, bottom: 0,
      pointerEvents: "none", zIndex: -1,
      opacity, transition: "opacity 0.5s ease",
      }} />
  );
}


// ─── BACKDROP SWITCHERS ────────────────────────────────────────────────────────
// needsCanvasForAlpha = true means Safari (no WebM alpha support).
// Safari gets original 3D GLB rendering — same as before.
// Everyone else gets the pre-rendered WebM video — lighter and faster.

export function FigureBackdrop(props) {
  return needsCanvasForAlpha
    ? <FigureBackdropGLB {...props} />
    : <FigureBackdropPR {...props} />;
}

export function RuleBackdrop(props) {
  return needsCanvasForAlpha
    ? <RuleBackdropGLB {...props} />
    : <RuleBackdropPR {...props} />;
}

export function AudioFigureBackdrop(props) {
  return needsCanvasForAlpha
    ? <AudioFigureBackdropGLB {...props} />
    : <AudioFigureBackdropPR {...props} />;
}

export function WorkoutFigureBackdrop(props) {
  return needsCanvasForAlpha
    ? <WorkoutFigureBackdropGLB {...props} />
    : <WorkoutFigureBackdropPR {...props} />;
}
