import { useEffect, useState } from "react";
import { initials } from "../lib/format";

// ─── AVATAR PHOTO ──────────────────────────────────────────────────────────────
// Single source of truth for the glossy sphere avatar effect.
// Use everywhere a user photo appears. `you` marks the member's own (lime ring or lime initials).
export function AvatarPhoto({ src, alt = "", size = 45, className = "sm", you = false }) {
  // Load a small copy first (see avatarThumb); if that fails, the full-size picture;
  // if that fails too (e.g. file deleted), show initials instead of a broken icon.
  const [stage, setStage] = useState(0); // 0 = small copy, 1 = full size, 2 = failed
  useEffect(() => { setStage(0); }, [src]);
  const thumb = avatarThumb(src);
  if (stage >= 2 || !src) return <AvatarInitials name={alt} size={size} {...(you ? { bg: "var(--accent)", color: "#000" } : {})} />;
  const imgSrc = stage === 0 ? thumb : src;
  return (
    <div className={`avatar-photo ${className}${you ? " you" : ""}`} style={{width:size,height:size,flexShrink:0,position:"relative"}}>
      <img src={imgSrc} alt={alt} crossOrigin="anonymous" onError={() => setStage(imgSrc === src ? 2 : 1)} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(circle at 50% 50%,transparent 50%,rgba(0,0,0,0.4) 68%,rgba(0,0,0,0.85) 100%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"linear-gradient(155deg,rgba(255,255,255,0.28) 0%,rgba(255,255,255,0.06) 25%,transparent 42%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",boxShadow:"inset 0 1px 0 rgba(255,255,255,0.35),inset 1px 0 0 rgba(255,255,255,0.1)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"conic-gradient(from 198deg at 34% 24%, rgba(255,255,255,0) 0deg, rgba(255,255,255,0.7) 22deg, rgba(255,255,255,0) 44deg, rgba(255,255,255,0) 360deg)",WebkitMaskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",maskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 40% 28% at 33% 22%,rgba(255,255,255,0.22) 0%,transparent 62%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 11% 8% at 31% 18%,rgba(255,255,255,1) 0%,transparent 100%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 6% 4% at 44% 29%,rgba(200,230,255,0.6) 0%,transparent 100%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 60% 18% at 50% 100%,rgba(0,0,0,0.38) 0%,transparent 65%)",pointerEvents:"none"}} />
    </div>
  );
}

// Profile pictures are stored at 600x600 but shown at 36-52 px. For a plain Cloudinary
// image URL, ask Cloudinary for a 160x160 copy (sharp up to 3x screens at 52 px) so chat
// and leaderboards download a fraction of the data. Any other URL is left unchanged.
export function avatarThumb(url) {
  if (typeof url !== "string") return url;
  const m = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/);
  return m ? `${m[1]}w_160,h_160,c_fill/${m[2]}` : url;
}

// Initials avatar with the same glossy overlays as AvatarPhoto.
// bg defaults to var(--surface); pass "var(--accent)" for the current user.
export function AvatarInitials({ name, size = 45, bg = "var(--surface)", color = "var(--text)", fontSize }) {
  const fs = fontSize || Math.round(size * 0.31);
  return (
    <div className="avatar sm" style={{width:size,height:size,flexShrink:0,fontSize:fs,background:bg,color,position:"relative"}}>
      {initials(name)}
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(circle at 50% 50%,transparent 50%,rgba(0,0,0,0.4) 68%,rgba(0,0,0,0.85) 100%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"linear-gradient(155deg,rgba(255,255,255,0.18) 0%,rgba(255,255,255,0.04) 25%,transparent 42%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",boxShadow:"inset 0 1px 0 rgba(255,255,255,0.25),inset 1px 0 0 rgba(255,255,255,0.08)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"conic-gradient(from 198deg at 34% 24%, rgba(255,255,255,0) 0deg, rgba(255,255,255,0.5) 22deg, rgba(255,255,255,0) 44deg, rgba(255,255,255,0) 360deg)",WebkitMaskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",maskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 11% 8% at 31% 18%,rgba(255,255,255,0.8) 0%,transparent 100%)",pointerEvents:"none"}} />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 60% 18% at 50% 100%,rgba(0,0,0,0.3) 0%,transparent 65%)",pointerEvents:"none"}} />
    </div>
  );
}
