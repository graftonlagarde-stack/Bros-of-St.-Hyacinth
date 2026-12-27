import { useState } from "react";
import { UsDateTimeInput } from "./UsDateTimeInput";

// When a call takes place: a day from a row of buttons, then one list of times.
// "Other date" opens the full month / day / year picker.
// Takes and gives the same "YYYY-MM-DDTHH:mm" local-time string, or "" until both are chosen.
const DAYS = 6;
const pad = (n) => String(n).padStart(2, "0");
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localValue = (ts) => { const d = new Date(ts); return `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

const nextDays = () => Array.from({ length: DAYS }, (_, i) => {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
  return { day: dayOf(d), label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : `${d.toLocaleDateString("en-US", { weekday: "short" })} ${d.getDate()}` };
});
const clockTime = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`; };

export function WhenPicker({ value, onChange }) {
  const days = nextDays();
  const [day, setDay]   = useState(value.split("T")[0]);
  const [time, setTime] = useState(value.split("T")[1] || "");
  const [other, setOther] = useState(!!value && !days.some(d => d.day === value.split("T")[0]));

  // Every quarter of an hour; for today, only those still to come
  const now = localValue(Date.now()).split("T")[1];
  const times = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad(i % 4 * 15)}`)
    .filter(t => day !== days[0].day || t > now);
  if (time && !times.includes(time)) { times.push(time); times.sort(); } // a time set to the exact minute

  const pickDay = (d) => {
    const t = d === days[0].day && time && time <= now ? "" : time;
    setOther(false); setDay(d); setTime(t); onChange(t ? `${d}T${t}` : "");
  };

  return (
    <div className="when">
      <div className="tab-row">
        {days.map(d => <button type="button" key={d.day} className={`tab ${!other && day === d.day ? "active" : ""}`} onClick={() => pickDay(d.day)}>{d.label}</button>)}
        <button type="button" className={`tab ${other ? "active" : ""}`} onClick={() => setOther(true)}>Other date</button>
      </div>
      {other
        ? <UsDateTimeInput value={value} onChange={v => { onChange(v); if (v) { setDay(v.split("T")[0]); setTime(v.split("T")[1]); } }} />
        : <select value={time} disabled={!day} onChange={e => { setTime(e.target.value); onChange(e.target.value ? `${day}T${e.target.value}` : ""); }}>
            <option value="">{day ? "Choose a time" : "Choose a day first"}</option>
            {times.map(t => <option key={t} value={t}>{clockTime(t)}</option>)}
          </select>}
    </div>
  );
}
