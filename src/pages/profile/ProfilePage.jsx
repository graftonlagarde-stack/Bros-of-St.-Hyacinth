import { useEffect, useState } from "react";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { API_BASE, api } from "../../lib/api";
import { AvatarInitials, AvatarPhoto } from "../../components/Avatar";
import { AvatarUpload } from "./AvatarUpload";
import { ChatAliasSection } from "./ChatAliasSection";
import { bringIntoView } from "../../lib/go";
import { ask } from "../../components/Ask";
import { AdminSection } from "./AdminSection";
import { PrivateOversight } from "./PrivateOversight";
import { ProposalCard, StartChapter } from "./ChapterProposals";
import { SetHistory } from "../workout/SetHistory";
import PageTitle from "../../components/PageTitle";

export function ProfilePage({ user, onDeleted, onLogout, onAvatarUpdate, onAliasUpdate, onUserUpdate, go }) {
  const isMobile = useIsMobile();
  const isArchAdmin = user.role === "arch_admin";
  const isAdmin = user.role === "arch_admin" || user.role === "admin";
  const isNewUser = user.role === "new_user";
  const hasChat = !isNewUser && (user.pages ?? ["boards"]).includes("boards");
  const [logsOf, setLogsOf] = useState(null); // the brother whose sets an admin is correcting

  // A pressed notification: the section it is about, or the whole part it would be in
  useEffect(() => {
    const at = { members: ["#pf-pending", "#pf-members"], requests: ["#pf-requests", "#pf-chapter"], proposals: ["#pf-chapters"],
      reports: ["#pf-reports"], chapter: ["#pf-chapter"] }[go?.part];
    return at && bringIntoView(at);
  }, [go?.no]);

  // Account section state
  const [deleteStep, setDeleteStep] = useState(false);
  const [pw1, setPw1]   = useState("");
  const [pw2, setPw2]   = useState("");
  const [delError, setDelError] = useState("");
  const [delLoading, setDelLoading] = useState(false);

  // Chapter state
  const [membership, setMembership]   = useState(undefined); // undefined=loading, null=none
  const [chapters, setChapters]       = useState([]);
  const [requests, setRequests]       = useState([]);
  const [chapterMsg, setChapterMsg]   = useState("");
  const [joiningId, setJoiningId]     = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [proposal, setProposal]       = useState(null);  // your own request to start a chapter
  const [proposals, setProposals]     = useState([]);    // arch-admin: everyone's
  const [chapLoading, setChapLoading] = useState(false);

  // Arch-admin chapter management state
  const [newChapName, setNewChapName]   = useState("");
  const [newChapDesc, setNewChapDesc]   = useState("");
  const [createError, setCreateError]   = useState("");
  const [allUsers, setAllUsers]         = useState([]);
  const [adminPickChap, setAdminPickChap] = useState(null); // chapter id being assigned admin
  const [adminPickUser, setAdminPickUser] = useState("");
  const [editChap, setEditChap]           = useState(null); // { id, name, description }
  const [editChapError, setEditChapError] = useState("");
  const [adminsChanged, setAdminsChanged] = useState(0);   // tells the member list to load again

  const loadProposals = () => Promise.all([
    api.getMyChapterProposal().then(setProposal),
    isArchAdmin && api.getChapterProposals().then(setProposals),
  ]).catch(() => {});

  useEffect(() => {
    loadProposals();
    api.getMyMembership().then(m => setMembership(m)).catch(() => setMembership(null));
    api.getChapters().then(setChapters).catch(() => {});
    if (isArchAdmin) api.getAdminUsers().then(u => setAllUsers(u)).catch(() => {});
    // Clear chapter-membership and pending-new-user notifications on profile view
    // (the Admin/Arch-Admin panel, where pending approvals are shown, lives on this page)
    const token = api.getToken();
    if (token) {
      fetch(`${API_BASE}/api/badge/clear`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ types: ["chapter-membership", "new-member"] }),
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!membership || membership.status !== "approved") return;
    api.getChapterRequests(membership.chapter_id).then(setRequests).catch(() => {});
  }, [membership]);

  // Became, or stopped being, a chapter's admin while the page was open: show the right things
  const runsChapter = membership?.status === "approved" && membership.role === "admin";
  useEffect(() => {
    if (membership === undefined || isArchAdmin || isNewUser || runsChapter === (user.role === "admin")) return;
    api.me().then(({ user: u }) => onUserUpdate(u)).catch(() => {});
  }, [membership, runsChapter]);

  // Poll membership and pending requests every 30 seconds
  usePolling(() => {
    api.getMyMembership().then(m => setMembership(m)).catch(() => {});
    loadProposals();
    if (membership?.status === "approved") {
      api.getChapterRequests(membership.chapter_id).then(setRequests).catch(() => {});
    }
  }, 30000);

  const handleDelete = async () => {
    setDelError("");
    if (!pw1 || !pw2) { setDelError("Please enter your password twice to confirm."); return; }
    if (pw1 !== pw2)  { setDelError("Passwords do not match."); return; }
    setDelLoading(true);
    try {
      await api.deleteAccount({ password: pw1, passwordConfirm: pw2 });
      api.clearToken();
      onDeleted();
    } catch (err) { setDelError(err.message); }
    finally { setDelLoading(false); }
  };

  const handleJoin = async (chapterId) => {
    setJoiningId(chapterId);
    setChapterMsg("");
    try {
      await api.joinChapter(chapterId);
      const m = await api.getMyMembership();
      setMembership(m);
      setChapterMsg("Request submitted! Awaiting approval from the chapter admin.");
    } catch (err) { setChapterMsg(err.message); }
    finally { setJoiningId(null); }
  };

  // If it was answered in the meantime, the answer stands and is shown instead
  const handleCancelJoin = async () => {
    setCancelling(true); setChapterMsg("");
    try { await api.cancelJoin(membership.chapter_id); }
    catch (err) { if (err.status !== 404) setChapterMsg("That did not go through. Please try again."); }
    try {
      setMembership(await api.getMyMembership());
      setChapters(await api.getChapters());
    } catch {}
    finally { setCancelling(false); }
  };

  const handleLeave = async () => {
    if (!await ask({ title: "Leave Chapter", text: "Are you sure you want to leave your chapter?", yes: "Leave", danger: true })) return;
    try {
      await api.leaveChapter(membership.chapter_id);
      setMembership(null);
      const updated = await api.getChapters();
      setChapters(updated);
    } catch (err) { setChapterMsg(err.message); }
  };

  const handleResolve = async (userId, action) => {
    try {
      await api.resolveChapterRequest(membership.chapter_id, userId, action);
      setRequests(r => r.filter(x => x.userId !== userId));
      if (action === "approve") {
        const m = await api.getMyMembership();
        setMembership(m);
      }
    } catch (err) { setChapterMsg(err.message); }
  };

  const handleHandOver = async (userId, name) => {
    if (!await ask({ title: "Transfer Admin Role", yes: "Transfer", text: <>
      Are you sure you want to transfer the admin role to <b>{name}</b>? {isArchAdmin ? "You will become an ordinary member of the chapter."
        : "You will lose your admin powers and become an ordinary member. Only the new admin or the arch-admin can change this back."}</> })) return;
    setChapterMsg("");
    try {
      await api.assignChapterAdmin(membership.chapter_id, userId);
      setMembership(await api.getMyMembership());
      setRequests([]);
      setChapters(await api.getChapters());
      setAdminsChanged(n => n + 1);
      setChapterMsg(`${name} is now the chapter's admin.`);
    } catch (err) { setChapterMsg(err.message); }
  };

  const handleRemoveMember = async (userId, name) => {
    if (!await ask({ title: "Remove Member", text: <>Remove <b>{name}</b> from the chapter?</>, yes: "Remove", danger: true })) return;
    try {
      await api.removeMember(membership.chapter_id, userId);
      const m = await api.getMyMembership();
      setMembership(m);
    } catch (err) { setChapterMsg(err.message); }
  };

  const handleCreateChapter = async () => {
    setCreateError("");
    if (!newChapName.trim()) { setCreateError("Name is required."); return; }
    setChapLoading(true);
    try {
      await api.createChapter({ name: newChapName.trim(), description: newChapDesc.trim() });
      setNewChapName(""); setNewChapDesc("");
      const updated = await api.getChapters();
      setChapters(updated);
    } catch (err) { setCreateError(err.message); }
    finally { setChapLoading(false); }
  };

  const handleDeleteChapter = async (id, name) => {
    if (!await ask({ title: "Delete Chapter", text: <>Permanently delete <b>{name}</b>? All members will be removed, and its chat will be erased, photos and videos included. This cannot be undone.</>, yes: "Delete", danger: true })) return;
    try {
      await api.deactivateChapter(id);
      setAdminsChanged(n => n + 1);
      const updated = await api.getChapters();
      setChapters(updated);
    } catch (err) { setChapterMsg(err.message); }
  };

  const handleEditChapter = async () => {
    setEditChapError("");
    if (!editChap.name.trim()) { setEditChapError("Name cannot be empty."); return; }
    try {
      await api.editChapter(editChap.id, { name: editChap.name.trim(), description: editChap.description.trim() });
      const updated = await api.getChapters();
      setChapters(updated);
      setEditChap(null);
    } catch (err) { setEditChapError(err.message); }
  };

  const handleAssignAdmin = async (chapterId) => {
    if (!adminPickUser) return;
    try {
      await api.assignChapterAdmin(chapterId, Number(adminPickUser));
      setAdminPickChap(null); setAdminPickUser("");
      const updated = await api.getChapters();
      setChapters(updated);
      setChapterMsg("Chapter admin assigned.");
      setAdminsChanged(n => n + 1);
    } catch (err) { setChapterMsg(err.message); }
  };

  // ── Shared card style ────────────────────────────────────────────────────────
  const cardStyle = {
    background:"var(--gloss), linear-gradient(155deg,rgba(0,14,8,0.95),rgba(0,5,3,1))",
    boxShadow:"var(--glass-light)",
    border:"1px solid rgba(136,255,0,0.2)", borderRadius:"var(--window)", padding: isMobile ? "20px 16px" : 28,
    position:"relative", overflow:"hidden", marginBottom:16,
  };
  const sectionTitle = (text) => (
    <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:11,fontWeight:900,letterSpacing:3,
      color:"rgba(136,255,0,0.7)",textTransform:"uppercase",marginBottom:16}}>
      {text}
    </div>
  );
  const infoRow = (label, val) => (
    <div key={label} style={{display:"flex",justifyContent:"space-between",
      padding:"10px 0",borderBottom:"1px solid rgba(136,255,0,0.06)",fontSize:13}}>
      <span style={{color:"var(--muted)",fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:1,textTransform:"uppercase"}}>{label}</span>
      <span style={{color:"var(--text)",fontWeight:600}}>{val}</span>
    </div>
  );

  return (<>
    {logsOf && <SetHistory person={logsOf} onClose={() => setLogsOf(null)} />}
    <div className="page page-solo" style={{maxWidth:680, display: logsOf ? "none" : undefined}}>
      {/* Accent line */}
      <div style={{position:"fixed",top:0,left:0,right:0,height:1,zIndex:10,
        background:"linear-gradient(90deg,#88ff00,#aaffee,#88ff00)",
        backgroundSize:"300% 100%",opacity:0.4,animation:"sheen 2.5s var(--soft-steps) infinite",pointerEvents:"none"}} />

      <PageTitle text="MY PROFILE" />

      {/* ── Section 1: Account Info ── */}
      <div style={cardStyle}>
        <div style={{position:"absolute",top:0,left:0,right:0,height:1,
          background:"linear-gradient(90deg,#88ff00,#aaff44)",backgroundSize:"300% 100%",
          opacity:0.5,animation:"sheen 2.5s var(--soft-steps) infinite"}} />
        {sectionTitle("Account")}
        <div style={{display:"flex",alignItems:"center",gap:16,marginBottom:20}}>
          {user.avatarUrl
            ? <AvatarPhoto src={user.avatarUrl} alt={user.displayName} size={52} you />
            : <AvatarInitials name={user.displayName} size={52} bg="var(--accent)" color="#000" /> /* you, as in Top Charts */
          }
          <div>
            <div style={{fontWeight:700,fontSize:16,marginBottom:2}}>{user.displayName}</div>
            <div style={{color:"var(--muted)",fontSize:12}}>{user.email}</div>
          </div>
        </div>
        <AvatarUpload user={user} onUpdate={onAvatarUpdate} />

        {/* Chat Alias Section — hidden for pending accounts; it only affects
            the global chat, which they can't access until approved */}
        {hasChat && <ChatAliasSection user={user} onUpdate={onAliasUpdate || (() => {})} />}
        {[
          ["First Name",   user.firstName],
          ["Last Name",    user.lastName],
          ["Email",        user.email],
          ["Role",         isArchAdmin ? "Arch-Admin" : user.role === "admin" ? "Admin" : user.role === "new_user" ? "New Member (Pending Approval)" : "Member"],
          ["Member Since", new Date().toLocaleDateString("en-US",{month:"long",year:"numeric"})],
        ].map(([l,v]) => infoRow(l,v))}
        <div style={{display:"flex",gap:8,marginTop:20,flexWrap:"wrap"}}>
          <button className="btn" style={{flex:1,justifyContent:"center",padding:"10px 20px",
            color:"var(--muted)",borderColor:"rgba(136,255,0,0.15)",fontSize:11,letterSpacing:2}}
            onClick={onLogout}>LOG OUT</button>
          {!deleteStep ? (
            <button className="btn" style={{flex:1,justifyContent:"center",padding:"10px 20px",
              color:"#ff4455",borderColor:"rgba(255,68,85,0.3)",fontSize:11,letterSpacing:2}}
              onClick={() => setDeleteStep(true)}>DELETE ACCOUNT</button>
          ) : (
            <div style={{width:"100%",background:"rgba(255,68,85,0.06)",border:"1px solid rgba(255,68,85,0.25)",
              borderRadius:10,padding:18,marginTop:8}}>
              <div style={{color:"#ff4455",fontSize:12,fontWeight:700,marginBottom:12,
                fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>⚠ CONFIRM ACCOUNT DELETION</div>
              <div style={{color:"var(--muted)",fontSize:12,marginBottom:14}}>
                This is permanent and cannot be undone. Enter your password twice to confirm.
              </div>
              <div style={{marginBottom:10}}>
                <div className="form-label" style={{marginBottom:5}}>Password</div>
                <input type="password" value={pw1} onChange={e=>setPw1(e.target.value)} style={{width:"100%",boxSizing:"border-box"}} />
              </div>
              <div style={{marginBottom:14}}>
                <div className="form-label" style={{marginBottom:5}}>Confirm Password</div>
                <input type="password" value={pw2} onChange={e=>setPw2(e.target.value)}
                  onKeyDown={e=>e.key==="Enter"&&handleDelete()} style={{width:"100%",boxSizing:"border-box"}} />
              </div>
              {delError && <div style={{color:"#ff4455",fontSize:12,marginBottom:12,fontWeight:600}}>{delError}</div>}
              <div style={{display:"flex",gap:8}}>
                <button className="btn btn-ghost" style={{flex:1,justifyContent:"center",fontSize:10}}
                  onClick={()=>{setDeleteStep(false);setPw1("");setPw2("");setDelError("");}}>CANCEL</button>
                <button className="btn" disabled={delLoading}
                  style={{flex:1,justifyContent:"center",fontSize:10,color:"#ff4455",borderColor:"rgba(255,68,85,0.4)"}}
                  onClick={handleDelete}>{delLoading?"DELETING…":"CONFIRM DELETE"}</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Section 2: Chapter ── */}
      <div id="pf-chapter" style={cardStyle}>
        <div style={{position:"absolute",top:0,left:0,right:0,height:1,
          background:"linear-gradient(90deg,#00ffcc,#88ff00)",backgroundSize:"300% 100%",
          opacity:0.4,animation:"sheen 3s var(--soft-steps) infinite"}} />
        {sectionTitle("Chapter")}
        {chapterMsg && (
          <div style={{background:"rgba(136,255,0,0.07)",border:"1px solid rgba(136,255,0,0.2)",
            borderRadius:8,padding:"10px 14px",fontSize:13,marginBottom:14,color:"#88ff00"}}>
            {chapterMsg}
          </div>
        )}

        {membership === undefined ? (
          <div style={{color:"var(--muted)",fontSize:13}}>Loading…</div>
        ) : isNewUser ? (
          <div style={{color:"var(--muted)",fontSize:13}}>
            Your account is awaiting admin approval. You'll be able to request a chapter once you're approved.
          </div>
        ) : proposal?.status === "pending" && membership?.status !== "approved" ? (
          <StartChapter proposal={proposal} onChanged={loadProposals} />
        ) : membership === null ? (
          /* No membership — show chapter directory */
          <div>
            <div style={{color:"var(--muted)",fontSize:13,marginBottom:16}}>
              You are not currently a member of any chapter. Request to join one below.
            </div>
            {chapters.length === 0 ? (
              <div style={{color:"var(--muted)",fontSize:13}}>No chapters have been created yet.</div>
            ) : chapters.map(c => (
              <div key={c.id} style={{border:"1px solid rgba(136,255,0,0.1)",borderRadius:10,
                padding:"14px 16px",marginBottom:10,display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8}}>
                <div>
                  <div style={{fontWeight:700,fontSize:14,marginBottom:2}}>{c.name}</div>
                  {c.description && <div style={{color:"var(--muted)",fontSize:12,marginBottom:4}}>{c.description}</div>}
                  <div style={{color:"var(--muted)",fontSize:11}}>
                    {c.member_count} member{c.member_count !== 1 ? "s" : ""}
                    {c.admin_name ? ` · Admin: ${c.admin_name}` : " · No admin assigned"}
                  </div>
                </div>
                <button className="btn btn-primary" style={{fontSize:11,padding:"7px 14px",letterSpacing:1}}
                  disabled={joiningId === c.id}
                  onClick={() => handleJoin(c.id)}>
                  {joiningId === c.id ? "REQUESTING…" : "REQUEST TO JOIN"}
                </button>
              </div>
            ))}
            {!isArchAdmin && hasChat && <StartChapter proposal={proposal} onChanged={loadProposals} />}
          </div>
        ) : membership.status === "pending" ? (
          /* Pending */
          <div>
            {infoRow("Chapter", membership.chapter_name)}
            {infoRow("Status", "Pending approval")}
            <div style={{color:"var(--muted)",fontSize:12,marginTop:12}}>
              Your request is awaiting approval from the chapter admin.
            </div>
            <button className="btn" style={{marginTop:16,fontSize:11,padding:"8px 16px"}}
              disabled={cancelling} onClick={handleCancelJoin}>CANCEL REQUEST</button>
          </div>
        ) : membership.status === "rejected" ? (
          /* Rejected */
          <div>
            {infoRow("Status", "Request not approved")}
            <div style={{color:"var(--muted)",fontSize:12,marginTop:8,marginBottom:16}}>
              Your previous request was not approved. You may request to join another chapter.
            </div>
            {chapters.map(c => (
              <div key={c.id} style={{border:"1px solid rgba(136,255,0,0.1)",borderRadius:10,
                padding:"14px 16px",marginBottom:10,display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                <div>
                  <div style={{fontWeight:700,fontSize:14}}>{c.name}</div>
                  <div style={{color:"var(--muted)",fontSize:11}}>{c.member_count} members</div>
                </div>
                <button className="btn btn-primary" style={{fontSize:11,padding:"7px 14px"}}
                  disabled={joiningId===c.id} onClick={()=>handleJoin(c.id)}>
                  {joiningId===c.id?"REQUESTING…":"REQUEST TO JOIN"}
                </button>
              </div>
            ))}
            {!isArchAdmin && hasChat && <StartChapter proposal={proposal} onChanged={loadProposals} />}
          </div>
        ) : (
          /* Approved member */
          <div>
            {infoRow("Chapter", membership.chapter_name)}
            {infoRow("Your Role", membership.role === "admin" ? "Chapter Admin" : "Member")}
            {membership.description && infoRow("Description", membership.description)}

            {/* Member roster */}
            <div style={{marginTop:16,marginBottom:8,fontFamily:"'Orbitron',sans-serif",
              fontSize:10,letterSpacing:2,color:"var(--muted)"}}>MEMBERS</div>
            {(membership.members||[]).map(m => (
              <div key={m.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                padding:"8px 0",borderBottom:"1px solid rgba(136,255,0,0.05)"}}>
                <div>
                  <span style={{fontSize:13,fontWeight:600}}>{m.displayName}</span>
                  {m.role==="admin" && <span style={{fontSize:10,color:"#88ff00",marginLeft:8,
                    fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>ADMIN</span>}
                  {m.semi && <span style={{fontSize:10,color:"#cc9955",marginLeft:8,
                    fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>SEMI</span>}
                </div>
                {/* Chapter admin can correct members' sets, and remove non-admin members */}
                <div style={{display:"flex",gap:6,flexWrap:"wrap",justifyContent:"flex-end"}}>
                {membership.role==="admin" && m.id!==user.id && (
                  <button className="btn" style={{fontSize:10,padding:"3px 8px"}} onClick={()=>setLogsOf(m)}>SETS</button>
                )}
                {membership.role==="admin" && m.mayLead && (
                  <button className="btn" style={{fontSize:10,padding:"3px 8px"}} onClick={()=>handleHandOver(m.id, m.displayName)}>MAKE ADMIN</button>
                )}
                {membership.role==="admin" && m.role!=="admin" && m.id!==user.id && (
                  <button className="btn" style={{fontSize:10,padding:"3px 8px",color:"#ff4455",
                    borderColor:"rgba(255,68,85,0.3)"}}
                    onClick={()=>handleRemoveMember(m.id, m.displayName)}>REMOVE</button>
                )}
                </div>
              </div>
            ))}

            {/* Pending requests — chapter admin only */}
            {membership.role==="admin" && requests.length > 0 && (
              <div id="pf-requests" style={{marginTop:20,scrollMarginTop:70}}>
                <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,
                  color:"var(--muted)",marginBottom:10}}>PENDING REQUESTS</div>
                {requests.map(r => (
                  <div key={r.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                    padding:"10px 0",borderBottom:"1px solid rgba(136,255,0,0.05)",gap:8,flexWrap:"wrap"}}>
                    <div>
                      <div style={{fontSize:13,fontWeight:600}}>{r.displayName}</div>
                      <div style={{color:"var(--muted)",fontSize:11}}>{r.email}</div>
                    </div>
                    <div style={{display:"flex",gap:6}}>
                      <button className="btn btn-primary" style={{fontSize:10,padding:"4px 10px"}}
                        onClick={()=>handleResolve(r.userId,"approve")}>APPROVE</button>
                      <button className="btn" style={{fontSize:10,padding:"4px 10px",color:"#ff4455",
                        borderColor:"rgba(255,68,85,0.3)"}}
                        onClick={()=>handleResolve(r.userId,"reject")}>REJECT</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Leave chapter — non-admin only */}
            {membership.role !== "admin" && (
              <button className="btn" style={{marginTop:20,fontSize:11,padding:"8px 16px",
                color:"var(--muted)",borderColor:"rgba(136,255,0,0.15)"}}
                onClick={handleLeave}>LEAVE CHAPTER</button>
            )}
          </div>
        )}
      </div>

      {/* ── Section 4: Arch-Admin Chapter Management ── */}
      {isArchAdmin && (
        <div id="pf-chapters" style={cardStyle}>
          <div style={{position:"absolute",top:0,left:0,right:0,height:1,
            background:"linear-gradient(90deg,#ffaa00,#ff6600)",backgroundSize:"300% 100%",
            opacity:0.5,animation:"sheen 2s var(--soft-steps) infinite"}} />
          {sectionTitle("Arch-Admin: Chapter Management")}

          {/* Brothers asking to start a chapter */}
          {proposals.length > 0 && (
            <div style={{marginBottom:24}}>
              <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,
                color:"#ffaa00",marginBottom:10}}>REQUESTS TO START A CHAPTER ({proposals.length})</div>
              {proposals.map(p => <ProposalCard key={`${p.userId}-${p.requestedAt}`} proposal={p}
                onChanged={() => Promise.all([loadProposals(), api.getChapters().then(setChapters)]).catch(() => {})} />)}
            </div>
          )}

          {/* Create chapter */}
          <div style={{marginBottom:20}}>
            <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,
              color:"var(--muted)",marginBottom:10}}>CREATE NEW CHAPTER</div>
            <div style={{marginBottom:8}}>
              <div className="form-label" style={{marginBottom:4}}>Chapter Name</div>
              <input value={newChapName} onChange={e=>setNewChapName(e.target.value)}
                placeholder="e.g. Chapter of St. Joseph"
                style={{width:"100%",boxSizing:"border-box"}} />
            </div>
            <div style={{marginBottom:10}}>
              <div className="form-label" style={{marginBottom:4}}>Description (optional)</div>
              <input value={newChapDesc} onChange={e=>setNewChapDesc(e.target.value)}
                placeholder="Location or brief description"
                style={{width:"100%",boxSizing:"border-box"}} />
            </div>
            {createError && <div style={{color:"#ff4455",fontSize:12,marginBottom:8}}>{createError}</div>}
            <button className="btn btn-primary" style={{fontSize:11,padding:"8px 16px"}}
              disabled={chapLoading} onClick={handleCreateChapter}>
              {chapLoading ? "CREATING…" : "CREATE CHAPTER"}
            </button>
          </div>

          {/* Existing chapters */}
          {chapters.length > 0 && (
            <div>
              <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,
                color:"var(--muted)",marginBottom:10}}>ALL CHAPTERS</div>
              {chapters.map(c => (
                <div key={c.id} style={{border:"1px solid rgba(136,255,0,0.1)",borderRadius:10,
                  padding:"14px 16px",marginBottom:10}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8,flexWrap:"wrap"}}>
                    <div>
                      <div style={{fontWeight:700,fontSize:14,marginBottom:2}}>{c.name}</div>
                      {c.description && <div style={{color:"var(--muted)",fontSize:12,marginBottom:4}}>{c.description}</div>}
                      <div style={{color:"var(--muted)",fontSize:11}}>
                        {c.member_count} member{c.member_count!==1?"s":""}
                        {c.admin_name ? ` · Admin: ${c.admin_name}` : " · No admin assigned"}
                      </div>
                    </div>
                    <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                      <button className="btn btn-primary" style={{fontSize:10,padding:"5px 10px"}}
                        onClick={()=>{setEditChap(editChap?.id===c.id?null:{id:c.id,name:c.name,description:c.description||""});setEditChapError("");}}>
                        EDIT
                      </button>
                      <button className="btn btn-primary" style={{fontSize:10,padding:"5px 10px"}}
                        onClick={()=>{ setAdminPickChap(adminPickChap===c.id?null:c.id); api.getAdminUsers().then(setAllUsers).catch(() => {}); }}>
                        ASSIGN ADMIN
                      </button>
                      <button className="btn" style={{fontSize:10,padding:"5px 10px",color:"#ff4455",
                        borderColor:"rgba(255,68,85,0.3)"}}
                        onClick={()=>handleDeleteChapter(c.id,c.name)}>
                        DELETE
                      </button>
                    </div>
                  </div>
                  {/* Edit form */}
                  {editChap?.id===c.id && (
                    <div style={{marginTop:12,borderTop:"1px solid rgba(136,255,0,0.08)",paddingTop:12}}>
                      <div style={{marginBottom:8}}>
                        <div className="form-label" style={{marginBottom:4}}>Name</div>
                        <input value={editChap.name} onChange={e=>setEditChap(v=>({...v,name:e.target.value}))}
                          style={{width:"100%",boxSizing:"border-box"}} />
                      </div>
                      <div style={{marginBottom:10}}>
                        <div className="form-label" style={{marginBottom:4}}>Description</div>
                        <input value={editChap.description} onChange={e=>setEditChap(v=>({...v,description:e.target.value}))}
                          style={{width:"100%",boxSizing:"border-box"}} />
                      </div>
                      {editChapError && <div style={{color:"#ff4455",fontSize:12,marginBottom:8}}>{editChapError}</div>}
                      <div style={{display:"flex",gap:8}}>
                        <button className="btn btn-primary" style={{fontSize:11,padding:"7px 14px"}}
                          onClick={handleEditChapter}>SAVE</button>
                        <button className="btn btn-ghost" style={{fontSize:11,padding:"7px 14px"}}
                          onClick={()=>setEditChap(null)}>CANCEL</button>
                      </div>
                    </div>
                  )}
                  {/* Assign admin form */}
                  {adminPickChap===c.id && (
                    <div style={{marginTop:12,display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
                      <select value={adminPickUser} onChange={e=>setAdminPickUser(e.target.value)}
                        style={{flex:1,padding:"8px 10px",background:"var(--surface)",border:"1px solid var(--border)",
                          color:"var(--text)",borderRadius:8,fontSize:13}}>
                        <option value="">Select a user…</option>
                        {allUsers.filter(u => !u.semi && u.role !== "new_user").sort((a,b)=>{
                          const la=(a.lastName||a.displayName||"").toLowerCase();
                          const lb=(b.lastName||b.displayName||"").toLowerCase();
                          return la<lb?-1:la>lb?1:0;
                        }).map(u => (
                          <option key={u.id} value={u.id}>{u.displayName} ({u.email})</option>
                        ))}
                      </select>
                      <button className="btn btn-primary" style={{fontSize:11,padding:"8px 14px"}}
                        disabled={!adminPickUser} onClick={()=>handleAssignAdmin(c.id)}>
                        CONFIRM
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isArchAdmin && <PrivateOversight cardStyle={cardStyle} sectionTitle={sectionTitle} />}

      {/* ── Section 5: Admin Panel (admin and arch-admin only) ── */}
      {isAdmin && (
        <AdminSection key={adminsChanged} chapterName={!isArchAdmin && membership?.status === "approved" && membership.role === "admin" ? membership.chapter_name : null} onLogs={setLogsOf} currentUser={user} cardStyle={cardStyle} sectionTitle={sectionTitle} />
      )}

    </div>
  </>);
}
