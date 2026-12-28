import { swipeLearned } from "./lib/swipePeek";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AskWindow } from "./components/Ask";
import { useIsMobile } from "./lib/hooks";
import { forgetEgg, setEggCall, setEggPlayer } from "./lib/egg";
import { onGo } from "./lib/go";
import { useLiveCall } from "./lib/useLiveCall";
import { usePushNotifications } from "./lib/push";
import { API_BASE, api, store } from "./lib/api";
import { bodyWeightScroll } from "./lib/exercises";
import { PERMANENT_TRACKS } from "./pages/bible/tracks";
import { refreshLinks, clearLinks } from "./pages/bible/links";
import { PlayerBar } from "./player/PlayerBar";
import { Corona } from "./scene/Corona";
import { Floor } from "./scene/Floor";
import { Orb, OrbDial } from "./scene/Orb";
import { Scene } from "./scene/Scene";
import {
  AudioPage, AuthScreen, BoardPage, MeetPage, ProfilePage, RulePage, TopChartsPage, WorkoutPage, warm, warmAll,
} from "./pages";

// Start fetching the first screen's code straight away
warm(api.getToken() ? "WorkoutPage" : "AuthScreen");

// Tell the server the user has seen these, so notification badges clear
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

// Which figure stands behind each page (none on Profile)
const FIGURES = { workout: "workout", topcharts: "topcharts", boards: "boards", meet: "meet", audio: "audio", rule: "rule" };

