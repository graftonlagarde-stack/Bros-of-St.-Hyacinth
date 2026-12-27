import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { api } from "../../lib/api";
import { EXERCISES, EXERCISE_GROUPS, EXERCISE_MAP, bodyWeightAt, bodyWeightScroll, estAddedWeight1RM, isBwExercise } from "../../lib/exercises";
import { formatDuration, normDate } from "../../lib/format";
import { BodyWeightPanel, BodyWeightQuickEntry } from "./bodyWeight";
import { BodyFatPanel } from "./BodyFatPanel";
import { SetHistory } from "./SetHistory";
import { NearChapter } from "../../components/NearChapter";
import PageTitle from "../../components/PageTitle";

// ─── WORKOUT PAGE ─────────────────────────────────────────────────────────────
export function WorkoutPage({ username, isNewUser }) {
  const isMobile = useIsMobile();

  // ── Session state ──────────────────────────────────────────────────────────
  const [session, setSession]     = useState(null);
  const [sets, setSets]           = useState([]);
  const [prs, setPrs]             = useState({});     // { exercise: value }
  const [bodyWeights, setBodyWeights] = useState([]); // [{ id, weight, loggedAt }] oldest first
  const [newPrEx, setNewPrEx]     = useState(null);   // flash exercise name on new PR
  const [loading, setLoading]     = useState(true);
  const [allSets, setAllSets]     = useState(false);  // looking through every set ever logged

  // ── Form state ─────────────────────────────────────────────────────────────
  const [group, setGroup]         = useState("Chest");
  const [exercise, setExercise]   = useState("Bench Press");
  const [weight, setWeight]       = useState("");
  const [reps, setReps]           = useState("");
  const [duration, setDuration]   = useState(""); // seconds
  const [setCount, setSetCount]   = useState("1");
  const [adding, setAdding]       = useState(false);

  // ── History + chart state ──────────────────────────────────────────────────
  const [history, setHistory]     = useState([]);
  const [chartView, setChartView] = useState("pr"); // "pr" | "volume"
  const [chartPeriod, setChartPeriod] = useState("all"); // "1m" | "3m" | "1y" | "all"

  const exDef = EXERCISE_MAP[exercise] || EXERCISES[0];
  const chartExDef = EXERCISE_MAP[exercise] || EXERCISES[0]; // chart follows Today's Session exercise
  // Body-weight-adjusted exercises can't show progress until a body weight is on file
  const needsBw = isBwExercise(exercise);
  const awaitingBw = needsBw && bodyWeights.length === 0;

  // ── Load on mount, and again after sets were corrected in the full history ──
  useEffect(() => {
    if (allSets) return;
    Promise.all([
      api.getTodaySession(),
      api.getMyPrs(),
      api.getWorkoutHistory(),
      api.getBodyWeights().catch(() => ({ entries: [] })),
    ]).then(([todayData, prData, histData, bwData]) => {
      setSession(todayData.session);
      setSets(todayData.sets);
      const prMap = {};
      for (const p of prData) prMap[p.exercise] = p.value;
      setPrs(prMap);
      setHistory(histData);
      setBodyWeights(bwData.entries || []);
    }).catch(err => console.warn("WorkoutPage load:", err))
      .finally(() => setLoading(false));
  }, [username, allSets]);

  // Coming from Top Charts' "body weight needed" prompt: scroll to the body weight panel once loaded
  useEffect(() => {
    if (loading || !bodyWeightScroll.pending) return;
    bodyWeightScroll.pending = false;
    setTimeout(() => document.getElementById("body-weight-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }, [loading]);

  // ── Body weight log / delete ────────────────────────────────────────────────
  // The server recomputes the affected PRs, so refresh them here too.
  const refreshPrs = () => api.getMyPrs().then(pd => {
    const prMap = {};
    for (const p of pd) prMap[p.exercise] = p.value;
    setPrs(prMap);
  }).catch(() => {});
  const logBodyWeight = async (w, loggedAt) => {
    const data = await api.addBodyWeight(w, loggedAt);
    setBodyWeights(data.entries || []);
    refreshPrs();
  };
  const removeBodyWeight = async (id) => {
    const data = await api.deleteBodyWeight(id);
    setBodyWeights(data.entries || []);
    refreshPrs();
  };

  // Poll for today's sets every 30s
  usePolling(() => {
    if (!session) return;
    api.getTodaySession().then(d => setSets(d.sets)).catch(() => {});
  }, 30000);

  // ── Add a set ─────────────────────────────────────────────────────────────
  const addSet = async () => {
    if (!session) return;
    if (exDef.type === "weighted"   && ((!weight && !needsBw) || !reps)) return;
    if (exDef.type === "bodyweight" && !reps) return;
    if (exDef.type === "duration"   && !duration) return;
    const n = Math.max(1, Math.min(50, parseInt(setCount) || 1));
    setAdding(true);
    try {
      const body = {
        exercise,
        setType: exDef.type,
        weight:          exDef.type === "weighted"   ? (Number(weight) || 0) : null,
        reps:            exDef.type !== "duration"   ? Number(reps)     : null,
        durationSeconds: exDef.type === "duration"   ? Number(duration) : null,
      };
      let latestIsNewPr = false;
      const newSets = [];
      for (let i = 0; i < n; i++) {
        const { set, isNewPr } = await api.addSet(session.id, body);
        newSets.push(set);
        if (isNewPr) latestIsNewPr = true;
      }
      setSets(prev => [...prev, ...newSets]);
      if (latestIsNewPr) {
        const prData = await api.getMyPrs();
        const prMap = {};
        for (const p of prData) prMap[p.exercise] = p.value;
        setPrs(prMap);
        setNewPrEx(exercise);
        setTimeout(() => setNewPrEx(null), 3000);
      }
      api.getWorkoutHistory().then(setHistory).catch(() => {});
      setWeight(""); setReps(""); setDuration(""); setSetCount("1");
    } catch (err) { console.warn("addSet:", err); }
    finally { setAdding(false); }
  };

  // ── Delete a set ──────────────────────────────────────────────────────────
  const deleteSet = async (setId) => {
    try {
      await api.deleteSet(setId);
      setSets(prev => prev.filter(s => s.id !== setId));
      // Refresh both history and PRs since deleting a best set lowers the PR
      const [histData, prData] = await Promise.all([
        api.getWorkoutHistory(),
        api.getMyPrs(),
      ]);
      setHistory(histData);
      const prMap = {};
      for (const p of prData) prMap[p.exercise] = p.value;
      setPrs(prMap);
    } catch (err) { console.warn("deleteSet:", err); }
  };

  // ── Chart data ────────────────────────────────────────────────────────────
  // Parse session date robustly — old sessions stored as "Jan 15" (no year),
  // new sessions as "2025-01-15" (ISO). Add current year to yearless strings.
  const parseSessionDate = (d) => {
    if (!d) return 0;
    const withYear = /^[A-Za-z]{3}\s+\d{1,2}$/.test(d.trim())
      ? `${d.trim()}, ${new Date().getFullYear()}`
      : d;
    const ts = new Date(withYear).getTime();
    return isNaN(ts) ? 0 : ts;
  };

  const buildVolumeData = (ex) => {
    const byDate = {};
    for (const sess of history) {
      const dateKey = normDate(sess.date);
      if (!byDate[dateKey]) byDate[dateKey] = { date: dateKey, rawTs: parseSessionDate(sess.date), sets: [] };
      for (const s of sess.sets) {
        if (s.exercise !== ex) continue;
        byDate[dateKey].sets.push(s);
      }
    }
    return Object.values(byDate).map(({ date, rawTs, sets }) => {
      if (sets.length === 0) return null;
      let vol = 0;
      for (const s of sets) {
        if (s.setType === "weighted")   vol += (s.weight || 0) * (s.reps || 0);
        if (s.setType === "bodyweight") vol += s.reps || 0;
        if (s.setType === "duration")   vol += s.durationSeconds || 0;
      }
      if (vol === 0) return null;
      return { date, rawTs, value: vol };
    }).filter(Boolean).sort((a, b) => {
      const ia = history.findIndex(s => normDate(s.date) === a.date);
      const ib = history.findIndex(s => normDate(s.date) === b.date);
      return ia - ib;
    });
  };

  const buildPrData = (ex, def) => {
    const byDate = {};
    for (const sess of history) {
      const dateKey = normDate(sess.date);
      if (!byDate[dateKey]) byDate[dateKey] = { sets: [], rawTs: parseSessionDate(sess.date) };
      for (const s of sess.sets) {
        if (s.exercise !== ex) continue;
        byDate[dateKey].sets.push(s);
      }
    }
    const dates = history
      .map(s => normDate(s.date))
      .filter((d, i, a) => a.indexOf(d) === i);
    let best = null;
    return dates.map(date => {
      const entry = byDate[date] || { sets: [], rawTs: 0 };
      if (entry.sets.length === 0) return null;
      let dayBest = null;
      for (const s of entry.sets) {
        let v;
        if (def.type === "weighted" && isBwExercise(ex)) {
          const bw = bodyWeightAt(bodyWeights, s.createdAt);
          if (bw == null) continue;
          v = estAddedWeight1RM(ex, s.weight, s.reps, bw);
        } else {
          v = def.type === "weighted"
            ? (s.reps === 1 ? s.weight : Math.round(s.weight * (1 + s.reps / 30)))
            : def.type === "duration" ? s.durationSeconds : s.reps;
        }
        if (dayBest === null || v > dayBest) dayBest = v;
      }
      if (dayBest === null) return null;
      // Plot this session's best directly — allows chart to show regression,
      // not just the running all-time max. All-time PR is unchanged elsewhere.
      return { date, rawTs: entry.rawTs, value: dayBest };
    }).filter(Boolean);
  };

  const chartData = useMemo(() => {
    const raw = chartView === "volume"
      ? buildVolumeData(exercise)
      : buildPrData(exercise, chartExDef);

    const cutoffDays = { "1m": 30, "3m": 91, "1y": 365 }[chartPeriod];
    const cutoffTs = cutoffDays ? Date.now() - cutoffDays * 24 * 60 * 60 * 1000 : 0;

    return raw
      .filter(d => d.rawTs >= cutoffTs)
      .map(d => ({ ...d, ts: d.rawTs }));
  }, [chartView, exercise, chartPeriod, history, bodyWeights]);

  // ── Stat tiles ────────────────────────────────────────────────────────────
  // Count unique days that have at least one set logged
  // (visiting the page creates a session row even with no sets, so we exclude empty sessions)
  const totalSessions = new Set(
    history
      .filter(s => s.sets && s.sets.length > 0)
      .map(s => {
        const d = s.date;
        if (!d) return null;
        if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
        const parsed = new Date(/\d{4}$/.test(d.trim()) ? d : `${d}, ${new Date().getFullYear()}`);
        return isNaN(parsed) ? d : parsed.toISOString().slice(0, 10);
      })
      .filter(Boolean)
  ).size;
  const totalSetsCount = history.reduce((n, s) => n + s.sets.length, 0);
  const prCount        = Object.keys(prs).length;

  // Current PR label for selected exercise
  const currentPr = prs[exercise];
  const prLabel = currentPr != null
    ? exDef.type === "weighted"   ? `${currentPr} lbs est. 1RM`
    : exDef.type === "bodyweight" ? `${currentPr} reps`
    : formatDuration(currentPr)
    : null;

  // ── Render ────────────────────────────────────────────────────────────────
  return (<>
    {allSets && <SetHistory onClose={() => setAllSets(false)} />}
    <div className="page" style={allSets ? { display:"none" } : undefined}>
      <PageTitle text="WORKOUT" accent="TRACKER" />
      <div className="page-sub">&ldquo;The Lord is my strength and my praise: and he is become my salvation.&rdquo; &mdash; Psalms 117:14</div>

      {isNewUser && (
        <div className="card" style={{ borderColor:"rgba(255,136,0,0.3)", marginBottom:16 }}>
          <div style={{ fontFamily:"'Orbitron',sans-serif", fontSize:12, letterSpacing:1, color:"#ff8800", fontWeight:700, marginBottom:4 }}>
            ACCOUNT PENDING APPROVAL
          </div>
          <div style={{ fontSize:12, color:"var(--muted)", lineHeight:1.6 }}>
            An admin needs to approve your account before you can access the rest of the site.
            You can still log your workouts here in the meantime.
          </div>
          <NearChapter />
        </div>
      )}

      {/* Stat tiles */}
      <div className="stat-grid">
        <div className="stat-tile"><div className="stat-num">{totalSessions}</div><div className="stat-label">Sessions</div></div>
        <div className="stat-tile"><div className="stat-num">{totalSetsCount}</div><div className="stat-label">Total Sets</div></div>
        <div className="stat-tile"><div className="stat-num">{prCount}</div><div className="stat-label">PRs Held</div></div>
      </div>

      {/* ── Today's Session ── */}
      <div className="card">
        <div className="card-title">
          <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,color:"var(--accent)",letterSpacing:2,marginRight:8}}>◈</span>
          Today's Session
        </div>

        {/* Exercise group selector */}
        <div className="form-label" style={{marginBottom:6}}>Muscle Group</div>
        <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",marginBottom:14,paddingBottom:4}}>
          <div className="tab-row" style={{flexWrap:"nowrap",minWidth:"max-content"}}>
            {EXERCISE_GROUPS.map(g => (
              <div key={g} className={`tab ${group===g?"active":""}`}
                onClick={() => {
                  setGroup(g);
                  const first = EXERCISES.find(e => e.group === g);
                  if (first) setExercise(first.name);
                  setWeight(""); setReps(""); setDuration(""); setSetCount("1");
                }}>{g}</div>
            ))}
          </div>
        </div>

        {/* Exercise selector */}
        <div className="form-label" style={{marginBottom:6}}>Exercise</div>
        <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",marginBottom:14,paddingBottom:4}}>
          <div className="tab-row" style={{flexWrap:"nowrap",minWidth:"max-content"}}>
            {EXERCISES.filter(e => e.group === group).map(e => (
              <div key={e.name} className={`tab ${exercise===e.name?"active":""}`}
                onClick={() => { setExercise(e.name); setWeight(""); setReps(""); setDuration(""); setSetCount("1"); }}>
                {e.name}
              </div>
            ))}
          </div>
        </div>

        {/* Current PR hint */}
        {prLabel && (
          <div style={{fontSize:12,color:"var(--muted)",marginBottom:10}}>
            Your PR: <span style={{color:"var(--accent)",fontWeight:700}}>{prLabel}</span>
          </div>
        )}

        {/* New PR flash */}
        {newPrEx && (
          <div style={{background:"rgba(136,255,0,0.1)",border:"1px solid rgba(136,255,0,0.4)",borderRadius:10,
            padding:"8px 14px",marginBottom:12,fontSize:13,fontWeight:700,color:"#88ff00",
            fontFamily:"'Orbitron',sans-serif",letterSpacing:1,display:"flex",alignItems:"center",gap:8}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M6 3H18V13C18 16.3137 15.3137 19 12 19C8.68629 19 6 16.3137 6 13V3Z" stroke="#88ff00" strokeWidth="1.8" strokeLinejoin="round"/>
              <path d="M6 6H3C3 6 2 11 6 11" stroke="#88ff00" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M18 6H21C21 6 22 11 18 11" stroke="#88ff00" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M12 19V22" stroke="#88ff00" strokeWidth="1.8" strokeLinecap="round"/>
              <path d="M8 22H16" stroke="#88ff00" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
            NEW PR — {newPrEx}
          </div>
        )}

        {/* Input fields — grid layout keeps everything on the same baseline */}
        <div style={{
          display:"grid",
          gridTemplateColumns: exDef.type === "weighted" ? "1fr 1fr 1fr auto" : "1fr 1fr auto",
          gap:8, alignItems:"end", marginBottom:12,
        }}>
          {exDef.type === "weighted" && (
            <div>
              <div className="form-label" style={{marginBottom:4}}>{needsBw ? "Added Weight (lbs)" : "Weight (lbs)"}</div>
              <input type="number" value={weight} onChange={e => setWeight(e.target.value)}
                placeholder={needsBw ? "0" : "225"} style={{width:"100%",boxSizing:"border-box"}}
                onKeyDown={e => e.key==="Enter" && addSet()} />
            </div>
          )}
          {exDef.type !== "duration" && (
            <div>
              <div className="form-label" style={{marginBottom:4}}>Reps</div>
              <input type="number" value={reps} onChange={e => setReps(e.target.value)}
                placeholder={exDef.type === "weighted" ? "5" : "10"} style={{width:"100%",boxSizing:"border-box"}}
                onKeyDown={e => e.key==="Enter" && addSet()} />
            </div>
          )}
          {exDef.type === "duration" && (
            <div>
              <div className="form-label" style={{marginBottom:4}}>Duration (sec)</div>
              <input type="number" value={duration} onChange={e => setDuration(e.target.value)}
                placeholder="60" style={{width:"100%",boxSizing:"border-box"}}
                onKeyDown={e => e.key==="Enter" && addSet()} />
            </div>
          )}
          <div>
            <div className="form-label" style={{marginBottom:4}}>Sets</div>
            <input type="number" value={setCount} onChange={e => setSetCount(e.target.value)}
              min="1" max="50" placeholder="1" style={{width:"100%",boxSizing:"border-box"}}
              onKeyDown={e => e.key==="Enter" && addSet()} />
          </div>
          <button className="btn btn-primary" onClick={addSet} disabled={adding}
            style={{height:40,padding:"0 16px",fontSize:13,whiteSpace:"nowrap"}}>
            {adding ? "…" : "Log"}
          </button>
        </div>

        {/* Recent sets — last 4 logged, always deletable */}
        {(() => {
          const recent = history
            .flatMap(sess => sess.sets.map(s => ({ ...s, sessionDate: sess.date })))
            .filter(s => !s.migrated)
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 4);
          if (recent.length === 0 && !loading) return (
            <div style={{color:"var(--muted)",fontSize:13,padding:"12px 0"}}>
              No sets logged yet. Start above!
            </div>
          );
          return recent.length > 0 ? (
            <div style={{marginTop:16}}>
              <div className="form-label" style={{marginBottom:8}}>Recent Sets</div>
              {recent.map((s, i) => (
                <div key={s.id} style={{display:"flex",justifyContent:"space-between",
                  alignItems:"center",padding:"6px 0",
                  borderBottom:"1px solid rgba(136,255,0,0.05)"}}>
                  <span style={{fontSize:12,color:"var(--muted)",flex:1}}>{s.exercise}</span>
                  <span style={{fontSize:12,color:"var(--muted)",marginRight:12}}>{(s.sessionDate || "").replace(/,\s*\d{4}$/, "")}</span>
                  <span style={{fontSize:13,fontWeight:600,marginRight:8}}>
                    {s.setType === "weighted"   && `${s.weight} lbs × ${s.reps}`}
                    {s.setType === "bodyweight" && `${s.reps} reps`}
                    {s.setType === "duration"   && formatDuration(s.durationSeconds)}
                  </span>
                  <button onClick={() => deleteSet(s.id)}
                    style={{background:"none",border:"none",color:"rgba(255,68,85,0.6)",
                      cursor:"pointer",fontSize:16,padding:"4px 10px",
                      minWidth:36,minHeight:36,display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
                </div>
              ))}
            </div>
          ) : null;
        })()}
        {totalSetsCount > 0 && <button className="btn sets-all" onClick={() => setAllSets(true)}>See and Edit All Sets</button>}
      </div>

      {/* ── Progress Charts ── */}
      <div className="card" style={{position:"relative"}}>
        <div className="card-title">
          <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,color:"var(--accent)",letterSpacing:2,marginRight:8}}>▲▲▲</span>
          Progress
        </div>

        {/* All-time PR badge — top-right corner, only on PR Trend view */}
        {chartView === "pr" && currentPr != null && (
          <div className="pr-badge" style={{
            position:"absolute", top:14, right:16,
            display:"inline-flex", alignItems:"center", gap:5,
            border:"1px solid rgba(136,255,0,0.35)", borderRadius:10,
            padding:"3px 8px", background:"rgba(136,255,0,0.05)",
            fontFamily:"'Orbitron',sans-serif", pointerEvents:"none",
          }}>
            <svg width="8" height="10" viewBox="0 0 9 11" style={{flexShrink:0}}>
              <polygon points="4.5,0 9,11 0,11" fill="none" stroke="rgba(136,255,0,0.6)" strokeWidth="1.2"/>
              <polygon points="4.5,2.5 7.5,9.5 1.5,9.5" fill="rgba(136,255,0,0.2)"/>
            </svg>
            <span className="pr-badge-label" style={{fontSize:8,letterSpacing:1.5,color:"var(--muted)"}}>ALL-TIME</span>
            <span className="pr-badge-value" style={{fontSize:10,fontWeight:700,color:"var(--accent)",letterSpacing:1}}>{prLabel}</span>
          </div>
        )}

        {awaitingBw ? (
          <div style={{textAlign:"center",padding:"28px 12px"}}>
            <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:11,letterSpacing:2,color:"var(--accent)",marginBottom:10}}>
              BODY WEIGHT NEEDED
            </div>
            <div style={{fontSize:13,color:"var(--muted)",lineHeight:1.6,maxWidth:420,margin:"0 auto 16px"}}>
              {exercise} moves part of your own body weight, so we need it to estimate your strength and track progress.
              Log your body weight to see your progress here. Your sets are still being saved.
            </div>
            <BodyWeightQuickEntry onLog={logBodyWeight} />
          </div>
        ) : (
          <>
        {/* Chart type toggle */}
        <div style={{display:"flex",gap:8,marginBottom:14}}>
          {[["pr","PR Trend"],["volume","Volume"]].map(([v,l]) => (
            <button key={v} onClick={() => setChartView(v)}
              style={{padding:"6px 14px",border:`1px solid ${chartView===v?"var(--accent)":"var(--border)"}`,
                background: chartView===v ? "rgba(136,255,0,0.08)" : "var(--surface2)",
                color: chartView===v ? "var(--accent)" : "var(--muted)",
                borderRadius:10,cursor:"pointer",fontSize:12,fontFamily:"'Orbitron',sans-serif",
                letterSpacing:1}}>
              {l}
            </button>
          ))}
        </div>

        {/* Period filter */}
        <div style={{display:"flex",gap:6,marginBottom:14}}>
          {[["1m","1M"],["3m","3M"],["1y","1Y"],["all","All"]].map(([v,l]) => (
            <button key={v} onClick={() => setChartPeriod(v)}
              style={{padding:"5px 12px",border:`1px solid ${chartPeriod===v?"var(--accent)":"var(--border)"}`,
                background: chartPeriod===v ? "rgba(136,255,0,0.08)" : "var(--surface2)",
                color: chartPeriod===v ? "var(--accent)" : "var(--muted)",
                borderRadius:10,cursor:"pointer",fontSize:11,fontFamily:"'Orbitron',sans-serif",
                letterSpacing:1}}>
              {l}
            </button>
          ))}
        </div>

        {chartData.length > 1 ? (
          <div style={{height:220}}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{top:4,right:8,bottom:36,left:0}}>
                <CartesianGrid strokeDasharray="3 3" stroke="#2a2a32" />
                <XAxis
                  dataKey="ts" type="number" scale="time"
                  domain={["dataMin","dataMax"]}
                  stroke="#7a7a8a" tick={{fontSize:9}} angle={-30} textAnchor="end" height={36}
                  tickCount={Math.min(chartData.length, 7)}
                  tickFormatter={ts => {
                    const d = new Date(ts);
                    return `${d.getMonth()+1}/${d.getDate()}`;
                  }}
                />
                <YAxis stroke="#7a7a8a" tick={{fontSize:10}} width={42}
                  tickFormatter={v => chartExDef.type === "duration" ? formatDuration(v) : v} />
                <Tooltip
                  contentStyle={{background:"#141417",border:"1px solid #2a2a32",borderRadius:10,fontSize:11}}
                  labelFormatter={ts => new Date(ts).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}
                  formatter={v => [chartExDef.type === "duration" ? formatDuration(v)
                    : chartView === "volume" && chartExDef.type === "weighted" ? `${v} lbs`
                    : chartView === "volume" && chartExDef.type === "bodyweight" ? `${v} reps`
                    : `${v}`, chartView === "volume" ? "Volume" : "Est. PR"]} />
                <Line type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.5}
                  dot={{fill:"var(--accent)",r:3}} activeDot={{r:5}} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div style={{textAlign:"center",padding:"32px 0",color:"var(--muted)",fontSize:13}}>
            {chartData.length === 1 ? "Log one more session to see your trend." : `Log some ${exercise} sets to see your progress.`}
          </div>
        )}
          </>
        )}
      </div>

      {/* ── Body weight (also feeds the weighted pull-up / dip / back extension estimates) ── */}
      <BodyWeightPanel entries={loading ? null : bodyWeights} onLog={logBodyWeight} onDelete={removeBodyWeight} />
      <BodyFatPanel weights={loading ? null : bodyWeights} />
    </div>
  </>);
}
