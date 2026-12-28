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
import { ChatInfo, NewChat, PrivateHead, PrivateList } from "./PrivateChats";
import { isPrivateId, privateApi } from "./privateApi";
import { usePrivateChats } from "./usePrivateChats";
import { isEgg } from "../../lib/egg";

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
export function BoardPage({ username, currentUser, mobileScreen, onHasChapter, shown, go }) {
  const isMobile = useIsMobile();
  // On mobile, chatTab is derived directly from mobileScreen to avoid render-cycle lag.
  // On desktop, it's driven by the internal tab buttons via chatTabInternal.
  const [chatTabInternal, setChatTabInternal] = useState("global");
  const chatTab = (isMobile && mobileScreen !== null)
    ? mobileScreen
    : chatTabInternal;
  const setChatTab = (val) => { if (!isMobile) setChatTabInternal(val); };
  const [chapterMembership, setChapterMembership] = useState(null);
  const [chapterKnown, setChapterKnown] = useState(false); // whether there is one has been answered
  const onPrivate = chatTab === "private";

  const globalView = useChunks();
  const global = useMessageList({ source: GLOBAL_SOURCE, active: !onPrivate, inView: globalView.inView });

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
    }).catch(() => {}).finally(() => setChapterKnown(true));
  }, []);

  const privateView = useChunks();
  const priv = usePrivateChats({ on: onPrivate, isMobile, inView: privateView.inView });
  // The global chat rests while a private one is on screen, and catches up on the way back
  const wasPrivate = useRef(false);
  useEffect(() => {
    if (wasPrivate.current && !onPrivate) global.check();
    wasPrivate.current = onPrivate;
  }, [onPrivate]);
  // Swiping right on a phone (App.jsx): out of an open chat first, then to the page before
  const goBack = useRef(null);
  goBack.current = priv.back;
  useEffect(() => {
    const back = (e) => { if (goBack.current()) e.preventDefault(); };
    window.addEventListener("private-back", back);
    return () => window.removeEventListener("private-back", back);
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
    if (msg.private) return !!priv.open?.admin; // a group's admins, and nobody else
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

  // A pressed notification: to its chat (App.jsx turns the phone's page itself)
  useEffect(() => {
    if (!go) return;
    const [tab, id] = go.part.split("-");
    setChatTab(tab); setLightbox(null); setEmojiPickerFor(null); setShowFullPicker(null);
    if (tab === "private") { priv.show(Number(id)); priv.refresh().catch(() => {}); }
    else (tab === "chapter" ? chapter : global).check?.();
  }, [go?.no]);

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

  // A message is in one of the chats; each of these leaves the other as it is
  const pickEmoji = async (msgId, emoji) => {
    setEmojiPickerFor(null);
    dismissFullPicker();
    const msg = global.find(msgId) || chapter.find(msgId) || priv.list.find(msgId);
    const alreadyHas = msg?.reactions[emoji]?.includes(username);
    if (!alreadyHas) recordEmojiUse(username, emoji);
    global.touch(); chapter.touch(); priv.list.touch();
    try {
      const give = alreadyHas ? null : emoji;
      if (isPrivateId(msgId)) { priv.list.setReactions(msgId, (await privateApi.react(priv.openId, msgId, give)).reactions); return; }
      const { reactions } = await api.postReaction({ messageId: msgId, emoji: give });
      global.setReactions(msgId, reactions); chapter.setReactions(msgId, reactions);
    } catch (err) { console.warn("reaction failed:", err); }
  };

  const deleteMessage = async (id) => {
    global.touch(); chapter.touch(); priv.list.touch();
    try {
      if (isPrivateId(id)) { await privateApi.deleteMessage(priv.openId, id); priv.list.remove(id); return; }
      await api.deleteMessage(id);
      global.remove(id); chapter.remove(id);
    } catch (err) { console.warn("deleteMessage failed:", err); }
  };

  // Fails loudly: the text box keeps the message and says so
  const sendMessage = async (msg) => {
    if (onPrivate) await priv.send(msg.text);
    else if (chatTab === "chapter" && chapterMembership)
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
    // On a phone the menu can lie over the page: nothing on it is being looked at then
    const eggChat = isMobile && !shown ? null : which === "chapter" ? `chapter-${chapterId}` : which;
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
          egg={isEgg(msg.text) ? eggChat : undefined}
          act={act} />
      );
    };
    return <MessageChunks key={which} chunks={intoChunks(msgs, view.blocks.current)} gap={isMobile ? 0 : 4}
      renderRow={renderRow} scroller={view.scroller} shown={view.shown} />;
  };
  const showsChapter = chatTab === "chapter" && !!chapterMembership;
  // Desktop shows one list; the mobile carousel keeps them side by side
  const globalMessageList = isMobile || !(showsChapter || onPrivate) ? buildMessageList("global", global.messages, globalView) : null;
  const chapterMessageList = chapterMembership && (isMobile || showsChapter) ? buildMessageList("chapter", chapter.messages, chapterView) : null;
  const messageList = showsChapter ? chapterMessageList : globalMessageList;

  const LIST_WIDTH = 334; // the private chats' list, beside the open one on a computer
  const { open } = priv;
  const input = !onPrivate ? <ChatInput draft={draft} isMobile={isMobile} focusedRef={chatInputFocusedRef} onSend={act.send} />
    : !open ? null
    : !open.maySend ? <div className={`pm-hint pm-shut${isMobile ? "" : " pm-wide"}`}>{open.group ? "Only admins can send messages in this group." : "This member can no longer be written to."}</div>
    : <ChatInput key={`text-${open.id}`} textOnly draft={priv.draft} isMobile={isMobile} focusedRef={chatInputFocusedRef} onSend={act.send} left={360 + LIST_WIDTH} />;

  // The pieces of the Private page, placed below for phone and computer
  const newChat = <button className="btn btn-primary" onClick={() => priv.setSheet("new")}>+ NEW CHAT</button>;
  const privateList = <PrivateList chats={priv.chats} openId={isMobile ? null : priv.openId} onOpen={priv.show} notice={priv.notice} />;
  const privateHead = open && <PrivateHead chat={open} onBack={isMobile ? priv.back : null} onMore={() => priv.setSheet("info")} />;
  const people = { known: priv.people, reload: priv.loadPeople };
  const privateSheet = priv.sheet === "new" ? <NewChat people={people} onBack={priv.back} onStarted={async (id) => { await priv.refresh(); priv.show(id); }} />
    : priv.sheet === "info" && open ? <ChatInfo key={`info-${open.id}`} people={people} chat={open} me={currentUser?.id} messages={priv.list.messages} onBack={priv.back} onChanged={priv.refresh}
        onGone={async () => { priv.show(null); await priv.refresh(); }} />
    : null;
  const privateMessages = open && (priv.list.loading && priv.list.messages.length === 0
    ? <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",padding:20}}>Loading…</div>
    : <>
        {buildMessageList(`private-${open.id}`, priv.list.messages, privateView)}
        <LoadOlderSentinel hasMore={priv.list.hasMore} loading={priv.list.loadingOlder} count={priv.list.messages.length} onLoad={priv.list.loadOlder} />
      </>);

  const peek = useSwipePeek(isMobile && !!shown && chapterKnown && chatTab === "global", {
    chapter: !!chapterMembership,
    prepare: () => chapterMembership ? chapter.load() : priv.refresh().catch(() => {}), // its messages; they still count as unread until it is really opened
  });

  // ── Mobile layout: fixed full-screen flex column ─────────────────────────
  if (isMobile) {
    const showChapter = chatTab === "chapter";
    const tabs = ["global", ...(chapterMembership ? ["chapter"] : []), "private"];
    const panel = { width: `${100 / tabs.length}%`, flexShrink:0, display:"flex", flexDirection:"column", minHeight:0 };
    const at = Math.max(0, tabs.indexOf(chatTab));
    // The Private page's own steps, side by side: the list, the open chat, the page over it
    const steps = ["list", ...(open ? ["chat"] : []), ...(privateSheet ? ["sheet"] : [])];
    const depth = Math.max(0, steps.length - 1 - (priv.closing ? 1 : 0));
    const step = (name) => ({ className: `pm-step${steps[depth] === name ? " here" : ""}`, style: { left: `${steps.indexOf(name) * 100}%` } });
    // Each list knows its own scroller; scrollContainerRef is always the one on screen
    const setGlobalScroller  = (el) => { globalView.scroller.current = el;  if (!showChapter && !onPrivate) scrollContainerRef.current = el; };
    const setChapterScroller = (el) => { chapterView.scroller.current = el; if (showChapter)  scrollContainerRef.current = el; };
    const setPrivateScroller = (el) => { privateView.scroller.current = el; if (onPrivate)    scrollContainerRef.current = el; };
    return (
      <>
        {lightbox}
        <div ref={chatRootRef} className="chat-mobile-root">
            <div className={`tab-pill${onPrivate && depth ? " away" : ""}`} ref={peek.pill}>
              {tabs.map(tab => (
                <div key={tab} style={{
                  width: chatTab===tab ? 18 : 6,
                  height:6, borderRadius:3, flexShrink:0,
                  background: chatTab===tab ? "#88ff00" : "rgba(136,255,0,0.25)",
                  transition:"all 0.25s ease",
                }} />
              ))}
              <PillScrollText label={onPrivate ? "PRIVATE" : showChapter && chapterMembership ? chapterMembership.chapter_name.toUpperCase() : "GLOBAL"} />
            </div>
          {/* Carousel track — slides between the global, chapter and private pages */}
          <div style={{flex:1, overflow:"hidden", minHeight:0}}>
            <div ref={peek.track} style={{
              display:"flex", height:"100%",
              width: `${tabs.length * 100}%`,
              transform: at ? `translateX(-${at * 100 / tabs.length}%)` : "translateX(0)",
              transition: "transform 0.32s cubic-bezier(0.4,0,0.2,1)",
            }}>
              {/* Global panel — always renders global messages */}
              <div style={panel}>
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
                <div style={panel}>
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
              {/* Private panel — the list of chats, or the open one */}
              <div style={{...panel, overflow:"hidden"}}>
               <div className="pm-track" style={{ transform: `translateX(-${depth * 100}%)` }}>
                <div {...step("list")}>
                  <div className="chat-mobile-messages pm-list">{privateList}</div>
                  <div className="pm-foot">{newChat}</div>
                </div>
                {open && <div {...step("chat")}>
                  {privateHead}
                  <div ref={setPrivateScroller} key={open.id} className="chat-mobile-messages"
                    style={{ padding: "98px 14px 20px", display: "flex", flexDirection: "column-reverse", willChange: "transform" }}>
                    {privateMessages}
                  </div>
                  {onPrivate && input}
                </div>}
                {privateSheet && <div {...step("sheet")}>{privateSheet}</div>}
               </div>
              </div>
            </div>
          </div>
          {!onPrivate && input}
        </div>
      </>
    );
  }

  const setPrivateDesktop = (el) => { scrollContainerRef.current = privateView.scroller.current = el; };
  const setDesktopScroller = (el) => { scrollContainerRef.current = globalView.scroller.current = chapterView.scroller.current = el; };

  // ── Desktop layout: same as before ──────────────────────────────────────
  return (
    <>
      {lightbox}
      <div style={{ display:"flex", flexDirection:"column", height:"calc(100vh / var(--ui, 1))", marginBottom:-10 /* the page's own spare 10px made a needless scroll bar */, overflow:"hidden", position:"relative" }}>
        {chapterKnown && (
          <div style={{display:"flex",justifyContent:"flex-end",paddingRight:"var(--chat-right, 0px)",flexShrink:0,zIndex:5}}>
            {["global", ...(chapterMembership ? ["chapter"] : []), "private"].map(tab => (
              <button key={tab} onClick={()=>setChatTab(tab)}
                style={{padding:"12px 24px",border:"none",background:"none",cursor:"pointer",
                  fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,textTransform:"uppercase",
                  color: chatTab===tab ? "#88ff00" : "var(--muted)",
                  borderBottom: chatTab===tab ? "2px solid #88ff00" : "2px solid transparent",
                  transition:"all 0.2s"}}>
                {tab === "global" ? "Global" : tab === "private" ? "Private" : chapterMembership.chapter_name}
              </button>
            ))}
          </div>
        )}
        {onPrivate ? (
          <div className="pm-desk" style={{ "--pm-list": `${LIST_WIDTH}px` }}>
            <div className="pm-side">{newChat}<div className="pm-scroll">{privateList}</div></div>
            <div className={`pm-open${privateSheet ? " pm-covered" : ""}`}>
              {open ? <>
                {privateHead}
                <div ref={setPrivateDesktop} key={open.id} className="chat-fade" style={{ flex:1, overflowY:"scroll", overscrollBehavior:"none", padding:"104px calc(28px + var(--chat-right, 0px)) 130px 58px", display:"flex", flexDirection:"column-reverse", gap:4, willChange:"transform" }}>
                  {privateMessages}
                </div>
              </> : !priv.sheet && <div className="pm-hint pm-none">Choose a chat, or start a new one.</div>}
              {privateSheet}
            </div>
          </div>
        ) : <div ref={setDesktopScroller} className="chat-fade" style={{ flex:1, overflowY:"scroll", overscrollBehavior:"none", WebkitOverflowScrolling:"auto", padding:"120px calc(28px + var(--chat-right, 0px)) 130px 28px", display:"flex", flexDirection:"column-reverse", gap:4, willChange:"transform" }}>
          {chatTab === "chapter" && chapter.loading ? (
            <div style={{color:"var(--muted)",fontSize:13,textAlign:"center",padding:20}}>Loading…</div>
          ) : (
            <>
              {messageList}
              {chatTab === "chapter" && chapterMembership
                ? <LoadOlderSentinel hasMore={chapter.hasMore} loading={chapter.loadingOlder} count={chapter.messages.length} onLoad={chapter.loadOlder} />
                : <LoadOlderSentinel hasMore={global.hasMore} loading={global.loadingOlder} count={global.messages.length} onLoad={global.loadOlder} />}
            </>
          )}
        </div>}

        {!(onPrivate && priv.sheet) && input}
      </div>
    </>
  );
}
