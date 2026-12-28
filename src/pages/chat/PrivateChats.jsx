import { useCallback, useEffect, useMemo, useState } from "react";
import { ask } from "../../components/Ask";
import { AvatarPhoto } from "../../components/Avatar";
import { fmtListTime } from "../../lib/format";
import { privateApi } from "./privateApi";

// ─── PRIVATE CHATS: the list, an open chat's heading, and the pages behind + and ⋯ ──────────

const sayWhy = (e) => e.status && e.status < 500 ? e.message : "That did not go through. Please try again.";

// One face for a person, two for a group
function Faces({ people }) {
  const [a, b] = people;
  if (!b) return <AvatarPhoto src={a?.avatar} alt={a?.name ?? "?"} />;
  return <div className="pm-two"><AvatarPhoto src={a.avatar} alt={a.name} /><AvatarPhoto src={b.avatar} alt={b.name} /></div>;
}

export function PrivateList({ chats, openId, onOpen, notice }) {
  return <>
    {notice && <div className="pm-hint" role="status">{notice}</div>}
    {chats === null ? <div className="pm-hint">Loading…</div>
      : chats.length === 0 ? <div className="pm-hint">No private chats yet. Start one with any brother, or make a group.</div>
      : chats.map(c => (
        <button key={c.id} className={`pm-row${c.unread ? " pm-new" : ""}${c.id === openId ? " on" : ""}`} onClick={() => onOpen(c.id)}>
          <Faces people={c.group ? c.people : c.people.slice(0, 1)} />
          <span className="pm-mid">
            <span className="pm-name">{c.name}</span>
            <span className="pm-last">{c.last && `${c.last.mine ? "You: " : c.group && c.last.by ? `${c.last.by}: ` : ""}${c.last.text}`}</span>
          </span>
          <span className="pm-end">
            <span>{fmtListTime(c.at)}</span>
            {c.unread > 0 && <span className="pm-n" aria-label={`${c.unread} unread`}>{c.unread > 99 ? "99+" : c.unread}</span>}
          </span>
        </button>
      ))}
  </>;
}

const Back = ({ onClick }) => <button className="pm-back" onClick={onClick} aria-label="Back">‹</button>;

export function PrivateHead({ chat, onBack, onMore }) {
  const rest = chat.members - 1 - chat.people.length;
  return (
    <div className="pm-top">
      {onBack && <Back onClick={onBack} />}
      <Faces people={chat.group ? chat.people : chat.people.slice(0, 1)} />
      <div className="pm-mid">
        <div className="pm-title">{chat.name}</div>
        {chat.group && <div className="pm-sub">
          {chat.waiting > 0 ? <b>{chat.waiting} waiting for your approval</b>
            : [...chat.people.map(p => p.first), ...(rest > 0 ? [`${rest} more`] : []), "you"].join(", ")}
        </div>}
      </div>
      <button className="pm-more" onClick={onMore} aria-label="Chat details">⋯</button>
    </div>
  );
}

const Tick = ({ on }) => <span className={`pm-tick${on ? " on" : ""}`}>{on ? "✓" : ""}</span>;
const Person = ({ p, sub, children }) => <>
  <AvatarPhoto src={p.avatar} alt={p.name} />
  <span className="pm-mid"><span className="pm-name">{p.name}</span>{sub && <span className="pm-last">{sub}</span>}</span>
  {children}
</>;

// Members to choose from, with a search box. `known`: the list as last loaded, shown at once
// and brought up to date by `reload`. `without`: those already there.
function People({ known, reload, chosen, onToggle, without }) {
  const [failed, setFailed] = useState(false), [find, setFind] = useState("");
  useEffect(() => { reload().catch(() => setFailed(true)); }, [reload]);
  const people = known ?? (failed ? false : null);
  const words = find.trim().toLowerCase();
  const shown = (people || []).filter(p => !without?.has(p.id) && p.name.toLowerCase().includes(words));
  return <>
    <input className="pm-in" type="search" placeholder="Search for a brother…" aria-label="Search for a brother" value={find} onChange={e => setFind(e.target.value)} autoComplete="off" />
    <div className="pm-scroll">
      {people === null ? <div className="pm-hint">Loading…</div>
        : people === false ? <div className="pm-hint">The list could not be loaded. Please go back and try again.</div>
        : shown.length === 0 ? <div className="pm-hint">Nobody found.</div>
        : shown.map(p => (
          <button key={p.id} className={`pm-row${chosen.has(p.id) ? " on" : ""}`} aria-pressed={chosen.has(p.id)} onClick={() => onToggle(p.id)}>
            <Person p={p}><Tick on={chosen.has(p.id)} /></Person>
          </button>
        ))}
    </div>
  </>;
}
const useChosen = () => {
  const [chosen, set] = useState(() => new Set());
  return [chosen, (id) => set(was => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; })];
};
// Runs one thing at a time, and says so when it fails
const useRun = () => {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (what) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await what(); } catch (e) { setError(sayWhy(e)); } finally { setBusy(false); }
  };
  return { busy, error, run, clear: () => setError("") };
};

