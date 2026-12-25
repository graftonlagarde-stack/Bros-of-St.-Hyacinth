import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { BW_FIELD_H, BwDateField, bwDateToTs, bwFmtDate, bwFmtLbs, bwTodayStr } from "./bodyWeight";

// ─── BODY FAT (below Body Weight on the Workout page) ─────────────────────────
// Same method as calculator.net's Body Fat Calculator (male):
//   U.S. Navy:  BFP = 86.010×log10(waist − neck) − 70.041×log10(height) + 36.76   (inches)
//   Category:   ACE — Essential 2–5%, Athletes 6–13%, Fitness 14–17%, Average 18–24%, Obese 25%+
//   Ideal:      Jackson & Pollock by age (20: 8.5 … 55: 20.9), interpolated between ages
//   Fat mass = BFP × weight · Lean mass = weight − fat mass · To lose = fat mass − ideal × weight
// Weight is always the member's most recent weigh-in.
export const bfNavyPercent = (heightIn, neckIn, waistIn) =>
  86.010 * Math.log10(waistIn - neckIn) - 70.041 * Math.log10(heightIn) + 36.76;
export const bfCategory = (bf) =>
  bf < 6 ? "Essential Fat" : bf < 14 ? "Athletes" : bf < 18 ? "Fitness" : bf < 25 ? "Average" : "Obese";
export const BF_IDEAL_TABLE = [[20, 8.5], [25, 10.5], [30, 12.7], [35, 13.7], [40, 15.3], [45, 16.4], [50, 18.9], [55, 20.9]];
export const bfIdealForAge = (age) => {
  const t = BF_IDEAL_TABLE;
  if (age <= t[0][0]) return t[0][1];
  if (age >= t[t.length - 1][0]) return t[t.length - 1][1];
  for (let i = 1; i < t.length; i++) {
    if (age <= t[i][0]) {
      const [a0, v0] = t[i - 1], [a1, v1] = t[i];
      return v0 + (v1 - v0) * (age - a0) / (a1 - a0);
    }
  }
  return t[t.length - 1][1];
};
export const bfFmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

