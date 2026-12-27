import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { EXERCISE_GROUPS, EXERCISES, EXERCISE_MAP, isBwExercise } from "../../lib/exercises";
import { formatDuration, normDate } from "../../lib/format";
import PageTitle from "../../components/PageTitle";

// Every set a person has ever logged, by exercise, newest first, to correct or delete.
// Your own (no `person`), or that of someone whose logs you manage: { id, displayName }.
const SETS_SHOWN = 40;
const showSet = (s) => s.setType === "weighted" ? `${s.weight} lbs × ${s.reps}` : s.setType === "duration" ? formatDuration(s.durationSeconds) : `${s.reps} reps`;
const dayLabel = (date) => {
  const d = new Date(date);
  return isNaN(d) ? date : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export function SetHistory({ person, onClose }) {
  const [history, setHistory] = useState(null);
  const [failed, setFailed]   = useState(false);
  const [exercise, setExercise] = useState(null);    // the one whose sets are showing
  const [shown, setShown]     = useState(SETS_SHOWN);
  const [open, setOpen]       = useState(null);      // { id, how: "edit" | "delete" }

  const load = () => api.getWorkoutHistory(person?.id).then(h => { setHistory(h); setFailed(false); });
  useEffect(() => { load().catch(() => setFailed(true)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Opens at the top; the page behind is found where it was left
  const [was] = useState(() => document.querySelector(".main")?.scrollTop || 0); // read before that page is hidden
  useLayoutEffect(() => {
    const main = document.querySelector(".main");
    if (main) main.scrollTop = 0;
    return () => { requestAnimationFrame(() => { if (main) main.scrollTop = was; }); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The exercises in the order the Workout page has them, each with its sets
  const groups = useMemo(() => {
    const by = {};
    for (const day of history || []) {
      const at = new Date(day.date).getTime() || Number(day.created_at);
      for (const set of day.sets) (by[set.exercise] ||= []).push({ ...set, at, date: normDate(day.date) });
    }
    const place = (ex) => { const i = EXERCISES.indexOf(EXERCISE_MAP[ex]); return i < 0 ? EXERCISES.length : i; };
    return Object.entries(by).sort((a, b) => place(a[0]) - place(b[0]) || a[0].localeCompare(b[0]))
      .map(([name, sets]) => ({ name, sets: sets.sort((a, b) => b.at - a.at || a.createdAt - b.createdAt || a.id - b.id) }));
  }, [history]);

  const done = async () => { await load().catch(() => {}); setOpen(null); };
  const pickExercise = (name) => { setExercise(exercise === name ? null : name); setShown(SETS_SHOWN); setOpen(null); };

  return (
    <div className="page sets">
      <button className="btn sets-back" onClick={onClose}>‹ Back</button>
      <PageTitle text="SET" accent="HISTORY" />
      {person && <div className="sets-who"><b>{person.displayName}</b> You are changing this brother&rsquo;s log. Records and Top Charts update at once.</div>}
      <div className="card">
        {failed ? <div className="sets-none">The sets could not be loaded. Go back and try again.</div>
        : !history ? <div className="sets-none">Loading…</div>
        : groups.length === 0 ? <div className="sets-none">No sets logged yet.</div>
        : groups.map(({ name, sets }) => (
          <div key={name} className={"sets-ex" + (name === exercise ? " on" : "")}>
            <button className="sets-name" aria-expanded={name === exercise} onClick={() => pickExercise(name)}>
              <b>{name}</b><span>{sets.length} {sets.length === 1 ? "set" : "sets"}</span><i>▾</i>
            </button>
            {name === exercise && sets.slice(0, shown).map((s, i) => {
              const how = open?.id === s.id ? open.how : null;
              return (
                <div key={s.id} className={"sets-row" + (how ? " open" : "")}>
                  <div className="sets-line">
                    <span>{s.date === sets[i - 1]?.date ? "" : dayLabel(s.date)}</span><b>{showSet(s)}</b>
                    <button className="sets-edit" onClick={() => setOpen(how === "edit" ? null : { id: s.id, how: "edit" })}>EDIT</button>
                    <button className="sets-x" aria-label="Delete this set" onClick={() => setOpen(how === "delete" ? null : { id: s.id, how: "delete" })}>✕</button>
                  </div>
                  {how === "edit" && <EditSet set={s} onDone={done} onCancel={() => setOpen(null)} />}
                  {how === "delete" && <DeleteSet set={s} onDone={done} onCancel={() => setOpen(null)} />}
                </div>
              );
            })}
            {name === exercise && sets.length > shown && <button className="btn sets-more" onClick={() => setShown(shown + 100)}>Show earlier sets</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

function DeleteSet({ set, onDone, onCancel }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const remove = async () => {
    setBusy(true); setError("");
    try { await api.deleteSet(set.id); await onDone(); }
    catch (e) { if (e.status === 404) return onDone(); setError("The set could not be deleted. Please try again."); setBusy(false); }
  };
  return (
    <div className="sets-form">
      <div className="sets-ask">Delete this set? This cannot be undone.</div>
      {error && <div className="sets-error">{error}</div>}
      <div className="sets-buttons"><button className="btn danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete"}</button><button className="btn" onClick={onCancel}>Keep</button></div>
    </div>
  );
}

function EditSet({ set, onDone, onCancel }) {
  const [exercise, setExercise] = useState(set.exercise);
  const [weight, setWeight]     = useState(set.weight ?? "");
  const [reps, setReps]         = useState(set.reps ?? "");
  const [seconds, setSeconds]   = useState(set.durationSeconds ?? "");
  const [count, setCount]       = useState("1");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // An exercise the app no longer lists keeps the kind it was logged as
  const type = exercise === set.exercise ? set.setType : EXERCISE_MAP[exercise].type;
  const n = Number(count);

  const save = async () => {
    const whole = (v) => Number.isInteger(Number(v)) && Number(v) >= 1;
    if (type === "duration" ? !whole(seconds) : !whole(reps)) return setError(type === "duration" ? "Enter the seconds as a whole number." : "Enter the reps as a whole number.");
    if (type === "weighted" && !((weight !== "" || isBwExercise(exercise)) && Number(weight) >= 0)) return setError("Enter the weight.");
    if (!whole(count) || n > 50) return setError("Sets can be 1 to 50.");
    setBusy(true); setError("");
    try {
      await api.updateSet(set.id, { exercise, setType: type, weight: type === "weighted" ? Number(weight) : null, reps: type === "duration" ? null : Number(reps), durationSeconds: type === "duration" ? Number(seconds) : null, count: n });
      await onDone();
    } catch (e) { setError(e.status === 400 ? e.message : e.status === 404 ? "This set is no longer there." : "The change could not be saved. Please try again."); setBusy(false); }
  };
  const field = (label, value, set, mode = "numeric") => (
    <div><div className="form-label">{label}</div><input type="number" inputMode={mode} min="0" value={value} onChange={e => { set(e.target.value); setError(""); }} onKeyDown={e => e.key === "Enter" && save()} /></div>
  );
  return (
    <div className="sets-form">
      <div className="form-label">Exercise</div>
      <select value={exercise} onChange={e => { setExercise(e.target.value); setError(""); }}>
        {!EXERCISE_MAP[set.exercise] && <option>{set.exercise}</option>}
        {EXERCISE_GROUPS.map(g => <optgroup key={g} label={g}>{EXERCISES.filter(e => e.group === g && EXERCISE_MAP[e.name] === e).map(e => <option key={e.name}>{e.name}</option>)}</optgroup>)}
      </select>
      <div className="sets-fields">
        {type === "weighted" && field(isBwExercise(exercise) ? "Added lbs" : "Weight (lbs)", weight, setWeight, "decimal")}
        {type === "duration" ? field("Seconds", seconds, setSeconds) : field("Reps", reps, setReps)}
        {field("Sets", count, setCount)}
      </div>
      <div className="sets-hint">{n > 1 && n <= 50 && (type === "duration" ? seconds : reps) ? `Becomes ${n} sets of ${type === "duration" ? formatDuration(Number(seconds)) : `${reps} reps`} on the same day.` : "Several sets logged as one? Put the reps of one set, and how many sets there were."}</div>
      {error && <div className="sets-error">{error}</div>}
      <div className="sets-buttons"><button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button><button className="btn" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}
