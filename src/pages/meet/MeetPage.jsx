import { useCallback, useEffect, useState } from "react";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { api } from "../../lib/api";
import { bringIntoView } from "../../lib/go";
import { CallForm } from "./CallForm";
import { DailyCallScreen } from "./DailyCallScreen";
import PageTitle from "../../components/PageTitle";

export function MeetPage({ currentUser, onCallActive, go }) {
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

  // The form
  const [form,        setForm]        = useState(null); // what the form opens with, see CallForm
  const [formError,   setFormError]   = useState("");
  const [ended,       setEnded]       = useState(null); // my call that has just ended, to schedule again
  const [allUsers,    setAllUsers]    = useState([]);
  const [chapterUsers,setChapterUsers]= useState([]);
  const [myMembership,setMyMembership]= useState(null);
  const [busy,        setBusy]        = useState(null); // "later" | "now" while the form is being sent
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

  // A pressed notification: the latest calls, and the one it is about in view
  useEffect(() => {
    if (!go || view === "call") return;
    api.getMeetings().then(setMeetings).catch(() => {});
    return go.part ? bringIntoView([`#call-${go.part}`]) : undefined;
  }, [go?.no]);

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

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const refresh  = () => api.getMeetings().then(setMeetings).catch(() => {});
  const openForm = (start) => { setForm(start); setFormError(""); setView("create"); };
  const peopleOf = (m) => (m.invitees || []).map(i => i.userId).filter(id => id !== currentUser.id);

  const submitForm = async (call) => {
    setBusy("later"); setFormError("");
    try {
      if (form?.id) await api.updateMeeting(form.id, { ...call, timeZone });
      else await api.createMeeting({ ...call, timeZone });
      await refresh();
      setEnded(null); setView("list");
    } catch (err) {
      console.warn("submitForm:", err);
      if (form?.id) setFormError("The changes could not be saved. Please try again.");
    } finally { setBusy(null); }
  };

  const startNow = async (call) => {
    setBusy("now"); setFormError("");
    try {
      const { meeting } = await api.createMeeting({ ...call, scheduledAt: Date.now(), timeZone, startNow: true });
      await refresh();
      setEnded(null); setView("list");
      await joinMeeting(meeting);
    } catch (err) {
      console.warn("startNow:", err);
      setFormError("The call could not be started. Please try again.");
    } finally { setBusy(null); }
  };

  // The same call, people and time of day, a week later (or the first such week still to come)
  const scheduleAgain = (m) => {
    const d = new Date(m.scheduledAt);
    do d.setDate(d.getDate() + 7); while (d.getTime() <= Date.now());
    openForm({ title: m.title, scheduledAt: d.getTime(), inviteeIds: peopleOf(m) });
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
              if (activeMeeting.createdBy === currentUser.id) setEnded(meetings.find(m => m.id === mid) || activeMeeting);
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
      <CallForm start={form} currentUser={currentUser} allUsers={allUsers} membership={myMembership} chapterUsers={chapterUsers}
        busy={busy} error={formError} onSubmit={submitForm} onStartNow={startNow} onCancel={() => setView("list")} />
    </div>
  );

  return (
    <div style={{opacity,transition:"opacity 0.35s ease"}}>
    <div className="page">
      <PageTitle text="MEET" />
      <div className="page-sub">&ldquo;For where there are two or three gathered together in my name, there am I in the midst of them.&rdquo; &mdash; Matthew 18:20</div>
      <button className="btn btn-primary" onClick={() => openForm(null)} style={{marginBottom:20,width:"100%",fontSize:13,padding:"10px 0"}}>+ Schedule a Call</button>
      {joinError && <div style={{color:"rgba(255,68,85,0.8)",fontSize:13,marginBottom:12,padding:"8px 12px",border:"1px solid rgba(255,68,85,0.2)",borderRadius:10}}>{joinError}</div>}
      {ended && (
        <div className="card call-ended">
          <span><b>{ended.title}</b> has ended.</span>
          <button className="btn" onClick={() => scheduleAgain(ended)}>Schedule Again</button>
          <button className="x" onClick={() => setEnded(null)} aria-label="Dismiss">✕</button>
        </div>
      )}
      {loading && <div style={{color:"var(--muted)",textAlign:"center",padding:32,fontFamily:"'Orbitron',sans-serif",letterSpacing:2,fontSize:12}}>LOADING…</div>}
      {!loading && meetings.length === 0 && <div style={{color:"var(--muted)",textAlign:"center",padding:32,fontSize:13}}>No upcoming calls scheduled.</div>}
      {meetings.filter(m => m.myStatus !== "declined" || m.createdBy === currentUser.id).map(m => {
        const isCreator = m.createdBy === currentUser.id;
        const accepted  = m.myStatus === "accepted" || isCreator;
        const joinable  = canJoin(m) && accepted;
        const started   = now >= m.scheduledAt;
        const declining = confirmDeclineId === m.id;
        return (
          <div key={m.id} id={`call-${m.id}`} className="card" style={{marginBottom:12,scrollMarginTop:70}}>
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
            <div className={isCreator ? "call-mine" : undefined} style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
              {joinable && <button className="btn btn-primary" onClick={() => joinMeeting(m)} style={{fontSize:12,padding:"6px 16px"}}>{started?"Join Call":"Join Early"}</button>}
              {isCreator && <>
                <button className="btn" onClick={() => openForm({ id: m.id, title: m.title, scheduledAt: m.scheduledAt, inviteeIds: peopleOf(m) })} style={{fontSize:12,padding:"6px 14px"}}>Edit</button>
                <button className="btn" onClick={() => scheduleAgain(m)} style={{fontSize:12,padding:"6px 14px"}}>Schedule Again</button>
              </>}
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