export function BodyFatPanel({ weights }) {
  const [entries, setEntries] = useState(null); // [{ id, heightIn, neckIn, waistIn, age, loggedAt }] oldest first
  const [ft, setFt]       = useState("");
  const [inch, setInch]   = useState("");
  const [neck, setNeck]   = useState("");
  const [waist, setWaist] = useState("");
  const [age, setAge]     = useState("");
  const [date, setDate]   = useState(bwTodayStr());
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");
  const prefilled = useRef(false);

  useEffect(() => {
    api.getBodyFats().then(d => setEntries(d.entries || [])).catch(() => setEntries([]));
  }, []);

  // Pre-fill height (only) from the latest measurement, once. Age is entered every time.
  useEffect(() => {
    if (prefilled.current || !entries || entries.length === 0) return;
    const last = entries[entries.length - 1];
    setFt(String(Math.floor(last.heightIn / 12)));
    setInch(String(Math.round((last.heightIn - Math.floor(last.heightIn / 12) * 12) * 100) / 100));
    prefilled.current = true;
  }, [entries]);

  const save = async () => {
    setError("");
    const heightIn = (parseFloat(ft) || 0) * 12 + (parseFloat(inch) || 0);
    const n = parseFloat(neck), w = parseFloat(waist), a = parseInt(age, 10);
    if (!isFinite(heightIn) || heightIn < 48 || heightIn > 96) { setError("Enter a height between 4 ft and 8 ft."); return; }
    if (!isFinite(n) || n < 8 || n > 30) { setError("Enter a neck measurement between 8 and 30 inches."); return; }
    if (!isFinite(w) || w < 18 || w > 80) { setError("Enter a waist measurement between 18 and 80 inches."); return; }
    if (w <= n) { setError("Waist must be larger than neck."); return; }
    if (!Number.isInteger(a) || a < 13 || a > 100) { setError("Enter an age between 13 and 100."); return; }
    const loggedAt = bwDateToTs(date);
    if (!date || isNaN(loggedAt)) { setError("Pick a valid date."); return; }
    if (loggedAt > Date.now()) { setError("The date can't be in the future."); return; }
    setSaving(true);
    try {
      const data = await api.addBodyFat({ heightIn, neckIn: n, waistIn: w, age: a, loggedAt });
      setEntries(data.entries || []);
      setNeck(""); setWaist(""); setAge(""); setDate(bwTodayStr());
    } catch (err) {
      setError(err?.message || "Couldn't save. Try again.");
    } finally { setSaving(false); }
  };

  const remove = async (id) => {
    try { const data = await api.deleteBodyFat(id); setEntries(data.entries || []); }
    catch { setError("Couldn't delete that entry."); }
  };

  const list   = entries || [];
  const latest = list.length ? list[list.length - 1] : null;
  const latestWeight = weights && weights.length ? weights[weights.length - 1].weight : null;

  let stats = null;
  if (latest) {
    const bf    = bfNavyPercent(latest.heightIn, latest.neckIn, latest.waistIn);
    const ideal = bfIdealForAge(latest.age);
    stats = { bf, category: bfCategory(bf), ideal };
    if (latestWeight != null) {
      const fatMass = (bf / 100) * latestWeight;
      stats.fatMass  = fatMass;
      stats.leanMass = latestWeight - fatMass;
      stats.toLose   = Math.max(0, fatMass - (ideal / 100) * latestWeight);
    }
  }

  const label = { fontSize: 10, fontFamily: "'Orbitron',sans-serif", letterSpacing: 1, color: "var(--muted)", marginBottom: 6 };
  const tile  = { background:"var(--surface2)", border:"1px solid var(--border)", borderRadius:10, padding:"10px 12px", minWidth:0 };
  const tileValue = { fontFamily:"'Orbitron',sans-serif", fontWeight:700, fontSize:16, color:"var(--text)", lineHeight:1.2 };
  const noWeight = <span style={{fontSize:12,color:"var(--muted)",fontFamily:"inherit",fontWeight:400}}>Log a weigh-in</span>;

  return (
    <div className="card" id="body-fat-panel" style={{position:"relative"}}>
      <div className="card-title">
        <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,color:"var(--accent)",letterSpacing:2,marginRight:8}}>◈</span>
        Body Fat
      </div>

      {/* Current body fat — the principal stat */}
      <div style={{marginBottom: 18}}>
        <div style={label}>CURRENT</div>
        {entries === null ? (
          <div style={{color:"var(--muted)",fontSize:13}}>Loading…</div>
        ) : stats ? (
          <>
            <div style={{display:"flex",alignItems:"baseline",gap:12,flexWrap:"wrap"}}>
              <div style={{fontFamily:"'Orbitron',sans-serif",fontWeight:900,fontSize:30,color:"var(--accent)",lineHeight:1.1}}>
                {bfFmt1(stats.bf)}<span style={{fontSize:16,fontWeight:700}}>%</span>
              </div>
              <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,letterSpacing:1,color:"var(--accent)",
                border:"1px solid rgba(136,255,0,0.35)",background:"rgba(136,255,0,0.08)",borderRadius:10,padding:"3px 8px",textTransform:"uppercase"}}>
                {stats.category}
              </span>
            </div>
            <div style={{fontSize:12,color:"var(--muted)",marginTop:4}}>
              measured {bwFmtDate(latest.loggedAt)}
            </div>
          </>
        ) : (
          <div style={{fontSize:13,color:"var(--muted)",lineHeight:1.6}}>
            No measurements yet. Log your height, neck, and waist below to estimate your body fat.
          </div>
        )}
      </div>

      {/* Secondary stats */}
      {stats && (
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(140px, 1fr))",gap:8,marginBottom:18}}>
          <div style={tile}>
            <div style={label}>BODY FAT MASS</div>
            <div style={tileValue}>{stats.fatMass != null ? <>{bfFmt1(stats.fatMass)} <span style={{fontSize:11,color:"var(--muted)"}}>lbs</span></> : noWeight}</div>
          </div>
          <div style={tile}>
            <div style={label}>LEAN BODY MASS</div>
            <div style={tileValue}>{stats.leanMass != null ? <>{bfFmt1(stats.leanMass)} <span style={{fontSize:11,color:"var(--muted)"}}>lbs</span></> : noWeight}</div>
          </div>
          <div style={tile}>
            <div style={label}>IDEAL FOR AGE {latest.age}</div>
            <div style={tileValue}>{bfFmt1(stats.ideal)}%</div>
          </div>
          <div style={tile}>
            <div style={label}>FAT TO LOSE FOR IDEAL</div>
            <div style={tileValue}>{stats.toLose != null ? <>{bfFmt1(stats.toLose)} <span style={{fontSize:11,color:"var(--muted)"}}>lbs</span></> : noWeight}</div>
          </div>
        </div>
      )}

      {/* Log a measurement */}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"flex-end",marginBottom: error ? 8 : 10}}>
        <div style={{flex:"1 1 130px",minWidth:130}}>
          <div style={label}>HEIGHT</div>
          <div style={{display:"flex",gap:6}}>
            <input type="number" inputMode="numeric" step="1" value={ft} placeholder="ft"
              onChange={e => { setFt(e.target.value); setError(""); }} style={{width:"50%",minWidth:0,boxSizing:"border-box",height:BW_FIELD_H}} />
            <input type="number" inputMode="decimal" step="0.25" value={inch} placeholder="in"
              onChange={e => { setInch(e.target.value); setError(""); }} style={{width:"50%",minWidth:0,boxSizing:"border-box",height:BW_FIELD_H}} />
          </div>
        </div>
        <div style={{flex:"1 1 80px",minWidth:80}}>
          <div style={label}>NECK (IN)</div>
          <input type="number" inputMode="decimal" step="0.25" value={neck} placeholder="15.5"
            onChange={e => { setNeck(e.target.value); setError(""); }} style={{width:"100%",boxSizing:"border-box",height:BW_FIELD_H}} />
        </div>
        <div style={{flex:"1 1 80px",minWidth:80}}>
          <div style={label}>WAIST (IN)</div>
          <input type="number" inputMode="decimal" step="0.25" value={waist} placeholder="33"
            onChange={e => { setWaist(e.target.value); setError(""); }}
            onKeyDown={e => e.key === "Enter" && save()} style={{width:"100%",boxSizing:"border-box",height:BW_FIELD_H}} />
        </div>
        <div style={{flex:"1 1 64px",minWidth:64}}>
          <div style={label}>AGE</div>
          <input type="number" inputMode="numeric" step="1" value={age} placeholder="Age"
            onChange={e => { setAge(e.target.value); setError(""); }} style={{width:"100%",boxSizing:"border-box",height:BW_FIELD_H}} />
        </div>
        <div style={{flex:"1 1 140px",minWidth:0}}>
          <div style={label}>DATE</div>
          <BwDateField value={date} onChange={v => { setDate(v); setError(""); }} />
        </div>
        <button className="btn btn-primary" onClick={save} disabled={saving || !neck || !waist || !age}
          style={{height:BW_FIELD_H,padding:"0 20px",fontSize:12,letterSpacing:1,whiteSpace:"nowrap",flexShrink:0,justifyContent:"center"}}>
          {saving ? "…" : "LOG"}
        </button>
      </div>
      {error && <div style={{color:"#ff4455",fontSize:12,marginBottom:10}}>{error}</div>}
      <div style={{fontSize:11,color:"var(--muted)",marginBottom:18,lineHeight:1.6}}>
        Measure to the nearest ¼ inch. Neck: just below the larynx, tape sloping slightly down to the front. Waist: horizontally at the navel.
      </div>

      {/* Recent measurements — last four */}
      {list.length > 0 && (
        <>
          <div style={label}>RECENT MEASUREMENTS</div>
          {[...list].reverse().slice(0, 4).map(e => {
            const bf = bfNavyPercent(e.heightIn, e.neckIn, e.waistIn);
            return (
              <div key={e.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",
                padding:"6px 0",borderBottom:"1px solid rgba(136,255,0,0.06)",fontSize:13,gap:8}}>
                <span style={{color:"var(--muted)",flex:"0 0 auto"}}>{bwFmtDate(e.loggedAt)}</span>
                <span style={{color:"var(--muted)",fontSize:11,flex:"1 1 auto",textAlign:"center",minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                  neck {e.neckIn}″ · waist {e.waistIn}″
                </span>
                <span style={{display:"flex",alignItems:"center",gap:6,flex:"0 0 auto"}}>
                  <span style={{fontWeight:600}}>{bfFmt1(bf)}%</span>
                  <button onClick={() => remove(e.id)} title="Delete this measurement"
                    style={{background:"none",border:"none",color:"rgba(255,68,85,0.6)",cursor:"pointer",
                      fontSize:15,padding:"4px 8px",minWidth:32,minHeight:32}}>✕</button>
                </span>
              </div>
            );
          })}
        </>
      )}

      <div style={{fontSize:11,color:"var(--muted)",marginTop:16,lineHeight:1.6}}>
        Estimated with the U.S. Navy method from height, neck, and waist. Fat and lean mass use your most recent weigh-in{latestWeight != null ? ` (${bwFmtLbs(latestWeight)} lbs)` : ""}.
      </div>
    </div>
  );
}
