import { useEffect, useMemo, useRef, useState } from "react";
import { getPlace, setPlace } from "../pages/bible/places";
import { linkFor, loadLinks } from "../pages/bible/links";
import { fmtLong } from "../lib/format";
import { clock } from "./clock";
import PlayDial from "./PlayDial";
import { chaptersOf } from "../pages/bible/readBooks";

export function PlayerBar({ track, isPlaying, setIsPlaying, tracks, setTrack, navExpanded, isMobile, reading }) {
  const phoneLook = useRef({ menu: true, seen: true, glide: false });
  const audioRef     = useRef(null);
  const scrubbing    = useRef(false);
  const [elapsed, setElapsed]   = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume]     = useState(1);
  const [speed, setSpeed]       = useState(1);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // A recording is fetched only when someone presses play: opening the site costs nothing.
  // Until then `start` holds the place it will begin from: the saved place, or one
  // picked on the progress bar (`picked`), which always wins.
  const loadedSrc = useRef(null);
  const loadedAt  = useRef(0);
  const start     = useRef({ at: 0, picked: false });
  const isReady   = () => !!loadedSrc.current && audioRef.current?.readyState >= 1;
  const trackRef  = useRef(track);
  trackRef.current = track;
  // Returns false while the recording's address is still on its way; it then plays by itself
  const ensureLoaded = () => {
    const audio = audioRef.current;
    if (!audio || !track?.src) return false;
    // An address works for 24 to 48 hours: a book left paused for a day gets a fresh one
    if (loadedSrc.current === track.src && !audio.error && Date.now() - loadedAt.current < 24 * 60 * 60 * 1000) return true;
    const url = linkFor(track.src);
    if (!url) {
      loadLinks().then(() => {
        if (trackRef.current?.src === track.src && isPlayingRef.current && linkFor(track.src)) ensureLoaded();
      }).catch(() => { if (trackRef.current?.src === track.src) setIsPlaying(false); });
      return false;
    }
    // Fetching again after the connection dropped: carry on from where it stopped
    if (loadedSrc.current === track.src && audio.currentTime > 0) start.current = { at: audio.currentTime, picked: true };
    loadedSrc.current = track.src;
    loadedAt.current = Date.now();
    audio.src = url;
    audio.load();
    return true;
  };
  const position = () => (isReady() ? audioRef.current.currentTime : start.current.at);
  const moveTo = (t) => {
    if (isReady()) audioRef.current.currentTime = t;
    else start.current = { at: t, picked: true };
    setElapsed(t);
  };
  clock.time = position;
  clock.seek = moveTo;

  // Where each chapter begins
  const chapters = useMemo(() => chaptersOf(track), [track]);
  const [drag, setDrag] = useState(false);      // the line is being dragged: show where it would land
  const [toBook, setToBook] = useState(null);   // an arrow is held: the book it leads to
  const [hover, setHover] = useState(null);     // computers: the mouse is over the line, this far along (%)
  const titleRef = useRef(null);
  // Loading a recording interrupts a play that was still waiting; that is not a failure to play
  const playFailed = (e) => { if (e?.name !== "AbortError") setIsPlaying(false); };

  // Load track + wire events
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setElapsed(0);
    setDuration(track?.secs || 0);
    start.current = { at: 0, picked: false };
    if (!track?.src) { loadedSrc.current = null; audio.src = ""; return; }
    let gone = false;

    // Show the saved position straight away
    const savedPlace = getPlace(track).then(at => {
      if (gone || start.current.picked || !(at > 0) || !(at < (track.secs || Infinity) - 5)) return;
      start.current.at = at;
      if (!isReady()) setElapsed(at);
    }).catch(() => {});

    // Go to the starting position after metadata loads
    const onMeta = async () => {
      setDuration(isFinite(audio.duration) ? audio.duration : track.secs || 0);
      await savedPlace;
      if (gone) return;
      const { at, picked } = start.current;
      if (at > 0 && (picked || at < audio.duration - 5)) audio.currentTime = Math.min(at, audio.duration);
    };

    const onCanPlay = () => { if (isPlayingRef.current) audio.play().catch(playFailed); };

    // Save position every 5 seconds while playing
    const onTime = () => {
      if (!scrubbing.current && isReady()) {
        setElapsed(audio.currentTime);
        if (Math.round(audio.currentTime) % 5 === 0 && audio.currentTime > 0) {
          setPlace(track, audio.currentTime);
        }
      }
    };

    const onEnded = () => {
      // Clear saved position when track finishes
      setPlace(track, 0);
      if (!tracks.length) return;
      const idx  = tracks.findIndex(t => t.id === track.id);
      const next = tracks[(idx + 1) % tracks.length];
      setTrack(next); setIsPlaying(true);
    };

    if (isPlayingRef.current) ensureLoaded();
    else if (loadedSrc.current && loadedSrc.current !== track.src) {
      // Another book was chosen without playing it: let go of the last one
      loadedSrc.current = null;
      audio.removeAttribute("src");
      audio.load();
    }
    audio.addEventListener("canplay",        onCanPlay);
    audio.addEventListener("timeupdate",     onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended",          onEnded);
    return () => {
      gone = true;
      // Save position when unmounting / switching tracks
      const at = isReady() ? audio.currentTime : start.current.picked ? start.current.at : 0;
      if (at > 0) setPlace(track, at);
      audio.removeEventListener("canplay",        onCanPlay);
      audio.removeEventListener("timeupdate",     onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended",          onEnded);
    };
  }, [track]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play/pause
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track?.src) return;
    if (isPlaying) { if (ensureLoaded()) audio.play().catch(playFailed); }
    else           audio.pause();
  }, [isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps

  // Volume
  useEffect(() => { if (audioRef.current) audioRef.current.volume = volume; }, [volume]);

  // Playback speed. Loading another book sets the rate back to the default rate,
  // so the default is set too: the chosen speed then carries over to the next book.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
  }, [speed]);

  // ── Lock screen / Control Centre (Media Session API) ──────────────────────
  const hasMediaSession = typeof navigator !== "undefined" && "mediaSession" in navigator;

  // Report current position so the lock-screen progress bar is accurate
  const updatePositionState = () => {
    const audio = audioRef.current;
    if (!hasMediaSession || !audio || !navigator.mediaSession.setPositionState) return;
    const dur = audio.duration;
    if (!isFinite(dur) || dur <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration:     dur,
        playbackRate: audio.playbackRate || 1,
        position:     Math.min(Math.max(0, audio.currentTime), dur),
      });
    } catch {}
  };

  // Track details: title, artist, album, artwork
  useEffect(() => {
    if (!hasMediaSession) return;
    if (!track?.src) { navigator.mediaSession.metadata = null; return; }
    try {
      const logo = new URL("/logo512.png", window.location.origin).href;
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title:   track.title || "",
        artist:  track.artist || "Holy Bible",
        album:   "Bros of St. Hyacinth",
        artwork: [{ src: logo, sizes: "512x512", type: "image/png" }],
      });
    } catch {}
  }, [track]); // eslint-disable-line react-hooks/exhaustive-deps

  // Playing / paused state + position
  useEffect(() => {
    if (!hasMediaSession) return;
    navigator.mediaSession.playbackState = track?.src ? (isPlaying ? "playing" : "paused") : "none";
    updatePositionState();
  }, [isPlaying, track, duration, speed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the lock-screen progress bar correct after in-app seeks / speed changes
  useEffect(() => {
    const audio = audioRef.current;
    if (!hasMediaSession || !audio) return;
    audio.addEventListener("seeked",     updatePositionState);
    audio.addEventListener("ratechange", updatePositionState);
    return () => {
      audio.removeEventListener("seeked",     updatePositionState);
      audio.removeEventListener("ratechange", updatePositionState);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Lock-screen buttons. These drive the app's own player state so the
  // in-app controls stay in sync. Lock-screen skips are 10s (iOS always
  // shows a "10" icon); the in-app ±15s buttons are unaffected.
  useEffect(() => {
    if (!hasMediaSession) return;
    const ms = navigator.mediaSession;
    const LOCK_SKIP = 10;
    const seekBy = (secs) => {
      const audio = audioRef.current;
      if (!audio || !isFinite(audio.duration)) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + secs));
      setElapsed(audio.currentTime);
      updatePositionState();
    };
    const handlers = {
      play: () => {
        const audio = audioRef.current;
        if (audio && track?.src && ensureLoaded()) audio.play().catch(() => {});
        setIsPlaying(true);
      },
      pause: () => {
        const audio = audioRef.current;
        if (audio) {
          audio.pause();
          if (track?.id && audio.currentTime > 0) setPlace(track, audio.currentTime);
        }
        setIsPlaying(false);
      },
      seekbackward: () => seekBy(-LOCK_SKIP),
      seekforward:  () => seekBy(LOCK_SKIP),
      seekto: (details) => {
        const audio = audioRef.current;
        if (!audio || details?.seekTime == null) return;
        if (details.fastSeek && typeof audio.fastSeek === "function") audio.fastSeek(details.seekTime);
        else audio.currentTime = details.seekTime;
        setElapsed(audio.currentTime);
        updatePositionState();
      },
      previoustrack: null,
      nexttrack:     null,
    };
    for (const [action, fn] of Object.entries(handlers)) {
      try { ms.setActionHandler(action, fn); } catch {}
    }
    return () => {
      for (const action of Object.keys(handlers)) {
        try { ms.setActionHandler(action, null); } catch {}
      }
    };
  }, [track]); // eslint-disable-line react-hooks/exhaustive-deps

  // Skip to track prev/next
  const skipTrack = (dir) => {
    if (!tracks.length) return;
    const idx = tracks.findIndex(t => t.id === track?.id);
    setTrack(tracks[(idx + dir + tracks.length) % tracks.length]);
    setIsPlaying(true);
  };

  // The arrows go by chapter; held down, by book
  const chapterAt = (t) => { let i = 0; while (i + 1 < chapters.length && chapters[i + 1].at <= t + 0.3) i++; return i; };
  const skipChapter = (dir) => {
    const i = chapterAt(position());
    if (chapters.length < 2) return skipTrack(dir);
    // Back: the start of this chapter first, then the one before, as music players do
    const to = dir > 0 ? i + 1 : position() - chapters[i].at > 4 ? i : i - 1;
    if (chapters[to]) moveTo(Math.max(0, chapters[to].at - 0.1)); else skipTrack(dir);
  };
  // (the book changes when the finger lifts, not under it; sliding off the arrow calls it off)
  const hold = useRef({ id: 0, held: false, done: false });
  const letGo = () => { clearTimeout(hold.current.id); hold.current.held = false; setToBook(null); };
  const arrow = (dir) => ({
    onPointerDown: (e) => {
      if (e.button) return;
      clearTimeout(hold.current.id);
      hold.current = { held: false, done: false, id: setTimeout(() => {
        hold.current.held = true;
        setToBook({ title: tracks[(tracks.findIndex(t => t.id === track?.id) + dir + tracks.length) % tracks.length].title, dir });
      }, 500) };
    },
    onPointerUp: () => { if (hold.current.held) { hold.current.done = true; skipTrack(dir); } letGo(); },
    onPointerLeave: letGo, onPointerCancel: letGo,
    onContextMenu: (e) => e.preventDefault(),
    onClick: () => { if (!hold.current.done) skipChapter(dir); hold.current.done = false; },
  });

  // Skip ±15 seconds within current track
  const nudge = (secs) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    moveTo(Math.max(0, Math.min(duration, position() + secs)));
  };

  // Progress bar: click to seek + drag to scrub (mouse + touch)
  const barRef = useRef(null);
  const durationRef = useRef(duration);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  const seekTo = (clientX) => {
    const audio = audioRef.current;
    const dur = durationRef.current;
    if (!audio || !dur || !barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    const pct  = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const t    = pct * dur;
    moveTo(t);
  };
  const onBarMouseDown = (e) => {
    scrubbing.current = true; setDrag(true);
    seekTo(e.clientX);
    const onMove = (ev) => seekTo(ev.clientX);
    const onUp   = ()   => { scrubbing.current = false; setDrag(false); window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup",   onUp);
  };
  // Native touch listeners on the bar — passive:false on touchstart claims the
  // gesture immediately so iOS cannot reassign it to page scroll
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const onTouchStart = (e) => {
      e.preventDefault();
      scrubbing.current = true; setDrag(true);
      seekTo(e.touches[0].clientX);
    };
    const onTouchMove = (e) => {
      if (!scrubbing.current) return;
      e.preventDefault();
      seekTo(e.touches[0].clientX);
    };
    const onTouchEnd = () => { scrubbing.current = false; setDrag(false); };
    el.addEventListener("touchstart", onTouchStart, { passive: false });
    el.addEventListener("touchmove",  onTouchMove,  { passive: false });
    el.addEventListener("touchend",   onTouchEnd,   { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove",  onTouchMove);
      el.removeEventListener("touchend",   onTouchEnd);
    };
  // seekTo reads via durationRef so it's stable; re-run only if barRef changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile]);

  const progress = duration > 0 ? (elapsed / duration) * 100 : 0;
  const noSrc    = !track?.src;
  const SPEEDS   = [1, 1.25, 1.5, 1.75, 2];

  const isPsalms = track?.title === "Psalms";
  const toBookTip = toBook && <div className={"ph-tip " + (toBook.dir > 0 ? "right" : "left")}><small>{toBook.dir > 0 ? "NEXT BOOK" : "PREVIOUS BOOK"}</small>{toBook.title}</div>;

  // Phones: on the menu the book's name stands at the left and the arrows make way for the figure
  // behind; with the words it is centred between them. Going by way of the books, the player is hidden
  // and simply comes back in the other layout. Only the orb leads straight across: then the name glides.
  const look = phoneLook.current, menu = navExpanded || (!reading && look.menu), seen = navExpanded || reading;
  if (menu !== look.menu) look.glide = look.seen;
  look.menu = menu; look.seen = seen;

  if (isMobile) return (
    <div className={`player-bar phone${navExpanded || reading ? "" : " retracted"}${reading ? " with-words" : ""}${menu ? " on-menu" : ""}${look.glide ? " glide" : ""}${drag ? " dragging" : ""}`}>
      <audio ref={audioRef} preload="auto" />
      <div className="ph-name">
        <button className="ctrl-btn" {...arrow(-1)} disabled={noSrc} title="Previous chapter (hold: previous book)">{"⏮\uFE0E"}</button>
        <s />
        <div className="track-title"><span>{track?.title ?? "—"}</span>{chapters.length > 1 && <b>{isPsalms ? "" : "CH "}{chapters[chapterAt(elapsed)].c}</b>}</div>
        <s />
        <button className="ctrl-btn" {...arrow(1)} disabled={noSrc} title="Next chapter (hold: next book)">{"⏭\uFE0E"}</button>
        {toBookTip}
      </div>
      <div ref={barRef} className="ph-line" onMouseDown={onBarMouseDown}>
        <i style={{width:`${progress}%`}} />
        <u className={drag ? "big" : ""} style={{left:`${progress}%`}} />
        {drag && <div className="ph-tip" style={{left:`clamp(66px, ${progress}%, calc(100% - 66px))`}}>
          {chapters.length > 1 && <small>{isPsalms ? "PSALM" : "CHAPTER"} {chapters[chapterAt(elapsed)].c}</small>}{fmtLong(elapsed)}
        </div>}
        {drag && <em className="ph-tail" style={{left:`clamp(22px, ${progress}%, calc(100% - 22px))`}} />}
      </div>
      <div className="ph-row">
        <div className="ph-time">{fmtLong(elapsed)}<em>{fmtLong(duration)}</em></div>
        <button className="ctrl-btn" onClick={() => nudge(-15)} disabled={noSrc} title="−15s">−15</button>
        <PlayDial playing={isPlaying} disabled={noSrc} onPress={() => setIsPlaying(!isPlaying)} />
        <button className="ctrl-btn" onClick={() => nudge(15)} disabled={noSrc} title="+15s">+15</button>
        <button className="ph-speed" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])} disabled={noSrc} title="Speed"><span>{speed}×</span></button>
      </div>
    </div>
  );

  // The bubble over the line: where the mouse points, or where the drag has got to
  const over = (e) => { const b = barRef.current.getBoundingClientRect(); setHover(Math.max(0, Math.min(100, (e.clientX - b.left) / b.width * 100))); };
  const tip = noSrc || !(duration > 0) ? null : drag ? progress : hover;
  const tipAt = drag ? elapsed : tip / 100 * duration;
  // The title makes way when the bubble would sit on top of it
  const underTip = tip != null && barRef.current && titleRef.current
    && 50 + tip / 100 * barRef.current.offsetWidth - 66 < titleRef.current.offsetWidth;

  return (
    <div className={`player-bar desk${navExpanded ? "" : " retracted"}`}>
      <audio ref={audioRef} preload="auto" />

      {/* Track info */}
      <div className="track-info" style={{width:"100%", opacity: underTip ? 0 : 1}}>
        <div className="track-title"><div ref={titleRef}><span>{track?.title ?? "—"}</span>{chapters.length > 1 && <b>{isPsalms ? "" : "CH "}{chapters[chapterAt(elapsed)].c}</b>}</div></div>
        <div className="track-artist" style={{color: noSrc ? "var(--danger)" : undefined}}>
          {noSrc ? "No file linked" : track?.artist}
        </div>
      </div>

      {/* Progress + controls + speed — all aligned to timestamp bounds */}
      <div style={{display:"flex", flexDirection:"column", gap:6, position:"relative", zIndex:1, width:"100%"}}>

        {/* Progress row */}
        <div className="progress-wrap">
          <span style={{width:42, flexShrink:0, textAlign:"right"}}>{fmtLong(elapsed)}</span>
          <div ref={barRef} className="progress-bar"
            onMouseDown={onBarMouseDown} onMouseMove={over} onMouseLeave={() => setHover(null)}
            style={{cursor: noSrc ? "default" : "pointer", userSelect:"none"}}>
            <div className="progress-fill" style={{width:`${progress}%`, transition: scrubbing.current ? "none" : "width 0.25s linear"}} />
            {!noSrc && (
              <div style={{
                position:"absolute", top:"50%", left:`${progress}%`,
                transform:"translate(-50%,-50%)",
                width:16, height:16, borderRadius:"50%",
                background:"#00ff99", boxShadow:"0 0 8px #00ff99, 0 0 16px rgba(0,255,140,0.6)",
                pointerEvents:"none",
              }} />
            )}
            {tip != null && <>
              <div className="ph-tip" style={{left:`${tip}%`}}>
                {chapters.length > 1 && <small>{isPsalms ? "PSALM" : "CHAPTER"} {chapters[chapterAt(tipAt)].c}</small>}{fmtLong(tipAt)}
              </div>
              <em className="ph-tail" style={{left:`${tip}%`}} />
            </>}
          </div>
          <span style={{width:42, flexShrink:0, textAlign:"left"}}>{fmtLong(duration)}</span>
        </div>

        {/* Controls — bounded by timestamp widths */}
        <div style={{display:"flex", alignItems:"center", paddingLeft:50, paddingRight:50}}>
          <div className="player-controls" style={{flex:1, justifyContent:"space-between"}}>
            {toBookTip}
            <button className="ctrl-btn" {...arrow(-1)} disabled={noSrc} title="Previous chapter (hold: previous book)">{"⏮\uFE0E"}</button>
            <button className="ctrl-btn" onClick={() => nudge(-15)} disabled={noSrc} title="−15s"
              style={{fontSize:9, fontFamily:"'Orbitron',sans-serif", letterSpacing:0}}>−15</button>
            <PlayDial playing={isPlaying} disabled={noSrc} onPress={() => setIsPlaying(!isPlaying)} />
            <button className="ctrl-btn" onClick={() => nudge(15)} disabled={noSrc} title="+15s"
              style={{fontSize:9, fontFamily:"'Orbitron',sans-serif", letterSpacing:0}}>+15</button>
            <button className="ctrl-btn" {...arrow(1)} disabled={noSrc} title="Next chapter (hold: next book)">{"⏭\uFE0E"}</button>
          </div>
        </div>

        {/* Speed selector — bounded by timestamp widths */}
        <div style={{display:"flex", alignItems:"center", paddingLeft:50, paddingRight:50, pointerEvents:"all"}}>
          <div style={{flex:1, display:"flex", justifyContent:"space-between"}}>
            {SPEEDS.map(s => (
              <button key={s} onClick={() => setSpeed(s)} disabled={noSrc}
                style={{
                  background: "none",
                  color:       speed === s ? "#88ff00" : "rgba(0,255,140,0.35)",
                  border:      speed === s ? "1px solid rgba(136,255,0,0.6)" : "1px solid rgba(0,255,140,0.15)",
                  borderRadius: 999, padding:"3px 8px",
                  fontSize:9, fontFamily:"'Orbitron',sans-serif", fontWeight:700,
                  cursor: noSrc ? "default" : "pointer", letterSpacing:0.5,
                  transition:"all 0.12s",
                  filter: speed === s
                    ? "drop-shadow(0 0 6px rgba(136,255,0,0.8)) drop-shadow(0 0 14px rgba(136,255,0,0.4))"
                    : "drop-shadow(0 0 3px rgba(0,255,140,0.3))",
                }}>
                {s}×
              </button>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}
