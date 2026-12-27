import { useState } from "react";
import { AvatarPhoto } from "../../components/Avatar";
import PageTitle from "../../components/PageTitle";
import { WhenPicker, localValue } from "./WhenPicker";

const lastName = (u) => (u.lastName || u.displayName.split(" ").slice(-1)[0] || "").toLowerCase();
const brothers = (n) => `${n} brother${n === 1 ? "" : "s"}`;

// Scheduling a call, starting one now, changing one, or repeating one.
//   start: { id?, title, scheduledAt?, inviteeIds } to begin from; with an id, that call is being changed
export function CallForm({ start, currentUser, allUsers, membership, chapterUsers, busy, error, onSubmit, onStartNow, onCancel }) {
  const editing = !!start?.id;
  const [title, setTitle]       = useState(start?.title || "");
  const [when, setWhen]         = useState(start?.scheduledAt ? localValue(start.scheduledAt) : "");
  const [selected, setSelected] = useState(() => new Set(start?.inviteeIds || []));
  const [search, setSearch]     = useState("");
  const [alone, setAlone]       = useState(null); // nobody invited: what to do if that is really meant

  const people = allUsers.filter(u => u.id !== currentUser.id).sort((a, b) => lastName(a).localeCompare(lastName(b)));
  const chosen = people.filter(u => selected.has(u.id));
  const change = (fn) => { setAlone(null); setSelected(prev => { const n = new Set(prev); fn(n); return n; }); };
  const toggle = (id) => change(n => { if (!n.delete(id)) n.add(id); });

  const send = (how) => {
    if (selected.size === 0 && alone !== how) { setAlone(how); return; }
    const call = { title: title.trim(), inviteeIds: [...selected] };
    if (how === "now") onStartNow(call); else onSubmit({ ...call, scheduledAt: new Date(when).getTime() });
  };

  return (
    <div className="page call-form">
      <PageTitle text={editing ? "EDIT" : "SCHEDULE"} accent="CALL" />
      <div className="card">
        <div className="form-label">Title</div>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Weekly Check-In" />
        <div className="form-label">Date & Time</div>
        <WhenPicker value={when} onChange={setWhen} />

        <div className="form-label">Invite{chosen.length > 0 && <b> &middot; {brothers(chosen.length)}</b>}</div>
        {chosen.length > 0 && (
          <div className="call-chosen">
            {chosen.map(u => <button type="button" key={u.id} onClick={() => toggle(u.id)} aria-label={`Remove ${u.displayName}`}>{u.displayName} <i>✕</i></button>)}
          </div>
        )}
        <div className="call-quick">
          {currentUser.role === "arch_admin" && <button type="button" className="btn" onClick={() => change(n => people.forEach(u => n.add(u.id)))}>All Brothers</button>}
          {membership && chapterUsers.length > 0 && <button type="button" className="btn" onClick={() => change(n => chapterUsers.map(u => u.userId || u.id).filter(id => id !== currentUser.id).forEach(id => n.add(id)))}>{membership.chapter_name || "My Chapter"}</button>}
          {selected.size > 0 && <button type="button" className="btn clear" onClick={() => change(n => n.clear())}>Clear</button>}
        </div>
        <input className="call-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name…" />
        <div className="call-people">
          {people.filter(u => u.displayName.toLowerCase().includes(search.trim().toLowerCase())).map(u => (
            <div key={u.id} onClick={() => toggle(u.id)}>
              <span className={selected.has(u.id) ? "on" : ""} />
              <AvatarPhoto src={u.avatarUrl} alt={u.displayName} size={28} />
              {u.displayName}
            </div>
          ))}
        </div>

        {alone && <div className="call-note">Nobody is invited yet. Press again to go ahead anyway.</div>}
        {error && <div className="call-note bad">{error}</div>}
        <div className="call-send">
          <button className="btn btn-primary" onClick={() => send("later")} disabled={busy || !title.trim() || !when}>{busy === "later" ? "Saving…" : editing ? "Save Changes" : "Schedule Call"}</button>
          {!editing && <button className="btn" onClick={() => send("now")} disabled={busy || !title.trim()}>{busy === "now" ? "Starting…" : "Start Now"}</button>}
          <button className="btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