export function NewChat({ people, onBack, onStarted }) {
  const [chosen, toggle] = useChosen(), [name, setName] = useState("");
  const { busy, error, run, clear } = useRun();
  const n = chosen.size, group = n > 1;
  const start = () => run(async () => {
    if (group && !name.trim()) throw Object.assign(new Error("Give the group a name."), { status: 400 });
    const { id } = await privateApi.start([...chosen], group ? name : undefined);
    await onStarted(id);
  });
  return (
    <div className="pm-sheet">
      <div className="pm-head"><Back onClick={onBack} /><div className="pm-title">New Chat</div></div>
      <People {...people} chosen={chosen} onToggle={id => { toggle(id); clear(); }} />
      {group && <>
        <div className="pm-lab">Group name</div>
        <input className="pm-in" value={name} maxLength={60} aria-label="Group name" autoComplete="off" placeholder="Name this group" onChange={e => { setName(e.target.value); clear(); }} />
      </>}
      {error && <div className="pm-error" role="alert">{error}</div>}
      <div className="pm-act"><button className="btn btn-primary" disabled={!n || busy} onClick={start}>
        {n === 0 ? "CHOOSE SOMEONE" : group ? `CREATE GROUP · ${n}` : "START CHAT"}
      </button></div>
    </div>
  );
}

const RULES = [
  ["canAdd", "Members can add others"], ["canRename", "Members can change the name"],
  ["canSend", "Members can send messages"], ["needApproval", "Join only with an admin’s approval"],
];

