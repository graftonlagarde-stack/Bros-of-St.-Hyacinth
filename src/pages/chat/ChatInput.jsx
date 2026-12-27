import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { API_BASE } from "../../lib/api";
import { CHAT_MAX_FILE_BYTES, measureFile, previewUrl } from "./media";

// What is being written lives here, outside the page, so typing redraws only the
// text box. It also survives turning a phone sideways, which swaps the layout.
export function createDraft() {
  let state = { text: "", mediaFiles: [], uploading: false };
  const subs = new Set();
  const set = (key) => (v) => {
    state = { ...state, [key]: typeof v === "function" ? v(state[key]) : v };
    subs.forEach(f => f());
  };
  return {
    get: () => state,
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
    setText: set("text"), setMediaFiles: set("mediaFiles"), setUploading: set("uploading"),
  };
}

// The longest message; the server holds to it too
const MAX_TEXT = 2000;

// textOnly: a private chat, with nothing to attach.  left: where the bar starts on a computer
export function ChatInput({ draft, isMobile, focusedRef, onSend, textOnly = false, left = 360 }) {
  const { text, mediaFiles, uploading } = useSyncExternalStore(draft.subscribe, draft.get);
  const { setText, setMediaFiles, setUploading } = draft;
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const [attachWarning, setAttachWarning] = useState(null); // what the red notice says
  const attachWarningTimer = useRef(null);
  const showAttachWarning = (says = "You cannot attach more than three files to a message.", ms = 3000) => {
    setAttachWarning(says);
    clearTimeout(attachWarningTimer.current);
    attachWarningTimer.current = setTimeout(() => setAttachWarning(null), ms);
  };
  useEffect(() => () => clearTimeout(attachWarningTimer.current), []);

  // Auto-grow textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 140) + "px";
    // Scrolls only once it has grown as tall as it may
    ta.style.overflowY = ta.scrollHeight > (isMobile ? 140 : 120) + 1 ? "auto" : "hidden";
  }, [text, isMobile]);

  const uploadToCloudinary = async (file) => {
    const formData = new FormData();
    formData.append("file", file);
    const token = localStorage.getItem("auth_token");
    const res = await fetch(`${API_BASE}/api/upload`, {
      method:  "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body:    formData,
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    const { url, publicId, bytes } = await res.json();
    return { url, publicId, bytes };
  };

  const handleFile = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    if (mediaFiles.length >= 3) {
      showAttachWarning();
      return;
    }
    if (file.size > CHAT_MAX_FILE_BYTES) {
      alert(`File too large — the maximum upload size is 100 MB.\nYour file is ${(file.size / 1024 / 1024).toFixed(1)} MB.`);
      return;
    }
    const id = Date.now() + Math.random();
    const blobUrl = URL.createObjectURL(file);
    setMediaFiles(prev => [...prev, { id, blobUrl, type: file.type, cloudUrl: null, uploading: true, progress: 0 }]);
    setUploading(true);
    try {
      const [{ url: cloudUrl, bytes, publicId }, size] = await Promise.all([uploadToCloudinary(file), measureFile(blobUrl, file.type)]);
      // Have the small copy made now, so it is ready when the message appears
      const small = previewUrl(cloudUrl, file.type);
      if (small) new Image().src = small;
      setMediaFiles(prev => prev.map(f => f.id === id ? { ...f, cloudUrl, bytes, publicId, ...size, uploading: false } : f));
    } catch (err) {
      alert(`Upload failed: ${err.message}`);
      setMediaFiles(prev => prev.filter(f => f.id !== id));
    } finally {
      setUploading(false);
    }
  };

  const sending = useRef(false);
  const sendMessage = async () => {
    if (!text.trim() && mediaFiles.length === 0) return;
    if (uploading || sending.current) return;
    const length = text.trim().length;
    if (length > MAX_TEXT) {
      showAttachWarning(`A message can have up to 2,000 characters. This one has ${length.toLocaleString("en-US")}.`, 6000);
      return;
    }
    const allMedia = mediaFiles.map(f => ({
      dataUrl:  f.cloudUrl,
      type:     f.type,
      bytes:    f.bytes ?? 0,
      publicId: f.publicId ?? "",
      isVideo:  f.type?.startsWith("video/"),
      ...(f.width ? { width: f.width, height: f.height } : {}),
    }));
    const msg = {
      text:       text.trim(),
      media:      allMedia.length > 0 ? allMedia[0] : null,
      mediaExtra: allMedia.length > 1 ? allMedia.slice(1) : [],
    };
    sending.current = true;
    try {
      await onSend(msg);
      // Clears what was sent, and keeps anything typed or attached meanwhile
      const sent = new Set(mediaFiles.map(f => f.id));
      setText(now => now.startsWith(text) ? now.slice(text.length) : now);
      setMediaFiles(now => now.filter(f => !sent.has(f.id)));
    } catch (err) {
      console.warn("message failed:", err);
      // A private chat may refuse for a reason worth telling, such as "only admins can send"
      showAttachWarning(textOnly && err.status && err.status < 500 ? err.message : "Your message was not sent. Please try again.", 6000);
    } finally {
      sending.current = false;
    }
  };

  // ── Chat box: attach, text and send in one capsule (desktop + mobile) ────
  const composer = (
    <div className="composer">
      {!textOnly && <><input ref={fileRef} type="file" accept="image/*,video/*,audio/*" style={{ display:"none" }} onChange={handleFile} />
      <button className={`composer-attach${uploading ? " busy" : ""}`}
        onClick={() => { if (mediaFiles.length >= 3) { showAttachWarning(); } else fileRef.current?.click(); }}
        title="Attach photo, video, or audio" aria-label="Attach photo, video, or audio">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
      </button></>}
      <textarea
        ref={textareaRef}
        placeholder="Send a message..."
        value={text}
        onChange={e => setText(e.target.value)}
        onFocus={() => { focusedRef.current = true; }}
        onBlur={() => { focusedRef.current = false; }}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
        rows={1}
        style={{ fontSize: isMobile ? 16 : 15, maxHeight: isMobile ? 140 : 120 }}
      />
      <button onClick={sendMessage} className="btn btn-primary composer-send"
        disabled={(!text.trim() && mediaFiles.length === 0) || uploading}>
        {uploading ? (isMobile ? "…" : "UPLOADING…") : "SEND"}
      </button>
    </div>
  );

  if (isMobile) return (
    <div className="chat-mobile-input">
      {attachWarning && (
        <div style={{
          padding: "8px 12px", marginBottom: 6,
          background: "rgba(255,60,60,0.15)", border: "1px solid rgba(255,60,60,0.4)",
          borderRadius: 10, color: "#ff6060", fontSize: 12,
          fontFamily: "'Orbitron',sans-serif", letterSpacing: 0.5,
        }}>
          {attachWarning}
        </div>
      )}

      {/* File previews */}
      {mediaFiles.length > 0 && (
        <div style={{ display:"flex", gap:8, marginBottom:6, flexWrap:"wrap" }}>
          {mediaFiles.map(f => (
            <div key={f.id} style={{ position:"relative", height:60, borderRadius:10, overflow:"hidden", background:"#000", minWidth:52, flexShrink:0 }}>
              {f.type?.startsWith("video/")
                ? <video src={f.blobUrl} style={{ height:60, objectFit:"cover" }} muted />
                : f.type?.startsWith("audio/")
                ? <div style={{ height:60, width:80, display:"flex", alignItems:"center", justifyContent:"center", background:"var(--surface2)", border:"1px solid var(--border)" }}>
                    <span style={{ fontSize:20 }}>🎵</span>
                  </div>
                : <img src={f.blobUrl} alt="preview" style={{ height:60, objectFit:"cover" }} />
              }
              {f.uploading && (
                <div style={{ position:"absolute", inset:0, background:"rgba(0,0,0,0.7)", display:"flex", alignItems:"center", justifyContent:"center" }}>
                  <div style={{ fontSize:10, color:"#fff", fontWeight:700, fontFamily:"'Orbitron',sans-serif" }}>{f.progress ?? 0}%</div>
                </div>
              )}
              {!f.uploading && f.cloudUrl && (
                <div style={{ position:"absolute", bottom:2, right:4, fontSize:9, color:"var(--accent)", fontWeight:700 }}>✓</div>
              )}
              <button onClick={() => setMediaFiles(prev => prev.filter(x => x.id !== f.id))}
                style={{ position:"absolute", top:2, right:2, background:"rgba(0,0,0,0.75)", border:"none", borderRadius:"50%", width:16, height:16, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"#fff", fontSize:9, lineHeight:1, padding:0 }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {composer}
    </div>
  );

  return (
    <>
      {/* Desktop attach warning */}
      {attachWarning && (
        <div style={{
          position:"fixed", left, right:"var(--chat-right, 0px)", zIndex:12,
          bottom:150, margin:"0 28px", padding:"10px 16px",
          background:"rgba(255,60,60,0.15)", border:"1px solid rgba(255,60,60,0.4)",
          borderRadius:10, color:"#ff6060", fontSize:13,
          fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5,
        }}>
          {attachWarning}
        </div>
      )}

      {/* Desktop file previews */}
      {mediaFiles.length > 0 && (
        <div style={{ position:"fixed", bottom:78, left, right:"var(--chat-right, 0px)", padding:"8px 28px", display:"flex", gap:10, zIndex:11 }}>
          {mediaFiles.map(f => (
            <div key={f.id} style={{ position:"relative", height:72, borderRadius:10, overflow:"hidden", background:"#000", minWidth:64, flexShrink:0 }}>
              {f.type?.startsWith("video/") ? <video src={f.blobUrl} style={{ height:72, objectFit:"cover" }} muted />
                : f.type?.startsWith("audio/") ? <div style={{ height:72, width:100, display:"flex", alignItems:"center", justifyContent:"center", background:"var(--surface2)", border:"1px solid var(--border)" }}><span style={{ fontSize:24 }}>🎵</span></div>
                : <img src={f.blobUrl} alt="preview" style={{ height:72, objectFit:"cover" }} />
              }
              {f.uploading && <div style={{ position:"absolute", inset:0, background:"rgba(0,0,0,0.7)", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:4 }}><div style={{ fontSize:10, color:"#fff", fontWeight:700, fontFamily:"'Orbitron',sans-serif" }}>{f.progress ?? 0}%</div></div>}
              {!f.uploading && f.cloudUrl && <div style={{ position:"absolute", bottom:3, right:5, fontSize:10, color:"var(--accent)", fontWeight:700 }}>✓</div>}
              <button onClick={() => setMediaFiles(prev => prev.filter(x => x.id !== f.id))}
                style={{ position:"absolute", top:3, right:3, background:"rgba(0,0,0,0.75)", border:"none", borderRadius:"50%", width:18, height:18, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"#fff", fontSize:10, lineHeight:1, padding:0 }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* Desktop input bar */}
      <div style={{ position:"fixed", bottom:0, left, right:"var(--chat-right, 0px)", padding:"12px 28px", display:"flex", gap:10, alignItems:"stretch", zIndex:10 }}>
        {composer}
      </div>
    </>
  );
}