export default function App() {
  const isMobile = useIsMobile();
  const [user, setUser]                         = useState(null);   // { id, firstName, lastName, email, displayName }
  const [page, setPage]                         = useState("workout");
  const [pressedId, setPressedId]               = useState(null); // mobile: instant active highlight on touch
  const [navExpanded, setNavExpanded]           = useState(true);
  const [mobileScreen, setMobileScreen]         = useState("global"); // "global" | "chapter" | "private" — for split pages on mobile
  const [hasMobileChapter, setHasMobileChapter] = useState(false); // true when user has an approved chapter
  const [loaded, setLoaded]                     = useState(false);
  const [go, setGo]                             = useState(null);     // the part a pressed notification is about: { no, part }
  const mainRef = useRef(null);
  const navWrapRef = useRef(null);
  const orbWrapRef = useRef(null);
  const swipeTouchRef = useRef(null); // { x, y } of touchstart

  const [currentTrack, setCurrentTrack] = useState(PERMANENT_TRACKS[0] ?? null);
  const [isPlaying, setIsPlaying]       = useState(false);
  const [reading, setReading]           = useState(null);  // read-along: where it was opened from
  const [inCall, setInCall]             = useState(false);

  // The easter egg: never during a call, and the Bible waits while he talks
  useEffect(() => { setEggCall(inCall); }, [inCall]);
  const playingNow = useRef(false), wasPlaying = useRef(false);
  playingNow.current = isPlaying;
  useEffect(() => {
    setEggPlayer((up) => {
      if (up) { wasPlaying.current = playingNow.current; if (wasPlaying.current) setIsPlaying(false); }
      else if (wasPlaying.current) { wasPlaying.current = false; setIsPlaying(true); }
    });
    return () => setEggPlayer(null);
  }, []);
  const eggFor = user?.id;
  useEffect(() => { wasPlaying.current = false; forgetEgg(); }, [eggFor]);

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
    // Only the server saying the sign-in is no longer good (401) ends it. When it cannot be
    // reached (a restart, a lost connection, a page closed midway) the sign-in is kept and
    // tried again; if that takes a while, the sign-in screen shows in the meantime.
    const began = Date.now();
    let gone = false, timer;
    const check = () => api.me()
      .then(({ user: u }) => { if (!gone && api.getToken() === token) { setUser(u); setLoaded(true); } })
      .catch((e) => {
        if (gone || api.getToken() !== token) return; // signed in by hand meanwhile
        if (e.status === 401) { api.clearToken(); setLoaded(true); return; }
        const waited = Date.now() - began;
        if (waited > 6000) setLoaded(true);
        timer = setTimeout(check, waited > 6000 ? 5000 : 1500);
      });
    check();

    store.get("player:lastTrackId").then(saved => {
      if (saved) {
        const track = PERMANENT_TRACKS.find(t => t.id === parseInt(saved));
        if (track) setCurrentTrack(track);
      }
    });
    return () => { gone = true; clearTimeout(timer); };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    if (currentTrack?.id) store.set("player:lastTrackId", String(currentTrack.id));
  }, [currentTrack]);

  const handleAuth = (u) => { warm("WorkoutPage"); setUser(u); };

  const handleSetPage = useCallback((id) => {
    setPage(id);
    setGo(null);
    setMobileScreen("global");
    setHasMobileChapter(false); // reset until new page reports its chapter status
    if (id === "boards") clearBadge(["global-chat", "reaction"]);
    if (id === "meet")   clearBadge(["meeting"]);
    if (id === "profile") clearBadge(["chapter-chat"]);
  }, []);

  // A notification was pressed (lib/go.js): open its page, and hand the page the part it is about
  const goTo = useRef(null);
  goTo.current = (place) => {
    const [name, part = ""] = place.split("/");
    const id = name === "chat" ? "boards" : name;
    if (id !== "profile" && (user.role === "new_user" || !(user.pages?.includes(id) ?? true))) return;
    if (page !== id) handleSetPage(id);
    if (id === "boards") setMobileScreen(part.split("-")[0]);
    setPressedId(null);
    setNavExpanded(!isMobile);
    setGo((was) => ({ no: (was?.no ?? 0) + 1 + Date.now(), part }));
  };
  const signedInAs = user?.id;
  useLayoutEffect(() => signedInAs ? onGo((place) => goTo.current(place)) : undefined, [signedInAs]);

  const goToWorkout = useCallback(() => { bodyWeightScroll.pending = true; handleSetPage("workout"); }, [handleSetPage]);
  const handleDeleted = useCallback(() => { api.clearToken(); clearLinks(); setUser(null); }, []);
  const handleLogout  = useCallback(() => { api.clearToken(); clearLinks(); setUser(null); setPage("workout"); }, []);
  const handleAvatar  = useCallback((url) => setUser(u => ({ ...u, avatarUrl: url })), []);
  const handleAlias   = useCallback((alias) => setUser(u => ({ ...u, ...alias })), []);

  // Once signed in and settled, bring in the other pages' code
  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) return;
    const t = setTimeout(warmAll, 1200);
    return () => clearTimeout(t);
  }, [signedIn]);

  // Approved members: have the Bible recordings' temporary addresses ready before play is
  // pressed, and fresh ones when the app comes back after a long while
  const isMember = !!user && user.role !== "new_user";
  const onCall = useLiveCall(isMember && (user.pages?.includes("meet") ?? true), inCall); // brothers on a call now
  useEffect(() => {
    if (!isMember) return;
    const refresh = () => { if (!document.hidden) refreshLinks().catch(() => {}); };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [isMember]);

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

  // The server says which pages this account has: none of these until an admin approves it
  const GATED_NAV_IDS = ["topcharts", "boards", "meet", "audio", "rule"];
  const pages = user.pages ?? (isNewUser ? [] : GATED_NAV_IDS);
  const navItems = [
    { id: "workout",   label: "Workout" },
    { id: "topcharts", label: "Top Charts" },
    { id: "boards",    label: "Chat" },
    { id: "meet",      label: "Meet" },
    { id: "audio",     label: "Bible" },
    { id: "rule",      label: "Rule" },
  ].filter(n => n.id === "workout" || pages.includes(n.id));

  return (
    <>
      <AskWindow />
      <div className="app-bg"><Floor /></div>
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
            // The pages side by side, left to right
            const screens = page === "boards" ? ["global", ...(hasMobileChapter ? ["chapter"] : []), "private"]
              : page === "topcharts" && hasMobileChapter ? ["global", "chapter"] : ["global"];
            const at = Math.max(0, screens.indexOf(mobileScreen));
            if (dx < 0) {
              // Swipe left
              if (navExpanded) {
                setNavExpanded(false);
                setMobileScreen("global");
              } else if (page === "audio" && !isNewUser && !reading) {
                swipeLearned();
                setReading({ top: e.currentTarget.querySelector(".main").scrollTop });
              } else if (at < screens.length - 1) {
                swipeLearned();
                setMobileScreen(screens[at + 1]);
              }
            } else {
              // Swipe right
              if (page === "audio" && reading) {
                swipeLearned();
                window.dispatchEvent(new Event("bible-books"));
              } else if (mobileScreen === "private" && !window.dispatchEvent(new Event("private-back", { cancelable: true }))) {
                // An open private chat went back to the list
              } else if (at > 0) {
                swipeLearned();
                setMobileScreen(screens[at - 1]);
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
          <OrbDial />
          {/* Orb — click to toggle nav */}
          <div ref={orbWrapRef} className="xbox-orb-wrap" onClick={() => setNavExpanded(v => !v)}
            style={{}}>
            <Orb />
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
                  <div className={`nav-item${isActive ? " active" : ""}`}>
                    {n.label}
                    {n.id === "meet" && onCall > 0 && <span className="nav-live" role="img" aria-label={`${onCall} on a call now`}>{onCall}</span>}
                  </div>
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
          {page === "topcharts" && !isNewUser && <div><TopChartsPage username={username} currentUser={user} mobileScreen={isMobile ? mobileScreen : null} onHasChapter={setHasMobileChapter} shown={!navExpanded} onGoToWorkout={goToWorkout} /></div>}
          {page === "boards" && pages.includes("boards") && <div><BoardPage username={username} currentUser={user} mobileScreen={isMobile ? mobileScreen : null} onHasChapter={setHasMobileChapter} shown={!navExpanded} go={go} /></div>}
          {(page === "meet" || inCall) && !isNewUser && (
            <div style={{
              visibility: page === "meet" ? "visible" : "hidden",
              pointerEvents: page === "meet" ? "auto" : "none",
              position: page === "meet" ? "static" : "absolute",
              width: "100%", height: "100%",
            }}>
              <MeetPage currentUser={user} onCallActive={setInCall} go={page === "meet" ? go : null} />
            </div>
          )}
          {page === "audio" && !isNewUser && <AudioPage currentTrack={currentTrack} setCurrentTrack={setCurrentTrack} isPlaying={isPlaying} setIsPlaying={setIsPlaying} reading={reading} setReading={setReading} shown={!navExpanded} />}
          {page === "rule" && pages.includes("rule") && <RulePage user={user} />}
          {page === "profile" && <ProfilePage key={go?.no} go={go} user={user} onDeleted={handleDeleted} onLogout={handleLogout} onAvatarUpdate={handleAvatar} onAliasUpdate={handleAlias} onUserUpdate={handleAlias} />}
        </div>
        <Scene figure={page === "meet" && inCall ? null : FIGURES[page] ?? null} isMobile={isMobile} />
      </div>
      {currentTrack && !isNewUser && <Corona orb={orbWrapRef} track={currentTrack} playing={isPlaying} brothers={isMobile || isPlaying ? 0 : onCall} />}
      {currentTrack && !isNewUser && <PlayerBar track={currentTrack} isPlaying={isPlaying} setIsPlaying={setIsPlaying} tracks={PERMANENT_TRACKS} setTrack={setCurrentTrack} navExpanded={navExpanded} isMobile={isMobile} reading={!!reading && !reading.leaving && page === "audio"} />}
    </>
  );
}
