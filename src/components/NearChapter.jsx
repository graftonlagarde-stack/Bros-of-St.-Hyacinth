import { useEffect, useState } from "react";
import { api } from "../lib/api";

// For a new user awaiting approval: which chapter is nearest? Its admin then hears of them.
export function NearChapter() {
  const [state, setState] = useState(null);   // { answered, name } or { answered, chapters }
  const [pick, setPick]   = useState("");
  const [busy, setBusy]   = useState(false), [error, setError] = useState("");
  useEffect(() => { api.getNearChapter().then(setState).catch(() => {}); }, []);
  if (!state) return null;
  if (state.answered) return <div className="near-chapter"><p>{state.name ? <>Nearest chapter: <b>{state.name}</b></> : "No chapter near you yet. The arch-admin will look at your request."}</p></div>;
  if (!state.chapters.length) return null;

  const send = async () => {
    if (!pick) { setError("Please choose one first."); return; }
    setBusy(true); setError("");
    try { setState(await api.pickNearChapter(pick === "none" ? null : Number(pick))); }
    catch (e) { setError(e.status === 400 ? e.message : "That did not go through. Please try again."); setBusy(false); }
  };
  return (
    <div className="near-chapter">
      <div className="start-title">Which chapter is nearest you?</div>
      <p>Its admin will be asked to approve your account.</p>
      <select value={pick} aria-label="Nearest chapter" onChange={e => { setPick(e.target.value); setError(""); }}>
        <option value="">Choose…</option>
        {state.chapters.map(c => <option key={c.id} value={c.id}>{c.name}{c.description ? ` (${c.description})` : ""}</option>)}
        <option value="none">None near me</option>
      </select>
      {error && <div className="sets-error">{error}</div>}
      <button className="btn btn-primary" disabled={busy} onClick={send}>{busy ? "Sending…" : "Send"}</button>
    </div>
  );
}
