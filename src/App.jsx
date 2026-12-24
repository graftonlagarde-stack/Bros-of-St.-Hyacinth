import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useIsMobile } from "./lib/hooks";
import { usePushNotifications } from "./lib/push";
import { API_BASE, api, store } from "./lib/api";
import { BoardPage } from "./pages/chat/BoardPage";
import { bodyWeightScroll } from "./lib/exercises";
import { PR, needsCanvasForAlpha } from "./lib/browser";
import { AudioFigureBackdrop, FigureBackdrop, RuleBackdrop, WorkoutFigureBackdrop, useVideoCanvas } from "./_old/scene";
import { RulePage } from "./pages/rule/RulePage";
import { WorkoutPage } from "./pages/workout/WorkoutPage";
import { PERMANENT_TRACKS } from "./pages/bible/tracks";
import { AudioPage } from "./pages/bible/AudioPage";
import { PlayerBar } from "./player/PlayerBar";
import { TopChartsPage } from "./pages/charts/TopChartsPage";
import { AuthScreen } from "./pages/auth/AuthScreen";
import { ProfilePage } from "./pages/profile/ProfilePage";
import { MeetPage } from "./pages/meet/MeetPage";

export default function App() {
  const isMobile = useIsMobile();
  const [user, setUser]                         = useState(null);   // { id, firstName, lastName, email, displayName }
  const [page, setPage]                         = useState("workout");
  const [pressedId, setPressedId]               = useState(null); // mobile: instant active highlight on touch
  // Backdrops are always mounted (keep-alive). Visibility driven by page state.
  const [navExpanded, setNavExpanded]           = useState(true);
  const [mobileScreen, setMobileScreen]         = useState("global"); // "global" | "chapter" — for split pages on mobile
  const [hasMobileChapter, setHasMobileChapter] = useState(false); // true when user has an approved chapter
  const [loaded, setLoaded]                     = useState(false);
  const mainRef = useRef(null);
  const orbVideoRef  = useRef(null);
  const orbCanvasRef = useRef(null);
  const glbCanvasRef = useRef(null);
  useVideoCanvas(orbVideoRef, orbCanvasRef, { circular: true, visibleRef: null });

  // ── GLB orb renderer ──────────────────────────────────────────────
  useEffect(() => {
    const RAILWAY_URL = "https://bros-of-st-hyacinth-production.up.railway.app";
    const GLB_URL = `${RAILWAY_URL}/Hyacinth_Sphere.glb`;

    let animId;
    let renderer;

    function init() {
      const canvas = glbCanvasRef.current;
      if (!canvas) { setTimeout(init, 150); return; }

      // Measure the parent wrapper, which has explicit CSS dimensions (220×220).
      // The canvas itself reports 0×0 in Firefox/Safari until Three.js sizes it,
      // so reading canvas.offsetWidth directly is unreliable across browsers.
      const parent = canvas.parentElement;
      const W = (parent && parent.offsetWidth  > 10) ? parent.offsetWidth  : (canvas.offsetWidth  || 220);
      const H = (parent && parent.offsetHeight > 10) ? parent.offsetHeight : (canvas.offsetHeight || 220);
      if (W < 10) { setTimeout(init, 150); return; }

      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setSize(W, H);
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 3.5;

      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(42, W / H, 0.1, 1000);
      cam.position.set(0, 0, 3.2);

      // Ambient — warm yellow-green tint
      const ambLight = new THREE.AmbientLight(0xccff44, 0.12);
      scene.add(ambLight);
      // Key — bright yellow-lime from top-front-right
      const keyLight = new THREE.PointLight(0xeeff44, 10.0, 20);
      keyLight.position.set(2, 3, 4);
      scene.add(keyLight);
      // Fill — deep green
      const fillLight = new THREE.PointLight(0x44cc00, 1.2, 20);
      fillLight.position.set(-2, -1, 2);
      scene.add(fillLight);
      // Rim — yellow-green from behind for edge shine
      const rimLight = new THREE.PointLight(0x88cc00, 1.5, 20);
      rimLight.position.set(0, -3, -3);
      scene.add(rimLight);
      // Top highlight — bright specular for Xbox orb top-left shine
      const topLight = new THREE.PointLight(0xffffff, 2.0, 10);
      topLight.position.set(-1, 4, 3);
      scene.add(topLight);

      const clock = new THREE.Clock();
      const loader = new GLTFLoader();
      loader.load(GLB_URL, (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const centre = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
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
            child.material = new THREE.MeshStandardMaterial({
              color:             new THREE.Color(0.55, 0.95, 0.05),
              emissive:          new THREE.Color(0.18, 0.45, 0.0),
              emissiveIntensity: 0.6,
              metalness:         0.1,
              roughness:         0.02,
              transparent:       true,
              opacity:           0.35,
              side:              THREE.DoubleSide,
              depthWrite:        false,
            });
            // EdgesGeometry — hard edges only (cross contours), blurred via CSS
            const edgesGeo = new THREE.EdgesGeometry(child.geometry, 15);
            const edgesMat = new THREE.LineBasicMaterial({
              color:       0xccff00,
              transparent: true,
              opacity:     0.75,
              blending:    THREE.AdditiveBlending,
              depthWrite:  false,
              linewidth:   2,
            });
            const edgesMesh = new THREE.LineSegments(edgesGeo, edgesMat);
            child.add(edgesMesh);
          } else {
            // Inner orb — restored to reference values
            child.material = new THREE.MeshStandardMaterial({
              color:             new THREE.Color(0.30, 0.80, 0.0),
              emissive:          new THREE.Color(0.05, 0.20, 0.0),
              emissiveIntensity: 0.3,
              metalness:         0.1,
              roughness:         0.02,
              transparent:       false,
              opacity:           1.0,
              side:              THREE.DoubleSide,
            });
          }
        });

        scene.add(model);

        let mixer = null;
        if (gltf.animations && gltf.animations.length) {
          mixer = new THREE.AnimationMixer(model);
          gltf.animations.forEach(clip => mixer.clipAction(clip).play());
        }

        const FRAME_MS_ORB = 1000 / 30;
        let lastOrbFrame = 0;
        function animate(now) {
          animId = requestAnimationFrame(animate);
          // Correct renderer if parent dimensions have changed after init
          const p = canvas.parentElement;
          const cW = (p && p.offsetWidth  > 10) ? p.offsetWidth  : canvas.offsetWidth;
          const cH = (p && p.offsetHeight > 10) ? p.offsetHeight : canvas.offsetHeight;
          if (cW > 0 && cH > 0 && (cam.aspect !== cW / cH)) {
            renderer.setSize(cW, cH);
            cam.aspect = cW / cH;
            cam.updateProjectionMatrix();
          }
          if (now - lastOrbFrame < FRAME_MS_ORB) return;
          lastOrbFrame = now - ((now - lastOrbFrame) % FRAME_MS_ORB);
          const dt = clock.getDelta();
          if (mixer) mixer.update(dt);
          model.position.y = Math.sin(clock.elapsedTime * 0.9) * 0.06;
          renderer.render(scene, cam);
        }
        animate(0);
      }, undefined, err => console.warn("GLB load error:", err));
    }

    const t = setTimeout(init, 100);
    return () => {
      clearTimeout(t);
      if (animId) cancelAnimationFrame(animId);
      if (renderer) renderer.dispose();
    };
  }, []);


  const navWrapRef = useRef(null);
  const orbWrapRef = useRef(null);
  const swipeTouchRef = useRef(null); // { x, y } of touchstart

  const [currentTrack, setCurrentTrack] = useState(PERMANENT_TRACKS[0] ?? null);
  const [isPlaying, setIsPlaying]       = useState(false);
  const [inCall, setInCall]             = useState(false);

  // Push notifications — mobile only, only when logged in
  usePushNotifications(isMobile ? api.getToken() : null);

  // Mobile: center orb vertically relative to the full nav-wrap (all tabs including user/admin)
  useEffect(() => {
    if (!isMobile) return;
    const centerOrb = () => {
      const nav = navWrapRef.current;
      const orb = orbWrapRef.current;
      if (!nav || !orb) return;
      const navTop  = parseInt(getComputedStyle(nav).top, 10) || 62;
      const navH    = nav.offsetHeight;
      const orbH    = orb.offsetHeight;
      orb.style.top = (navTop + navH / 2 - orbH / 2) + "px";
    };
    centerOrb();
    // Re-center whenever the window resizes (orientation change etc.)
    window.addEventListener("resize", centerOrb);
    return () => window.removeEventListener("resize", centerOrb);
  }, [isMobile, user]); // re-run when user changes (admin tab appears/disappears)

  // On mount: try to restore session from stored JWT
  useEffect(() => {
    const token = api.getToken();
    if (!token) { setLoaded(true); return; }
    api.me()
      .then(({ user: u }) => setUser(u))
      .catch(() => api.clearToken())          // token expired/invalid — clear it
      .finally(() => setLoaded(true));

    store.get("player:lastTrackId").then(saved => {
      if (saved) {
        const track = PERMANENT_TRACKS.find(t => t.id === parseInt(saved));
        if (track) setCurrentTrack(track);
      }
    });
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    if (currentTrack?.id) store.set("player:lastTrackId", String(currentTrack.id));
  }, [currentTrack]);

  const handleAuth = (u) => setUser(u);

  const handleLogout = () => {
    api.clearToken();
    setUser(null);
  };

  const handleDeleted = () => {
    setUser(null);
  };

  const handleSetPage = (id) => {
    setPage(id);
    setMobileScreen("global");
    setHasMobileChapter(false); // reset until new page reports its chapter status
    if (!navExpanded) setNavExpanded(false);
    if (id === "boards") clearBadge(["global-chat", "reaction"]);
    if (id === "meet")   clearBadge(["meeting"]);
    if (id === "profile") clearBadge(["chapter-chat"]);
  };

  // Clear notification badge for specific types when user views the relevant page
  const clearBadge = (types = ["global-chat"]) => {
    const token = api.getToken();
    if (token) {
      fetch(`${API_BASE}/api/badge/clear`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ types }),
      })
        .then(r => r.json())
        .then(data => {
          // Only clear the app icon badge if no unread counts remain across all types
          if (navigator.clearAppBadge && data.totalRemaining === 0) {
            navigator.clearAppBadge().catch(() => {});
          }
        })
        .catch(() => {});
    }
  };

  // Also clear badge if user is already on boards and the app comes back into focus
  useEffect(() => {
    if (page !== "boards") return;
    const onFocus = () => clearBadge(["global-chat", "reaction"]);
    window.addEventListener("focus", onFocus);
    clearBadge(["global-chat", "reaction"]);
    return () => window.removeEventListener("focus", onFocus);
  }, [page]);

  if (!loaded) return null;

  if (!user) return (
    <>
      
      <AuthScreen onAuth={handleAuth} />
    </>
  );

  const username  = user.displayName;
  const isNewUser = user.role === "new_user";

  // Y2K chrome SVG nav icons
  const NavIcon = ({ id, active }) => {
    const c = active ? "#88ff00" : "#1a5540";
    const glow = active ? `drop-shadow(0 0 5px #88ff00cc) drop-shadow(0 0 12px #88ff0055)` : "none";
    const s = { filter: glow, transition: "filter 0.15s" };
    if (id === "workout") return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" style={s}>
        <line x1="6" y1="12" x2="18" y2="12"/>
        <rect x="1" y="10" width="4" height="4" rx="1"/>
        <rect x="19" y="10" width="4" height="4" rx="1"/>
        <rect x="8" y="7" width="3" height="10" rx="1"/>
        <rect x="13" y="7" width="3" height="10" rx="1"/>
      </svg>
    );
    if (id === "topcharts") return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" style={s}>
        <polyline points="22,6 13,15 8,10 2,18"/>
        <polyline points="18,6 22,6 22,10"/>
        <line x1="2" y1="21" x2="22" y2="21"/>
      </svg>
    );
    if (id === "boards") return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" style={s}>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        <line x1="9" y1="10" x2="15" y2="10"/>
        <line x1="9" y1="13" x2="13" y2="13"/>
      </svg>
    );
    if (id === "audio") return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" style={s}>
        <circle cx="12" cy="12" r="2"/>
        <path d="M12 2 a10 10 0 0 1 0 20 a10 10 0 0 1 0-20"/>
        <path d="M12 7 a5 5 0 0 1 0 10 a5 5 0 0 1 0-10"/>
      </svg>
    );
    return null;
  };

  // Pending "new user" accounts don't get the community-facing pages until an
  // admin/arch-admin approves them (see isNewUser above).
  const GATED_NAV_IDS = ["topcharts", "boards", "meet", "rule"];
  const navItems = [
    { id: "workout",   label: "Workout" },
    { id: "topcharts", label: "Top Charts" },
    { id: "boards",    label: "Chat" },
    { id: "meet",      label: "Meet" },
    { id: "audio",     label: "Bible" },
    { id: "rule",      label: "Rule" },
  ].filter(n => !isNewUser || !GATED_NAV_IDS.includes(n.id));

  return (
    <>
      
      <div className="app-bg"><div className="app-bg-floor"><div className="grid-track"><div className="grid-lines" /></div></div></div>
      <div className="grid-stars" />
      {/* Landscape mode blocker */}
      <div className="landscape-block" style={{
        display:"none", position:"fixed", inset:0, zIndex:99999,
        background:"rgba(0,8,4,0.97)", flexDirection:"column",
        alignItems:"center", justifyContent:"center", gap:16,
      }}>
        <div style={{fontSize:36}}>↩</div>
        <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:13,letterSpacing:2,color:"var(--accent)",textAlign:"center"}}>
          PLEASE ROTATE<br/>YOUR DEVICE
        </div>
      </div>
      <div className="app"
          onTouchStart={isMobile ? (e) => {
            const t = e.touches[0];
            // Only block swipe if touch starts inside an element explicitly set to scroll horizontally
            let el = e.target;
            let insideHScroll = false;
            while (el && el !== e.currentTarget) {
              const ox = window.getComputedStyle(el).overflowX;
              if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 2) {
                insideHScroll = true; break;
              }
              el = el.parentElement;
            }
            swipeTouchRef.current = insideHScroll ? null : { x: t.clientX, y: t.clientY };
          } : undefined}
          onTouchEnd={isMobile ? (e) => {
            if (!swipeTouchRef.current) return;
            const dx = e.changedTouches[0].clientX - swipeTouchRef.current.x;
            const dy = e.changedTouches[0].clientY - swipeTouchRef.current.y;
            swipeTouchRef.current = null;
            if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            const isSplitPage = hasMobileChapter && (page === "boards" || page === "topcharts");
            if (dx < 0) {
              // Swipe left
              if (navExpanded) {
                setNavExpanded(false);
                setMobileScreen("global");
              } else if (isSplitPage && mobileScreen === "global") {
                setMobileScreen("chapter");
              }
            } else {
              // Swipe right
              if (isSplitPage && mobileScreen === "chapter") {
                setMobileScreen("global");
              } else if (!navExpanded) {
                setNavExpanded(true);
              }
            }
          } : undefined}
        >
        <div className={`sidebar${navExpanded ? "" : " nav-collapsed"}`}>
          {/* Logo */}
          <div className="logo" style={{
            fontSize: isMobile ? "5.5vw" : (navExpanded ? "22px" : "15px"),
            whiteSpace: "nowrap",
          }}>
            {isMobile
              ? <span style={{display:"block", letterSpacing:"1.5px"}}>BROS OF ST. HYACINTH</span>
              : <>
                  <span className="logo-l1" style={{display:"block", letterSpacing: navExpanded ? "5px" : "2.5px"}}>BROS OF ST.</span>
                  <span className="logo-l2" style={{display:"block", letterSpacing: navExpanded ? "10.5px" : "5px"}}>HYACINTH</span>
                </>
            }
          </div>
          {/* Orb — click to toggle nav */}
          <div ref={orbWrapRef} className="xbox-orb-wrap" onClick={() => setNavExpanded(v => !v)}
            style={{}}>
            <div className="xbox-orb" />
            <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(circle at 50% 55%, transparent 30%, rgba(0,5,0,0.5) 62%, rgba(0,0,0,0.80) 100%)",zIndex:1,pointerEvents:"none"}} />
            {needsCanvasForAlpha
              ? <canvas ref={glbCanvasRef} style={{position:"absolute",inset:0,width:"100%",height:"100%",borderRadius:"50%",pointerEvents:"none",zIndex:2,filter:"blur(0.5px) drop-shadow(0 0 10px #aaff00cc) drop-shadow(0 0 25px #88ff0099) drop-shadow(0 0 55px #55dd0066) drop-shadow(0 0 90px #33aa0033)"}} />
              : <video ref={orbVideoRef} autoPlay muted loop playsInline
                  style={{position:"absolute",width:"343px",height:"343px",left:"50%",top:"50%",transform:"translate(-50%,-50%)",borderRadius:"50%",objectFit:"cover",pointerEvents:"none",zIndex:2,filter:"blur(0.5px) drop-shadow(0 0 10px #aaff00cc) drop-shadow(0 0 25px #88ff0099) drop-shadow(0 0 55px #55dd0066) drop-shadow(0 0 90px #33aa0033)"}}>
                  <source src={PR+"Hyacinth_Sphere.webm"} type="video/webm" />
                </video>
            }
            <div className="xbox-bubble" />
            <div className="xbox-bubble" />
            <div className="xbox-bubble" />
            <div className="xbox-bubble" />
            <div className="xbox-bubble" />
          </div>
          {/* Blade nav */}
          <div ref={navWrapRef} className={`nav-wrap${navExpanded ? "" : " retracted"}`}
            style={{}}>
            {navItems.map(n => {
              const isActive = (pressedId ?? page) === n.id;
              return (
                <div key={n.id} className={`nav-item-wrap${isActive ? " active-wrap" : ""}`}
                  onTouchStart={() => { setPressedId(n.id); handleSetPage(n.id); }}
                  onClick={() => handleSetPage(n.id)}>
                  <div className={`nav-item${isActive ? " active" : ""}`}>{n.label}</div>
                </div>
              );
            })}
            <div className={`nav-item-wrap${page === "profile" ? " active-wrap" : ""}`}
              onTouchStart={() => { setPressedId("profile"); handleSetPage("profile"); }}
              onClick={() => handleSetPage("profile")}>
              <div className={`nav-item${page === "profile" ? " active" : ""}`}>{username}</div>
            </div>
          </div>
        </div>
        <div ref={mainRef} className={`main${isMobile ? (navExpanded ? " nav-open" : " nav-closed") : ""}${isMobile && page === "boards" ? " chat-active" : ""}${inCall ? " in-call" : ""}`} style={{display:"flex", flexDirection:"column"}}>
          {page === "workout" && <div><WorkoutPage username={username} isNewUser={isNewUser} /></div>}
          {page === "topcharts" && !isNewUser && <div><TopChartsPage username={username} currentUser={user} mobileScreen={isMobile ? mobileScreen : null} onHasChapter={setHasMobileChapter} onGoToWorkout={() => { bodyWeightScroll.pending = true; handleSetPage("workout"); }} /></div>}
          {page === "boards" && !isNewUser && <div><BoardPage username={username} currentUser={user} mobileScreen={isMobile ? mobileScreen : null} onHasChapter={setHasMobileChapter} /></div>}
          {(page === "meet" || inCall) && !isNewUser && (
            <div style={{
              visibility: page === "meet" ? "visible" : "hidden",
              pointerEvents: page === "meet" ? "auto" : "none",
              position: page === "meet" ? "static" : "absolute",
              width: "100%", height: "100%",
            }}>
              <MeetPage currentUser={user} onCallActive={setInCall} />
            </div>
          )}
          {page === "audio" && <AudioPage currentTrack={currentTrack} setCurrentTrack={setCurrentTrack} isPlaying={isPlaying} setIsPlaying={setIsPlaying} />}
          {page === "rule" && !isNewUser && <RulePage user={user} />}
          {page === "profile" && <ProfilePage user={user} onDeleted={() => { api.clearToken(); setUser(null); }} onLogout={() => { handleLogout(); setPage("workout"); }} onAvatarUpdate={(url) => setUser(u => ({ ...u, avatarUrl: url }))} onAliasUpdate={(alias) => setUser(u => ({ ...u, ...alias }))} />}
        </div>
        <FigureBackdrop variant="boards"    visible={page === "boards"}    isMobile={isMobile} />
        <FigureBackdrop variant="meet"      visible={page === "meet" && !inCall}      isMobile={isMobile} />
        <AudioFigureBackdrop               visible={page === "audio"}     isMobile={isMobile} />
        <FigureBackdrop variant="topcharts" visible={page === "topcharts"} isMobile={isMobile} />
        <RuleBackdrop visible={page === "rule"} isMobile={isMobile} />
        <WorkoutFigureBackdrop             visible={page === "workout"}   isMobile={isMobile} />
      </div>
      {currentTrack && <PlayerBar track={currentTrack} isPlaying={isPlaying} setIsPlaying={setIsPlaying} tracks={PERMANENT_TRACKS} setTrack={setCurrentTrack} navExpanded={navExpanded} />}
    </>
  );
}
