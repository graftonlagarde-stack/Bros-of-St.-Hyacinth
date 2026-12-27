import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../../lib/api";
import { AvatarInitials } from "../../components/Avatar";

// ─── ADMIN SECTION ────────────────────────────────────────────────────────────
export function AdminSection({ currentUser, cardStyle, sectionTitle, onLogs }) {
  const [users, setUsers]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [confirm, setConfirm] = useState(null); // { userId, name, busy, error }
  const isArchAdmin = currentUser.role === "arch_admin";

  const load = () => {
    setLoading(true);
    api.getAdminUsers()
      .then(data => setUsers(data))
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (userId) => {
    setConfirm(c => c && { ...c, busy: true, error: "" });
    try {
      await api.adminDeleteUser(userId);
      setUsers(prev => prev.filter(u => u.id !== userId));
      setConfirm(null);
    } catch (err) { setConfirm(c => c && { ...c, busy: false, error: err.message }); }
  };

  const handleSetRole = async (userId, role) => {
    try {
      const { user: updated } = await api.adminSetRole(userId, role);
      setUsers(prev => prev.map(u => u.id === updated.id ? updated : u));
    } catch (err) { setError(err.message); }
  };

  const handleApprove = async (userId, semi) => {
    setError("");
    try {
      const { user: updated } = await api.adminApproveUser(userId, semi);
      setUsers(prev => prev.map(u => u.id === updated.id ? updated : u));
    } catch (err) { setError(err.message); }
  };

  const roleBadge = (role, semi) => {
    if (semi)                  return { label: "SEMI",       color: "#cc9955" };
    if (role === "arch_admin") return { label: "ARCH-ADMIN", color: "#ffcc00" };
    if (role === "admin")      return { label: "ADMIN",      color: "#88ff00" };
    if (role === "new_user")   return { label: "NEW USER",   color: "#ff8800" };
    return                            { label: "MEMBER",     color: "#556655" };
  };

  const canDelete = (u) => {
    if (u.id === currentUser.id) return false;
    if (u.role === "arch_admin") return false;
    if (currentUser.role === "admin" && u.role === "admin") return false;
    return true;
  };

  const sortByLastName = (a, b) => {
    const la = (a.lastName || a.displayName || "").toLowerCase();
    const lb = (b.lastName || b.displayName || "").toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : 0;
  };

  // One user row — shared by the main list and the pending-approval box below it.
  // The name block has a floor width instead of shrinking to 0, so on narrow
  // screens the controls wrap onto their own line instead of overlapping the name.
  const renderUserRow = (u) => {
    const badge = roleBadge(u.role, u.semi);
    const isMe = u.id === currentUser.id;
    return (
      <div key={u.id} style={{
        display:"flex", alignItems:"center", gap:12, padding:"12px 0",
        borderBottom:"1px solid rgba(136,255,0,0.05)",
        background: isMe ? "rgba(136,255,0,0.03)" : "transparent",
        flexWrap:"wrap",
      }}>
        {/* The same glass as everywhere else; here the colour tells the role */}
        <AvatarInitials name={u.displayName} color={badge.color}
          bg={u.role === "arch_admin" ? "linear-gradient(135deg,#332200,#664400)"
            : u.role === "admin"      ? "linear-gradient(135deg,#003322,#006644)"
            : "linear-gradient(135deg,#001a10,#002e1a)"} />
        <div style={{flex:"1 1 160px", minWidth:160}}>
          <div style={{display:"flex", alignItems:"center", gap:8}}>
            <span style={{fontWeight:700, fontSize:13}}>{u.displayName}</span>
            {isMe && <span style={{fontSize:9,color:"var(--muted)",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>YOU</span>}
          </div>
          <div style={{color:"var(--muted)",fontSize:11,marginTop:1}}>{u.email}</div>
        </div>
        <div style={{display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", flexShrink:0, maxWidth:"100%"}}>
          <div style={{fontSize:9,fontWeight:700,letterSpacing:1.5,padding:"3px 8px",whiteSpace:"nowrap",
            border:`1px solid ${badge.color}44`,borderRadius:6,
            color:badge.color,fontFamily:"'Orbitron',sans-serif"}}>{badge.label}</div>
          {u.role === "new_user" && (
            <button onClick={() => handleApprove(u.id)}
              style={{fontSize:9,padding:"3px 8px",cursor:"pointer",borderRadius:6,whiteSpace:"nowrap",
                background:"rgba(255,136,0,0.1)",border:"1px solid rgba(255,136,0,0.4)",
                color:"#ff8800",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
              APPROVE
            </button>
          )}
          {u.role === "new_user" && (
            <button onClick={() => handleApprove(u.id, true)}
              style={{fontSize:9,padding:"3px 8px",cursor:"pointer",borderRadius:6,whiteSpace:"nowrap",
                background:"rgba(204,153,85,0.06)",border:"1px solid rgba(204,153,85,0.35)",
                color:"#cc9955",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
              SEMI-APPROVE
            </button>
          )}
          {u.semi && (
            <button onClick={() => handleApprove(u.id)}
              style={{fontSize:9,padding:"3px 8px",cursor:"pointer",borderRadius:6,whiteSpace:"nowrap",
                background:"rgba(255,136,0,0.1)",border:"1px solid rgba(255,136,0,0.4)",
                color:"#ff8800",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
              MAKE FULL
            </button>
          )}
          {isArchAdmin && u.role !== "arch_admin" && u.role !== "new_user" && !u.semi && !isMe && (
            <button onClick={() => handleSetRole(u.id, u.role === "admin" ? "user" : "admin")}
              style={{fontSize:9,padding:"3px 8px",cursor:"pointer",borderRadius:6,whiteSpace:"nowrap",
                background:"rgba(136,255,0,0.06)",border:"1px solid rgba(136,255,0,0.2)",
                color:"var(--accent)",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
              {u.role === "admin" ? "DEMOTE" : "MAKE ADMIN"}
            </button>
          )}
          {isArchAdmin && !isMe && (
            <button onClick={() => onLogs(u)}
              style={{fontSize:9,padding:"3px 8px",cursor:"pointer",borderRadius:6,whiteSpace:"nowrap",
                background:"rgba(136,255,0,0.06)",border:"1px solid rgba(136,255,0,0.2)",
                color:"var(--accent)",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
              SETS
            </button>
          )}
          {canDelete(u) && (
            <button onClick={() => setConfirm({ userId: u.id, name: u.displayName })}
              style={{fontSize:9,padding:"3px 8px",cursor:"pointer",borderRadius:6,whiteSpace:"nowrap",
                background:"rgba(255,68,85,0.06)",border:"1px solid rgba(255,68,85,0.25)",
                color:"#ff4455",fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
              DELETE
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={{...cardStyle, borderColor:"rgba(255,204,0,0.2)"}}>
      <div style={{position:"absolute",top:0,left:0,right:0,height:1,
        background:"linear-gradient(90deg,#ffcc00,#88ff00,#ffcc00)",backgroundSize:"300% 100%",
        opacity:0.7,animation:"sheen 2.5s var(--soft-steps) infinite"}} />
      {sectionTitle(isArchAdmin ? "Arch-Admin Panel" : "Admin Panel")}
      {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:12,fontWeight:600}}>{error}</div>}
      <div style={{color:"var(--muted)",fontSize:11,marginBottom:14,fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
        {users.length} {users.length === 1 ? "MEMBER" : "MEMBERS"}
        {users.some(u => u.role === "new_user") && (
          <span style={{color:"#ff8800"}}> · {users.filter(u => u.role === "new_user").length} PENDING APPROVAL</span>
        )}
      </div>
      {loading ? (
        <div style={{color:"var(--muted)",fontSize:12,textAlign:"center",padding:20,
          fontFamily:"'Orbitron',sans-serif",letterSpacing:2}}>LOADING…</div>
      ) : (
        <>
          {users.filter(u => u.role !== "new_user").sort(sortByLastName).map(renderUserRow)}
          {(() => {
            const pending = users.filter(u => u.role === "new_user").sort(sortByLastName);
            if (pending.length === 0) return null;
            return (
              <div style={{marginTop:20, padding:"14px 16px",
                border:"1px solid rgba(255,136,0,0.3)", borderRadius:10,
                background:"rgba(255,136,0,0.04)"}}>
                <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:2,
                  color:"#ff8800",fontWeight:700,marginBottom:8}}>
                  PENDING APPROVAL ({pending.length})
                </div>
                <div style={{color:"var(--muted)",fontSize:11,lineHeight:1.5}}>
                  Semi-Approve gives everything except Chat and the Rule, without saying so.
                </div>
                {pending.map(renderUserRow)}
              </div>
            );
          })()}
        </>
      )}
      {/* Put straight onto the page body: on phones the page slides aside for the menu, which
          would otherwise hold this box at the top of the page instead of on the screen */}
      {confirm && createPortal(
        <div style={{
          position:"fixed",inset:0,zIndex:1002,
          background:"rgba(0,0,0,0.6)",backdropFilter:"blur(2px)",
          display:"flex",alignItems:"center",justifyContent:"center",
        }} onClick={() => setConfirm(null)}>
          <div style={{width:340,maxWidth:"calc(100vw - 32px)",boxSizing:"border-box",zoom:"var(--ui, 1)",background:"linear-gradient(155deg,rgba(0,14,8,0.99),rgba(0,5,3,1))",
            border:"1px solid rgba(255,68,85,0.3)",borderRadius:"var(--window)",padding:28}}
            onClick={e => e.stopPropagation()}>
            <div style={{color:"#ff4455",fontSize:12,fontWeight:700,marginBottom:10,
              fontFamily:"'Orbitron',sans-serif",letterSpacing:1,textTransform:"uppercase"}}>
              ⚠ Confirm Deletion
            </div>
            <div style={{color:"var(--text)",fontSize:13,marginBottom:20}}>
              Delete <strong>{confirm.name}</strong>? This will permanently remove their account, all lift logs, and all chat messages.
            </div>
            {confirm.error && <div style={{color:"#ff4455",fontSize:12,marginBottom:14,fontWeight:600}}>{confirm.error}</div>}
            <div style={{display:"flex",gap:8}}>
              <button className="btn btn-ghost" style={{flex:1,justifyContent:"center",fontSize:10}}
                onClick={() => setConfirm(null)}>CANCEL</button>
              <button className="btn" disabled={confirm.busy} style={{flex:1,justifyContent:"center",fontSize:10,
                color:"#ff4455",borderColor:"rgba(255,68,85,0.4)"}}
                onClick={() => handleDelete(confirm.userId)}>{confirm.busy ? "DELETING…" : "CONFIRM DELETE"}</button>
            </div>
          </div>
        </div>, document.body
      )}
    </div>
  );
}
