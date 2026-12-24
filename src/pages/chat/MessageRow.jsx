import { memo, useRef } from "react";
import { AvatarPhoto } from "../../components/Avatar";
import { initials } from "../../lib/format";
import { FullPicker, QuickBar } from "./EmojiPickers";
import { LinkPreview, extractUrls } from "./LinkPreview";
import { VideoPlayer } from "./media";

// One chat message. It redraws only when something about this message changes:
// typing, new messages and other people's hover menus never touch it.
// `act` is a fixed set of actions from the chat page; everything else is plain data.
export const MessageRow = memo(function MessageRow({
  msg, isMe, grouped, isLastInGroup, when, username, isMobile, canDelete, realName, hover, barOpen, fullOpen, closing, tooltip, act,
}) {
  const pressTimer = useRef(null);

  if (msg.isSystem) return (
    <div style={{ textAlign:"center", margin:"12px 0", padding:"7px 18px",
      background:"rgba(255,51,68,0.08)", border:"1px solid rgba(255,51,68,0.25)",
      borderRadius:4, fontSize:11, color:"var(--muted)", letterSpacing:0.3 }}>
      {msg.text}
    </div>
  );

  const reactionEntries = Object.entries(msg.reactions).filter(([,users]) => users.length > 0);

  return (
    <div
      style={{ display:"flex", flexDirection: isMe ? "row-reverse" : "row", gap:8, alignItems:"flex-end", marginTop: grouped ? 0 : 8, position:"relative" }}
      onMouseLeave={() => act.closeBar()}>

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
        {hover && realName && (
          <div style={{ fontSize:9, color:"#ffcc00", fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5, marginBottom:2, paddingLeft: isMe ? 0 : 2, paddingRight: isMe ? 2 : 0 }}>
            {realName}
          </div>
        )}
        {!grouped && (
          <div style={{ fontSize:11, color:"var(--muted)", marginBottom:3, paddingLeft: isMe ? 0 : 2, paddingRight: isMe ? 2 : 0, fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5 }}>
            <span style={{ fontWeight:700, color: isMe ? "var(--accent)" : "var(--chrome)" }}>{msg.author}</span>
            <span style={{ marginLeft:8 }}>{when}</span>
          </div>
        )}

        <div
          className="msg-bubble"
          onMouseEnter={() => { if (canDelete && !isMobile) act.setHover(msg.id); }}
          onMouseLeave={() => { if (canDelete && !isMobile) act.setHover(null); }}
          onMouseDown={e => { if (canDelete && hover) e.stopPropagation(); }}
          onTouchStart={(e) => {
            if (!canDelete) return;
            e.preventDefault(); // suppress native text selection on long-press
            pressTimer.current = setTimeout(() => act.setHover(prev => prev === msg.id ? null : msg.id), 600);
          }}
          onTouchEnd={() => {
            if (!canDelete) return;
            clearTimeout(pressTimer.current);
          }}
          onTouchMove={() => {
            if (!canDelete) return;
            clearTimeout(pressTimer.current);
          }}
          style={{
          position: "relative",
          userSelect: canDelete ? "none" : "text",
          WebkitUserSelect: canDelete ? "none" : "text",
          background: isMe
            ? `radial-gradient(ellipse 90% 50% at 50% -10%, rgba(255,255,255,0.35) 0%, transparent 60%),
               radial-gradient(ellipse 60% 40% at 80% 90%, rgba(0,255,200,0.15) 0%, transparent 70%),
               linear-gradient(160deg, rgba(0,180,140,0.22) 0%, rgba(0,80,60,0.12) 100%)`
            : `radial-gradient(ellipse 90% 50% at 50% -10%, rgba(255,255,255,0.35) 0%, transparent 55%),
               radial-gradient(ellipse 60% 40% at 80% 90%, rgba(80,200,0,0.15) 0%, transparent 70%),
               linear-gradient(160deg, rgba(100,180,0,0.22) 0%, rgba(60,120,0,0.12) 100%)`,
          border: barOpen
            ? "1px solid rgba(136,255,0,0.75)"
            : isMe
              ? "1px solid rgba(0,255,204,0.25)"
              : "1px solid rgba(120,220,0,0.25)",
          borderTop: barOpen
            ? "1px solid rgba(136,255,0,0.75)"
            : isMe ? "1.5px solid rgba(0,255,204,0.6)" : "1.5px solid rgba(160,255,60,0.5)",
          borderLeft: isMe ? "1px solid rgba(0,255,204,0.35)" : "1px solid rgba(120,220,0,0.2)",
          borderRadius: isMe ? "18px 3px 18px 18px" : "3px 18px 18px 18px",
          padding: msg.text ? "10px 14px" : (!msg.text && (msg.media || (msg.mediaExtra||[]).length > 0)) ? "0" : "4px",
          overflow: (!msg.text && (msg.media || (msg.mediaExtra||[]).length > 0)) ? "hidden" : "visible",
          fontSize:14, lineHeight:1.5, wordBreak:"break-word",
          boxShadow: barOpen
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
                    onClick={() => act.openLightbox(m.dataUrl, "image")}
                    style={{ display:"block", cursor:"pointer", width:"100%", height:"auto", borderRadius: msg.text ? 4 : "inherit" }} />
                </div>
              )}
              {m.type?.startsWith("video/") && (
                <div onClick={() => act.openLightbox(m.dataUrl, "video")} style={{ cursor:"pointer", position:"relative", lineHeight:0, width: isMobile ? "60vw" : 220 }}>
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
                <div onClick={() => act.openLightbox(m.dataUrl, "audio")}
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
          {canDelete && (
            <div
              className="delete-overlay"
              style={{
                display: hover ? "flex" : "none",
                position:"absolute", top:6, right:6,
                alignItems:"center", gap:6,
                zIndex: 10,
              }}>
              <button
                onMouseDown={e => e.stopPropagation()}
                onTouchStart={e => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); if (window.confirm("Delete this message?")) act.deleteMessage(msg.id); }}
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
              const isOpen = tooltip === emoji;
              return (
                <div key={emoji} style={{ position:"relative" }}>
                  <div
                    onClick={() => {
                      if (isMine) {
                        // Own reaction — toggle it off
                        act.pickEmoji(msg.id, emoji);
                      } else {
                        // Others' reaction — show who reacted
                        act.setTooltip(isOpen ? null : { id: msg.id, emoji });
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
                      onClick={e => { e.stopPropagation(); act.setTooltip(null); }}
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
              if (barOpen) { act.closeBar(); return; }
              act.openBar(msg.id);
            }}
            style={{ background:"none", border:"none", cursor:"pointer", color:"var(--muted)", fontSize:12, padding:"3px 6px", opacity:0.5, marginTop:2 }}>
            😊 +
          </button>

          {barOpen && <QuickBar msg={msg} isMe={isMe} isMobile={isMobile} username={username} act={act} />}
          {fullOpen && <FullPicker msg={msg} isMe={isMe} isMobile={isMobile} username={username} closing={closing} act={act} />}
        </div>
      </div>
    </div>
  );
});
