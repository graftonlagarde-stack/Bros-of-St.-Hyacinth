import { useEffect, useMemo, useRef, useState } from "react";
import DailyIframe from "@daily-co/daily-js";
import { useIsMobile } from "../../lib/hooks";
import { initials } from "../../lib/format";
import { CallButton, ParticipantAudio, ParticipantBubble } from "./call";

// ─── DAILY CALL SCREEN ─────────────────────────────────────────────────────────
export function DailyCallScreen({ roomName, roomUrl, token, meeting, meetingId, currentUser, onLeave, allUsers }) {
  const [participants,  setParticipants]  = useState({});
  const [localStream,   setLocalStream]   = useState(null);
  const [micOn,         setMicOn]         = useState(true);
  const [camOn,         setCamOn]         = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState(null);
  const [joined,        setJoined]        = useState(false);
  const [error,         setError]         = useState("");
  const isMobile = useIsMobile();
  const videoEls      = useRef({}).current;
  const pendingTracks = useRef({}).current;
  const trackSetters  = useRef({}).current;
  const audioLevels   = useRef({}).current; // sid -> current amplitude 0..1
  const callRef       = useRef(null);
  const localVideoRef = useRef(null);

  useEffect(() => {
    let destroyed = false;
    let didJoin = false;
    const setup = async () => {
      try {
        if (!DailyIframe) { setError("Daily.co SDK not loaded."); return; }
        // If an instance exists and we already joined it, reuse it
        if (window.__dailyCallInstance) {
          const state = window.__dailyCallInstance.meetingState();
          if (state === 'joined-meeting' || state === 'joining-meeting') {
            callRef.current = window.__dailyCallInstance;
            didJoin = true;
            return; // already in call, don't create a new one
          }
          try { window.__dailyCallInstance.destroy(); } catch(e) {}
          window.__dailyCallInstance = null;
        }
        const call = DailyIframe.createCallObject({
          audioSource: true,
          videoSource: true,
          subscribeToTracksAutomatically: true,
        });
        window.__dailyCallInstance = call;
        callRef.current = call;
        const update = () => {
          if (destroyed) return;
          const p = call.participants();
          // Deep copy to force React re-render on any participant change
          const copy = {};
          for (const [k, v] of Object.entries(p)) {
            // Skip the "local" alias key — Daily stores local participant under both
            // "local" and their session_id; we only want the session_id keyed version
            if (k === "local") continue;
            copy[k] = { ...v,
              tracks: {
                audio: v.tracks?.audio ? { ...v.tracks.audio } : undefined,
                video: v.tracks?.video ? { ...v.tracks.video } : undefined,
              }
            };
          }
          // Also add local under "local" key for self-view updates
          if (p.local) copy["local"] = { ...p.local };
          setParticipants(copy);
          const local = p.local;
          const localVideoTrack = local?.tracks?.video?.persistentTrack;
          if (localVideoTrack) {
            setLocalStream(prev => {
              // Only create new stream if the track actually changed
              if (prev?.getTracks()[0] === localVideoTrack) return prev;
              return new MediaStream([localVideoTrack]);
            });
          }
          // Directly attach video tracks to any registered video elements
          // Also retry after React renders (videoEls may be empty on first pass)
          const attachAll = () => {
            const fresh = call.participants();
            for (const [sid, el] of Object.entries(videoEls)) {
              const vtrack = fresh[sid]?.tracks?.video?.persistentTrack;
              if (el && vtrack && el.srcObject?.getTracks()[0] !== vtrack) {
                el.srcObject = new MediaStream([vtrack]);
                el.play().catch(() => {});
              }
            }
          };
          attachAll();
          setTimeout(() => { if (!destroyed) attachAll(); }, 50);
          setTimeout(() => { if (!destroyed) attachAll(); }, 500);
          // Track join count for debug overlay
          const others = Object.values(p).filter(x => !x.local);
          if (others.length > 0) joinedAtRef.current = joinedAtRef.current || Date.now();
        };
        const joinedAtRef = { current: null };
        call.on("joined-meeting", () => {
          joinedAtRef.current = Date.now();
          setJoined(true); update();
          const p2=call.participants();
          if(p2.local){setMicOn(!p2.local.tracks?.audio?.off);setCamOn(!p2.local.tracks?.video?.off);}
          // Audio-first: cap video bitrate so audio is never starved
          try { call.setBandwidth({ kbs: 150, trackConstraints: { frameRate: 15 } }); } catch(e) {}
          // Set RTCRtpSender priority: audio=high, video=low
          try {
            const pc = call.peerConnections?.();
            const connections = pc ? Object.values(pc) : [];
            for (const conn of connections) {
              if (!conn?.getSenders) continue;
              for (const sender of conn.getSenders()) {
                if (!sender.track) continue;
                const params = sender.getParameters();
                if (!params.encodings?.length) continue;
                const isAudio = sender.track.kind === 'audio';
                params.encodings = params.encodings.map(enc => ({
                  ...enc,
                  priority: isAudio ? 'high' : 'low',
                  networkPriority: isAudio ? 'high' : 'low',
                }));
                sender.setParameters(params).catch(() => {});
              }
            }
          } catch(e) {}
        });
        call.on("participant-joined",   update);
        call.on("participant-left",     update);
        call.on("participant-updated",  (e) => {
          update();
          if (e?.participant && !e.participant.local) {
            const sid    = e.participant.session_id;
            const vtrack = e.participant.tracks?.video;
            const vstate = vtrack?.state;
            const off    = vstate === "off" || vstate === "blocked" || vtrack?.off === true;
            if (off) {
              trackSetters[sid]?.(false);
              delete pendingTracks[sid];
              const el = videoEls[sid];
              if (el) { el.srcObject = null; el.load(); }
            } else if (vstate === "playable" && vtrack?.persistentTrack) {
              pendingTracks[sid] = vtrack.persistentTrack;
              trackSetters[sid]?.(true);
              const el = videoEls[sid];
              if (el) { el.srcObject = new MediaStream([vtrack.persistentTrack]); el.play().catch(()=>{}); }
            }
          }
        });
        call.on("track-started", (e) => {
          update();
          if (e?.track?.kind === "video" && e?.participant && !e.participant.local) {
            const sid = e.participant.session_id;
            pendingTracks[sid] = e.track;
            trackSetters[sid]?.(true); // tell the component to show video
            const el = videoEls[sid];
            if (el) {
              el.srcObject = new MediaStream([e.track]);
              el.play().catch(() => {});
            }
            setTimeout(() => {
              const el2 = videoEls[sid];
              if (el2 && pendingTracks[sid] === e.track) {
                el2.srcObject = new MediaStream([e.track]);
                el2.play().catch(() => {});
              }
            }, 100);
          }
        });
        call.on("track-stopped", (e) => {
          update();
          if (e?.track?.kind === "video" && e?.participant && !e.participant.local) {
            const sid = e.participant.session_id;
            delete pendingTracks[sid];
            trackSetters[sid]?.(false); // tell the component to show avatar
            const el = videoEls[sid];
            if (el) el.srcObject = null;
          }
        });
        call.on("active-speaker-change",e => { if (!destroyed) setActiveSpeaker(e?.activeSpeaker?.peerId || null); });
        call.on("left-meeting", () => {
          if (!destroyed) {
            destroyed = true;
            callRef.current = null;
            window.__dailyCallInstance = null;
            call.destroy();
            onLeave();
          }
        });
        call.on("error",                e => { if (!destroyed) setError(e.errorMsg || "Call error"); });
        await call.join({ url: roomUrl, token, startVideoOff: true, startAudioOff: false });
        didJoin = true;
      } catch(err) {
        if (!destroyed) setError(err.message || "Could not connect.");
        console.error("Daily setup:", err);
      }
    };
    setup();
    return () => {
      destroyed = true;
      // Only destroy if we actually joined — prevents StrictMode double-mount
      // from destroying an instance that's still initializing
      if (didJoin && callRef.current) {
        callRef.current.destroy();
        callRef.current = null;
        window.__dailyCallInstance = null;
      }
    };
  }, []);

  useEffect(() => { if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream; }, [localStream]);

  // Wake lock + visibility change: keep audio alive during sleep
  useEffect(() => {
    let wakeLock = null;
    let destroyed = false;

    const acquireWakeLock = async () => {
      if (!navigator.wakeLock) return;
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => {
          // Re-acquire if released by OS and call is still active
          if (!destroyed && !document.hidden) acquireWakeLock();
        });
      } catch (e) {
        // Wake lock not available — not fatal
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        // Going to background — nothing to do, audio session keeps running
        // RAF loops in ParticipantBubble pause automatically (browser stops RAF when hidden)
      } else {
        // Returning to foreground
        // Re-acquire wake lock
        acquireWakeLock();
        // Verify Daily connection still alive, rejoin if dropped
        const call = callRef.current;
        if (call) {
          try {
            const state = call.meetingState();
            if (state === 'left' || state === 'error') {
              // Connection dropped during sleep — rejoin
              call.join({ url: roomUrl, token });
            }
          } catch (e) {}
        }
        // Resume any suspended AudioContexts (iOS suspends them on background)
        if (window.__bshm_audio_contexts) {
          for (const ctx of window.__bshm_audio_contexts) {
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          }
        }
      }
    };

    acquireWakeLock();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      destroyed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLock) { try { wakeLock.release(); } catch (e) {} }
    };
  }, [roomUrl, token]);

  const toggleMic = async () => { if (!callRef.current) return; await callRef.current.setLocalAudio(!micOn); setMicOn(!micOn); };
  const toggleCam = async () => {
    if (!callRef.current) return;
    const next = !camOn;
    await callRef.current.setLocalVideo(next);
    setCamOn(next);
    setTimeout(() => {
      if (!callRef.current) return;
      const vtrack = callRef.current.participants().local?.tracks?.video?.persistentTrack;
      setLocalStream(vtrack ? new MediaStream([vtrack]) : null);
    }, 200);
  };
  const leave = async () => { if (callRef.current) await callRef.current.leave(); else onLeave(); };

  const [facingMode, setFacingMode] = useState("user");
  const switchCamera = async () => {
    if (!callRef.current || !camOn) return;
    const next = facingMode === "user" ? "environment" : "user";
    try {
      // Get a stream from the specific camera direction
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: next } }
      });
      const newTrack = stream.getVideoTracks()[0];
      // Tell Daily to use this track
      await callRef.current.setInputDevicesAsync({ videoDeviceId: newTrack.getSettings().deviceId });
      newTrack.stop(); // Daily will request its own stream with that device ID
      setFacingMode(next);
    } catch(e) {
      // exact constraint failed — try ideal instead
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: next }
        });
        const newTrack = stream.getVideoTracks()[0];
        await callRef.current.setInputDevicesAsync({ videoDeviceId: newTrack.getSettings().deviceId });
        newTrack.stop();
        setFacingMode(next);
      } catch(e2) {
        console.warn("switchCamera failed:", e2);
      }
    }
  };

  const remotes = Object.values(participants)
    .filter(p => !p.local)
    .filter((p, i, arr) => arr.findIndex(x => x.session_id === p.session_id) === i);

  const gridLayout = useMemo(() => {
    const n = remotes.length;
    if (n === 0) return { positions: [], D: 180 };

    const isMob = window.innerWidth <= 768;
    const vh = (window.visualViewport?.height || window.innerHeight);
    const availW = window.innerWidth - 28;
    // header ~45px + paddingBottom on grid ~96px + some breathing room
    const availH = vh - 45 - 96 - 20;

    const sq2 = Math.sqrt(2);
    const GAP_FRAC = 0.15;

    // Layouts in grid coords [a,b] for 1-9
    const DESKTOP_LAYOUTS = {
      1: [[0,0]],
      2: [[1,-1],[-1,1]],
      3: [[-1,-1],[1,-1],[0,0]],
      4: [[0,-2],[-1,-1],[1,-1],[0,0]],
      5: [[-2,-1],[0,-1],[2,-1],[-1,0],[1,0]],
      6: [[-1,-1],[1,-1],[3,-1],[-2,0],[0,0],[2,0]],
      7: [[0,-2],[2,-2],[-1,0],[1,0],[3,0],[0,2],[2,2]],
      8: [[-2,-1],[0,-1],[2,-1],[4,-1],[-3,0],[-1,0],[1,0],[3,0]],
      9: [[0,-2],[2,-2],[4,-2],[-1,0],[1,0],[3,0],[-2,2],[0,2],[2,2]],
    };
    const rot90cw = pts => pts.map(([a,b]) => [b,-a]);
    const MOBILE_LAYOUTS = {
      ...DESKTOP_LAYOUTS,
      5: rot90cw(DESKTOP_LAYOUTS[5]),
      6: rot90cw(DESKTOP_LAYOUTS[6]),
      8: rot90cw(DESKTOP_LAYOUTS[8]),
      9: rot90cw(DESKTOP_LAYOUTS[9]),
    };

    let layout;
    if (n <= 9) {
      layout = (isMob ? MOBILE_LAYOUTS : DESKTOP_LAYOUTS)[n];
    } else {
      // 10+ : standard grid, each row offset by 1 on diagonal
      layout = [];
      const cols = Math.ceil(Math.sqrt(n));
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        layout.push([col * 2 + row, row]);
      }
    }

    // Find min distance between any two points
    let minD = Infinity;
    for (let i = 0; i < layout.length; i++)
      for (let j = i+1; j < layout.length; j++) {
        const da = layout[i][0]-layout[j][0], db = layout[i][1]-layout[j][1];
        const d = Math.sqrt(da*da+db*db);
        if (d < minD) minD = d;
      }
    if (layout.length === 1) minD = 1;

    const as = layout.map(p=>p[0]), bs = layout.map(p=>p[1]);
    const spanA = Math.max(...as)-Math.min(...as);
    const spanB = Math.max(...bs)-Math.min(...bs);

    // D*(spanA*(1+GAP_FRAC)/minD + 1) = availW
    const kA = spanA*(1+GAP_FRAC)/minD + 1;
    const kB = spanB*(1+GAP_FRAC)/minD + 1;
    const DfromW = availW / kA;
    const DfromH = availH / kB;
    const D = Math.max(40, Math.floor(Math.min(DfromW, DfromH)));
    const U = D*(1+GAP_FRAC)/minD;

    const pxPts = layout.map(([a,b]) => [a*U, b*U]);
    const pxAs = pxPts.map(p=>p[0]), pxBs = pxPts.map(p=>p[1]);
    const boxCX = (Math.min(...pxAs)+Math.max(...pxAs))/2;
    const boxCY = (Math.min(...pxBs)+Math.max(...pxBs))/2;

    const positions = pxPts.map(([px,py]) => ({
      x: px - boxCX,
      y: py - boxCY,
    }));

    const groupW = Math.max(...pxAs) - Math.min(...pxAs) + D;
    const groupH = Math.max(...pxBs) - Math.min(...pxBs) + D;

    return { positions, D, groupW, groupH };
  }, [remotes.length, window.innerWidth, window.innerHeight]);

  if (error) return (
    <div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:16}}>
      <div style={{color:"rgba(255,68,85,0.8)",fontSize:14,textAlign:"center",padding:"0 32px"}}>{error}</div>
      <button className="btn" onClick={onLeave}>Leave</button>
    </div>
  );

  const SPHERE_OVERLAY = <>
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(circle at 50% 50%,transparent 50%,rgba(0,0,0,0.4) 68%,rgba(0,0,0,0.85) 100%)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"linear-gradient(155deg,rgba(255,255,255,0.28) 0%,rgba(255,255,255,0.06) 25%,transparent 42%)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",boxShadow:"inset 0 1px 0 rgba(255,255,255,0.35),inset 1px 0 0 rgba(255,255,255,0.1)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"conic-gradient(from 198deg at 34% 24%, rgba(255,255,255,0) 0deg, rgba(255,255,255,0.7) 22deg, rgba(255,255,255,0) 44deg, rgba(255,255,255,0) 360deg)",WebkitMaskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",maskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 40% 28% at 33% 22%,rgba(255,255,255,0.22) 0%,transparent 62%)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 11% 8% at 31% 18%,rgba(255,255,255,1) 0%,transparent 100%)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 6% 4% at 44% 29%,rgba(200,230,255,0.6) 0%,transparent 100%)",pointerEvents:"none"}} />
    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 60% 18% at 50% 100%,rgba(0,0,0,0.38) 0%,transparent 65%)",pointerEvents:"none"}} />
  </>;

  return (
    <div style={{
      position:"absolute", inset:0,
      display:"flex", flexDirection:"column",
      overflow:"hidden",
    }}>
      {/* Header */}
      <div style={{padding:"12px 16px",borderBottom:"1px solid rgba(136,255,0,0.1)",display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:12,letterSpacing:2,color:"var(--accent)"}}>{meeting.title}</div>
        {!joined && <div style={{fontSize:11,color:"var(--muted)"}}>Connecting…</div>}
      </div>
      {remotes.map(p => <ParticipantAudio key={p.session_id} participant={p} audioLevels={audioLevels} totalRemotes={remotes.length} />)}
      {/* Remote grid */}
      <div style={{flex:1,position:"relative",overflow:"hidden",display:"flex",alignItems:"center",justifyContent:"center",paddingBottom:96}}>
        {remotes.length === 0 && joined && (
          <div style={{color:"var(--muted)",fontSize:13}}>Waiting for others to join…</div>
        )}
        <div style={{position:"relative",width:gridLayout.groupW||0,height:gridLayout.groupH||0}}>
          {remotes.map((p, i) => {
            const pos = gridLayout.positions[i];
            if (!pos) return null;
            return (
              <div key={p.session_id} style={{position:"absolute",
                left: (gridLayout.groupW||0)/2 + pos.x - gridLayout.D/2,
                top:  (gridLayout.groupH||0)/2 + pos.y - gridLayout.D/2}}>
                <ParticipantBubble participant={p} size={gridLayout.D} isSpeaking={activeSpeaker===p.session_id} sphereOverlay={SPHERE_OVERLAY} videoEls={videoEls} pendingTracks={pendingTracks} trackSetters={trackSetters} allUsers={allUsers} audioLevels={audioLevels} totalRemotes={remotes.length} />
              </div>
            );
          })}
        </div>
      </div>
      {/* Local self-view pip */}
      <div style={{position:"absolute",bottom:90,right:16,width:72,height:72,borderRadius:"50%",overflow:"hidden",
        border:"1px solid rgba(136,255,0,0.35)",boxShadow:"0 0 0 1px rgba(0,0,0,0.5),0 4px 12px rgba(0,0,0,0.7),0 0 10px rgba(136,255,0,0.2)",
        background:"var(--surface2)",zIndex:10}}>
        {camOn && localStream
          ? <video ref={localVideoRef} autoPlay muted playsInline style={{width:"100%",height:"100%",objectFit:"cover",transform:"scaleX(-1)"}} />
          : currentUser.avatarUrl
            ? <img src={currentUser.avatarUrl} alt={currentUser.displayName} crossOrigin="anonymous" style={{width:"100%",height:"100%",objectFit:"cover"}} />
            : <div style={{width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center"}}>
                <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:14,color:"var(--accent)",fontWeight:900}}>{initials(currentUser.displayName)}</span>
              </div>}
        {SPHERE_OVERLAY}
      </div>
      {/* Controls */}
      <div style={{position:"absolute",bottom:0,left:0,right:0,padding:"12px 24px 20px",display:"flex",alignItems:"center",justifyContent:"center",gap:16}}>
        <CallButton active={micOn} onClick={toggleMic} label={micOn?"Mute":"Unmute"} icon={micOn ? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="2" width="6" height="12" rx="3"/>
            <path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/>
          </svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <line x1="2" y1="2" x2="22" y2="22"/>
            <path d="M18.89 13.23A7 7 0 0 0 19 12"/><path d="M5 10a7 7 0 0 0 11.06 5.78"/>
            <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/>
            <line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/>
          </svg>
        )} />
        <CallButton active={camOn} onClick={toggleCam} label={camOn?"Cam Off":"Cam On"} icon={
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/>
            {!camOn && <line x1="2" y1="2" x2="22" y2="22"/>}
          </svg>
        } />
        {<CallButton onClick={switchCamera} label="Flip" extraClass="mobile-only" icon={
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 7h-9"/><path d="M14 17H5"/><polyline points="17 4 20 7 17 10"/><polyline points="7 14 4 17 7 20"/>
          </svg>
        } active={false} />}
        <CallButton danger onClick={leave} label="Leave" icon={
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.42 19.42 0 0 1 4.43 9.6a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 3.34 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L7.4 9.9"/>
            <line x1="18" y1="6" x2="6" y2="18"/>
          </svg>
        } />
      </div>
    </div>
  );
}
