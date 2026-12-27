import { useState } from "react";

// ─── MEET PAGE ─────────────────────────────────────────────────────────────────
// Date & time picker that always reads Month / Day / Year (the browser's built-in
// datetime-local box follows the computer's language settings, e.g. day/month/year
// in French). Emits the same "YYYY-MM-DDTHH:mm" local-time string, or "" until
// every part is chosen.
export function UsDateTimeInput({ value, onChange }) {
  const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const pad = (n) => String(n).padStart(2, "0");
  const blank = { month:"", day:"", year:"", hour:"", minute:"", ampm:"PM" };
  // Opens on the value it is given, if there is one
  const [p, setP] = useState(() => {
    if (!value) return blank;
    const d = new Date(value), h = d.getHours();
    return { month:String(d.getMonth()), day:String(d.getDate()), year:String(d.getFullYear()), hour:String(h % 12 || 12), minute:String(d.getMinutes()), ampm:h < 12 ? "AM" : "PM" };
  });
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => i * 5), ...(p.minute === "" ? [] : [Number(p.minute)])])].sort((a, b) => a - b);

  const thisYear = new Date().getFullYear();
  const years = [thisYear, thisYear + 1, thisYear + 2];
  const daysInMonth = (p.month !== "" && p.year !== "") ? new Date(Number(p.year), Number(p.month) + 1, 0).getDate() : 31;

  const update = (field, v) => {
    const next = { ...p, [field]: v };
    if (next.day !== "" && next.month !== "" && next.year !== "") {
      const max = new Date(Number(next.year), Number(next.month) + 1, 0).getDate();
      if (Number(next.day) > max) next.day = String(max);
    }
    setP(next);
    const complete = ["month","day","year","hour","minute"].every(k => next[k] !== "");
    if (!complete) { onChange(""); return; }
    let h = Number(next.hour) % 12;
    if (next.ampm === "PM") h += 12;
    onChange(`${next.year}-${pad(Number(next.month) + 1)}-${pad(next.day)}T${pad(h)}:${pad(next.minute)}`);
  };

  const sel = { background:"var(--surface2)", color:"var(--text)", border:"1px solid var(--border)", borderRadius:10, padding:"8px 6px", fontSize:14, flex:"1 1 auto", minWidth:0 };
  return (
    <div style={{display:"flex",flexWrap:"wrap",gap:6,marginBottom:16}}>
      <div style={{display:"flex",gap:6,flex:"1 1 260px"}}>
        <select value={p.month} onChange={e => update("month", e.target.value)} style={{...sel, flex:"2 1 auto"}}>
          <option value="">Month</option>
          {MONTHS.map((m, i) => <option key={m} value={String(i)}>{m}</option>)}
        </select>
        <select value={p.day} onChange={e => update("day", e.target.value)} style={sel}>
          <option value="">Day</option>
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(d => <option key={d} value={String(d)}>{d}</option>)}
        </select>
        <select value={p.year} onChange={e => update("year", e.target.value)} style={sel}>
          <option value="">Year</option>
          {years.map(y => <option key={y} value={String(y)}>{y}</option>)}
        </select>
      </div>
      <div style={{display:"flex",gap:6,flex:"1 1 200px"}}>
        <select value={p.hour} onChange={e => update("hour", e.target.value)} style={sel}>
          <option value="">Hour</option>
          {[12,1,2,3,4,5,6,7,8,9,10,11].map(h => <option key={h} value={String(h)}>{h}</option>)}
        </select>
        <select value={p.minute} onChange={e => update("minute", e.target.value)} style={sel}>
          <option value="">Min</option>
          {minutes.map(m => <option key={m} value={String(m)}>{pad(m)}</option>)}
        </select>
        <select value={p.ampm} onChange={e => update("ampm", e.target.value)} style={sel}>
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
    </div>
  );
}
