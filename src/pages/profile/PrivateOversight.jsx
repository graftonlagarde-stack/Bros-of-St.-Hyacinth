import { useCallback, useEffect, useState } from "react";
import { ask } from "../../components/Ask";
import { privateApi } from "../chat/privateApi";

const label = { fontFamily: "'Orbitron',sans-serif", fontSize: 10, letterSpacing: 2, color: "var(--muted)", marginBottom: 10 };
const box = { border: "1px solid rgba(136,255,0,0.1)", borderRadius: 10, padding: "14px 16px", marginBottom: 10 };
const small = { fontSize: 10, padding: "5px 10px" };
const red = { ...small, color: "#ff4455", borderColor: "rgba(255,68,85,0.3)" };

// The arch-admin's view of private chats: which groups exist, who is in them, and what was reported
export function PrivateOversight({ cardStyle, sectionTitle }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(() => privateApi.overview().then(setData), []);
  useEffect(() => { load().catch(() => setError("This could not be loaded.")); }, [load]);
  const act = async (what) => {
    setBusy(true); setError("");
    try { await what(); await load(); } catch { setError("That did not go through. Please try again."); } finally { setBusy(false); }
  };
  const deleteGroup = async (g) => {
    if (await ask({ title: "Delete Group", text: `Delete “${g.name}” and all its messages, for every member? This cannot be undone.`, yes: "Delete", danger: true })) act(() => privateApi.deleteGroup(g.id));
  };
  const deleteReported = async (r) => {
    if (await ask({ title: "Delete Chat", text: "Delete the reported chat and all its messages, for everyone in it? This cannot be undone.", yes: "Delete", danger: true })) act(() => privateApi.closeReport(r.id, true));
  };
  if (!data && !error) return null;
  return (
    <div id="pf-reports" style={cardStyle}>
      {sectionTitle("Arch-Admin: Private Chats")}
      {error && <div style={{ color: "#ff4455", fontSize: 12, marginBottom: 8 }}>{error}</div>}
      {data?.reports.length > 0 && <div style={{ marginBottom: 24 }}>
        <div style={{ ...label, color: "#ffaa00" }}>REPORTED MESSAGES ({data.reports.length})</div>
        {data.reports.map(r => (
          <div key={r.id} style={box}>
            <div style={{ color: "var(--muted)", fontSize: 11, marginBottom: 8 }}>{r.chat} · reported by {r.by ?? "a former member"}, {new Date(r.ts).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</div>
            {r.messages.map((m, i) => (
              <div key={i} style={{ fontSize: 13, lineHeight: 1.45, marginBottom: 6, overflowWrap: "anywhere", whiteSpace: "pre-wrap", color: m.reported ? "#ffcc66" : "var(--text)" }}><b>{m.author ?? "Former member"}:</b> {m.text}</div>
            ))}
            <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
              <button className="btn btn-primary" style={small} disabled={busy} onClick={() => act(() => privateApi.closeReport(r.id, false))}>DONE</button>
              {r.exists && <button className="btn" style={red} disabled={busy} onClick={() => deleteReported(r)}>DELETE CHAT</button>}
            </div>
          </div>
        ))}
      </div>}
      {data && <>
        <div style={label}>GROUPS ({data.groups.length})</div>
        {data.groups.length === 0 && <div style={{ color: "var(--muted)", fontSize: 12 }}>No member has made a group yet.</div>}
        {data.groups.map(g => (
          <div key={g.id} style={{ ...box, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{g.name}</div>
              <div style={{ color: "var(--muted)", fontSize: 12 }}>{(g.members || []).map(m => m.admin ? `${m.name} (admin)` : m.name).join(", ")}</div>
            </div>
            <button className="btn" style={red} disabled={busy} onClick={() => deleteGroup(g)}>DELETE</button>
          </div>
        ))}
      </>}
    </div>
  );
}
