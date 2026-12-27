import { useState } from "react";
import { api } from "../../lib/api";

const nameField = (value, set) => <div><div className="form-label">Chapter Name</div><input value={value} maxLength={60} placeholder="e.g. Chapter of St. Joseph" onChange={e => set(e.target.value)} /></div>;
const descField = (value, set) => <div><div className="form-label">Description (optional)</div><input value={value} maxLength={200} placeholder="Location or brief description" onChange={e => set(e.target.value)} /></div>;

// For a brother with no chapter: ask the arch-admin to start one. `proposal` is their request, if any.
export function StartChapter({ proposal, onChanged }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""), [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (what) => {
    setBusy(true); setError("");
    try { await what(); setOpen(false); await onChanged(); }
    catch (e) { setError(e.status === 400 ? e.message : "That did not go through. Please try again."); }
    finally { setBusy(false); }
  };
  const send = () => name.trim() ? run(() => api.proposeChapter({ name, description })) : setError("Give the chapter a name.");

  if (proposal?.status === "pending") return (
    <div className="start-chapter">
      <div className="start-title">Your request to start a chapter</div>
      <b>{proposal.name}</b>{proposal.description && <p>{proposal.description}</p>}
      <p>Waiting for the arch-admin&rsquo;s approval. If it is approved, you become the chapter&rsquo;s admin.</p>
      {error && <div className="sets-error">{error}</div>}
      <button className="btn" disabled={busy} onClick={() => run(() => api.cancelChapterProposal())}>Cancel Request</button>
    </div>
  );
  return (
    <div className="start-chapter">
      <div className="start-title">Start a chapter</div>
      {proposal?.status === "declined" && !open && <p>Your request to start <b>{proposal.name}</b> was not approved. You can ask again.</p>}
      {!open ? <>
        <p>No chapter near you? Ask the arch-admin to start one, with you as its admin.</p>
        <button className="btn" onClick={() => { setOpen(true); setError(""); }}>Start a Chapter</button>
      </> : <>
        {nameField(name, v => { setName(v); setError(""); })}
        {descField(description, v => { setDescription(v); setError(""); })}
        {error && <div className="sets-error">{error}</div>}
        <div className="sets-buttons"><button className="btn btn-primary" disabled={busy} onClick={send}>{busy ? "Sending…" : "Send Request"}</button><button className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
      </>}
    </div>
  );
}

// For the arch-admin: one request, whose name and description can be put right before approving
export function ProposalCard({ proposal, onChanged }) {
  const [name, setName] = useState(proposal.name), [description, setDescription] = useState(proposal.description);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const answer = async (action) => {
    setBusy(true); setError("");
    try { await api.resolveChapterProposal(proposal.userId, { action, name, description }); await onChanged(); }
    catch (e) { if (e.status === 404) return onChanged(); setError(e.status === 400 ? e.message : "That did not go through. Please try again."); setBusy(false); }
  };
  return (
    <div className="start-chapter">
      <b>{proposal.displayName}</b><p>{proposal.email}</p>
      {nameField(name, v => { setName(v); setError(""); })}
      {descField(description, v => { setDescription(v); setError(""); })}
      <p>Approving creates the chapter and makes {proposal.displayName} its admin.</p>
      {error && <div className="sets-error">{error}</div>}
      <div className="sets-buttons"><button className="btn btn-primary" disabled={busy} onClick={() => answer("approve")}>Approve</button><button className="btn danger" disabled={busy} onClick={() => answer("decline")}>Decline</button></div>
    </div>
  );
}
