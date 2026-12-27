import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EMOJI_CATEGORIES, EMOJI_CAT_ICONS, EMOJI_NAMES } from "./emoji";

// ── Most-used emoji (localStorage per user) ────────────────────────────
const usage = (username) => {
  try { const r = localStorage.getItem(`emoji_usage_${username}`); return r ? JSON.parse(r) : {}; }
  catch { return {}; }
};
export const recordEmojiUse = (username, emoji) => {
  try {
    const c = usage(username); c[emoji] = (c[emoji] || 0) + 1;
    localStorage.setItem(`emoji_usage_${username}`, JSON.stringify(c));
  } catch {}
};

// Quick-bar row: top N most-used, padded with defaults until 11 slots filled
const QUICK_DEFAULTS = ["👍","👎","👌","😢","🤔","🫡","💀","👀","🙏","🔥","💯"];
const quickRow = (username) => {
  const row = Object.entries(usage(username)).sort((a,b)=>b[1]-a[1]).map(([e])=>e);
  for (const d of QUICK_DEFAULTS) { if (row.length >= 11) break; if (!row.includes(d)) row.push(d); }
  return row.slice(0, 11);
};

// Covers the part of the screen the phone's keyboard leaves free. On iPhones the keyboard lies
// over the page, so anything pinned to the bottom of the page itself ends up behind it.
function AboveKeyboard({ zIndex, children }) {
  const [free, setFree] = useState(null); // { top, height }, or null for the whole screen
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const read = () => setFree(vv.scale > 1.01 ? null : { top: vv.offsetTop, height: vv.height });
    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    return () => { vv.removeEventListener("resize", read); vv.removeEventListener("scroll", read); };
  }, []);
  return (
    <div style={{ position:"fixed", left:0, right:0, zIndex, pointerEvents:"none", ...(free || { top:0, bottom:0 }) }}>
      {children}
    </div>
  );
}

// Single row of most-used emoji and a + button
export function QuickBar({ msg, isMe, isMobile, username, act }) {
  const [emojis] = useState(() => quickRow(username));
  const bar = (
    <div
      onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
      onTouchStart={e => e.stopPropagation()}
      style={isMobile ? {
        position:"absolute", pointerEvents:"auto", left:"50%", transform:"translateX(-50%)",
        bottom: 90,
        background:"#0a1a0e", border:"1px solid rgba(136,255,0,0.25)",
        borderRadius:24,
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
      {emojis.map(e => (
        <button key={e}
          onMouseDown={ev => ev.preventDefault()}
          onClick={() => act.pickEmoji(msg.id, e)}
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
        onClick={() => act.openFull(msg.id)}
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
  return isMobile ? createPortal(<AboveKeyboard zIndex={500}>{bar}</AboveKeyboard>, document.body) : bar;
}

// Full picker — portal so mobile can be a bottom sheet
export function FullPicker({ msg, isMe, isMobile, username, closing, act }) {
  const [emojiCatIdx, setEmojiCatIdx] = useState(0);
  const [emojiSearch, setEmojiSearch] = useState("");
  const [typing, setTyping] = useState(false); // the search box is in use
  const wanted = emojiSearch.trim().toLowerCase(); // phone keyboards add a space after a word
  const swipeRef = useRef({ y: null, x: null });
  const filteredEmojis = wanted
    ? EMOJI_NAMES.filter(([,n]) => n.includes(wanted)).map(([e])=>e)
    : EMOJI_CATEGORIES[emojiCatIdx]?.emojis ?? [];
  const swipe = swipeRef.current;
  const HANDLE_ZONE = 44; // px from top of picker — only swipe from handle area
  const onSwipeTouchStart = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const touchY = e.touches[0].clientY;
    if (touchY - rect.top > HANDLE_ZONE) return; // outside handle zone
    swipe.y = touchY;
    swipe.x = e.touches[0].clientX;
  };
  const onSwipeTouchEnd = (e) => {
    if (swipe.y === null) return;
    const dy = e.changedTouches[0].clientY - swipe.y;
    const dx = Math.abs(e.changedTouches[0].clientX - swipe.x);
    swipe.y = null; swipe.x = null;
    // Only dismiss if clearly downward and not a horizontal scroll
    if (dy > 50 && dy > dx * 1.5) { act.closeFull(); }
  };
  const pickerContent = (
  <div
    onMouseDown={e => e.stopPropagation()}
    onTouchStart={e => { e.stopPropagation(); onSwipeTouchStart(e); }}
    onTouchEnd={onSwipeTouchEnd}
    style={isMobile ? {
      position:"absolute", left:0, right:0, bottom:0, pointerEvents:"auto",
      background:"#0a1a0e", borderTop:"1px solid rgba(136,255,0,0.25)",
      borderRadius:"16px 16px 0 0",
      boxShadow:"0 -8px 40px rgba(0,0,0,0.9)",
      display:"flex", flexDirection:"column",
      maxHeight: typing ? "calc(100% - 12px)" : "62vh",
      animation: `${closing ? "emojiPickerSlideOut" : "emojiPickerSlideIn"} 0.24s cubic-bezier(0.32,0,0.67,0) both`,
    } : {
      position:"absolute", bottom:"calc(100% + 4px)", [isMe?"right":"left"]:0,
      background:"#0a1a0e", border:"1px solid rgba(136,255,0,0.25)",
      borderRadius:12, zIndex:300,
      boxShadow:"0 8px 40px rgba(0,0,0,0.9), 0 0 24px rgba(136,255,0,0.08)",
      width:300, display:"flex", flexDirection:"column",
      maxHeight:420,
    }}>
    {/* Carries the panel on down behind the keyboard and the browser's bar, which let the page show through */}
    {isMobile && <div style={{ position:"absolute", top:"100%", left:0, right:0, height:"100vh", background:"#0a1a0e" }} />}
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
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        onMouseDown={e => e.stopPropagation()}
        onTouchStart={e => e.stopPropagation()}
        autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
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
      style={{ display:"flex", flexWrap:"wrap", overflowY:"auto", padding:6, gap:0, height: isMobile ? 252 : 200, alignContent:"flex-start" }}>
      {filteredEmojis.length === 0
        ? <div style={{ color:"var(--muted)", fontSize:13, padding:12 }}>No results</div>
        : filteredEmojis.map((e, ei) => (
          <button key={`${emojiSearch.trim() ? "s" : emojiCatIdx}-${ei}`}
            onMouseDown={ev => ev.preventDefault()}
            onClick={() => act.pickEmoji(msg.id, e)}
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

  return isMobile
    ? createPortal(
        <>
          {/* Backdrop */}
          <div onClick={() => act.closeFull()}
            style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:999 }} />
          <AboveKeyboard zIndex={1000}>{pickerContent}</AboveKeyboard>
        </>,
        document.body
      )
    : pickerContent;
}
