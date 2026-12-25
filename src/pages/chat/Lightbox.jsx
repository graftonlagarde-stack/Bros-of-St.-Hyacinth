import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AudioLightbox } from "./media";

// VideoLightbox: closes itself when the browser's native fullscreen/pip player exits
function VideoLightbox({ src, onClose }) {
  const videoRef = useRef(null);
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    // iOS Safari fires webkitendfullscreen when the native player is dismissed
    const onWebkitEnd = () => onClose();
    // Standard browsers fire fullscreenchange on document when exiting fullscreen
    const onFsChange = () => { if (!document.fullscreenElement) onClose(); };
    vid.addEventListener("webkitendfullscreen", onWebkitEnd);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      vid.removeEventListener("webkitendfullscreen", onWebkitEnd);
      document.removeEventListener("fullscreenchange", onFsChange);
    };
  }, [onClose]);
  return createPortal(
    <div onClick={onClose} style={{
      position: "fixed", inset: 0, background: "rgba(0,0,0,0.97)",
      zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
    }}>
      <button onClick={e => { e.stopPropagation(); onClose(); }} style={{
        position: "absolute", top: 16, right: 16,
        background: "rgba(0,0,0,0.7)", border: "1px solid rgba(255,255,255,0.3)",
        borderRadius: "50%", width: 36, height: 36, color: "#fff",
        fontSize: 20, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
      }}>✕</button>
      <video ref={videoRef} src={src} controls autoPlay
        style={{ maxWidth: "95vw", maxHeight: "90svh", borderRadius: 10 }}
        onClick={e => e.stopPropagation()} />
    </div>,
    document.body
  );
}

// Fullscreen viewer for a photo, video or recording
export function Lightbox({ src, type, onClose }) {
  return (
    type === "audio"
      ? <AudioLightbox src={src} onClose={onClose} />
      : type === "video"
      ? <VideoLightbox src={src} onClose={onClose} />
      : createPortal(
          <div onClick={onClose} style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.97)",
            zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <button onClick={e => { e.stopPropagation(); onClose(); }} style={{
              position: "absolute", top: 16, right: 16,
              background: "rgba(0,0,0,0.7)", border: "1px solid rgba(255,255,255,0.3)",
              borderRadius: "50%", width: 36, height: 36, color: "#fff",
              fontSize: 20, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            }}>✕</button>
            <img src={src} alt="fullscreen" style={{ maxWidth: "95vw", maxHeight: "90svh", borderRadius: 10, objectFit: "contain" }} onClick={e => e.stopPropagation()} />
          </div>,
          document.body
        )
  );
}
