import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// ─── BODY WEIGHT (bottom of the Workout page) ─────────────────────────────────
// Weigh-in log + progress chart. Weigh-ins are also used to estimate 1RMs for
// Weighted Pull-up / Weighted Dips / Weighted Back Extension (see BW_FRACTIONS).
// State lives in WorkoutPage so the Progress card updates the moment a weigh-in is logged.
export const bwPad = (n) => String(n).padStart(2, "0");
export const bwTodayStr = () => { const d = new Date(); return `${d.getFullYear()}-${bwPad(d.getMonth() + 1)}-${bwPad(d.getDate())}`; };
export const bwFmtDate = (ts) => new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
export const bwFmtLbs  = (v) => (Math.round(v * 10) / 10).toFixed(1);
// Local midnight of a "YYYY-MM-DD" string, as ms (NaN if invalid)
export const bwDateToTs = (str) => {
  const [y, m, d] = (str || "").split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getTime();
};

// One height for every box and LOG button in the Body Weight and Body Fat forms, so
// they line up on phones and desktops alike (text boxes alone come to ~44px on phones).
export const BW_FIELD_H = 44;

// Date box for the Body Weight / Body Fat forms. The visible box is drawn by the app,
// styled and sized exactly like the other boxes; the device's own date control sits
// invisibly on top (clipped to the box), so tapping still opens the native picker.
// (iPhones draw their date control at their own size, which overflowed the panel.)
export function BwDateField({ value, onChange }) {
  const [focused, setFocused] = useState(false);
  const ts = bwDateToTs(value);
  return (
    <div style={{position:"relative",height:BW_FIELD_H,width:"100%",boxSizing:"border-box",overflow:"hidden",
      display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"0 12px",
      background: focused ? "rgba(0,16,9,0.96)" : "rgba(0,10,6,0.92)",
      border:`1px solid ${focused ? "rgba(136,255,0,0.5)" : "rgba(6,51,34,0.9)"}`,
      borderRadius:"var(--radius)",
      boxShadow: focused ? "var(--glow-sm), inset 0 0 30px rgba(136,255,0,0.03)" : "inset 0 0 30px rgba(0,0,0,0.6)",
      color:"var(--text)",fontFamily:"'Rajdhani', sans-serif",fontWeight:500,fontSize:15,transition:"all 0.25s"}}>
      <span style={{whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{isNaN(ts) ? "Select date" : bwFmtDate(ts)}</span>
      <span aria-hidden="true" style={{color:"var(--muted)",fontSize:13,flexShrink:0}}>▾</span>
      <input type="date" value={value} max={bwTodayStr()} aria-label="Date"
        onChange={e => onChange(e.target.value)}
        onClick={e => { try { e.currentTarget.showPicker && e.currentTarget.showPicker(); } catch (_) {} }}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={{position:"absolute",inset:0,width:"100%",height:"100%",minWidth:0,margin:0,padding:0,border:"none",
          opacity:0,cursor:"pointer",fontSize:16,boxSizing:"border-box"}} />
    </div>
  );
}

// Small "log today's weight" form shown inside the Progress card when a body weight is needed
export function BodyWeightQuickEntry({ onLog }) {
  const [weight, setWeight] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");
  const save = async () => {
    const w = parseFloat(weight);
    if (!isFinite(w) || w < 50 || w > 700) { setError("Enter a body weight between 50 and 700 lbs."); return; }
    setSaving(true); setError("");
    try { await onLog(w, bwDateToTs(bwTodayStr())); setWeight(""); }
    catch (err) { setError(err?.message || "Couldn't save. Try again."); }
    finally { setSaving(false); }
  };
  return (
    <div style={{maxWidth:300,margin:"0 auto"}}>
      <div style={{display:"flex",gap:8,alignItems:"stretch"}}>
        <input type="number" inputMode="decimal" step="0.1" value={weight} placeholder="Body weight (lbs)"
          onChange={e => { setWeight(e.target.value); setError(""); }}
          onKeyDown={e => e.key === "Enter" && save()}
          style={{flex:1,minWidth:0,boxSizing:"border-box"}} />
        <button className="btn btn-primary" onClick={save} disabled={saving || !weight}
          style={{padding:"0 18px",fontSize:12,letterSpacing:1,whiteSpace:"nowrap"}}>
          {saving ? "…" : "LOG"}
        </button>
      </div>
      {error && <div style={{color:"#ff4455",fontSize:12,marginTop:8}}>{error}</div>}
    </div>
  );
}

export function BodyWeightPanel({ entries, onLog, onDelete }) {
  const [weight, setWeight] = useState("");
  const [date, setDate]     = useState(bwTodayStr());
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");
  const [period, setPeriod] = useState("all"); // "1m" | "3m" | "1y" | "all"

  const save = async () => {
    setError("");
    const w = parseFloat(weight);
    if (!isFinite(w) || w < 50 || w > 700) { setError("Enter a body weight between 50 and 700 lbs."); return; }
    const loggedAt = bwDateToTs(date);
    if (!date || isNaN(loggedAt)) { setError("Pick a valid date."); return; }
    if (loggedAt > Date.now()) { setError("The date can't be in the future."); return; }
    setSaving(true);
    try {
      await onLog(w, loggedAt);
      setWeight("");
      setDate(bwTodayStr());
    } catch (err) {
      setError(err?.message || "Couldn't save. Try again.");
    } finally { setSaving(false); }
  };

  const remove = async (id) => {
    try { await onDelete(id); } catch { setError("Couldn't delete that entry."); }
  };

  const list   = entries || [];
  const latest = list.length ? list[list.length - 1] : null;
  // Change vs. ~30 days before the latest weigh-in; falls back to the first weigh-in
  let deltaText = null;
  if (latest && list.length > 1) {
    const DAY = 24 * 60 * 60 * 1000;
    const older = list.filter(e => e.loggedAt <= latest.loggedAt - 30 * DAY);
    const ref = older.length ? older[older.length - 1] : list[0];
    const diff = latest.weight - ref.weight;
    const label = older.length ? "in the last 30 days" : `since ${bwFmtDate(ref.loggedAt)}`;
    deltaText = Math.abs(diff) < 0.05 ? `No change ${label}` : `${diff > 0 ? "▲" : "▼"} ${bwFmtLbs(Math.abs(diff))} lbs ${label}`;
  }

  const cutoffDays = { "1m": 30, "3m": 91, "1y": 365 }[period];
  const cutoffTs   = cutoffDays ? Date.now() - cutoffDays * 24 * 60 * 60 * 1000 : 0;
  const chartData  = list.filter(e => e.loggedAt >= cutoffTs).map(e => ({ ts: e.loggedAt, value: e.weight }));

  const label = { fontSize: 10, fontFamily: "'Orbitron',sans-serif", letterSpacing: 1, color: "var(--muted)", marginBottom: 6 };

  return (
    <div className="card" id="body-weight-panel" style={{position:"relative"}}>
      <div className="card-title">
        <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,color:"var(--accent)",letterSpacing:2,marginRight:8}}>◈</span>
        Body Weight
      </div>

      {/* Current weight */}
      <div style={{marginBottom: 18}}>
        <div style={label}>CURRENT</div>
        {entries === null ? (
          <div style={{color:"var(--muted)",fontSize:13}}>Loading…</div>
        ) : latest ? (
          <>
            <div style={{fontFamily:"'Orbitron',sans-serif",fontWeight:900,fontSize:30,color:"var(--accent)",lineHeight:1.1}}>
              {bwFmtLbs(latest.weight)} <span style={{fontSize:13,fontWeight:700,color:"var(--muted)"}}>lbs</span>
            </div>
            <div style={{fontSize:12,color:"var(--muted)",marginTop:4}}>
              {deltaText ? `${deltaText} · ` : ""}logged {bwFmtDate(latest.loggedAt)}
            </div>
          </>
        ) : (
          <div style={{fontSize:13,color:"var(--muted)",lineHeight:1.6}}>
            No weigh-ins yet. Log one below to unlock progress tracking and rankings for Weighted Pull-up, Weighted Dips, and Weighted Back Extension.
          </div>
        )}
      </div>

      {/* Log a weigh-in — weight, date and LOG stay on one row, even on phones */}
      <div style={{display:"flex",gap:8,flexWrap:"nowrap",alignItems:"flex-end",marginBottom: error ? 8 : 18}}>
        <div style={{flex:"1 1 0",minWidth:0}}>
          <div style={label}>WEIGHT (LBS)</div>
          <input type="number" inputMode="decimal" step="0.1" value={weight} placeholder="180.0"
            onChange={e => { setWeight(e.target.value); setError(""); }}
            onKeyDown={e => e.key === "Enter" && save()} style={{width:"100%",boxSizing:"border-box",height:BW_FIELD_H}} />
        </div>
        <div style={{flex:"1.4 1 0",minWidth:0}}>
          <div style={label}>DATE</div>
          <BwDateField value={date} onChange={v => { setDate(v); setError(""); }} />
        </div>
        <button className="btn btn-primary" onClick={save} disabled={saving || !weight}
          style={{height:BW_FIELD_H,padding:"0 20px",fontSize:12,letterSpacing:1,whiteSpace:"nowrap",flexShrink:0,justifyContent:"center"}}>
          {saving ? "…" : "LOG"}
        </button>
      </div>
      {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:14}}>{error}</div>}

      {/* Progress chart */}
      {list.length > 0 && (
        <>
          <div style={{display:"flex",gap:6,marginBottom:12}}>
            {[["1m","1M"],["3m","3M"],["1y","1Y"],["all","All"]].map(([v, l]) => (
              <button key={v} onClick={() => setPeriod(v)}
                style={{padding:"5px 12px",border:`1px solid ${period===v?"var(--accent)":"var(--border)"}`,
                  background: period===v ? "rgba(136,255,0,0.08)" : "var(--surface2)",
                  color: period===v ? "var(--accent)" : "var(--muted)",
                  borderRadius:10,cursor:"pointer",fontSize:11,fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>
                {l}
              </button>
            ))}
          </div>
          {chartData.length > 1 ? (
            <div style={{height:200,marginBottom:14}}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{top:4,right:8,bottom:30,left:0}}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2a2a32" />
                  <XAxis dataKey="ts" type="number" scale="time" domain={["dataMin","dataMax"]}
                    stroke="#7a7a8a" tick={{fontSize:9}} angle={-30} textAnchor="end" height={36}
                    tickCount={Math.min(chartData.length, 7)}
                    tickFormatter={ts => { const d = new Date(ts); return `${d.getMonth()+1}/${d.getDate()}`; }} />
                  <YAxis stroke="#7a7a8a" tick={{fontSize:10}} width={42}
                    domain={[0, dataMax => Math.ceil(dataMax + 2)]} />
                  <Tooltip contentStyle={{background:"#141417",border:"1px solid #2a2a32",borderRadius:10,fontSize:11}}
                    labelFormatter={ts => bwFmtDate(ts)} formatter={v => [`${bwFmtLbs(v)} lbs`, "Body weight"]} />
                  <Line type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.5}
                    dot={{fill:"var(--accent)",r:3}} activeDot={{r:5}} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div style={{textAlign:"center",padding:"20px 0",color:"var(--muted)",fontSize:12}}>
              {list.length === 1 ? "Log another weigh-in to see your trend." : "No weigh-ins in this period."}
            </div>
          )}

          {/* Recent entries */}
          <div style={label}>RECENT WEIGH-INS</div>
          {[...list].reverse().slice(0, 4).map(e => (
            <div key={e.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",
              padding:"6px 0",borderBottom:"1px solid rgba(136,255,0,0.06)",fontSize:13}}>
              <span style={{color:"var(--muted)"}}>{bwFmtDate(e.loggedAt)}</span>
              <span style={{display:"flex",alignItems:"center",gap:6}}>
                <span style={{fontWeight:600}}>{bwFmtLbs(e.weight)} lbs</span>
                <button onClick={() => remove(e.id)} title="Delete this weigh-in"
                  style={{background:"none",border:"none",color:"rgba(255,68,85,0.6)",cursor:"pointer",
                    fontSize:15,padding:"4px 8px",minWidth:32,minHeight:32}}>✕</button>
              </span>
            </div>
          ))}
        </>
      )}

      <div style={{fontSize:11,color:"var(--muted)",marginTop:16,lineHeight:1.6}}>
        Used to estimate your max on Weighted Pull-ups, Weighted Dips, and Weighted Back Extensions, including your older sets.
      </div>
    </div>
  );
}
