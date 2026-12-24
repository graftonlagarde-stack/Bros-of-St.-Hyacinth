import { useCallback, useEffect, useState } from "react";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { api } from "../../lib/api";
import { initials } from "../../lib/format";
import { UsDateTimeInput } from "./UsDateTimeInput";
import { DailyCallScreen } from "./DailyCallScreen";

export function MeetPage({ currentUser, onCallActive }) {
  const isMobile = useIsMobile();
  const [meetings,    setMeetings]    = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [view,        setView]        = useState("list"); // "list" | "create" | "call"
  const [opacity,     setOpacity]     = useState(1);

  const switchView = useCallback((next, extraWork) => {
    setOpacity(0);
    setTimeout(() => {
      extraWork?.();
      setView(next);
      setOpacity(1);
    }, 350);
  }, []);
  const [activeMeeting, setActiveMeeting] = useState(null);
  const [callToken,   setCallToken]   = useState(null);
  const [callRoom,    setCallRoom]    = useState(null);
  const [callRoomUrl, setCallRoomUrl] = useState(null);

  // Create form state
  const [title,       setTitle]       = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [allUsers,    setAllUsers]    = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [chapterUsers,setChapterUsers]= useState([]);
  const [myMembership,setMyMembership]= useState(null);
  const [creating,    setCreating]    = useState(false);
  const [search,      setSearch]      = useState("");
  const [confirmDeclineId, setConfirmDeclineId] = useState(null);

  useEffect(() => {
    api.getMeetings().then(setMeetings).catch(() => {}).finally(() => setLoading(false));
    api.get("/api/users").then(u => setAllUsers(u || [])).catch(() => {});
    api.getMyMembership().then(m => {
      if (m?.status === "approved") {
        setMyMembership(m);
        api.getChapterCommunityUsers(m.chapter_id).then(u => setChapterUsers(u || [])).catch(() => {});
      }
    }).catch(() => {});
  }, []);

  usePolling(() => {
    if (view === "call") return;
    api.getMeetings().then(setMeetings).catch(() => {});
  }, 30000);

  const [joinError, setJoinError] = useState("");

  const joinMeeting = async (meeting) => {
    setJoinError("");
    // Request permissions at join time so the prompt is contextually expected
    try {
      const stream = await navigator.mediaDevices?.getUserMedia({ audio: true, video: true });
      stream?.getTracks().forEach(t => t.stop());
    } catch(e) {} // proceed even if denied — Daily will handle gracefully
    try {
      const data = await api.getMeetingToken(meeting.id);
      if (data.error) { setJoinError(data.error); return; }
      if (!data.token) {
        setJoinError("Daily.co is not configured yet. Add DAILY_API_KEY to Railway to enable calls.");
        return;
      }
      setCallToken(data.token); setCallRoom(data.roomName); setCallRoomUrl(data.roomUrl);
      setActiveMeeting(meeting);
      onCallActive?.(true);
      const main = document.querySelector('.main');
      if (main) { main.scrollTop = 0; main.style.setProperty('overflow', 'hidden', 'important'); }
      document.body.style.setProperty('overflow', 'hidden', 'important');
      document.documentElement.style.setProperty('overflow', 'hidden', 'important');
      switchView("call");
    } catch (err) {
      setJoinError(err.message || "Could not join call. Please try again.");
      console.warn("joinMeeting:", err);
    }
  };

  const createMeeting = async () => {
    if (!title.trim() || !scheduledAt) return;
    setCreating(true);
    try {
      let inviteeIds = [...selectedIds];
      const data = await api.createMeeting({ title: title.trim(), scheduledAt: new Date(scheduledAt).getTime(), inviteeIds });
      setMeetings(prev => [...prev, data.meeting].sort((a,b) => a.scheduledAt - b.scheduledAt));
      setTitle(""); setScheduledAt(""); setSelectedIds(new Set()); setSearch(""); setView("list");
    } catch (err) { console.warn("createMeeting:", err); }
    finally { setCreating(false); }
  };

  const cancelMeeting = async (id) => {
    await api.cancelMeeting(id).catch(() => {});
    setMeetings(prev => prev.filter(m => m.id !== id));
  };

  const rsvp = async (id, status) => {
    await api.rsvpMeeting(id, status).catch(() => {});
    setMeetings(prev => prev.map(m => m.id === id ? { ...m, myStatus: status } : m));
  };

  const now = Date.now();
  const canJoin = (m) => true; // joinable any time once scheduled
  const fmtTime = (ts) => new Date(ts).toLocaleString("en-US", { weekday:"short", month:"short", day:"numeric", hour:"numeric", minute:"2-digit" });

  if (view === "call" && activeMeeting && callToken && callRoom)
    return (
      <div style={{
        opacity, transition:"opacity 0.35s ease",
        position:"absolute", top:0, left:0,
        width:"100%", height:"100dvh",
        zoom:"calc(1 / var(--ui, 1))", // a call sizes itself to the window
        overflow:"hidden",
      }}>
        <DailyCallScreen roomName={callRoom} roomUrl={callRoomUrl} token={callToken} meeting={activeMeeting} meetingId={activeMeeting.id} currentUser={currentUser} allUsers={allUsers} onLeave={async () => {
          onCallActive?.(false);
          const main = document.querySelector('.main');
          if (main) main.style.removeProperty('overflow');
          document.body.style.removeProperty('overflow');
          document.documentElement.style.removeProperty('overflow');
          document.querySelector('.main')?.style.removeProperty('overflow');
          const mid = activeMeeting.id;
          switchView("list", () => {
            setCallToken(null); setCallRoom(null); setCallRoomUrl(null);
            setActiveMeeting(null);
          });
          try {
            const result = await api.leaveMeeting(mid);
            if (result?.deleted) {
              setMeetings(prev => prev.filter(m => m.id !== mid));
            } else {
              api.getMeetings().then(setMeetings).catch(() => {});
            }
          } catch(e) {
            api.getMeetings().then(setMeetings).catch(() => {});
          }
        }} />
      </div>
    );

  if (view === "create") return (
    <div style={{opacity,transition:"opacity 0.35s ease"}}>
    <div className="page">
      <div className="page-title">SCHEDULE <span className="accentText">CALL</span></div>
      <div className="card">
        <div className="form-label" style={{marginBottom:6}}>Title</div>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Weekly Check-In" style={{width:"100%",boxSizing:"border-box",marginBottom:16}} />
        <div className="form-label" style={{marginBottom:6}}>Date & Time</div>
        <UsDateTimeInput value={scheduledAt} onChange={setScheduledAt} />
        <div className="form-label" style={{marginBottom:8}}>Invite</div>
        {/* Quick-select buttons */}
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
          {currentUser.role === "arch_admin" && (
            <button className="btn" onClick={() => setSelectedIds(new Set(allUsers.filter(u => u.id !== currentUser.id).map(u => u.id)))}
              style={{fontSize:11,padding:"4px 12px"}}>All Brothers</button>
          )}
          {myMembership && chapterUsers.length > 0 && (
            <button className="btn" onClick={() => {
              const ids = new Set(selectedIds);
              chapterUsers.filter(u => (u.userId || u.id) !== currentUser.id).forEach(u => ids.add(u.userId || u.id));
              setSelectedIds(ids);
            }} style={{fontSize:11,padding:"4px 12px"}}>{myMembership.chapter_name || "My Chapter"}</button>
          )}
          {selectedIds.size > 0 && (
            <button className="btn" onClick={() => setSelectedIds(new Set())}
              style={{fontSize:11,padding:"4px 12px",color:"rgba(255,68,85,0.7)",borderColor:"rgba(255,68,85,0.2)"}}>Clear</button>
          )}
        </div>
        {/* Search */}
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search by name…"
          style={{width:"100%",boxSizing:"border-box",marginBottom:8,fontSize:13,padding:"6px 10px"}}
        />
        {/* User list */}
        <div style={{maxHeight:200,overflowY:"auto",border:"1px solid var(--border)",borderRadius:6,padding:8,marginBottom:16}}>
          {[...allUsers]
            .sort((a,b)=>{
              const la = (a.lastName || a.displayName.split(" ").slice(-1)[0] || "").toLowerCase();
              const lb = (b.lastName || b.displayName.split(" ").slice(-1)[0] || "").toLowerCase();
              return la < lb ? -1 : la > lb ? 1 : 0;
            })
            .filter(u => u.id !== currentUser.id)
            .filter(u => !search.trim() || u.displayName.toLowerCase().includes(search.trim().toLowerCase()))
            .map(u => (
              <div key={u.id} onClick={() => setSelectedIds(prev => { const n = new Set(prev); n.has(u.id) ? n.delete(u.id) : n.add(u.id); return n; })}
                style={{display:"flex",alignItems:"center",gap:10,padding:"8px 4px",cursor:"pointer",borderBottom:"1px solid rgba(136,255,0,0.05)"}}>
                <div style={{width:18,height:18,borderRadius:3,border:"1px solid var(--border)",background:selectedIds.has(u.id)?"var(--accent)":"transparent",flexShrink:0}} />
                <div className="avatar sm" style={{width:28,height:28,fontSize:9}}>{initials(u.displayName)}</div>
                <span style={{fontSize:14}}>{u.displayName}</span>
              </div>
            ))}
        </div>
        <div style={{display:"flex",gap:8}}>
          <button className="btn btn-primary" onClick={createMeeting} disabled={creating||!title.trim()||!scheduledAt} style={{flex:1}}>{creating?"Scheduling…":"Schedule Call"}</button>
          <button className="btn" onClick={() => setView("list")} style={{padding:"0 16px"}}>Cancel</button>
        </div>
      </div>
    </div>
    </div>
  );

  return (
    <div style={{opacity,transition:"opacity 0.35s ease"}}>
    <div className="page">
      <div className="page-title">MEET</div>
      <div className="page-sub">&ldquo;For where there are two or three gathered together in my name, there am I in the midst of them.&rdquo; &mdash; Matthew 18:20</div>
      <button className="btn btn-primary" onClick={() => setView("create")} style={{marginBottom:20,width:"100%",fontSize:13,padding:"10px 0"}}>+ Schedule a Call</button>
      {joinError && <div style={{color:"rgba(255,68,85,0.8)",fontSize:13,marginBottom:12,padding:"8px 12px",border:"1px solid rgba(255,68,85,0.2)",borderRadius:4}}>{joinError}</div>}
      {loading && <div style={{color:"var(--muted)",textAlign:"center",padding:32,fontFamily:"'Orbitron',sans-serif",letterSpacing:2,fontSize:12}}>LOADING…</div>}
      {!loading && meetings.length === 0 && <div style={{color:"var(--muted)",textAlign:"center",padding:32,fontSize:13}}>No upcoming calls scheduled.</div>}
      {meetings.filter(m => m.myStatus !== "declined" || m.createdBy === currentUser.id).map(m => {
        const isCreator = m.createdBy === currentUser.id;
        const accepted  = m.myStatus === "accepted" || isCreator;
        const joinable  = canJoin(m) && accepted;
        const started   = now >= m.scheduledAt;
        const declining = confirmDeclineId === m.id;
        return (
          <div key={m.id} className="card" style={{marginBottom:12}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
              <div>
                <div style={{fontWeight:700,fontSize:16,marginBottom:2}}>{m.title}</div>
                <div style={{fontSize:12,color:"var(--muted)"}}>{fmtTime(m.scheduledAt)}</div>
                <div style={{fontSize:12,color:"var(--muted)",marginTop:2}}>{isCreator?`You scheduled this`:`Scheduled by ${m.creatorName}`}</div>
              </div>
              {isCreator && <button onClick={() => cancelMeeting(m.id)} style={{background:"none",border:"none",color:"rgba(255,68,85,0.6)",cursor:"pointer",fontSize:18,padding:"0 4px"}}>✕</button>}
            </div>
            {m.invitees?.length > 0 && (
              <div style={{display:"flex",gap:4,flexWrap:"wrap",marginBottom:10}}>
                {m.invitees.map(inv => (
                  <div key={inv.userId} style={{padding:"2px 8px",borderRadius:999,fontSize:11,
                    background:inv.status==="accepted"?"rgba(136,255,0,0.1)":inv.status==="declined"?"rgba(255,68,85,0.08)":"var(--surface2)",
                    border:`1px solid ${inv.status==="accepted"?"rgba(136,255,0,0.3)":inv.status==="declined"?"rgba(255,68,85,0.2)":"var(--border)"}`,
                    color:inv.status==="accepted"?"var(--accent)":inv.status==="declined"?"rgba(255,68,85,0.7)":"var(--muted)"}}>
                    {inv.name.split(" ")[0]}
                  </div>
                ))}
              </div>
            )}
            <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
              {joinable && <button className="btn btn-primary" onClick={() => joinMeeting(m)} style={{fontSize:12,padding:"6px 16px"}}>{started?"Join Call":"Join Early"}</button>}
              {!isCreator && m.myStatus==="invited" && !declining && <>
                <button className="btn" onClick={() => rsvp(m.id,"accepted")} style={{fontSize:12,padding:"6px 14px",borderColor:"rgba(136,255,0,0.3)",color:"var(--accent)"}}>Accept</button>
                <button className="btn" onClick={() => setConfirmDeclineId(m.id)} style={{fontSize:12,padding:"6px 14px",color:"rgba(255,68,85,0.7)",borderColor:"rgba(255,68,85,0.2)"}}>Decline</button>
              </>}
              {declining && <>
                <span style={{fontSize:12,color:"var(--muted)"}}>Are you sure?</span>
                <button className="btn" onClick={async () => { await rsvp(m.id,"declined"); setConfirmDeclineId(null); setMeetings(prev => prev.filter(x => x.id !== m.id)); }} style={{fontSize:12,padding:"6px 14px",color:"rgba(255,68,85,0.7)",borderColor:"rgba(255,68,85,0.2)"}}>Yes, Decline</button>
                <button className="btn" onClick={() => setConfirmDeclineId(null)} style={{fontSize:12,padding:"6px 14px"}}>Cancel</button>
              </>}
              {m.myStatus==="accepted"&&!joinable&&<div style={{fontSize:12,color:"var(--accent)",padding:"6px 0"}}>✓ Accepted</div>}
            </div>
          </div>
        );
      })}
    </div>
    </div>
  );
}
