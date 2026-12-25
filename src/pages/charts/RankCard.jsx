import { useMemo } from "react";
import { EXERCISE_MAP } from "../../lib/exercises";
import { formatDuration } from "../../lib/format";

// ─── RANK CARD ─────────────────────────────────────────────────────────────────
// Unified rank card using PR data. myPr and communityPrs are plain numbers.
export function RankCard({ username, exercise, myPr, communityPrs = [], needsBodyWeight = false, onGoToWorkout }) {
  const exDef = EXERCISE_MAP[exercise] || { type: "weighted" };

  const leaderboard = useMemo(() => {
    const entries = [];
    if (myPr != null && myPr > 0) entries.push({ name: username, value: myPr, isMe: true, avatarUrl: null });
    communityPrs.forEach(u => {
      const v = u.prs?.[exercise];
      if (v != null && v > 0) entries.push({ name: u.name, value: v, isMe: false, avatarUrl: u.avatarUrl || null });
    });
    return entries.sort((a, b) => b.value - a.value);
  }, [username, exercise, myPr, communityPrs]);

  const myEntry    = leaderboard.find(e => e.isMe);
  const rank       = myEntry ? leaderboard.findIndex(e => e.isMe) + 1 : null;
  const total      = leaderboard.length;
  const ordinal    = n => { const s = ["th","st","nd","rd"], v = n % 100; return n + (s[(v-20)%10] || s[v] || s[0]); };
  const percentile = rank && total > 1 ? Math.round(((total - rank) / (total - 1)) * 100) : rank === 1 && total === 1 ? 100 : null;
  const MEDALS = [
    { color: "#ffdd00", label: "GOLD",   shadow: "0 0 16px #ffdd0099" },
    { color: "#c8d4de", label: "SILVER", shadow: "0 0 12px #c8d4de55" },
    { color: "#ff9944", label: "BRONZE", shadow: "0 0 12px #ff994455" },
  ];
  const medal   = rank && rank <= 3 ? MEDALS[rank - 1] : null;
  const barPct  = percentile !== null ? Math.max(2, percentile) : 0;
  const numSize = !rank ? 68 : rank >= 100 ? 46 : rank >= 10 ? 56 : 68;
  const valueLabel = myEntry
    ? exDef.type === "weighted"   ? `${myEntry.value} lbs est. 1RM`
    : exDef.type === "bodyweight" ? `${myEntry.value} reps`
    : formatDuration(myEntry.value)
    : null;
  const subtitle = exDef.type === "weighted"   ? "Est. 1RM"
                 : exDef.type === "bodyweight" ? "Max Reps"
                 : "Best Duration";

  return (
    <div style={{
      background: "var(--gloss), linear-gradient(160deg,rgba(0,22,13,.55),rgba(0,12,7,.38) 50%,rgba(0,4,2,.45))",
      border: "1px solid rgba(136,255,0,.28)", borderTop: "1px solid rgba(136,255,0,.30)",
      borderLeft: "1px solid rgba(136,255,0,.18)",
      boxShadow: "0 2px 0 rgba(136,255,0,0.10), 0 8px 24px rgba(0,0,0,0.6), 0 28px 64px rgba(0,0,0,0.5), inset 0 1px 0 rgba(136,255,0,0.15), inset 0 0 60px rgba(136,255,0,0.025)",
      borderRadius: "var(--window)", padding: "26px 30px 24px", marginBottom: 24,
      position: "relative", overflow: "hidden", animation: "rankGlow 4s var(--soft-steps) infinite",
    }}>
      <div style={{ position:"absolute", top:0, left:0, width:28, height:28, borderTopLeftRadius:"calc(var(--window) - 1px)", borderTop:"2px solid var(--lime)", borderLeft:"2px solid var(--lime)" }} />
      <div style={{ position:"absolute", bottom:0, right:0, width:28, height:28, borderBottomRightRadius:"calc(var(--window) - 1px)", borderBottom:"2px solid var(--cyan)", borderRight:"2px solid var(--cyan)" }} />
      <div style={{ position:"absolute", top:0, left:0, right:0, height:1, background:"var(--energy-grad)", backgroundSize:"300% 300%", animation:"sheen 2s var(--soft-steps) infinite" }} />
      <div className="rank-head" style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:22 }}>
        <div style={{ fontFamily:"'Orbitron',sans-serif", fontWeight:700, fontSize:11, letterSpacing:2, textTransform:"uppercase", color:"var(--accent)", display:"flex", alignItems:"center", gap:8 }}>
          <span style={{ color:"var(--lime)" }}>◆</span> Your Rank
        </div>
        <div style={{ fontFamily:"'Orbitron',sans-serif", fontSize:10, color:"var(--muted)", letterSpacing:1.5, textTransform:"uppercase", background:"rgba(136,255,0,.05)", border:"1px solid var(--border)", padding:"3px 10px", borderRadius:6 }}>
          {exercise} · {subtitle}
        </div>
      </div>
      {!myEntry && needsBodyWeight ? (
        <div style={{ textAlign:"center", padding:"20px 8px" }}>
          <div style={{ color:"var(--muted)", fontSize:12, fontFamily:"'Orbitron',sans-serif", letterSpacing:2, textTransform:"uppercase", marginBottom:10 }}>
            Body weight needed to rank
          </div>
          <div style={{ color:"var(--muted)", fontSize:13, lineHeight:1.6, maxWidth:420, margin:"0 auto 14px" }}>
            {exercise} includes your own body weight, so log yours on the Workout page to calculate your rank.
          </div>
          {onGoToWorkout && (
            <button className="btn btn-primary" onClick={onGoToWorkout} style={{ padding:"9px 20px", fontSize:12, letterSpacing:1 }}>
              LOG BODY WEIGHT
            </button>
          )}
        </div>
      ) : !myEntry ? (
        <div style={{ textAlign:"center", padding:"28px 0", color:"var(--muted)", fontSize:12, fontFamily:"'Orbitron',sans-serif", letterSpacing:2, textTransform:"uppercase" }}>
          Log a {exercise} set to see your rank
        </div>
      ) : (
        <div style={{ display:"flex", alignItems:"center", gap:28, flexWrap:"wrap" }}>
          <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:6, flexShrink:0 }}>
            <div style={{ fontFamily:"'Orbitron',sans-serif", fontWeight:900, fontSize:numSize, lineHeight:1, letterSpacing:-2, background:"var(--chrome-grad)", WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent", backgroundClip:"text", filter: medal ? "drop-shadow(0 0 28px "+medal.color+"cc)" : "drop-shadow(0 0 22px rgba(136,255,0,.9))" }}>
              {ordinal(rank)}
            </div>
            <div style={{ fontSize:11, color:"var(--muted)", fontFamily:"'Orbitron',sans-serif", letterSpacing:1.5, textTransform:"uppercase" }}>of {total} athlete{total !== 1 ? "s" : ""}</div>
            {medal && <div style={{ fontSize:10, fontFamily:"'Orbitron',sans-serif", fontWeight:700, letterSpacing:2, textTransform:"uppercase", padding:"3px 10px", borderRadius:6, color:medal.color, border:"1px solid "+medal.color+"55", background:medal.color+"10", boxShadow:medal.shadow }}>{medal.label}</div>}
          </div>
          <div style={{ width:1, height:64, flexShrink:0, background:"linear-gradient(180deg,transparent,rgba(136,255,0,.25),transparent)" }} />
          <div style={{ display:"flex", flexDirection:"column", gap:16, flex:1, minWidth:190 }}>
            <div>
              <div style={{ fontSize:10, color:"var(--muted)", fontFamily:"'Orbitron',sans-serif", letterSpacing:2, textTransform:"uppercase", marginBottom:4 }}>Your best</div>
              <div style={{ fontFamily:"'Orbitron',sans-serif", fontWeight:700, fontSize:16, color:"var(--accent)", textShadow:"var(--glow-sm)" }}>
                {valueLabel}
              </div>
            </div>
            <div>
              <div style={{ fontSize:10, color:"var(--muted)", fontFamily:"'Orbitron',sans-serif", letterSpacing:2, textTransform:"uppercase", marginBottom:4 }}>Percentile rank</div>
              <div style={{ display:"flex", alignItems:"baseline", gap:8, marginBottom:6 }}>
                <span style={{ fontFamily:"'Orbitron',sans-serif", fontWeight:900, fontSize:22, color: percentile >= 90 ? "var(--lime)" : percentile >= 50 ? "var(--accent)" : "var(--muted)", textShadow: percentile >= 90 ? "var(--glow-lime)" : percentile >= 50 ? "var(--glow-sm)" : "none" }}>
                  {percentile !== null ? percentile+"th" : "—"}
                </span>
                <span style={{ fontSize:11, color:"var(--muted)", fontFamily:"'Orbitron',sans-serif", letterSpacing:1 }}>percentile</span>
              </div>
              <div style={{ height:5, background:"rgba(136,255,0,.06)", border:"1px solid rgba(136,255,0,.1)", overflow:"hidden", marginBottom:4 }}>
                <div style={{ height:"100%", width:barPct+"%", background:"var(--energy-grad)", backgroundSize:"300% 300%", animation:"sheen 2s var(--soft-steps) infinite", boxShadow:"0 0 10px #88ff0077", transition:"width 1s cubic-bezier(.16,1,.3,1)" }} />
              </div>
              <div style={{ fontSize:11, color:"var(--muted)" }}>{percentile !== null ? `Ahead of ${percentile}% of logged athletes` : ""}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