// Everything behind an open chat's ⋯.  messages: the chat's loaded messages, to report one
export function ChatInfo({ people, chat, me, messages, onBack, onChanged, onGone }) {
  const [info, setInfo] = useState(null), [failed, setFailed] = useState(false);
  const [view, setView] = useState("main"); // main, add, report, leave
  const [menuFor, setMenuFor] = useState(null), [name, setName] = useState(null), [done, setDone] = useState("");
  const [chosen, toggle] = useChosen(), [successor, setSuccessor] = useState(null);
  const { busy, error, run } = useRun();
  const { id } = chat;
  const load = useCallback(() => privateApi.details(id).then(d => { setInfo(d); setFailed(false); }), [id]);
  useEffect(() => { load().catch(() => setFailed(true)); }, [load, chat.waiting, chat.members, chat.admin]);
  const act = (what, says = "") => run(async () => {
    setDone("");
    const answer = await what();
    setMenuFor(null);
    setDone(typeof says === "function" ? says(answer) : says);
    await Promise.all([load(), onChanged()]).catch(() => {});
  });
  // Something that ends with this chat gone from the list
  const go = (what) => run(async () => { await what(); await onGone(); });

  const inside = useMemo(() => new Set(info?.members.map(m => m.id)), [info]);
  const back = () => view === "main" ? onBack() : setView("main");
  const heading = (title, sub) => (
    <div className="pm-head">
      <Back onClick={back} /><Faces people={chat.group ? chat.people : chat.people.slice(0, 1)} />
      <div className="pm-mid"><div className="pm-title">{title}</div>{sub && <div className="pm-sub">{sub}</div>}</div>
    </div>
  );
  const says = <>
    {error && <div className="pm-error" role="alert">{error}</div>}
    {done && !error && <div className="pm-hint" role="status">{done}</div>}
  </>;

  if (!info) return <div className="pm-sheet">{heading(chat.name)}<div className="pm-hint">{failed ? "This could not be loaded. Please go back and try again." : "Loading…"}</div></div>;

  if (view === "add") return (
    <div className="pm-sheet">
      {heading("Add Members", chat.name)}
      <People {...people} chosen={chosen} onToggle={toggle} without={inside} />
      {says}
      <div className="pm-act"><button className="btn btn-primary" disabled={!chosen.size || busy}
        onClick={() => act(async () => { const a = await privateApi.add(id, [...chosen]); chosen.forEach(toggle); setView("main"); return a; },
          a => a.waiting ? "Sent to the group’s admins for approval." : "")}>
        {chosen.size ? `ADD · ${chosen.size}` : "CHOOSE SOMEONE"}
      </button></div>
    </div>
  );

  if (view === "report") {
    const theirs = messages.filter(m => !m.isSystem && m.userId !== me).slice(0, 50);
    const report = async (m) => {
      if (await ask({ title: "Report Message", text: "The arch-admin will be shown this message and up to five before it. No one in the chat is told.", yes: "Report", danger: true }))
        act(async () => { await privateApi.report(id, m.id); setView("main"); }, "Reported to the arch-admin.");
    };
    return (
      <div className="pm-sheet">
        {heading("Report a Message", "Choose the message")}
        <div className="pm-scroll">
          {theirs.length === 0 ? <div className="pm-hint">There is nothing to report.</div> : theirs.map(m => (
            <button key={m.id} className="pm-row" disabled={busy} onClick={() => report(m)}>
              <span className="pm-mid"><span className="pm-name">{m.author}</span><span className="pm-last pm-full">{m.text}</span></span>
              <span className="pm-end">{fmtListTime(m.ts)}</span>
            </button>
          ))}
        </div>
        {says}
      </div>
    );
  }

  if (view === "leave") return (
    <div className="pm-sheet">
      {heading("Leave Group", "You are its only admin")}
      <div className="pm-hint">Choose who takes over as admin. If you choose nobody, one of the members is picked at random.</div>
      <div className="pm-scroll">
        {info.members.filter(m => m.id !== me).map(m => (
          <button key={m.id} className={`pm-row${successor === m.id ? " on" : ""}`} aria-pressed={successor === m.id} onClick={() => setSuccessor(s => s === m.id ? null : m.id)}>
            <Person p={m}><Tick on={successor === m.id} /></Person>
          </button>
        ))}
      </div>
      {says}
      <div className="pm-act"><button className="btn pm-red" disabled={busy} onClick={() => go(() => privateApi.leave(id, successor))}>LEAVE GROUP</button></div>
    </div>
  );

  if (!info.group) {
    const other = info.members.find(m => m.id !== me);
    const remove = async () => {
      if (await ask({ title: "Delete Chat", text: "This chat and its messages will be removed from your list. The other member keeps their copy.", yes: "Delete", danger: true })) go(() => privateApi.remove(id));
    };
    const block = async () => {
      if (info.blocked || await ask({ title: "Block Member", text: `${other.name} will no longer be able to write to you here or add you to groups, and is not told why. In groups you share, you still see each other.`, yes: "Block", danger: true }))
        act(() => privateApi.block(id, !info.blocked), info.blocked ? "Unblocked." : "Blocked.");
    };
    return (
      <div className="pm-sheet">
        {heading(chat.name, "Direct chat")}
        <div className="pm-hint">The site shows this chat to the two of you only. If either of you reports a message, the arch-admin is shown that message and up to five before it.</div>
        {says}
        <div className="pm-act pm-col">
          {other && <button className="btn" disabled={busy} onClick={block}>{info.blocked ? "UNBLOCK" : "BLOCK"}</button>}
          <button className="btn" disabled={busy} onClick={() => setView("report")}>REPORT A MESSAGE</button>
          <button className="btn pm-red" disabled={busy} onClick={remove}>DELETE CHAT</button>
        </div>
      </div>
    );
  }

  const { admin, rules, members, waiting } = info;
  const leave = async () => {
    if (admin && members.length > 1 && members.filter(m => m.admin).length === 1) { setDone(""); return setView("leave"); }
    if (await ask({ title: "Leave Group", text: members.length === 1 ? `You are the last member, so “${info.name}” will be deleted.` : `Leave “${info.name}”?`, yes: "Leave", danger: true })) go(() => privateApi.leave(id));
  };
  const removeGroup = async () => {
    if (await ask({ title: "Delete Group", text: `Delete “${info.name}” and all its messages, for every member? This cannot be undone.`, yes: "Delete", danger: true })) go(() => privateApi.remove(id));
  };
  const kick = async (m) => {
    if (await ask({ title: "Remove Member", text: `Remove ${m.name} from “${info.name}”?`, yes: "Remove", danger: true })) act(() => privateApi.kick(id, m.id));
  };
  const rename = () => act(async () => { await privateApi.change(id, { name }); setName(null); });
  return (
    <div className="pm-sheet">
      {heading(info.name, `${members.length} member${members.length === 1 ? "" : "s"}`)}
      <div className="pm-scroll">
        {waiting.length > 0 && <>
          <div className="pm-lab">Waiting for approval</div>
          {waiting.map(p => (
            <div key={p.id} className="pm-row pm-wrap"><Person p={p} sub={`Asked by ${p.by}`} />
              <div className="pm-act"><button className="btn btn-primary" disabled={busy} onClick={() => act(() => privateApi.answer(id, p.id, true))}>LET IN</button><button className="btn" disabled={busy} onClick={() => act(() => privateApi.answer(id, p.id, false))}>DECLINE</button></div>
            </div>
          ))}
        </>}
        <div className="pm-lab">Members</div>
        {members.map(m => {
          const mine = m.id === me, open = menuFor === m.id;
          return (
            <div key={m.id} className={`pm-row${open ? " on pm-wrap" : ""}`}>
              <Person p={m} sub={mine ? "You" : m.founder ? "Made this group" : ""}>
                {m.admin && <span className="pm-tag">ADMIN</span>}
                {admin && !mine && !m.founder && <button className="pm-more" aria-label={`Options for ${m.name}`} aria-expanded={open} onClick={() => setMenuFor(open ? null : m.id)}>⋯</button>}
              </Person>
              {open && <div className="pm-act">
                <button className="btn" disabled={busy} onClick={() => act(() => privateApi.setAdmin(id, m.id, !m.admin))}>{m.admin ? "DISMISS AS ADMIN" : "MAKE ADMIN"}</button>
                <button className="btn pm-red" disabled={busy} onClick={() => kick(m)}>REMOVE</button>
              </div>}
            </div>
          );
        })}
        {name !== null ? <>
          <input className="pm-in" autoFocus value={name} maxLength={60} aria-label="Group name" autoComplete="off" onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && name.trim()) rename(); }} />
          <div className="pm-act"><button className="btn btn-primary" disabled={busy || !name.trim()} onClick={rename}>SAVE</button><button className="btn" onClick={() => setName(null)}>CANCEL</button></div>
        </> : (admin || rules.canAdd || rules.canRename) && <div className="pm-act">
          {(admin || rules.canAdd) && <button className="btn btn-primary" onClick={() => { setDone(""); setView("add"); }}>+ ADD MEMBERS</button>}
          {(admin || rules.canRename) && <button className="btn" onClick={() => setName(info.name)}>RENAME</button>}
        </div>}
        {says}
        {admin && <>
          <div className="pm-lab">Group permissions</div>
          {RULES.map(([key, label]) => (
            <button key={key} className="pm-row pm-slim" role="switch" aria-checked={rules[key]} disabled={busy} onClick={() => act(() => privateApi.change(id, { [key]: !rules[key] }))}>
              <span className="pm-mid"><span className="pm-name">{label}</span></span><Tick on={rules[key]} />
            </button>
          ))}
        </>}
        <div className="pm-hint">The arch-admin can see that this group exists and who is in it, and is shown messages only when a member reports one.</div>
        <div className="pm-act"><button className="btn" onClick={() => { setDone(""); setView("report"); }}>REPORT A MESSAGE</button></div>
        <div className="pm-act pm-last-act">
          <button className="btn pm-red" disabled={busy} onClick={leave}>LEAVE</button>
          {admin && <button className="btn pm-red" disabled={busy} onClick={removeGroup}>DELETE GROUP</button>}
        </div>
      </div>
    </div>
  );
}
