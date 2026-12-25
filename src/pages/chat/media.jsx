import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// ─── PREVIEWS ────────────────────────────────────────────────────────────────
// The chat shows a small copy of each picture and one still of each video, made by
// Cloudinary from the original. Tapping opens the original. Anything Cloudinary cannot
// do this for (old messages kept inside the database, animations) shows as it is.
export function previewUrl(url, type) {
  const m = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/)(v\d+\/.+)$/.exec(url || "");
  if (!m) return null;
  if (type?.startsWith("video/")) return `${m[1]}so_0,c_limit,w_720,q_auto/${m[2].replace(/\.[^./]+$/, "")}.jpg`;
  if (!type?.startsWith("image/") || /gif|svg/.test(type)) return null;
  return `${m[1]}c_limit,w_720,q_auto,f_auto/${m[2]}`;
}

// Sizes learned this session, for older messages that were saved without one
const seenSizes = new Map();
const sizeOf = (m) => m.width > 0 && m.height > 0 ? { width: m.width, height: m.height } : seenSizes.get(m.dataUrl);

// With a known size the browser keeps the picture's space while it loads
export function Preview({ media, className, style, onClick, alt, fallback }) {
  const small = previewUrl(media.dataUrl, media.type);
  const [failed, setFailed] = useState(false);
  if ((failed || !small) && fallback) return fallback;
  return (
    <img src={failed || !small ? media.dataUrl : small} alt={alt} {...(sizeOf(media) || (fallback ? { width: 300, height: 150 } : {}))}
      className={className} style={style} onClick={onClick} decoding="async"
      onLoad={e => { const i = e.currentTarget; if (i.naturalWidth) seenSizes.set(media.dataUrl, { width: i.naturalWidth, height: i.naturalHeight }); }}
      onError={() => setFailed(true)} />
  );
}

// The size of a file about to be sent, as it will be seen; null when it cannot be told
export function measureFile(url, type) {
  return new Promise(done => {
    const timer = setTimeout(() => done(null), 3000);
    const end = (width, height) => { clearTimeout(timer); done(width > 0 && height > 0 ? { width, height } : null); };
    if (type?.startsWith("image/")) {
      const i = new Image();
      i.onload = () => end(i.naturalWidth, i.naturalHeight);
      i.onerror = () => end();
      i.src = url;
    } else if (type?.startsWith("video/")) {
      const v = document.createElement("video");
      v.preload = "metadata"; v.muted = true;
      v.onloadedmetadata = () => end(v.videoWidth, v.videoHeight);
      v.onerror = () => end();
      v.src = url;
      v.load();
    } else end();
  });
}

// ─── VIDEO PLAYER ─────────────────────────────────────────────────────────────
export function VideoPlayer({ src, mt }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    // Cloudinary or other http URLs — use directly
    if (src.startsWith("http") || src.startsWith("blob:")) {
      video.src = src + "#t=0.001"; // iPhones draw nothing until told which moment to show
      return;
    }

    // Legacy base64 dataURL — convert to blob for smooth playback
    try {
      const [header, data] = src.split(",");
      const mime = header.split(":")[1].split(";")[0];
      const bytes = atob(data);
      const ab = new ArrayBuffer(bytes.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < bytes.length; i++) ia[i] = bytes.charCodeAt(i);
      const blobUrl = URL.createObjectURL(new Blob([ab], { type: mime }));
      video.src = blobUrl;
      return () => URL.revokeObjectURL(blobUrl);
    } catch {
      video.src = src;
    }
  }, [src]);

  return (
    <video ref={videoRef} playsInline
      style={{ width:"100%", maxWidth:280, borderRadius:10, marginTop: mt || 0, display:"block", background:"#000", verticalAlign:"top" }} />
  );
}

// ─── CLOUDINARY CONFIG ────────────────────────────────────────────────────────
// Cloudinary uploads now go through the server (/api/upload) — no client-side keys needed

// ─── CLOUDINARY QUOTA MANAGEMENT ─────────────────────────────────────────────
export const CHAT_MAX_FILE_BYTES  = 100 * 1024 * 1024;          // 100 MB per upload
export const CHAT_STORAGE_CEILING = 20 * 1024 * 1024 * 1024;    // 20 GB — prune before hitting 25 GB free limit

