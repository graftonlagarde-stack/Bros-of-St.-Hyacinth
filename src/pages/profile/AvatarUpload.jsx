import { uiLayout } from "../../lib/ui";
import { useRef, useState } from "react";
import { api } from "../../lib/api";

// ─── PROFILE PAGE ─────────────────────────────────────────────────────────────
// ─── AVATAR UPLOAD ─────────────────────────────────────────────────────────────
export function AvatarUpload({ user, onUpdate, uploadFn, removeFn, responseKey = "avatarUrl" }) {
  uploadFn = uploadFn || api.uploadAvatar;
  removeFn = removeFn || api.deleteAvatar;
  const [uploading, setUploading] = useState(false);
  const [removing,  setRemoving]  = useState(false);
  const [error,     setError]     = useState("");
  const [cropSrc,   setCropSrc]   = useState(null);
  const [imgSize,   setImgSize]   = useState({ w: 0, h: 0 }); // natural dimensions once loaded
  const fileRef   = useRef(null);
  const canvasRef = useRef(null);
  const imgRef    = useRef(null);

  const [scale,  setScale]  = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef  = useRef(null);

  const DISPLAY_SIZE = 240; // preview circle size on screen
  const CROP_SIZE = 600;    // actual canvas output resolution

  const handleFile = (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Please select an image file."); return; }
    setError("");
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCropSrc(ev.target.result);
      setScale(1);
      setOffset({ x: 0, y: 0 });
      setImgSize({ w: 0, h: 0 });
    };
    reader.readAsDataURL(file);
  };

  const onImgLoad = () => {
    const img = imgRef.current;
    if (!img) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    setImgSize({ w, h });
    // Set initial scale so the image fills the crop window (shorter side = DISPLAY_SIZE)
    const fitScale = DISPLAY_SIZE / Math.min(w, h);
    setScale(fitScale);
  };

  // Minimum scale: image fits entirely within crop window (longer side = CROP_SIZE)
  const minScale = imgSize.w && imgSize.h
    ? DISPLAY_SIZE / Math.max(imgSize.w, imgSize.h)
    : 0.1;

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    const img    = imgRef.current;
    if (!canvas || !img || !imgSize.w) return;
    const ctx = canvas.getContext("2d");
    canvas.width  = CROP_SIZE;
    canvas.height = CROP_SIZE;
    ctx.clearRect(0, 0, CROP_SIZE, CROP_SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.arc(CROP_SIZE / 2, CROP_SIZE / 2, CROP_SIZE / 2, 0, Math.PI * 2);
    ctx.clip();
    // Scale factor from display space to output canvas space
    const ratio = CROP_SIZE / DISPLAY_SIZE;
    const iw = imgSize.w * scale * ratio;
    const ih = imgSize.h * scale * ratio;
    ctx.drawImage(img, (CROP_SIZE - iw) / 2 + offset.x * ratio, (CROP_SIZE - ih) / 2 + offset.y * ratio, iw, ih);
    ctx.restore();
  };

  const confirmCrop = () => {
    drawCanvas();
    canvasRef.current.toBlob(async (blob) => {
      const file = new File([blob], "avatar.png", { type: "image/png" });
      setUploading(true); setCropSrc(null);
      try {
        const data = await uploadFn(file);
        if (data[responseKey]) onUpdate(data[responseKey]);
        else setError(data.error || "Upload failed.");
      } catch { setError("Upload failed."); }
      finally { setUploading(false); }
    }, "image/png");
  };

  const onPointerDown = (e) => {
    e.preventDefault();
    const p = e.touches ? e.touches[0] : e;
    dragRef.current = { startX: p.clientX, startY: p.clientY, ox: offset.x, oy: offset.y };
  };
  const onPointerMove = (e) => {
    if (!dragRef.current) return;
    const p = e.touches ? e.touches[0] : e;
    const { k } = uiLayout(); // the page may be enlarged on big windows
    setOffset({ x: dragRef.current.ox + (p.clientX - dragRef.current.startX) / k, y: dragRef.current.oy + (p.clientY - dragRef.current.startY) / k });
  };
  const onPointerUp = () => { dragRef.current = null; };

  const handleRemove = async () => {
    setRemoving(true); setError("");
    try { await removeFn(); onUpdate(null); }
    catch { setError("Remove failed."); }
    finally { setRemoving(false); }
  };

  if (cropSrc) {
    const iw = imgSize.w * scale;
    const ih = imgSize.h * scale;
    return (
      <div style={{marginBottom:20}}>
        <div className="form-label" style={{marginBottom:8}}>Position your photo</div>
        <div style={{
          width:DISPLAY_SIZE, height:DISPLAY_SIZE, borderRadius:"50%", overflow:"hidden",
          border:"2px solid rgba(136,255,0,0.4)", boxShadow:"0 0 16px rgba(136,255,0,0.15)",
          position:"relative", cursor:"grab", userSelect:"none", touchAction:"none",
          background:"var(--surface2)",
        }}
          onMouseDown={onPointerDown} onMouseMove={onPointerMove}
          onMouseUp={onPointerUp} onMouseLeave={onPointerUp}
          onTouchStart={onPointerDown} onTouchMove={onPointerMove} onTouchEnd={onPointerUp}
        >
          <img ref={imgRef} src={cropSrc} onLoad={onImgLoad}
            style={{
              position:"absolute",
              width: iw || "auto", height: ih || "auto",
              left: (DISPLAY_SIZE - iw) / 2 + offset.x,
              top:  (DISPLAY_SIZE - ih) / 2 + offset.y,
              maxWidth:"none", pointerEvents:"none", userSelect:"none",
              display: imgSize.w ? "block" : "none",
            }}
          />
          {!imgSize.w && <div style={{color:"var(--muted)",fontSize:12,textAlign:"center",paddingTop:100}}>Loading…</div>}
        </div>
        <div style={{display:"flex",alignItems:"center",gap:10,marginTop:12,maxWidth:DISPLAY_SIZE}}>
          <span style={{fontSize:11,color:"var(--muted)"}}>−</span>
          <input type="range" min={minScale} max="3" step="0.01" value={scale}
            onChange={e => setScale(Number(e.target.value))}
            style={{flex:1,accentColor:"var(--accent)"}} />
          <span style={{fontSize:11,color:"var(--muted)"}}>+</span>
        </div>
        <div style={{display:"flex",gap:8,marginTop:12}}>
          <button className="btn btn-primary" onClick={confirmCrop} style={{fontSize:12,padding:"6px 18px"}}>Save Photo</button>
          <button className="btn" onClick={() => setCropSrc(null)} style={{fontSize:12,padding:"6px 14px"}}>Cancel</button>
        </div>
        <canvas ref={canvasRef} style={{display:"none"}} />
      </div>
    );
  }

  return (
    <div style={{marginBottom:20}}>
      <div className="form-label" style={{marginBottom:8}}>Profile Picture</div>
      <input ref={fileRef} type="file" accept="image/*" style={{display:"none"}} onChange={handleFile} />
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={uploading}
          style={{fontSize:12,padding:"6px 14px"}}>
          {uploading ? "Uploading…" : user.avatarUrl ? "Change Photo" : "Upload Photo"}
        </button>
        {user.avatarUrl && (
          <button className="btn" onClick={handleRemove} disabled={removing}
            style={{fontSize:12,padding:"6px 14px",color:"rgba(255,68,85,0.8)",borderColor:"rgba(255,68,85,0.3)"}}>
            {removing ? "Removing…" : "Remove Photo"}
          </button>
        )}
      </div>
      {error && <div style={{color:"rgba(255,68,85,0.8)",fontSize:12,marginTop:6}}>{error}</div>}
    </div>
  );
}
