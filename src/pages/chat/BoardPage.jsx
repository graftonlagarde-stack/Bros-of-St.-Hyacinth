import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PillScrollText } from "../../components/PillScrollText";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { API_BASE, CHAT_PAGE_SIZE, api } from "../../lib/api";
import { fmtChatTime } from "../../lib/format";
import { ChatInput, createDraft } from "./ChatInput";
import { recordEmojiUse } from "./EmojiPickers";
import { Lightbox } from "./Lightbox";
import { LoadOlderSentinel } from "./LoadOlderSentinel";
import { MessageRow } from "./MessageRow";
import { useBoardMessages } from "./useBoardMessages";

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
  const [emojiPickerFor, setEmojiPickerFor] = useState(null); // msgId of open quick bar
  const [showFullPicker, setShowFullPicker] = useState(null);  // msgId of open full picker
  const [pickerClosing, setPickerClosing]   = useState(false); // drives slide-out animation
  const [reactionTooltip, setReactionTooltip] = useState(null); // { id, emoji }
  const [deleteHover, setDeleteHover] = useState(null); // msgId shown delete button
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

  const [lightboxFor, setLightbox] = useState(null); // { src, type } — fullscreen viewer
  const [draft] = useState(createDraft);
  const scrollContainerRef = useRef(null);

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

  // ── Visual viewport resize: keeps chat above keyboard on all mobile browsers ──
  const chatRootRef = useRef(null);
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

  const dismissFullPicker = () => {
    if (!showFullPicker) return;
    setPickerClosing(true);
    setTimeout(() => {
      setShowFullPicker(null);
      setPickerClosing(false);
    }, 240);
  };

  const pickEmoji = (msgId, emoji) => {
    const msg = messages.find(m => m.id === msgId);
    const alreadyHas = msg?.reactions[emoji]?.includes(username);
    if (!alreadyHas) recordEmojiUse(username, emoji);
    saveReaction(msgId, alreadyHas ? null : emoji);
    setEmojiPickerFor(null);
    dismissFullPicker();
  };

  const sendMessage = async (msg) => {
    if (chatTab === "chapter" && chapterMembership) {
      try {
        const saved = await api.postChapterMessage(chapterMembership.chapter_id, msg);
        setChapterMessages(prev => [saved, ...prev]);
      } catch (err) { console.warn("chapter message failed:", err); }
    } else {
      await saveMessage(msg);
    }
  };

  // The rows and the text box get one unchanging set of actions, so handing it to
  // them never causes a redraw. Each action always runs the latest version.
  const latest = useRef(null);
  latest.current = { pickEmoji, dismissFullPicker, deleteMessage, sendMessage };
  const [act] = useState(() => ({
    setHover: setDeleteHover,
    setTooltip: setReactionTooltip,
    openBar: (id) => { setEmojiPickerFor(id); setShowFullPicker(null); },
    closeBar: () => setEmojiPickerFor(null),
    openFull: (id) => { setEmojiPickerFor(null); setShowFullPicker(id); },
    closeFull: () => latest.current.dismissFullPicker(),
    pickEmoji: (id, emoji) => latest.current.pickEmoji(id, emoji),
    deleteMessage: (id) => latest.current.deleteMessage(id),
    openLightbox: (src, type) => setLightbox({ src, type }),
    closeLightbox: () => setLightbox(null),
    send: (msg) => latest.current.sendMessage(msg),
  }));

  const lightbox = lightboxFor && <Lightbox src={lightboxFor.src} type={lightboxFor.type} onClose={act.closeLightbox} />;

  // Keeps "5m ago" honest while the page sits open; only labels that change redraw
  const [, setMinute] = useState(0);
  usePolling(() => setMinute(n => n + 1), 60000);

  // ── Message list ────────────────────────────────────────────────────────
  // Newest first: the container is column-reverse, so it reads oldest (top) to newest.
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const buildMessageList = (msgs) => msgs.map((msg, i, arr) => {
    const prevMsg = arr[i + 1];
    const nextMsg = arr[i - 1];
    const real = isArchAdmin && msg.userId ? allUsersMap[msg.userId] : null;
    return (
      <MessageRow key={msg.id} msg={msg}
        isMe={msg.userId ? msg.userId === currentUser?.id : msg.author === username}
        grouped={!!prevMsg && prevMsg.author === msg.author && sameDay(msg.ts, prevMsg.ts)}
        isLastInGroup={!nextMsg || nextMsg.author !== msg.author || !sameDay(msg.ts, nextMsg.ts)}
        when={fmtChatTime(msg.ts)}
        username={username} isMobile={isMobile}
        canDelete={canDelete(msg)}
        realName={real && real !== msg.author ? real : null}
        hover={deleteHover === msg.id}
        barOpen={emojiPickerFor === msg.id}
        fullOpen={showFullPicker === msg.id}
        closing={showFullPicker === msg.id && pickerClosing}
        tooltip={reactionTooltip?.id === msg.id ? reactionTooltip.emoji : null}
        act={act} />
    );
  });
  const newestFirst = useMemo(() => [...messages].reverse(), [messages]);
  const showsChapter = chatTab === "chapter" && !!chapterMembership;
  // Desktop shows one list; the mobile carousel keeps both side by side
  const globalMessageList = isMobile || !showsChapter ? buildMessageList(newestFirst) : null;
  const chapterMessageList = chapterMembership && (isMobile || showsChapter) ? buildMessageList(chapterMessages) : null;
  const messageList = showsChapter ? chapterMessageList : globalMessageList;

  const input = <ChatInput draft={draft} isMobile={isMobile} focusedRef={chatInputFocusedRef} onSend={act.send} />;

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
          {input}
        </div>
      </>
    );
  }

  // ── Desktop layout: same as before ──────────────────────────────────────
  return (
    <>
      {lightbox}
      <div style={{ display:"flex", flexDirection:"column", height:"calc(100vh / var(--ui, 1))", overflow:"hidden", position:"relative" }}>
        {chapterMembership && (
          <div style={{display:"flex",justifyContent:"flex-end",paddingRight:"var(--chat-right, 0px)",borderBottom:"1px solid rgba(136,255,0,0.12)",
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
        <div ref={scrollContainerRef} style={{ flex:1, overflowY:"scroll", overscrollBehavior:"none", WebkitOverflowScrolling:"auto", padding:"120px calc(28px + var(--chat-right, 0px)) 130px 28px", display:"flex", flexDirection:"column-reverse", gap:4, willChange:"transform" }}>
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

        {input}
      </div>
    </>
  );
}
