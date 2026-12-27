import { useSwipePeek } from "../../lib/swipePeek";
import { useEffect, useMemo, useRef, useState } from "react";
import { PillScrollText } from "../../components/PillScrollText";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { API_BASE, api } from "../../lib/api";
import { fmtChatTime } from "../../lib/format";
import { ChatInput, createDraft } from "./ChatInput";
import { recordEmojiUse } from "./EmojiPickers";
import { Lightbox } from "./Lightbox";
import { LoadOlderSentinel } from "./LoadOlderSentinel";
import { MessageChunks, intoChunks } from "./MessageChunks";
import { MessageRow } from "./MessageRow";
import { useMessageList } from "./useMessageList";

const GLOBAL_SOURCE = {
  page:  (before) => api.getMessages(null, before),
  since: (ts) => api.getMessages(ts),
  state: api.getMessageState,
};

// One chat's messages in blocks (see MessageChunks), and which of them are drawn now
function useChunks() {
  const blocks = useRef(new Map());
  const shown = useRef(new Set());
  const list = useRef([]);
  const scroller = useRef(null);
  const [inView] = useState(() => () => list.current.filter(m => shown.current.has(blocks.current.get(m.id))));
  return { blocks, shown, list, scroller, inView };
}

// ─── BOARD PAGE ───────────────────────────────────────────────────────────────
export function BoardPage({ username, currentUser, mobileScreen, onHasChapter, shown }) {
  const isMobile = useIsMobile();
  // On mobile, chatTab is derived directly from mobileScreen to avoid render-cycle lag.
  // On desktop, it's driven by the internal tab buttons via chatTabInternal.
  const [chatTabInternal, setChatTabInternal] = useState("global");
  const chatTab = (isMobile && mobileScreen !== null)
    ? (mobileScreen === "chapter" ? "chapter" : "global")
    : chatTabInternal;
  const setChatTab = (val) => { if (!isMobile) setChatTabInternal(val); };
  const [chapterMembership, setChapterMembership] = useState(null);

  const globalView = useChunks();
  const global = useMessageList({ source: GLOBAL_SOURCE, active: true, inView: globalView.inView });

  const chapterId = chapterMembership?.chapter_id ?? null;
  const chapterSource = useMemo(() => chapterId === null ? null : {
    page:  (before) => api.getChapterMessages(chapterId, null, before),
    since: (ts) => api.getChapterMessages(chapterId, ts),
    state: (from, to) => api.getChapterMessageState(chapterId, from, to),
  }, [chapterId]);
  const chapterView = useChunks();
  const chapter = useMessageList({
    source: chapterSource, active: chatTab === "chapter" && !!chapterMembership, inView: chapterView.inView,
  });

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
    chapter.load();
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

  useEffect(() => { global.load(); }, []);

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

  // A message is in one of the two chats; each of these leaves the other as it is
  const pickEmoji = async (msgId, emoji) => {
    setEmojiPickerFor(null);
    dismissFullPicker();
    const msg = global.find(msgId) || chapter.find(msgId);
    const alreadyHas = msg?.reactions[emoji]?.includes(username);
    if (!alreadyHas) recordEmojiUse(username, emoji);
    global.touch(); chapter.touch();
    try {
      const { reactions } = await api.postReaction({ messageId: msgId, emoji: alreadyHas ? null : emoji });
      global.setReactions(msgId, reactions); chapter.setReactions(msgId, reactions);
    } catch (err) { console.warn("reaction failed:", err); }
  };

  const deleteMessage = async (id) => {
    global.touch(); chapter.touch();
    try {
      await api.deleteMessage(id);
      global.remove(id); chapter.remove(id);
    } catch (err) { console.warn("deleteMessage failed:", err); }
  };

  // Fails loudly: the text box keeps the message and says so
  const sendMessage = async (msg) => {
    if (chatTab === "chapter" && chapterMembership)
      chapter.add(await api.postChapterMessage(chapterMembership.chapter_id, msg));
    else
      global.add(await api.postMessage(msg));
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
  const buildMessageList = (which, msgs, view) => {
    view.list.current = msgs;
    const renderRow = (i) => {
      const msg = msgs[i], prevMsg = msgs[i + 1], nextMsg = msgs[i - 1];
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
    };
    return <MessageChunks key={which} chunks={intoChunks(msgs, view.blocks.current)} gap={isMobile ? 0 : 4}
      renderRow={renderRow} scroller={view.scroller} shown={view.shown} />;
  };
  const showsChapter = chatTab === "chapter" && !!chapterMembership;
  // Desktop shows one list; the mobile carousel keeps both side by side
  const globalMessageList = isMobile || !showsChapter ? buildMessageList("global", global.messages, globalView) : null;
  const chapterMessageList = chapterMembership && (isMobile || showsChapter) ? buildMessageList("chapter", chapter.messages, chapterView) : null;
  const messageList = showsChapter ? chapterMessageList : globalMessageList;

  const input = <ChatInput draft={draft} isMobile={isMobile} focusedRef={chatInputFocusedRef} onSend={act.send} />;

  const peek = useSwipePeek(isMobile && !!shown && !!chapterMembership && chatTab === "global", {
    chapter: true,
    prepare: () => chapter.load(), // its messages; they still count as unread until it is really opened
  });

  // ── Mobile layout: fixed full-screen flex column ─────────────────────────
  if (isMobile) {
    const showChapter = chatTab === "chapter";
    // Each list knows its own scroller; scrollContainerRef is always the one on screen
    const setGlobalScroller  = (el) => { globalView.scroller.current = el;  if (!showChapter) scrollContainerRef.current = el; };
    const setChapterScroller = (el) => { chapterView.scroller.current = el; if (showChapter)  scrollContainerRef.current = el; };
    return (
      <>
        {lightbox}
        <div ref={chatRootRef} className="chat-mobile-root">
          {chapterMembership && (
            <div className="tab-pill" ref={peek.pill}>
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
            <div ref={peek.track} style={{
              display:"flex", height:"100%",
              width: chapterMembership ? "200%" : "100%",
              transform: showChapter && chapterMembership ? "translateX(-50%)" : "translateX(0)",
              transition: chapterMembership ? "transform 0.32s cubic-bezier(0.4,0,0.2,1)" : "none",
            }}>
              {/* Global panel — always renders global messages */}
              <div style={{width: chapterMembership ? "50%" : "100%", flexShrink:0, display:"flex", flexDirection:"column", minHeight:0}}>
                <div
                  ref={setGlobalScroller}
                  className="chat-mobile-messages"
                  style={{ padding: "60px 14px 20px", display: "flex", flexDirection: "column-reverse", willChange: "transform" }}>
                  {globalMessageList}
                  <LoadOlderSentinel hasMore={global.hasMore} loading={global.loadingOlder} count={global.messages.length} onLoad={global.loadOlder} />
                </div>
              </div>
              {/* Chapter panel — always renders chapter messages */}
              {chapterMembership && (
                <div style={{width:"50%", flexShrink:0, display:"flex", flexDirection:"column", minHeight:0}}>
                  <div
                    ref={setChapterScroller}
                    className="chat-mobile-messages"
                    style={{ padding: "60px 14px 20px", display: "flex", flexDirection: "column-reverse", willChange: "transform" }}>
                    {chapter.loading
                      ? <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",padding:20}}>Loading…</div>
                      : <>
                          {chapterMessageList}
                          <LoadOlderSentinel hasMore={chapter.hasMore} loading={chapter.loadingOlder} count={chapter.messages.length} onLoad={chapter.loadOlder} />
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

  const setDesktopScroller = (el) => { scrollContainerRef.current = globalView.scroller.current = chapterView.scroller.current = el; };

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
        <div ref={setDesktopScroller} style={{ flex:1, overflowY:"scroll", overscrollBehavior:"none", WebkitOverflowScrolling:"auto", padding:"120px calc(28px + var(--chat-right, 0px)) 130px 28px", display:"flex", flexDirection:"column-reverse", gap:4, willChange:"transform" }}>
          {chapter.loading ? (
            <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",padding:20}}>Loading…</div>
          ) : (
            <>
              {messageList}
              {chatTab === "chapter" && chapterMembership
                ? <LoadOlderSentinel hasMore={chapter.hasMore} loading={chapter.loadingOlder} count={chapter.messages.length} onLoad={chapter.loadOlder} />
                : <LoadOlderSentinel hasMore={global.hasMore} loading={global.loadingOlder} count={global.messages.length} onLoad={global.loadOlder} />}
            </>
          )}
        </div>

        {input}
      </div>
    </>
  );
}
