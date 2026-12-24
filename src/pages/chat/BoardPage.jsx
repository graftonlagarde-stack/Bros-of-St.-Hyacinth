import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PillScrollText } from "../../components/PillScrollText";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { API_BASE, CHAT_PAGE_SIZE, api } from "../../lib/api";
import { EMOJI_CATEGORIES, EMOJI_CAT_ICONS, EMOJI_NAMES } from "./emoji";
import { LoadOlderSentinel } from "./LoadOlderSentinel";
import { useBoardMessages } from "./useBoardMessages";
import { fmtChatTime, initials } from "../../lib/format";
import { AudioLightbox, CHAT_MAX_FILE_BYTES, VideoPlayer } from "./media";
import { LinkPreview, extractUrls } from "./LinkPreview";
import { AvatarPhoto } from "../../components/Avatar";

// ─── BOARD PAGE ───────────────────────────────────────────────────────────────
export function BoardPage({ username, currentUser, mobileScreen, onHasChapter }) {
  const isMobile = useIsMobile();
  const { messages, fetchMessages, saveMessage, saveReaction, deleteMessage, hasMore, loadingOlder, loadOlder } = useBoardMessages();
  // On mobile, chatTab is derived directly from mobileScreen to avoid render-cycle lag.
  // On desktop, it's driven by the internal tab buttons via chatTabInternal.
  const [chatTabInternal, setChatTabInternal] = useState("global");
  const chatTab = (isMobile && mobileScreen !== null)
    ? (mobileScreen === "chapter" ? "chapter" : "global")
    : chatTabInternal;
  const setChatTab = (val) => { if (!isMobile) setChatTabInternal(val); };
  const [chapterMembership, setChapterMembership] = useState(null);
  const [chapterMessages, setChapterMessages]     = useState([]);
  const [chapterMsgLoading, setChapterMsgLoading] = useState(false);
  const chapterLatestTs = useRef(0);
  const [chapterHasMore, setChapterHasMore]         = useState(false);
  const [chapterLoadingOlder, setChapterLoadingOlder] = useState(false);
  const chapterLoadingOlderRef = useRef(false);
  const chapterMessagesRef = useRef([]);
  chapterMessagesRef.current = chapterMessages;

  // Loads the next page of older chapter messages (chapterMessages is newest-first,
  // so the oldest loaded message is the LAST element and older pages append to the end)
  const loadOlderChapter = useCallback(() => {
    if (chapterLoadingOlderRef.current || !chapterMembership) return;
    const list = chapterMessagesRef.current;
    const oldest = list.length > 0 ? list[list.length - 1].ts : 0;
    if (!oldest) return;
    chapterLoadingOlderRef.current = true;
    setChapterLoadingOlder(true);
    api.getChapterMessages(chapterMembership.chapter_id, null, oldest)
      .then(older => {
        setChapterHasMore(older.length >= CHAT_PAGE_SIZE);
        if (older.length === 0) return;
        setChapterMessages(prev => {
          const ids = new Set(prev.map(m => m.id));
          const fresh = older.filter(m => !ids.has(m.id));
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      })
      .catch(() => {})
      .finally(() => { chapterLoadingOlderRef.current = false; setChapterLoadingOlder(false); });
  }, [chapterMembership]);

  useEffect(() => {
    api.getMyMembership().then(m => {
      if (m && m.status === "approved") {
        setChapterMembership(m);
        if (onHasChapter) onHasChapter(true);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (chatTab !== "chapter" || !chapterMembership) return;
    chapterLatestTs.current = 0;
    setChapterMsgLoading(true);
    api.getChapterMessages(chapterMembership.chapter_id)
      .then(msgs => {
        setChapterMessages(msgs);
        setChapterHasMore(msgs.length >= CHAT_PAGE_SIZE);
        if (msgs.length > 0) chapterLatestTs.current = Math.max(...msgs.map(m => m.ts));
      })
      .catch(() => {})
      .finally(() => setChapterMsgLoading(false));
    // Clear chapter-chat notifications
    const token = api.getToken();
    if (token) {
      fetch(`${API_BASE}/api/badge/clear`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ types: ["chapter-chat"] }),
      }).catch(() => {});
    }
  }, [mobileScreen, chatTabInternal, chapterMembership]);

  // Poll chapter chat every 8s when on chapter tab
  usePolling(() => {
    if (!chapterMembership || chapterLatestTs.current === 0) return;
    api.getChapterMessages(chapterMembership.chapter_id, chapterLatestTs.current)
      .then(newMsgs => {
        if (newMsgs.length === 0) return;
        const maxTs = Math.max(...newMsgs.map(m => m.ts));
        chapterLatestTs.current = Math.max(chapterLatestTs.current, maxTs);
        setChapterMessages(prev => {
          const ids = new Set(prev.map(m => m.id));
          const fresh = newMsgs.filter(m => !ids.has(m.id));
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
      })
      .catch(() => {});
  }, 8000, chatTab === "chapter" && !!chapterMembership);
  const [text, setText]                 = useState("");
  const [mediaFiles, setMediaFiles]     = useState([]);
  const [attachWarning, setAttachWarning] = useState(false);
  const attachWarningTimer = useRef(null);
  const showAttachWarning = () => {
    setAttachWarning(true);
    clearTimeout(attachWarningTimer.current);
    attachWarningTimer.current = setTimeout(() => setAttachWarning(false), 3000);
  };
  useEffect(() => () => clearTimeout(attachWarningTimer.current), []);
  const [uploading, setUploading]       = useState(false);
  const [emojiPickerFor, setEmojiPickerFor] = useState(null); // msgId of open quick bar
  const [showFullPicker, setShowFullPicker] = useState(null);  // msgId of open full picker
  const [pickerClosing, setPickerClosing]   = useState(false); // drives slide-out animation
  const [emojiCatIdx, setEmojiCatIdx]       = useState(0);
  const [emojiSearch, setEmojiSearch]       = useState("");
  const [reactionTooltip, setReactionTooltip] = useState(null); // { msgId, emoji, users, x, y }
  const [deleteHover, setDeleteHover] = useState(null); // msgId shown delete button
  const lastTapRef = useRef({}); // { [msgId]: timestamp } for double-tap detection
  const isArchAdmin = currentUser?.role === "arch_admin";
  const isChapterAdmin = chapterMembership?.role === "admin";
  const canDelete = (msg) => {
    if (isArchAdmin) return true;
    if (isChapterAdmin && msg.chapterId) return true;
    return false;
  };

  // Arch-admin: fetch full user list to resolve real names behind aliases
  const [allUsersMap, setAllUsersMap] = useState({});
  useEffect(() => {
    if (!isArchAdmin) return;
    api.get("/api/admin/users").then(users => {
      if (!Array.isArray(users)) return;
      const map = {};
      for (const u of users) map[u.id] = u.displayName;
      setAllUsersMap(map);
    }).catch(() => {});
  }, [isArchAdmin]);

  // ── Most-used emoji (localStorage per user) ────────────────────────────
  const MOST_USED_KEY = `emoji_usage_${username}`;
  const getMostUsed = () => {
    try { const r = localStorage.getItem(MOST_USED_KEY); return r ? JSON.parse(r) : {}; }
    catch { return {}; }
  };
  const recordEmojiUse = (emoji) => {
    try {
      const c = getMostUsed(); c[emoji] = (c[emoji] || 0) + 1;
      localStorage.setItem(MOST_USED_KEY, JSON.stringify(c));
    } catch {}
  };
  // Quick-bar row: top N most-used, padded with defaults until 11 slots filled
  const QUICK_DEFAULTS = ["👍","👎","👌","😢","🤔","🫡","💀","👀","🙏","🔥","💯"];
  const quickBarEmojis = useMemo(() => {
    const counts = getMostUsed();
    const used = Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([e])=>e);
    const row = [...used];
    for (const d of QUICK_DEFAULTS) { if (row.length >= 11) break; if (!row.includes(d)) row.push(d); }
    return row.slice(0, 11);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emojiPickerFor, showFullPicker]);
  const [lightboxSrc, setLightboxSrc]   = useState(null); // fullscreen media viewer
  const [lightboxType, setLightboxType] = useState(null); // "image" | "video"
  const scrollContainerRef = useRef(null);
  const textareaRef = useRef(null);
  const fileRef   = useRef(null);
  const emojiInputRef = useRef(null);   // unused - kept for compat
  const emojiTargetRef = useRef(null);  // message id currently being reacted to

  useEffect(() => { fetchMessages(); }, []);

  // Close delete button on any click/tap outside the bubble
  useEffect(() => {
    if (!deleteHover) return;
    const close = () => setDeleteHover(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [deleteHover]);

  // Close reaction tooltip on any click or touch outside
  useEffect(() => {
    if (!reactionTooltip) return;
    const close = () => setReactionTooltip(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [reactionTooltip]);
  // Only listen to mousedown (not touchstart) — on mobile, iOS fires a synthetic
  // touchstart on the document when the keyboard opens, which would close the picker.
  // The mobile full picker is dismissed via its backdrop overlay instead.
  useEffect(() => {
    if (!emojiPickerFor && !showFullPicker) return;
    const close = (e) => { setEmojiPickerFor(null); dismissFullPicker(); setReactionTooltip(null); };
    document.addEventListener("mousedown", close);
    // touchstart only for the quick bar (not full picker — handled by backdrop on mobile)
    const closeTouchQuickBar = (e) => { if (!showFullPicker) close(); };
    document.addEventListener("touchstart", closeTouchQuickBar);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", closeTouchQuickBar);
    };
  }, [emojiPickerFor, showFullPicker]);

  // Auto-grow textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 140) + "px";
  }, [text]);

  // ── Visual viewport resize: keeps chat above keyboard on all mobile browsers ──
  const chatRootRef = useRef(null);
  const showFullPickerRef = useRef(null);
  const chatInputFocusedRef = useRef(false); // true only while chat textarea is focused
  useEffect(() => {
    if (!isMobile) return;
    const vv = window.visualViewport;
    if (!vv) return;

    let rafId = null;
    const apply = () => {
      if (!chatRootRef.current) return;
      const el = chatRootRef.current;
      el.style.height = vv.height + "px";
      // When keyboard closes, vv.height returns to full screen height.
      // iOS may have scrolled the layout viewport while the keyboard was open.
      // Reset that scroll so the next keyboard open doesn't cause a zoom/jump.
      if (vv.height > window.innerHeight * 0.7) {
        // Keyboard is likely closed — reset any layout viewport scroll
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      }
      // Only scroll chat to bottom when the chat's own textarea triggered the keyboard —
      // not when the emoji picker search input opened/closed the keyboard.
      if (scrollContainerRef.current && chatInputFocusedRef.current) {
        scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      }
    };

    const onResize = () => {
      // Cancel any pending frame to avoid stacking
      if (rafId) cancelAnimationFrame(rafId);
      // Apply immediately for responsiveness, then again next frame for accuracy
      apply();
      rafId = requestAnimationFrame(apply);
    };

    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", onResize);
    onResize();
    return () => {
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", onResize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isMobile]);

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
      const { url: cloudUrl, bytes, publicId } = await uploadToCloudinary(file);
      setMediaFiles(prev => prev.map(f => f.id === id ? { ...f, cloudUrl, bytes, publicId, uploading: false } : f));
    } catch (err) {
      alert(`Upload failed: ${err.message}`);
      setMediaFiles(prev => prev.filter(f => f.id !== id));
    } finally {
      setUploading(false);
    }
  };

  const sendMessage = async () => {
    if (!text.trim() && mediaFiles.length === 0) return;
    if (uploading) return;
    const allMedia = mediaFiles.map(f => ({
      dataUrl:  f.cloudUrl,
      type:     f.type,
      bytes:    f.bytes ?? 0,
      publicId: f.publicId ?? "",
      isVideo:  f.type?.startsWith("video/"),
    }));
    const msg = {
      text:       text.trim(),
      media:      allMedia.length > 0 ? allMedia[0] : null,
      mediaExtra: allMedia.length > 1 ? allMedia.slice(1) : [],
    };
    if (chatTab === "chapter" && chapterMembership) {
      try {
        const saved = await api.postChapterMessage(chapterMembership.chapter_id, msg);
        setChapterMessages(prev => [saved, ...prev]);
      } catch (err) { console.warn("chapter message failed:", err); }
    } else {
      await saveMessage(msg);
    }
    setText("");
    setMediaFiles([]);
  };

  const dismissFullPicker = () => {
    if (!showFullPicker) return;
    setPickerClosing(true);
    setTimeout(() => {
      setShowFullPicker(null); showFullPickerRef.current = null;
      setPickerClosing(false);
      setEmojiSearch("");
    }, 240);
  };

  const pickEmoji = (msgId, emoji) => {
    const msg = messages.find(m => m.id === msgId);
    const alreadyHas = msg?.reactions[emoji]?.includes(username);
    if (!alreadyHas) recordEmojiUse(emoji);
    saveReaction(msgId, alreadyHas ? null : emoji);
    setEmojiPickerFor(null);
    dismissFullPicker();
  };
  // kept as alias for reaction bar taps
  const toggleReaction = pickEmoji;

  // ── Lightbox (fullscreen media viewer) ──────────────────────────────────
  const openLightbox = (src, type) => { setLightboxSrc(src); setLightboxType(type); };
  const closeLightbox = () => { setLightboxSrc(null); setLightboxType(null); };

  // VideoLightbox: closes itself when the browser's native fullscreen/pip player exits
  const VideoLightbox = ({ src, onClose }) => {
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
          style={{ maxWidth: "95vw", maxHeight: "90svh", borderRadius: 4 }}
          onClick={e => e.stopPropagation()} />
      </div>,
      document.body
    );
  };

  const lightbox = lightboxSrc && (
    lightboxType === "audio"
      ? <AudioLightbox src={lightboxSrc} onClose={closeLightbox} />
      : lightboxType === "video"
      ? <VideoLightbox src={lightboxSrc} onClose={closeLightbox} />
      : createPortal(
          <div onClick={closeLightbox} style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.97)",
            zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <button onClick={e => { e.stopPropagation(); closeLightbox(); }} style={{
              position: "absolute", top: 16, right: 16,
              background: "rgba(0,0,0,0.7)", border: "1px solid rgba(255,255,255,0.3)",
              borderRadius: "50%", width: 36, height: 36, color: "#fff",
              fontSize: 20, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            }}>✕</button>
            <img src={lightboxSrc} alt="fullscreen" style={{ maxWidth: "95vw", maxHeight: "90svh", borderRadius: 4, objectFit: "contain" }} onClick={e => e.stopPropagation()} />
          </div>,
          document.body
        )
  );

  // ── Message list ────────────────────────────────────────────────────────
  // Rendered into a column-reverse container, so we reverse the array here
  // to keep chronological order (oldest top → newest bottom) visually correct.
  function buildMessageList(msgs) { return msgs.map((msg, i, arr) => {
    const isMe = msg.userId ? msg.userId === currentUser?.id : msg.author === username;
    const prevMsg = arr[i + 1];
    const nextMsg = arr[i - 1];
    const sameDay = (a, b) => {
      const da = new Date(a), db = new Date(b);
      return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
    };
    const grouped = prevMsg && prevMsg.author === msg.author && sameDay(msg.ts, prevMsg.ts);
    const isLastInGroup = !nextMsg || nextMsg.author !== msg.author || !sameDay(msg.ts, nextMsg.ts);
    const reactionEntries = Object.entries(msg.reactions).filter(([,users]) => users.length > 0);

    if (msg.isSystem) return (
      <div key={msg.id} style={{ textAlign:"center", margin:"12px 0", padding:"7px 18px",
        background:"rgba(255,51,68,0.08)", border:"1px solid rgba(255,51,68,0.25)",
        borderRadius:4, fontSize:11, color:"var(--muted)", letterSpacing:0.3 }}>
        {msg.text}
      </div>
    );

    return (
      <div key={msg.id}
        style={{ display:"flex", flexDirection: isMe ? "row-reverse" : "row", gap:8, alignItems:"flex-end", marginTop: grouped ? 0 : 8, position:"relative" }}
        onMouseLeave={() => setEmojiPickerFor(null)}>

        {!isMe && (
          <div style={{ width:48, flexShrink:0 }}>
            {isLastInGroup && (
              msg.avatarUrl
                ? <AvatarPhoto src={msg.avatarUrl} alt={msg.author} />
                : <div className="avatar sm" style={{ background:"linear-gradient(135deg,#001a10,#002e1a)", color:"#88ff00" }}>
                    {initials(msg.author)}
                    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"conic-gradient(from 198deg at 34% 24%, rgba(255,255,255,0) 0deg, rgba(255,255,255,0.7) 22deg, rgba(255,255,255,0) 44deg, rgba(255,255,255,0) 360deg)",WebkitMaskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",maskImage:"radial-gradient(circle at 50% 50%,transparent 51%,black 57%,transparent 65%)",pointerEvents:"none",zIndex:3}} />
                    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 40% 28% at 33% 22%,rgba(255,255,255,0.22) 0%,transparent 62%)",pointerEvents:"none",zIndex:3}} />
                    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 11% 8% at 31% 18%,rgba(255,255,255,1) 0%,transparent 100%)",pointerEvents:"none",zIndex:3}} />
                    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 6% 4% at 44% 29%,rgba(200,230,255,0.6) 0%,transparent 100%)",pointerEvents:"none",zIndex:3}} />
                    <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(ellipse 60% 18% at 50% 100%,rgba(0,0,0,0.38) 0%,transparent 65%)",pointerEvents:"none",zIndex:3}} />
                  </div>
            )}
          </div>
        )}

        <div style={{ maxWidth:"75%", display:"flex", flexDirection:"column", alignItems: isMe ? "flex-end" : "flex-start" }}>
          {/* Arch-admin real name reveal — shown above alias on hover */}
          {isArchAdmin && deleteHover === msg.id && msg.userId && allUsersMap[msg.userId] && allUsersMap[msg.userId] !== msg.author && (
            <div style={{ fontSize:9, color:"#ffcc00", fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5, marginBottom:2, paddingLeft: isMe ? 0 : 2, paddingRight: isMe ? 2 : 0 }}>
              {allUsersMap[msg.userId]}
            </div>
          )}
          {!grouped && (
            <div style={{ fontSize:11, color:"var(--muted)", marginBottom:3, paddingLeft: isMe ? 0 : 2, paddingRight: isMe ? 2 : 0, fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5 }}>
              <span style={{ fontWeight:700, color: isMe ? "var(--accent)" : "var(--chrome)" }}>{msg.author}</span>
              <span style={{ marginLeft:8 }}>{fmtChatTime(msg.ts)}</span>
            </div>
          )}

          <div
            className="msg-bubble"
            onMouseEnter={() => { if (canDelete(msg) && !isMobile) setDeleteHover(msg.id); }}
            onMouseLeave={() => { if (canDelete(msg) && !isMobile) setDeleteHover(null); }}
            onMouseDown={e => { if (canDelete(msg) && deleteHover === msg.id) e.stopPropagation(); }}
            onTouchStart={(e) => {
              if (!canDelete(msg)) return;
              e.preventDefault(); // suppress native text selection on long-press
              const id = msg.id;
              lastTapRef.current[id] = setTimeout(() => {
                setDeleteHover(prev => prev === id ? null : id);
              }, 600);
            }}
            onTouchEnd={() => {
              if (!canDelete(msg)) return;
              clearTimeout(lastTapRef.current[msg.id]);
            }}
            onTouchMove={() => {
              if (!canDelete(msg)) return;
              clearTimeout(lastTapRef.current[msg.id]);
            }}
            style={{
            position: "relative",
            userSelect: canDelete(msg) ? "none" : "text",
            WebkitUserSelect: canDelete(msg) ? "none" : "text",
            background: isMe
              ? `radial-gradient(ellipse 90% 50% at 50% -10%, rgba(255,255,255,0.35) 0%, transparent 60%),
                 radial-gradient(ellipse 60% 40% at 80% 90%, rgba(0,255,200,0.15) 0%, transparent 70%),
                 linear-gradient(160deg, rgba(0,180,140,0.22) 0%, rgba(0,80,60,0.12) 100%)`
              : `radial-gradient(ellipse 90% 50% at 50% -10%, rgba(255,255,255,0.35) 0%, transparent 55%),
                 radial-gradient(ellipse 60% 40% at 80% 90%, rgba(80,200,0,0.15) 0%, transparent 70%),
                 linear-gradient(160deg, rgba(100,180,0,0.22) 0%, rgba(60,120,0,0.12) 100%)`,
            border: emojiPickerFor === msg.id
              ? "1px solid rgba(136,255,0,0.75)"
              : isMe
                ? "1px solid rgba(0,255,204,0.25)"
                : "1px solid rgba(120,220,0,0.25)",
            borderTop: emojiPickerFor === msg.id
              ? "1px solid rgba(136,255,0,0.75)"
              : isMe ? "1.5px solid rgba(0,255,204,0.6)" : "1.5px solid rgba(160,255,60,0.5)",
            borderLeft: isMe ? "1px solid rgba(0,255,204,0.35)" : "1px solid rgba(120,220,0,0.2)",
            borderRadius: isMe ? "18px 3px 18px 18px" : "3px 18px 18px 18px",
            padding: msg.text ? "10px 14px" : (!msg.text && (msg.media || (msg.mediaExtra||[]).length > 0)) ? "0" : "4px",
            overflow: (!msg.text && (msg.media || (msg.mediaExtra||[]).length > 0)) ? "hidden" : "visible",
            fontSize:14, lineHeight:1.5, wordBreak:"break-word",
            boxShadow: emojiPickerFor === msg.id
              ? "0 0 0 2px rgba(136,255,0,0.15), 0 2px 16px rgba(136,255,0,0.2)"
              : isMe
                ? "inset 0 2px 0 rgba(0,255,204,0.15), inset 0 -3px 8px rgba(0,60,50,0.4), 0 12px 32px rgba(0,0,0,0.65), 0 3px 8px rgba(0,60,40,0.4), 0 0 0 0.5px rgba(0,0,0,0.6)"
                : "inset 0 2px 0 rgba(160,255,80,0.2), inset 0 -3px 8px rgba(20,60,0,0.25), 0 12px 32px rgba(0,0,0,0.65), 0 3px 8px rgba(20,60,0,0.3), 0 0 0 0.5px rgba(0,0,0,0.55)",
            color: isMe ? "#b0fff0" : "#d8ffaa",
            transition: "border 0.15s, box-shadow 0.15s",
          }}>
            {msg.text && <div style={{whiteSpace:"pre-wrap"}}>{msg.text}</div>}
            {msg.text && extractUrls(msg.text).map(url => (
              <LinkPreview key={url} url={url} />
            ))}
            {[msg.media, ...(msg.mediaExtra||[])].filter(Boolean).map((m, mi) => (
              <div key={mi} style={{ marginTop: (mi === 0 && msg.text) ? 8 : mi > 0 ? 6 : 0 }}>
                {m.type?.startsWith("image/") && (
                  <div style={{ width: isMobile ? "60vw" : 220 }}>
                    <img src={m.dataUrl} alt="attachment"
                      onClick={() => openLightbox(m.dataUrl, "image")}
                      style={{ display:"block", cursor:"pointer", width:"100%", height:"auto", borderRadius: msg.text ? 4 : "inherit" }} />
                  </div>
                )}
                {m.type?.startsWith("video/") && (
                  <div onClick={() => openLightbox(m.dataUrl, "video")} style={{ cursor:"pointer", position:"relative", lineHeight:0, width: isMobile ? "60vw" : 220 }}>
                    <VideoPlayer src={m.dataUrl} mt={0} />
                    <div style={{ position:"absolute", top:0, left:0, right:0, bottom:0, display:"flex", alignItems:"center", justifyContent:"center", pointerEvents:"none" }}>
                      <svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <circle cx="24" cy="24" r="24" fill="rgba(0,0,0,0.45)"/>
                        <polygon points="19,14 37,24 19,34" fill="rgba(255,255,255,0.92)"/>
                      </svg>
                    </div>
                  </div>
                )}
                {m.type?.startsWith("audio/") && (
                  <div onClick={() => openLightbox(m.dataUrl, "audio")}
                    style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer",
                    background:"rgba(0,255,204,0.06)", border:"1px solid var(--border)", borderRadius:4, padding:"8px 12px", minWidth:180 }}>
                    {/* Waveform SVG icon */}
                    <svg width="22" height="16" viewBox="0 0 22 16" fill="none" xmlns="http://www.w3.org/2000/svg" style={{flexShrink:0}}>
                      <rect x="0"  y="6" width="2" height="4"  rx="1" fill="rgba(0,255,140,0.7)"/>
                      <rect x="3"  y="3" width="2" height="10" rx="1" fill="rgba(0,255,140,0.85)"/>
                      <rect x="6"  y="0" width="2" height="16" rx="1" fill="#00ff99"/>
                      <rect x="9"  y="4" width="2" height="8"  rx="1" fill="rgba(0,255,140,0.85)"/>
                      <rect x="12" y="1" width="2" height="14" rx="1" fill="#00ff99"/>
                      <rect x="15" y="5" width="2" height="6"  rx="1" fill="rgba(0,255,140,0.85)"/>
                      <rect x="18" y="7" width="2" height="2"  rx="1" fill="rgba(0,255,140,0.6)"/>
                      <rect x="20" y="6" width="2" height="4"  rx="1" fill="rgba(0,255,140,0.4)"/>
                    </svg>
                    <span style={{ fontSize:12, color:"var(--accent)", fontFamily:"'Orbitron',sans-serif", letterSpacing:1 }}>TAP TO PLAY</span>
                  </div>
                )}
              </div>
            ))}
            {/* Arch-admin delete overlay — desktop: appears on bubble hover via CSS;
                mobile: appears after long-press sets deleteHover */}
            {canDelete(msg) && (
              <div
                className="delete-overlay"
                style={{
                  display: deleteHover === msg.id ? "flex" : "none",
                  position:"absolute", top:6, right:6,
                  alignItems:"center", gap:6,
                  zIndex: 10,
                }}>
                <button
                  onMouseDown={e => e.stopPropagation()}
                  onTouchStart={e => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); if (window.confirm("Delete this message?")) deleteMessage(msg.id); }}
                  style={{
                    background:"rgba(180,20,20,0.85)", border:"1px solid rgba(255,80,80,0.6)",
                    borderRadius:"50%", width:28, height:28, display:"flex", alignItems:"center",
                    justifyContent:"center", cursor:"pointer", color:"#fff", fontSize:14,
                    boxShadow:"0 2px 8px rgba(0,0,0,0.6)", lineHeight:1, padding:0,
                  }}
                  title="Delete message">
                  ✕
                </button>
              </div>
            )}
          </div>

          {reactionEntries.length > 0 && (
            <div style={{ display:"flex", gap:4, marginTop:4, flexWrap:"wrap", justifyContent: isMe ? "flex-end" : "flex-start" }}>
              {reactionEntries.map(([emoji, users]) => {
                const isMine = users.includes(username);
                const tooltipKey = `${msg.id}-${emoji}`;
                const isOpen = reactionTooltip?.key === tooltipKey;
                return (
                  <div key={emoji} style={{ position:"relative" }}>
                    <div
                      onClick={() => {
                        if (isMine) {
                          // Own reaction — toggle it off
                          toggleReaction(msg.id, emoji);
                        } else {
                          // Others' reaction — show who reacted
                          setReactionTooltip(isOpen ? null : { key: tooltipKey, users });
                        }
                      }}
                      style={{ display:"flex", alignItems:"center", gap:3,
                        background: isMine ? "rgba(140,255,0,0.12)" : "rgba(0,20,50,0.8)",
                        border:`1px solid ${isMine ? "var(--accent)" : "var(--border)"}`,
                        borderRadius:2, padding:"2px 8px", cursor:"pointer", fontSize:12, fontWeight:700,
                        color: isMine ? "var(--accent)" : "var(--muted)",
                        fontFamily:"'Orbitron',sans-serif", letterSpacing:1,
                        boxShadow: isMine ? "var(--glow-sm)" : "none",
                        transition:"all 0.15s" }}>
                      {emoji} {users.length}
                    </div>
                    {/* Reactor names tooltip */}
                    {isOpen && (
                      <div
                        onClick={e => { e.stopPropagation(); setReactionTooltip(null); }}
                        style={{
                          position:"absolute", bottom:"calc(100% + 6px)",
                          [isMe ? "right" : "left"]: 0,
                          background:"#0a1a0e", border:"1px solid rgba(136,255,0,0.25)",
                          borderRadius:6, padding:"6px 10px", zIndex:250, whiteSpace:"nowrap",
                          boxShadow:"0 4px 20px rgba(0,0,0,0.8)",
                          fontSize:11, color:"var(--chrome)", fontFamily:"'Orbitron',sans-serif",
                          letterSpacing:0.5, lineHeight:1.8,
                        }}>
                        {users.map(u => (
                          <div key={u} style={{ color: u === username ? "var(--accent)" : "var(--chrome)" }}>
                            {u === username ? "You" : u}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ position:"relative", display:"flex", alignItems:"center", gap:2 }}>
            {/* Quick emoji button */}
            <button
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                if (emojiPickerFor === msg.id) { setEmojiPickerFor(null); return; }
                setEmojiPickerFor(msg.id);
                setShowFullPicker(null);
                setEmojiSearch("");
              }}
              style={{ background:"none", border:"none", cursor:"pointer", color:"var(--muted)", fontSize:12, padding:"3px 6px", opacity:0.5, marginTop:2 }}>
              😊 +
            </button>

            {/* ── Quick-bar: single row of most-used + + button ── */}
            {emojiPickerFor === msg.id && (() => {
              const bar = (
                <div
                  onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
                  onTouchStart={e => e.stopPropagation()}
                  style={isMobile ? {
                    position:"fixed", left:"50%", transform:"translateX(-50%)",
                    bottom: 90,
                    background:"#0a1a0e", border:"1px solid rgba(136,255,0,0.25)",
                    borderRadius:24, zIndex:500,
                    boxShadow:"0 4px 24px rgba(0,0,0,0.8), 0 0 16px rgba(136,255,0,0.08)",
                    display:"flex", alignItems:"center", padding:"4px 6px", gap:0,
                    overflowX:"auto", scrollbarWidth:"none",
                    maxWidth:"calc(100vw - 24px)",
                  } : {
                    position:"absolute", bottom:"calc(100% + 4px)", [isMe?"right":"left"]:0,
                    background:"#0a1a0e", border:"1px solid rgba(136,255,0,0.25)",
                    borderRadius:24, zIndex:200,
                    boxShadow:"0 4px 24px rgba(0,0,0,0.8), 0 0 16px rgba(136,255,0,0.08)",
                    display:"flex", alignItems:"center", padding:"4px 6px", gap:0,
                    overflowX:"auto", scrollbarWidth:"none",
                  }}>
                  {quickBarEmojis.map(e => (
                    <button key={e}
                      onMouseDown={ev => ev.preventDefault()}
                      onClick={() => pickEmoji(msg.id, e)}
                      style={{
                        background: (msg.reactions[e]||[]).includes(username) ? "rgba(136,255,0,0.2)" : "none",
                        border:"none", cursor:"pointer", fontSize:22,
                        borderRadius:"50%", width:36, height:36, lineHeight:1,
                        display:"flex", alignItems:"center", justifyContent:"center",
                        transition:"background 0.1s", flexShrink:0,
                      }}>
                      {e}
                    </button>
                  ))}
                  {/* + opens full picker */}
                  <button
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => { setEmojiPickerFor(null); setShowFullPicker(msg.id); showFullPickerRef.current = msg.id; setEmojiCatIdx(0); setEmojiSearch(""); }}
                    style={{
                      background:"rgba(136,255,0,0.1)", border:"1px solid rgba(136,255,0,0.3)",
                      cursor:"pointer", color:"rgba(136,255,0,0.9)", fontSize:16, fontWeight:700,
                      borderRadius:"50%", width:30, height:30, lineHeight:1, marginLeft:4,
                      display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0,
                    }}>
                    +
                  </button>
                </div>
              );
              return isMobile ? createPortal(bar, document.body) : bar;
            })()}

            {/* ── Full picker — portal so mobile can be a bottom sheet ── */}
            {showFullPicker === msg.id && (() => {
              const filteredEmojis = emojiSearch.trim()
                ? EMOJI_NAMES.filter(([,n]) => n.includes(emojiSearch.toLowerCase())).map(([e])=>e)
                : EMOJI_CATEGORIES[emojiCatIdx]?.emojis ?? [];

              const pickerContent = (() => {
                let swipeStartY = null;
                let swipeStartX = null;
                const HANDLE_ZONE = 44; // px from top of picker — only swipe from handle area
                const onSwipeTouchStart = (e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const touchY = e.touches[0].clientY;
                  if (touchY - rect.top > HANDLE_ZONE) return; // outside handle zone
                  swipeStartY = touchY;
                  swipeStartX = e.touches[0].clientX;
                };
                const onSwipeTouchEnd = (e) => {
                  if (swipeStartY === null) return;
                  const dy = e.changedTouches[0].clientY - swipeStartY;
                  const dx = Math.abs(e.changedTouches[0].clientX - swipeStartX);
                  swipeStartY = null; swipeStartX = null;
                  // Only dismiss if clearly downward and not a horizontal scroll
                  if (dy > 50 && dy > dx * 1.5) { dismissFullPicker(); }
                };
                return (
                <div
                  onMouseDown={e => e.stopPropagation()}
                  onTouchStart={e => { e.stopPropagation(); onSwipeTouchStart(e); }}
                  onTouchEnd={onSwipeTouchEnd}
                  style={isMobile ? {
                    position:"fixed", left:0, right:0, bottom:0,
                    background:"#0a1a0e", borderTop:"1px solid rgba(136,255,0,0.25)",
                    borderRadius:"16px 16px 0 0",
                    boxShadow:"0 -8px 40px rgba(0,0,0,0.9)",
                    zIndex:1000, display:"flex", flexDirection:"column",
                    maxHeight:"62vh",
                    animation: `${pickerClosing ? "emojiPickerSlideOut" : "emojiPickerSlideIn"} 0.24s cubic-bezier(0.32,0,0.67,0) both`,
                  } : {
                    position:"absolute", bottom:"calc(100% + 4px)", [isMe?"right":"left"]:0,
                    background:"#0a1a0e", border:"1px solid rgba(136,255,0,0.25)",
                    borderRadius:12, zIndex:300,
                    boxShadow:"0 8px 40px rgba(0,0,0,0.9), 0 0 24px rgba(136,255,0,0.08)",
                    width:300, display:"flex", flexDirection:"column",
                    maxHeight:420,
                  }}>
                  {/* Mobile drag handle */}
                  {isMobile && (
                    <div style={{ display:"flex", justifyContent:"center", padding:"10px 0 4px" }}>
                      <div style={{ width:36, height:4, borderRadius:2, background:"rgba(255,255,255,0.2)" }} />
                    </div>
                  )}
                  {/* Search bar — font-size 16px prevents iOS zoom */}
                  <div style={{ padding:"8px 10px 6px", borderBottom:"1px solid rgba(136,255,0,0.12)" }}>
                    <input
                      type="text"
                      placeholder="Search emoji…"
                      value={emojiSearch}
                      onChange={e => setEmojiSearch(e.target.value)}
                      onMouseDown={e => e.stopPropagation()}
                      onTouchStart={e => e.stopPropagation()}
                      autoComplete="off"
                      style={{
                        width:"100%", boxSizing:"border-box",
                        background:"rgba(255,255,255,0.07)", border:"1px solid rgba(136,255,0,0.2)",
                        borderRadius:8, padding:"7px 10px", color:"#fff",
                        fontSize:16, outline:"none",
                      }}
                    />
                  </div>
                  {/* Category tab bar — icons evenly spaced across full width */}
                  {!emojiSearch.trim() && (
                    <div style={{ display:"flex", borderBottom:"1px solid rgba(136,255,0,0.12)", background:"rgba(0,0,0,0.25)", flexShrink:0 }}>
                      {EMOJI_CATEGORIES.map((cat, ci) => (
                        <button key={ci}
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => setEmojiCatIdx(ci)}
                          style={{
                            flex:1, border:"none", background:"none", cursor:"pointer",
                            padding:"8px 0", display:"flex", alignItems:"center", justifyContent:"center",
                            borderBottom: ci === emojiCatIdx ? "2px solid rgba(136,255,0,0.8)" : "2px solid transparent",
                            opacity: ci === emojiCatIdx ? 1 : 0.4,
                            color: ci === emojiCatIdx ? "rgba(136,255,0,0.9)" : "#fff",
                            transition:"opacity 0.15s, color 0.15s",
                          }}>
                          <span style={{ width:18, height:18, display:"block" }}
                            dangerouslySetInnerHTML={{ __html: EMOJI_CAT_ICONS[ci] }} />
                        </button>
                      ))}
                    </div>
                  )}
                  {/* Emoji grid — key on container forces full remount on category change,
                      preventing emoji DOM nodes from being reused across categories */}
                  <div
                    key={emojiSearch.trim() ? "search" : `cat-${emojiCatIdx}`}
                    style={{ display:"flex", flexWrap:"wrap", overflowY:"auto", padding:6, gap:0, height: isMobile ? 260 : 200, alignContent:"flex-start" }}>
                    {filteredEmojis.length === 0
                      ? <div style={{ color:"var(--muted)", fontSize:13, padding:12 }}>No results</div>
                      : filteredEmojis.map((e, ei) => (
                        <button key={`${emojiSearch.trim() ? "s" : emojiCatIdx}-${ei}`}
                          onMouseDown={ev => ev.preventDefault()}
                          onClick={() => pickEmoji(msg.id, e)}
                          style={{
                            background: (msg.reactions[e]||[]).includes(username) ? "rgba(136,255,0,0.15)" : "none",
                            border:"none", cursor:"pointer", fontSize:isMobile?26:22,
                            borderRadius:6, padding:isMobile?"7px":"5px", lineHeight:1,
                            transition:"background 0.1s",
                            minWidth: isMobile ? 44 : 36,
                          }}>
                          {e}
                        </button>
                      ))
                    }
                  </div>
                </div>
                );
              })();

              return isMobile
                ? createPortal(
                    <>
                      {/* Backdrop */}
                      <div onClick={() => dismissFullPicker()}
                        style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:999 }} />
                      {pickerContent}
                    </>,
                    document.body
                  )
                : pickerContent;
            })()}
          </div>
        </div>
      </div>
    );
  }); }
  const globalMessageList = buildMessageList([...messages].reverse());
  const chapterMessageList = chapterMembership ? buildMessageList(chapterMessages) : [];
  // Desktop uses global list (or chapter list if on chapter tab); mobile carousel uses both
  const messageList = chatTab === "chapter" && chapterMembership ? chapterMessageList : globalMessageList;

  // ── Chat box: attach, text and send in one capsule (desktop + mobile) ────
  const composer = (
    <div className="composer">
      <input ref={fileRef} type="file" accept="image/*,video/*,audio/*" style={{ display:"none" }} onChange={handleFile} />
      <button className={`composer-attach${uploading ? " busy" : ""}`}
        onClick={() => { if (mediaFiles.length >= 3) { showAttachWarning(); } else fileRef.current?.click(); }}
        title="Attach photo, video, or audio" aria-label="Attach photo, video, or audio">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
      </button>
      <textarea
        ref={textareaRef}
        placeholder="Send a message..."
        value={text}
        onChange={e => setText(e.target.value)}
        onFocus={() => { chatInputFocusedRef.current = true; }}
        onBlur={() => { chatInputFocusedRef.current = false; }}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
        rows={1}
        style={{ fontSize: isMobile ? 16 : 15, maxHeight: isMobile ? 140 : 120, overflowY:"auto" }}
      />
      <button onClick={sendMessage} className="btn btn-primary composer-send"
        disabled={(!text.trim() && mediaFiles.length === 0) || uploading}>
        {uploading ? (isMobile ? "…" : "UPLOADING…") : "SEND"}
      </button>
    </div>
  );

  // ── Input bar (shared desktop + mobile) ─────────────────────────────────
  const inputBar = (
    <>
      {attachWarning && (
        <div style={{
          padding: "8px 12px", marginBottom: 6,
          background: "rgba(255,60,60,0.15)", border: "1px solid rgba(255,60,60,0.4)",
          borderRadius: 4, color: "#ff6060", fontSize: 12,
          fontFamily: "'Orbitron',sans-serif", letterSpacing: 0.5,
        }}>
          You cannot attach more than three files to a message.
        </div>
      )}

      {/* File previews */}
      {mediaFiles.length > 0 && (
        <div style={{ display:"flex", gap:8, marginBottom:6, flexWrap:"wrap" }}>
          {mediaFiles.map(f => (
            <div key={f.id} style={{ position:"relative", height:60, borderRadius:4, overflow:"hidden", background:"#000", minWidth:52, flexShrink:0 }}>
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
    </>
  );

  // ── Mobile layout: fixed full-screen flex column ─────────────────────────
  if (isMobile) {
    const showChapter = chatTab === "chapter";
    // Callback ref — always points to the active scroll container
    const setActiveScrollRef = (el) => { scrollContainerRef.current = el; };
    return (
      <>
        {lightbox}
        <div ref={chatRootRef} className="chat-mobile-root">
          {chapterMembership && (
            <div className="tab-pill">
              {["global","chapter"].map(tab => (
                <div key={tab} style={{
                  width: chatTab===tab ? 18 : 6,
                  height:6, borderRadius:3, flexShrink:0,
                  background: chatTab===tab ? "#88ff00" : "rgba(136,255,0,0.25)",
                  transition:"all 0.25s ease",
                }} />
              ))}
              <PillScrollText label={showChapter ? chapterMembership.chapter_name.toUpperCase() : "GLOBAL"} />
            </div>
          )}
          {/* Carousel track — slides between global (0%) and chapter (-50%) */}
          <div style={{flex:1, overflow:"hidden", minHeight:0}}>
            <div style={{
              display:"flex", height:"100%",
              width: chapterMembership ? "200%" : "100%",
              transform: showChapter && chapterMembership ? "translateX(-50%)" : "translateX(0)",
              transition: chapterMembership ? "transform 0.32s cubic-bezier(0.4,0,0.2,1)" : "none",
            }}>
              {/* Global panel — always renders global messages */}
              <div style={{width: chapterMembership ? "50%" : "100%", flexShrink:0, display:"flex", flexDirection:"column", minHeight:0}}>
                <div
                  ref={!showChapter ? setActiveScrollRef : undefined}
                  className="chat-mobile-messages"
                  style={{ padding: "60px 14px 20px", display: "flex", flexDirection: "column-reverse", willChange: "transform" }}>
                  {globalMessageList}
                  <LoadOlderSentinel hasMore={hasMore} loading={loadingOlder} count={messages.length} onLoad={loadOlder} />
                </div>
              </div>
              {/* Chapter panel — always renders chapter messages */}
              {chapterMembership && (
                <div style={{width:"50%", flexShrink:0, display:"flex", flexDirection:"column", minHeight:0}}>
                  <div
                    ref={showChapter ? setActiveScrollRef : undefined}
                    className="chat-mobile-messages"
                    style={{ padding: "60px 14px 20px", display: "flex", flexDirection: "column-reverse", willChange: "transform" }}>
                    {chapterMsgLoading
                      ? <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",padding:20}}>Loading…</div>
                      : <>
                          {chapterMessageList}
                          <LoadOlderSentinel hasMore={chapterHasMore} loading={chapterLoadingOlder} count={chapterMessages.length} onLoad={loadOlderChapter} />
                        </>}
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="chat-mobile-input">
            {inputBar}
          </div>
        </div>
      </>
    );
  }

  // ── Desktop layout: same as before ──────────────────────────────────────
  return (
    <>
      {lightbox}
      <div style={{ display:"flex", flexDirection:"column", height:"calc(100vh - 0px)", overflow:"hidden", position:"relative" }}>
        {chapterMembership && (
          <div style={{display:"flex",justifyContent:"flex-end",borderBottom:"1px solid rgba(136,255,0,0.12)",
            background:"rgba(0,8,4,0.98)",flexShrink:0,zIndex:5}}>
            {["global","chapter"].map(tab => (
              <button key={tab} onClick={()=>setChatTab(tab)}
                style={{padding:"12px 24px",border:"none",background:"none",cursor:"pointer",
                  fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,textTransform:"uppercase",
                  color: chatTab===tab ? "#88ff00" : "var(--muted)",
                  borderBottom: chatTab===tab ? "2px solid #88ff00" : "2px solid transparent",
                  transition:"all 0.2s"}}>
                {tab === "global" ? "Global" : chapterMembership.chapter_name}
              </button>
            ))}
          </div>
        )}
        <div ref={scrollContainerRef} style={{ flex:1, overflowY:"scroll", overscrollBehavior:"none", WebkitOverflowScrolling:"auto", padding:"120px 28px 130px", display:"flex", flexDirection:"column-reverse", gap:4, willChange:"transform" }}>
          {chapterMsgLoading ? (
            <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",padding:20}}>Loading…</div>
          ) : (
            <>
              {messageList}
              {chatTab === "chapter" && chapterMembership
                ? <LoadOlderSentinel hasMore={chapterHasMore} loading={chapterLoadingOlder} count={chapterMessages.length} onLoad={loadOlderChapter} />
                : <LoadOlderSentinel hasMore={hasMore} loading={loadingOlder} count={messages.length} onLoad={loadOlder} />}
            </>
          )}
        </div>

        {/* Desktop attach warning */}
        {attachWarning && (
          <div style={{
            position:"fixed", left:360, right:0, zIndex:12,
            bottom:150, margin:"0 28px", padding:"10px 16px",
            background:"rgba(255,60,60,0.15)", border:"1px solid rgba(255,60,60,0.4)",
            borderRadius:4, color:"#ff6060", fontSize:13,
            fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5,
          }}>
            You cannot attach more than three files to a message.
          </div>
        )}

        {/* Desktop file previews */}
        {mediaFiles.length > 0 && (
          <div style={{ position:"fixed", bottom:78, left:360, right:0, padding:"8px 28px", display:"flex", gap:10, zIndex:11 }}>
            {mediaFiles.map(f => (
              <div key={f.id} style={{ position:"relative", height:72, borderRadius:4, overflow:"hidden", background:"#000", minWidth:64, flexShrink:0 }}>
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
        <div style={{ position:"fixed", bottom:0, left:360, right:0, padding:"12px 28px", borderTop:"1px solid var(--border)", background:"rgba(0,8,4,0.45)", display:"flex", gap:10, alignItems:"stretch", zIndex:10 }}>
          {composer}
        </div>
      </div>
    </>
  );
}