// ─── AUDIO LIGHTBOX ───────────────────────────────────────────────────────────
// Must be module-level (not inside BoardPage) so React doesn't remount on each render
export function AudioLightbox({ src, onClose }) {
  const audioRef    = useRef(null);
  const canvasRef   = useRef(null);
  const analyserRef = useRef(null);
  const audioCtxRef = useRef(null);
  const sourceRef   = useRef(null);
  const [playing,  setPlaying]  = useState(false);
  const [elapsed,  setElapsed]  = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onMeta  = () => setDuration(audio.duration || 0);
    const onTime  = () => setElapsed(audio.currentTime || 0);
    const onEnded = () => setPlaying(false);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("timeupdate",     onTime);
    audio.addEventListener("ended",          onEnded);
    return () => {
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("timeupdate",     onTime);
      audio.removeEventListener("ended",          onEnded);
      audio.pause();
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
    };
  }, []);

  // Keep a ref mirroring playing state so the draw loop always sees current value
  const playingRef = useRef(false);
  useEffect(() => { playingRef.current = playing; }, [playing]);

  // Waveform — flat idle line immediately on open; live oscilloscope when playing.
  // useLayoutEffect (not useEffect) so canvasRef.current is guaranteed attached
  // even inside a createPortal before the browser has painted.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId;
    const ctx2d = canvas.getContext("2d");

    // Draw the idle line once synchronously before the first RAF tick
    const w = canvas.width, h = canvas.height;
    ctx2d.clearRect(0, 0, w, h);
    ctx2d.strokeStyle = "rgba(0,255,140,0.85)";
    ctx2d.lineWidth = 1.5;
    ctx2d.beginPath();
    ctx2d.moveTo(0, h / 2);
    ctx2d.lineTo(w, h / 2);
    ctx2d.stroke();

    const draw = () => {
      rafId = requestAnimationFrame(draw);
      const w = canvas.width, h = canvas.height;
      ctx2d.clearRect(0, 0, w, h);
      ctx2d.lineWidth = 1.5;
      ctx2d.beginPath();
      if (analyserRef.current && playingRef.current) {
        // Live oscilloscope
        analyserRef.current.fftSize = 2048;
        const bufLen = analyserRef.current.fftSize;
        const data   = new Uint8Array(bufLen);
        analyserRef.current.getByteTimeDomainData(data);
        ctx2d.strokeStyle = "rgba(0,255,140,0.85)";
        const sliceW = w / bufLen;
        let x = 0;
        for (let i = 0; i < bufLen; i++) {
          const v = data[i] / 128.0;
          const y = (v * h) / 2;
          i === 0 ? ctx2d.moveTo(x, y) : ctx2d.lineTo(x, y);
          x += sliceW;
        }
      } else {
        // Idle — flat centre line, same color as active
        ctx2d.strokeStyle = "rgba(0,255,140,0.85)";
        ctx2d.moveTo(0, h / 2);
        ctx2d.lineTo(w, h / 2);
      }
      ctx2d.stroke();
    };
    draw();
    return () => cancelAnimationFrame(rafId);
  }, []);

  const initAudioContext = () => {
    if (!audioCtxRef.current) {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioCtxRef.current = audioCtx;
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      // createMediaElementSource must only be called once per element
      if (!sourceRef.current) {
        sourceRef.current = audioCtx.createMediaElementSource(audioRef.current);
      }
      sourceRef.current.connect(analyser);
      analyser.connect(audioCtx.destination);
      analyserRef.current = analyser;
    }
    // Must resume inside user gesture on iOS
    if (audioCtxRef.current.state === "suspended") audioCtxRef.current.resume();
  };

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    try { initAudioContext(); } catch(e) { /* play without analyser if CORS blocked */ }
    if (audio.paused) { audio.play().catch(e => console.warn("play():", e)); setPlaying(true); }
    else              { audio.pause(); setPlaying(false); }
  };

  const seek = (e) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect   = e.currentTarget.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    audio.currentTime = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration;
  };

  // Drag-to-scrub — native touch listeners with passive:false for iOS
  const scrubBarRef  = useRef(null);
  const isDragging   = useRef(false);
  const durationRef  = useRef(duration);
  useEffect(() => { durationRef.current = duration; }, [duration]);

  const seekFromClientX = useCallback((clientX) => {
    const audio = audioRef.current;
    const dur   = durationRef.current;
    if (!audio || !dur || !scrubBarRef.current) return;
    const rect = scrubBarRef.current.getBoundingClientRect();
    audio.currentTime = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * dur;
  }, []); // stable — reads via refs, never stale

  // Attach once on mount; seekFromClientX always reads latest duration via ref
  useEffect(() => {
    const el = scrubBarRef.current;
    if (!el) return;
    const onTouchStart = (e) => {
      e.preventDefault(); // claim gesture immediately — prevents iOS scroll takeover
      e.stopPropagation();
      isDragging.current = true;
      seekFromClientX(e.touches[0].clientX);
    };
    const onTouchMove = (e) => {
      if (!isDragging.current) return;
      e.preventDefault();
      seekFromClientX(e.touches[0].clientX);
    };
    const onTouchEnd = () => { isDragging.current = false; };
    el.addEventListener("touchstart", onTouchStart, { passive: false });
    el.addEventListener("touchmove",  onTouchMove,  { passive: false });
    el.addEventListener("touchend",   onTouchEnd,   { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove",  onTouchMove);
      el.removeEventListener("touchend",   onTouchEnd);
    };
  }, [seekFromClientX]); // stable — runs once

  // Mouse scrub (desktop)
  const onScrubMouseDown = (e) => { isDragging.current = true;  seekFromClientX(e.clientX); };
  const onScrubMouseMove = (e) => { if (isDragging.current) seekFromClientX(e.clientX); };
  const onScrubMouseUp   = ()  => { isDragging.current = false; };

  const fmt = (s) => !s || isNaN(s) ? "0:00"
    : `${Math.floor(s/60)}:${Math.floor(s%60).toString().padStart(2,"0")}`;
  const pct = duration > 0 ? (elapsed / duration) * 100 : 0;

  const PlayIcon  = () => <svg width="20" height="20" viewBox="0 0 20 20" fill="#00ff99"><polygon points="5,3 17,10 5,17"/></svg>;
  const PauseIcon = () => <svg width="20" height="20" viewBox="0 0 20 20" fill="#00ff99"><rect x="4" y="3" width="4" height="14" rx="1"/><rect x="12" y="3" width="4" height="14" rx="1"/></svg>;

  return createPortal(
    <div onClick={onClose} style={{
      position:"fixed", inset:0, background:"rgba(0,0,0,0.97)",
      zIndex:9999, display:"flex", flexDirection:"column",
      alignItems:"center", justifyContent:"center", padding:"0 24px",
    }}>
      <button onClick={e => { e.stopPropagation(); onClose(); }} style={{
        position:"absolute", top:16, right:16,
        background:"rgba(0,0,0,0.7)", border:"1px solid rgba(255,255,255,0.3)",
        borderRadius:"50%", width:36, height:36, color:"#fff",
        fontSize:20, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
      }}>✕</button>

      <div onClick={e => { e.stopPropagation(); try { initAudioContext(); } catch(_){} }} style={{ width:"100%", maxWidth:420, display:"flex", flexDirection:"column", alignItems:"center", gap:28 }}
           onMouseMove={onScrubMouseMove} onMouseUp={onScrubMouseUp}>
        <canvas ref={canvasRef} width={360} height={100} style={{ width:"100%", height:100 }} />

        <div style={{ width:"100%", display:"flex", alignItems:"center", gap:10 }}>
          <span style={{ fontSize:11, color:"rgba(0,255,140,0.7)", fontFamily:"'Orbitron',sans-serif", width:34, textAlign:"right" }}>{fmt(elapsed)}</span>
          <div ref={scrubBarRef}
               onMouseDown={onScrubMouseDown}
               style={{ flex:1, height:44, display:"flex", alignItems:"center", cursor:"pointer", position:"relative" }}>
            {/* Track */}
            <div style={{ position:"absolute", left:0, right:0, height:5, background:"rgba(0,255,140,0.1)", borderRadius:3 }}>
              <div style={{ width:`${pct}%`, height:"100%", background:"linear-gradient(90deg,#00cc77,#00ff99)", borderRadius:3, transition:"width 0.1s linear" }}/>
            </div>
            {/* Thumb */}
            <div style={{ position:"absolute", top:"50%", left:`${pct}%`, transform:"translate(-50%,-50%)", width:13, height:13, borderRadius:"50%", background:"#00ff99", boxShadow:"0 0 8px #00ff99", zIndex:1 }}/>
          </div>
          <span style={{ fontSize:11, color:"rgba(0,255,140,0.7)", fontFamily:"'Orbitron',sans-serif", width:34 }}>{fmt(duration)}</span>
        </div>

        <button onClick={togglePlay} style={{
          width:62, height:62, borderRadius:"50%",
          background:"none", border:"2px solid rgba(0,255,140,0.55)",
          cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center",
          filter:"drop-shadow(0 0 10px rgba(0,255,140,0.7))", transition:"all 0.15s",
        }}>
          {playing ? <PauseIcon/> : <PlayIcon/>}
        </button>
      </div>

      {/* crossOrigin="anonymous" required for Web Audio API with Cloudinary CORS */}
      <audio ref={audioRef} src={src} preload="metadata" crossOrigin="anonymous" />
    </div>,
    document.body
  );
}
