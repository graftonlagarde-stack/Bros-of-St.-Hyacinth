import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { initials } from "../../lib/format";
import { LEAVE_MS } from "./places";

const GLIDE_MS = 550;

export function CallButton({ active, danger, onClick, label, icon, extraClass }) {
  return (
    <button onClick={onClick} className={extraClass || ""} style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,
      background:danger?"rgba(255,68,85,0.15)":active?"rgba(136,255,0,0.1)":"rgba(255,255,255,0.05)",
      border:`1px solid ${danger?"rgba(255,68,85,0.4)":active?"rgba(136,255,0,0.3)":"rgba(255,255,255,0.1)"}`,
      borderRadius:12,padding:0,cursor:"pointer",
      width:72, height:64,
      color:danger?"rgba(255,68,85,0.9)":active?"var(--accent)":"var(--muted)",
      transition:"all 0.15s", flexShrink:0}}>
      {icon}
      <span style={{fontSize:9,fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>{label.toUpperCase()}</span>
    </button>
  );
}

export function ParticipantAudio({ participant, audioLevels, totalRemotes }) {
  const audioRef = useRef(null);
  const track    = participant.tracks?.audio?.persistentTrack;
  const sid      = participant.session_id;
  const useAnalyser = totalRemotes <= 6;

  useEffect(() => {
    if (!audioRef.current || !track) return;
    const stream = new MediaStream([track]);
    audioRef.current.srcObject = stream;
    audioRef.current.play().catch(() => {});

    if (!useAnalyser) return;

    let ctx, destroyed = false;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      // Register in global set so visibility handler can resume on foreground
      if (!window.__bshm_audio_contexts) window.__bshm_audio_contexts = new Set();
      window.__bshm_audio_contexts.add(ctx);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512; // 256 time-domain samples — fills full circle with detail
      analyser.smoothingTimeConstant = 0.5;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      audioLevels[sid] = { waveform: data, analyser };

      const tick = () => {
        if (destroyed) return;
        if (!document.hidden) analyser.getByteTimeDomainData(data);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch(e) {}

    return () => {
      destroyed = true;
      try { ctx?.close(); window.__bshm_audio_contexts?.delete(ctx); } catch(e) {}
      delete audioLevels[sid];
    };
  }, [track, sid, useAnalyser]);

  return <audio ref={audioRef} autoPlay playsInline style={{display:"none"}} />;
}

export function ParticipantBubble({ participant, place, step, gone, glass, videoEls, pendingTracks, trackSetters, allUsers, audioLevels }) {
  const size       = place.D;
  const sid        = participant.session_id;
  const track      = participant.tracks?.video?.persistentTrack;
  const videoState = participant.tracks?.video?.state;
  const [hasActiveTrack, setHasActiveTrack] = useState(() => !!pendingTracks[sid]);
  const cameraOff  = !hasActiveTrack;

  // Register setter so track-started/stopped can update this component's state
  useEffect(() => {
    trackSetters[sid] = setHasActiveTrack;
    return () => { delete trackSetters[sid]; };
  }, [sid]);

  const registerRef = useCallback((el) => {
    if (el) {
      videoEls[sid] = el;
      const pending = pendingTracks[sid];
      if (pending) {
        el.srcObject = new MediaStream([pending]);
        el.play().catch(() => {});
        setHasActiveTrack(true);
      }
    } else {
      delete videoEls[sid];
    }
  }, [sid]);

  // Clear video element whenever hasActiveTrack goes false
  useEffect(() => {
    if (!hasActiveTrack) {
      const el = videoEls[sid];
      if (el) { el.srcObject = null; el.load(); }
    }
  }, [hasActiveTrack, sid]);

  useEffect(() => {
    const el = videoEls[sid];
    if (!el) return;
    // videoState=off/blocked always wins — clear regardless of whether track exists
    if (videoState === "off" || videoState === "blocked" || !videoState) {
      el.srcObject = null;
      el.load();
      setHasActiveTrack(false);
    } else if (track && (videoState === "playable" || videoState === "loading" || videoState === "interrupted")) {
      el.srcObject = new MediaStream([track]);
      el.play().catch(() => {});
      setHasActiveTrack(true);
    }
  }, [track, videoState, sid]);

  const showVideo  = hasActiveTrack;

  const name      = participant.user_name || "Brother";
  const matched   = allUsers?.find(u => u.displayName === name);
  const avatarUrl = matched?.avatarUrl || null;

  // Hand this caller to the glass, which draws them; without it the picture below shows as it is
  const boxRef = useRef(null);
  useEffect(() => {
    if (!glass) return;
    glass.set(sid, { box: boxRef.current, video: showVideo ? videoEls[sid] : null, photo: avatarUrl, letters: initials(name) });
  }, [glass, sid, showVideo, avatarUrl, name, size, place.x, place.y]);
  useEffect(() => () => glass?.remove(sid), [glass, sid]);

  // Reticle sizing — slightly outside the bubble
  const pad       = Math.max(4, size * 0.06);
  const svgSize   = size + pad * 2;

  // Waveform ring — drive SVG path directly via DOM, no React re-renders
  const waveGlowRef  = useRef(null);
  const waveMidRef   = useRef(null);
  const waveSharpRef = useRef(null);
  const waveCoreRef  = useRef(null);
  const rafRef       = useRef(null);
  const N_POINTS     = 128; // more points = more peak detail

  useEffect(() => {
    if (!waveGlowRef.current) return;
    let destroyed = false;
    const svgCx  = svgSize / 2;
    const baseR  = size / 2 + pad * 0.5;
    const maxDisp = Math.max(6, size * 0.14); // dramatic displacement

    const tick = () => {
      if (destroyed) return;
      if (document.hidden) { rafRef.current = requestAnimationFrame(tick); return; }
      const entry    = audioLevels[sid];
      const waveform = entry?.waveform;
      let pathD = '';
      const k = sizeNow() / size;   // the ring grows and shrinks with its bubble

      for (let i = 0; i < N_POINTS; i++) {
        const angle = (i / N_POINTS) * 2 * Math.PI - Math.PI / 2;
        let r = baseR;
        if (waveform) {
          const wIdx = Math.floor((i / N_POINTS) * waveform.length) % waveform.length;
          const v = (waveform[wIdx] - 128) / 128; // -1..1 centered
          r = baseR + v * maxDisp;
        }
        const x = svgCx + r * k * Math.cos(angle);
        const y = svgCx + r * k * Math.sin(angle);
        pathD += i === 0 ? `M${x.toFixed(1)},${y.toFixed(1)}` : `L${x.toFixed(1)},${y.toFixed(1)}`;
      }
      pathD += 'Z';
      waveGlowRef.current?.setAttribute('d', pathD);
      waveMidRef.current?.setAttribute('d', pathD);
      waveSharpRef.current?.setAttribute('d', pathD);
      waveCoreRef.current?.setAttribute('d', pathD);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      destroyed = true;
      cancelAnimationFrame(rafRef.current);
    };
  }, [sid, size, svgSize, pad]);

  // Glide to a new place, grow in, or shrink away. The parts move one by one: a moving box around
  // them all would cut the glow off at the edge of the call.
  const seatRef = useRef(null), glowBoxRef = useRef(null), glowRef = useRef(null), nameRef = useRef(null);
  const move = useRef({ to: null, from: null, step: 0, run: [] }).current;
  const seenAt = (k) => move.from[k] + (move.to[k] - move.from[k]) * (move.run[0]?.effect.getComputedTiming().progress ?? 1);
  const sizeNow = () => (move.run.length ? seenAt("D") : size);
  useLayoutEffect(() => {
    const now = { x: place.x, y: place.y, D: size };
    const same = move.to && ["x", "y", "D"].every((k) => move.to[k] === now[k]);
    if (same && !gone) { move.step = step; return; }
    // where it can be seen at this moment, even halfway through a move
    const from = move.to ? { x: seenAt("x"), y: seenAt("y"), D: seenAt("D") } : { ...now, D: size * 0.15 };
    const to = gone ? { ...from, D: size * 0.02 } : now;
    move.run.forEach((a) => a.cancel());
    const fresh = move.step !== step || gone;   // someone came or left; a resized window just follows
    move.from = from; move.to = to; move.step = step; move.run = [];
    if (!fresh || !seatRef.current.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const how = { duration: gone ? LEAVE_MS + 100 : GLIDE_MS, easing: "cubic-bezier(.3,.9,.3,1)", fill: gone ? "forwards" : "none" };
    const go = (el, frame) => { if (el) move.run.push(el.animate([frame(from), frame(to)], how)); };
    const px = (n) => `${n}px`, scaled = (p) => ({ transform: `scale(${p.D / size})` });
    go(seatRef.current, (p) => ({ left: px(p.x), top: px(p.y) }));
    go(boxRef.current, scaled);
    go(glowBoxRef.current, (p) => ({ left: px((svgSize - p.D) / 2), top: px((svgSize - p.D) / 2) }));
    go(glowRef.current, (p) => ({ width: px(p.D), height: px(p.D), opacity: p.D < size * 0.3 ? 0 : 1 }));
    go(nameRef.current, (p) => ({ transform: `translateY(${(size - p.D) * 0.56}px)`, opacity: p.D < size * 0.3 ? 0 : 1 }));
    glass?.move(how.duration);
  }, [place.x, place.y, size, step, gone]);

  const glowSize1 = Math.round(size * 0.2);
  const glowSize2 = Math.round(size * 0.6);
  const glowSize3 = Math.round(size * 1.0);
  const glow = `0 0 ${glowSize1}px rgba(136,255,0,0.9), 0 0 ${glowSize2}px rgba(136,255,0,0.5), 0 0 ${glowSize3}px rgba(136,255,0,0.2)`;

  return (
    <div ref={seatRef} style={{position:"absolute",left:place.x,top:place.y,width:0,height:0}}>
      <div style={{position:"absolute",left:-svgSize/2,top:-svgSize/2,width:svgSize,height:svgSize,display:"flex",alignItems:"center",justifyContent:"center"}}>
        {/* Waveform ring — no static circle, just the live waveform layers */}
        <svg width={svgSize} height={svgSize} style={{position:"absolute",inset:0,pointerEvents:"none",overflow:"visible"}}>
          <defs>
            <filter id={`wf-blur-${sid}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={Math.max(1.5, size*0.02)} result="blur"/>
              <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
            </filter>
            <filter id={`wf-halo-${sid}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={Math.max(4, size*0.05)}/>
            </filter>
          </defs>
          {/* Wide blurred halo layer */}
          <path ref={waveGlowRef}
            fill="none" stroke="rgba(136,255,0,0.35)"
            strokeWidth={Math.max(2, size*0.025)} strokeLinejoin="round"
            filter={`url(#wf-halo-${sid})`}/>
          {/* Mid glow */}
          <path ref={waveMidRef}
            fill="none" stroke="rgba(136,255,0,0.4)"
            strokeWidth={Math.max(1.5, size*0.015)} strokeLinejoin="round"
            filter={`url(#wf-blur-${sid})`}/>
          {/* Sharp bright core */}
          <path ref={waveSharpRef}
            fill="none" stroke="rgba(180,255,100,0.9)"
            strokeWidth={Math.max(0.8, size*0.008)} strokeLinejoin="round"/>
          {/* Invisible ref for core — same path, used for sync */}
          <path ref={waveCoreRef} fill="none" stroke="none"/>
        </svg>
        {/* Glow — its own layer so the call screen's edges don't cut it off. "fixed" with no
            top/left keeps it exactly where the bubble is (centred like it) while letting it
            reach past the call area, so it fades out instead of stopping at the side panels.
            (The box around it holds the place: Safari forgets to centre it when a camera comes on.) */}
        <div ref={glowBoxRef} aria-hidden="true" style={{position:"absolute",left:pad,top:pad,width:size,height:size,pointerEvents:"none"}}>
          <div ref={glowRef} style={{position:"fixed",width:size,height:size,borderRadius:"50%",
            boxShadow:glow,transition:"box-shadow 0.4s ease"}} />
        </div>
        {/* Bubble itself */}
        <div ref={boxRef} style={{width:size,height:size,borderRadius:"50%",overflow:"hidden",position:"relative",
          background:"var(--surface2)",flexShrink:0,opacity:glass?0:1}}>
          <video ref={registerRef} autoPlay playsInline muted={false}
            style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",
              display:showVideo?"block":"none"}} />
          {cameraOff && (avatarUrl
            ? <img src={avatarUrl} crossOrigin="anonymous" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover"}} alt={name} />
            : <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",
                fontFamily:"'Orbitron',sans-serif",fontWeight:900,color:"var(--accent)",fontSize:size*0.28}}>
                {initials(name)}
              </div>)}
          <div className="glass-rim" />
        </div>
      </div>
      <div ref={nameRef} style={{fontSize:size<130?9:10,fontFamily:"'Orbitron',sans-serif",letterSpacing:1,
        color:"var(--accent)",transition:"color 0.3s ease",
        position:"absolute",left:-size/2,width:size,bottom:svgSize/2+(size<130?1:6),zIndex:2,textAlign:"center",maxWidth:size,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
        {name.split(" ")[0].toUpperCase()}
      </div>
    </div>
  );
}
